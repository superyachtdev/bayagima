import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ANSWERS, inReadersWords } from "@/components/simple/answers";
import { en, W } from "@/components/simple/words";
import { si } from "@/components/simple/words-si";
import { ta } from "@/components/simple/words-ta";
import type { Language } from "@/lib/language";
import { inLanguage, languageIn } from "@/lib/whose-language.mjs";

const CONTEXT = Symbol.for("__cloudflare-context__");
const store = globalThis as Record<symbol, unknown>;
const speak = (language: Language) => {
  store[CONTEXT] = { env: { STAFF_LANGUAGE: language } };
};
afterEach(() => {
  delete store[CONTEXT];
});

/** "jobs.waste.name" for every word. */
const keysOf = (words: object, before = ""): string[] =>
  Object.entries(words).flatMap(([key, word]) =>
    word && typeof word === "object" ? keysOf(word, `${before}${key}.`) : [before + key],
  );

const sources = (dir: string): string =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.endsWith("answers.ts"))
    .map((file) => readFileSync(join(dir, file), "utf8"))
    .join("\n");

describe("simple mode in Sinhala and Tamil", () => {
  it("has every word", () => {
    expect(keysOf(si).sort()).toEqual(keysOf(en).sort());
    expect(keysOf(ta).sort()).toEqual(keysOf(en).sort());
  });

  it("writes each in its own letters", () => {
    for (const [words, letters] of [
      [si, /\p{Script=Sinhala}/u],
      [ta, /\p{Script=Tamil}/u],
    ] as const) {
      const wrong = Object.entries(words).filter(([, w]) => typeof w === "string" && !letters.test(w));
      expect(wrong).toEqual([]);
    }
    for (const { si: a, ta: b } of Object.values(ANSWERS)) {
      expect(a).toMatch(/\p{Script=Sinhala}/u);
      expect(a).not.toMatch(/\p{Script=Tamil}/u);
      expect(b).toMatch(/\p{Script=Tamil}/u);
      expect(b).not.toMatch(/\p{Script=Sinhala}/u);
    }
  });

  it("speaks the language of this request", () => {
    expect(W.home).toBe("Home");
    speak("si");
    expect([W.home, W.jobs.waste.name]).toEqual([si.home, si.jobs?.waste?.name]);
    speak("ta");
    expect(W.home).toBe(ta.home);
    expect(W.longDay("2027-01-03")).toBe("ஜனவரி 3, ஞாயிறு");
    expect(W.moment(new Date("2026-12-30T11:04:00Z"))).toBe("2026 டிசம்பர் 30, 16:34");
  });

  it("says where an order goes", () => {
    expect(W.spot("Table 5")).toBe("Table 5");
    speak("si");
    expect(W.spot("Table 5")).toBe("මේසය 5");
    expect(W.spot("Villa: Pool, Bed 4")).toBe("විල්ලා එක: පිහිනුම් තටාකය, Bed 4");
    expect(W.spot("The Villa, Anna")).toBe("විල්ලා එක, Anna");
    expect(W.spot("Room 3")).toBe("Room 3");
    expect(W.spot("Poolside")).toBe("Poolside");
  });
});

describe("what the forms answer", () => {
  it("is translated, with names and sums as they are", () => {
    expect(inReadersWords("Added Tea × 2.")).toBe("Added Tea × 2.");
    speak("si");
    expect(inReadersWords("Added Tea × 2.")).toBe("Tea × 2 එකතු කළා.");
    expect(inReadersWords("Saved. Rs 1,500 ($5.00) received.")).toBe("සුරැකුවා. Rs 1,500 ($5.00) ලැබුණා.");
    expect(inReadersWords("Tea has just sold out. Please go to the table.")).toBe("Tea දැන් ඉවර වුණා. මේසයට යන්න.");
    expect(inReadersWords("Something new.")).toBe("Something new.");
  });

  it("keeps each gap", () => {
    for (const [key, { si: a, ta: b }] of Object.entries(ANSWERS)) {
      if (key.startsWith("The exchange rate for")) continue;
      for (const text of [a, b]) expect(text.split("{}").length, key).toBe(key.split("{}").length);
    }
  });

  it("is still what the actions say", () => {
    const code = sources("src/app/staff") + sources("src/lib");
    // These are put together from a word and a sentence.
    const built = /^(Blocked|Unblocked)\. |^\{\} is (clean|dirty|checked)\.$|^Saved\. \{\} (received|given back)\.$/;
    const gone = Object.keys(ANSWERS).filter(
      (key) => !built.test(key) && !key.split("{}").every((part) => code.includes(part)),
    );
    expect(gone).toEqual([]);
  });
});

describe("whose language it is", () => {
  it("is everywhere for simple logins, and only on the simple screens for others", () => {
    expect(languageIn("si", "/staff/calendar")).toBe("si");
    expect(languageIn("si.simple", "/staff/calendar")).toBe("en");
    expect(languageIn("si.simple", "/staff/simple/order")).toBe("si");
    expect(languageIn("si", "/villa")).toBe("en");
    expect(languageIn("fr", "/staff/simple")).toBe("en");
  });

  it("comes from the cookie", () => {
    const ask = (cookie: string) =>
      inLanguage(new Request("https://bayagima.com/staff/simple", { headers: { cookie } }), { DB: 1 });
    expect(ask("staff=abc; staff-language=ta; property=2.THB")).toEqual({ DB: 1, STAFF_LANGUAGE: "ta" });
    expect(ask("staff=abc")).toEqual({ DB: 1 });
  });
});
