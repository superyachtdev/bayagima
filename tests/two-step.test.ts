import { readdirSync, readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/d1/migrator";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { openDb, type Db } from "@/db";
import { staffGroups, staffSessions, staffTwoStep } from "@/db/schema";
import { addStaff, mayManage, OWNER_ID, readGroups, removeStaff, signIn, whoIs, whoWaits, writeGroup } from "@/lib/staff";
import { checkCode, codeAt, finishSetup, forgetApp, hasApp, letIn, readCodesLeft, secretFor, startAgain } from "@/lib/two-step";

const PASSWORD = "a-long-password-for-tests";
const NOW = new Date("2027-01-05T06:00:10Z");
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const code = (secret: string, at = NOW) => codeAt(secret, Math.floor(at.getTime() / 30_000));
const other = (right: string) => String((Number(right) + 500_000) % 1_000_000).padStart(6, "0");

let cloudflare: Awaited<ReturnType<typeof getPlatformProxy<Required<CloudflareEnv>>>>;
let db: Db;

beforeAll(async () => {
  cloudflare = await getPlatformProxy({ persist: false, remoteBindings: false });
  db = openDb(cloudflare.env.DB);
  await migrate(db, { migrationsFolder: "drizzle" });
}, 60_000);
afterAll(() => cloudflare.dispose());
beforeEach(async () => {
  vi.stubEnv("OWNER_PASSWORD", PASSWORD);
  await db.batch([db.delete(staffSessions), db.delete(staffTwoStep)]);
});

/** The owner with an app, in one browser. */
async function setUp() {
  const token = (await signIn(db, "owner", PASSWORD, NOW))!;
  const secret = (await secretFor(db, OWNER_ID, token))!;
  const codes = await finishSetup(db, OWNER_ID, token, code(secret), NOW);
  if (typeof codes === "string") throw new Error(codes);
  return { token, secret, codes };
}

it("makes the same codes as every authenticator app", () => {
  // The examples of RFC 6238, with the secret "12345678901234567890".
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  const at = (seconds: number) => codeAt(secret, Math.floor(seconds / 30));
  expect([at(59), at(1111111109), at(1234567890), at(20000000000)]).toEqual(["287082", "081804", "005924", "353130"]);
});

it("opens nothing with only a password, until the app is set up", async () => {
  const token = (await signIn(db, "owner", PASSWORD, NOW))!;
  expect(await whoIs(db, token, NOW)).toBeNull();
  expect(await whoWaits(db, token, NOW)).toMatchObject({ id: OWNER_ID });
  expect(await whoWaits(db, token, after(31 * 60))).toBeNull();

  const secret = (await secretFor(db, OWNER_ID, token))!;
  expect(await secretFor(db, OWNER_ID, token)).toBe(secret);
  const [kept] = await db.select().from(staffSessions);
  expect(kept.setup).not.toContain(secret);
  expect(await finishSetup(db, OWNER_ID, token, other(code(secret)), NOW)).toBe("wrong");
  expect(await whoIs(db, token, NOW)).toBeNull();

  const codes = await finishSetup(db, OWNER_ID, token, code(secret).replace(/^.../, "$& "), NOW);
  expect(codes).toHaveLength(10);
  expect(await whoIs(db, token, after(13 * 86_400))).toMatchObject({ id: OWNER_ID, twoStep: true });
  expect(await whoWaits(db, token, NOW)).toBeNull();
});

it("keeps the first app when two browsers set one up", async () => {
  const [a, b] = [(await signIn(db, "owner", PASSWORD, NOW))!, (await signIn(db, "owner", PASSWORD, NOW))!];
  const [first, second] = [(await secretFor(db, OWNER_ID, a))!, (await secretFor(db, OWNER_ID, b))!];
  expect(first).not.toBe(second);
  const done = await Promise.all([
    finishSetup(db, OWNER_ID, a, code(first), NOW),
    finishSetup(db, OWNER_ID, b, code(second), NOW),
  ]);
  expect(done.filter((d) => d === "taken")).toHaveLength(1);
});

it("takes each code once", async () => {
  const { secret, codes } = await setUp();
  // The one from setting it up is used.
  expect(await checkCode(db, OWNER_ID, code(secret), NOW)).toBe("wrong");
  const next = after(30);
  const tries = await Promise.all([1, 2].map(() => checkCode(db, OWNER_ID, code(secret, next), next)));
  expect(tries.toSorted()).toEqual(["app", "wrong"]);
  // A little late is fine, and two minutes late is not.
  expect(await checkCode(db, OWNER_ID, code(secret, after(90)), after(120))).toBe("app");
  expect(await checkCode(db, OWNER_ID, code(secret, after(180)), after(300))).toBe("wrong");

  expect(await checkCode(db, OWNER_ID, codes[3].toUpperCase().replace("-", " "), NOW)).toBe("backup");
  expect(await checkCode(db, OWNER_ID, codes[3], NOW)).toBe("wrong");
  expect(await readCodesLeft(db, OWNER_ID)).toBe(9);
});

it("makes someone wait after five wrong codes", async () => {
  const { secret, codes } = await setUp();
  const at = after(60);
  const wrong = other(code(secret, at));
  const said = [];
  for (let i = 0; i < 6; i++) said.push(await checkCode(db, OWNER_ID, wrong, at));
  expect(said).toEqual(["wrong", "wrong", "wrong", "wrong", "locked", "wait"]);
  expect(await checkCode(db, OWNER_ID, code(secret, at), at)).toBe("wait");
  expect(await checkCode(db, OWNER_ID, codes[0], after(10 * 60))).toBe("wait");
  const later = after(17 * 60);
  expect(await checkCode(db, OWNER_ID, code(secret, later), later)).toBe("app");
});

it("lets the owner back in with a new password in Cloudflare", async () => {
  const { token } = await setUp();
  vi.stubEnv("OWNER_PASSWORD", "another-long-password");
  expect(await whoIs(db, token, NOW)).toBeNull();
  const again = (await signIn(db, "owner", "another-long-password", NOW))!;
  expect(await hasApp(db, OWNER_ID)).toBe(false);
  const secret = (await secretFor(db, OWNER_ID, again))!;
  expect(await finishSetup(db, OWNER_ID, again, code(secret), NOW)).toHaveLength(10);
  expect(await whoIs(db, again, NOW)).toMatchObject({ id: OWNER_ID });
  expect(await hasApp(db, OWNER_ID)).toBe(true);
});

it("moves to a new phone, which signs out the other browsers", async () => {
  const { token, codes } = await setUp();
  const second = (await signIn(db, "owner", PASSWORD, NOW))!;
  await letIn(db, second, NOW);
  await startAgain(db, OWNER_ID, token, NOW);
  expect(await whoIs(db, second, NOW)).toBeNull();
  expect(await whoIs(db, token, NOW)).toBeNull();
  expect(await whoWaits(db, token, NOW)).toMatchObject({ id: OWNER_ID });
  expect(await checkCode(db, OWNER_ID, codes[0], NOW)).toBe("wrong");
});

it("asks managers, also those who were signed in before, and not the front desk", async () => {
  const groups = await readGroups(db);
  expect(groups.map((g) => g.twoStep)).toEqual([true, false, false, false]);
  await addStaff(db, { name: "Mia", username: "mia", groupId: 1 }, PASSWORD);
  await addStaff(db, { name: "Desk", username: "desk", groupId: 2 }, PASSWORD);
  const desk = (await whoIs(db, (await signIn(db, "desk", PASSWORD, NOW))!, NOW))!;
  expect(desk).toMatchObject({ twoStep: false });
  // Signed in with a password before the group got the tick.
  await db.update(staffGroups).set({ twoStep: false }).where(eq(staffGroups.id, 1));
  const token = (await signIn(db, "mia", PASSWORD, NOW))!;
  const mia = (await whoIs(db, token, NOW))!;
  await writeGroup(db, 1, { ...groups[0], twoStep: true });
  expect(await whoIs(db, token, NOW)).toBeNull();
  // Only someone with an app of their own can manage others who need one.
  expect(mayManage(mia, { can: [], codeLimit: 10, twoStep: true })).toBe(false);
  expect(mayManage({ ...mia, twoStep: true }, { can: [], codeLimit: 10, twoStep: true })).toBe(true);

  const secret = (await secretFor(db, mia.id, token))!;
  await finishSetup(db, mia.id, token, code(secret), NOW);
  await forgetApp(db, mia.id);
  expect(await whoWaits(db, token, NOW)).toBeNull();
  expect(await hasApp(db, mia.id)).toBe(false);
  await removeStaff(db, mia.id);
  await removeStaff(db, desk.id);
});

it("ticks the groups of managers and directors that are already there", async () => {
  const file = readdirSync("drizzle").find((name) => name.startsWith("0039"))!;
  const ticks = readFileSync(`drizzle/${file}`, "utf8").split("--> statement-breakpoint").at(-1)!;
  const made = [
    { name: "Resort Directors", can: ["bookings"], simple: false },
    { name: "General management", can: ["bookings"], simple: true },
    { name: "Dad", can: ["logins"], simple: false },
    { name: "Shared tablet", can: ["logins"], simple: true },
    { name: "Gardeners", can: ["repairs"], simple: false },
  ];
  await db.insert(staffGroups).values(made);
  await db.run(ticks);
  const now = await readGroups(db);
  expect(made.map(({ name }) => now.find((g) => g.name === name)?.twoStep)).toEqual([true, true, true, false, false]);
});
