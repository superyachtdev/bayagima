import type { Metadata } from "next";
import { changeOffer } from "../email-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { VILLA } from "@/lib/availability";
import { todayInSriLanka } from "@/lib/dates";
import { HOTEL } from "@/lib/hotel";
import { readOffers, type Place } from "@/lib/offers";

export const metadata: Metadata = { title: "Discount codes" };

/** The codes that guests can type while booking on the website. */
export default async function DiscountsPage() {
  const who = await requireStaff("discounts");
  const db = getDb();
  const [villa, hotel] = await Promise.all([readOffers(db, VILLA), readOffers(db, HOTEL)]);

  return (
    <>
      <Bar who={who} here="/staff/discounts" />
      <main>
        <Head
          title="Discount codes"
          about="A code takes a percentage off the nights on the website. Whoever has the code can use it. If the stay has another discount too, the guest gets the larger one, not both. The service fee is worked out after the discount."
        />
        <Codes place={VILLA} title="The Villa" codes={villa} />
        <Codes place={HOTEL} title="The Hotel" codes={hotel} />
      </main>
    </>
  );
}

type CodesProps = { place: Place; title: string; codes: Awaited<ReturnType<typeof readOffers>> };

function Codes({ place, title, codes }: CodesProps) {
  const today = todayInSriLanka();
  const live = codes.filter((c) => c.active && (!c.until || c.until >= today));
  const over = codes.filter((c) => !live.includes(c));
  const here = <input type="hidden" name="place" value={place} />;
  return (
    <section className="card">
      <h2>{title}</h2>
      {live.length === 0 && <p>No codes yet.</p>}
      {live.map((c) => (
        <ResultForm key={`${c.code}${c.percent}${c.until}`} action={changeOffer} className="row">
          {here}
          <label>
            Code, used {c.used} {c.used === 1 ? "time" : "times"}
            <input name="code" readOnly defaultValue={c.code} />
          </label>
          <Fields percent={c.percent} until={c.until} />
          <div className="turns">
            <button className="plain">Save</button>
            <button className="plain" name="do" value="stop">
              Stop
            </button>
          </div>
        </ResultForm>
      ))}
      <h3>New code</h3>
      <ResultForm key={`new-${live.length}`} action={changeOffer} className="row">
        {here}
        <label>
          Code, such as WELCOME10
          <input name="code" required minLength={3} maxLength={20} autoCapitalize="characters" />
        </label>
        <Fields />
        <button>Add</button>
      </ResultForm>
      {over.length > 0 && (
        <p>
          Stopped or ended:{" "}
          {over.map((c) => `${c.code} (${c.percent}%, used ${c.used} times)`).join(", ")}. Add one
          again to bring it back.
        </p>
      )}
    </section>
  );
}

function Fields({ percent, until }: { percent?: number; until?: string | null }) {
  return (
    <>
      <label>
        Percent off
        <input name="percent" type="number" min={1} max={90} required defaultValue={percent} />
      </label>
      <label>
        Last day to book, if there is one
        <input name="until" type="date" defaultValue={until ?? ""} />
      </label>
    </>
  );
}
