import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { leave } from "../actions";
import { currentStaff } from "../session";
import { chooseName } from "../team-actions";
import { LanguagePicker } from "@/components/simple/language-picker";
import { W } from "@/components/simple/words";
import { Icon } from "@/components/staff/icon";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { getDb } from "@/db";
import { language } from "@/lib/language";
import { readTeam } from "@/lib/team";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "Clock in" };

const hourInSriLanka = () =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: place().timeZone,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );

/** What a shared device shows until someone says who they are. */
export default async function ClockInPage({ searchParams }: PageProps<"/staff/clock-in">) {
  const who = await currentStaff();
  if (!who) redirect("/staff/sign-in");
  const query = await searchParams;
  const forScreen = query.for === "screen";
  const people = (await readTeam(getDb())).filter((p) => p.active && p.clocksIn);
  if (!who.simple || people.length === 0) {
    redirect(forScreen ? "/staff/simple/screen" : who.simple ? "/staff/simple" : "/staff/today");
  }
  return (
    <main className="door clock" lang={language()}>
      {/* It may stand here all night, and then it should say good morning. */}
      <KeepFresh seconds={300} />
      <div>
        <LanguagePicker now={language()} next={`/staff/clock-in?chosen=1${forScreen ? "&for=screen" : ""}`} />
        <h1>{W.goodTime(hourInSriLanka())}</h1>
        <p>{W.whoClocksIn}</p>
        <details>
          <summary>
            {W.chooseName} <Icon name="next" />
          </summary>
          <form action={chooseName}>
            {forScreen && <input type="hidden" name="for" value="screen" />}
            {query.chosen && <input type="hidden" name="chosen" value="1" />}
            {people.map((p) => (
              <button key={p.id} name="person" value={p.id}>
                {p.name} ({p.position})
              </button>
            ))}
          </form>
        </details>
        {who.shiftId ? (
          <Link href="/staff/simple" className="as-button plain">
            {W.back}
          </Link>
        ) : (
          <form action={leave}>
            <button className="plain">{W.signOut}</button>
          </form>
        )}
      </div>
    </main>
  );
}
