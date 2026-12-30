import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { stopScreen, useAsScreen } from "../../table-actions";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { readScreen } from "@/lib/customer-screen";
import { formatDay, todayInSriLanka } from "@/lib/dates";

export const metadata: Metadata = { title: "Customer iPad" };

/** Makes the iPad this is opened on the one that customers see. */
export default async function ScreenPage() {
  const who = await requireStaff("orders");
  const screen = await readScreen(getDb());
  const day = screen && formatDay(todayInSriLanka(screen.at), { day: "numeric", month: "long" });
  return (
    <EasyPage who={who} title={W.screen} about={W.screenHelp} back="/staff/simple/tables">
      <p>{screen ? W.screenSince(day!, screen.who) : W.noScreen}</p>
      <h2>{W.useThis}</h2>
      <p>
        {W.screenHow} {screen && W.screenOther}
      </p>
      <form action={useAsScreen}>
        <button>{W.useThis}</button>
      </form>
      {screen && (
        <form action={stopScreen}>
          <button className="plain">{W.stopScreen}</button>
        </form>
      )}
    </EasyPage>
  );
}
