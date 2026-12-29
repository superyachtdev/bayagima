import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { longDay, Stays } from "@/components/simple/stays";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { todayInSriLanka, leavesOn } from "@/lib/dates";
import { guestsInHouse } from "@/lib/front-desk";

export const metadata: Metadata = { title: "Guest leaving" };

export default async function LeavingPage() {
  const who = await requireStaff("check-in");
  const today = todayInSriLanka();
  const here = await guestsInHouse(getDb(), today);
  const due = here.filter((s) => leavesOn(s.booking) <= today);
  const others = here.filter((s) => leavesOn(s.booking) > today);
  return (
    <EasyPage
      who={who}
      title={W.whoLeaves}
      about={due.length > 0 ? W.tapName : W.nobodyLeaves}
      back="/staff/simple"
    >
      <Stays
        stays={due}
        at="/staff/simple/leaving"
        late={(s) => leavesOn(s.booking) < today && W.shouldHaveLeft(longDay(leavesOn(s.booking)))}
      />
      {others.length > 0 && (
        <details className="easy__more">
          <summary>{W.leavesEarly}</summary>
          <Stays stays={others} at="/staff/simple/leaving" />
        </details>
      )}
    </EasyPage>
  );
}
