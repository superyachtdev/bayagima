import Image from "next/image";
import Link from "next/link";
import { Icon } from "./icon";
import { findCountry } from "@/content/countries";
import { getMainDb } from "@/db";
import { isFirst, place } from "@/lib/place";
import { readPlaces } from "@/lib/properties";
import type { StaffMember } from "@/lib/staff";
import logo from "@/photos/logo.png";

/** Visitors were let in as directors, see `currentStaff`. */
const isDirector = (who: StaffMember) => who.director || who.visits;

const Name = () => (
  <span className="brand__name">
    <Image src={logo} alt="Bayagima" sizes="140px" loading="eager" />
    {!isFirst() && <small>{place().name}</small>}
  </span>
);

/** The logo in a corner. For directors and the owner it opens the list of properties. */
export function Brand({ who }: { who: StaffMember }) {
  if (!isDirector(who)) {
    return (
      <Link href="/staff/today" className="brand" prefetch={false} aria-label="First page">
        <Name />
      </Link>
    );
  }
  return (
    <button type="button" className="brand" popoverTarget="places" aria-label="Properties">
      <Name />
      <Icon name="down" />
    </button>
  );
}

/** What the logo opens. One on each page, for both logos. */
export async function Places({ who }: { who: StaffMember }) {
  if (!isDirector(who)) return null;
  const all = await readPlaces(getMainDb());
  const here = place().slot;
  return (
    <div id="places" popover="auto" className="places">
      <form action="/staff/properties/open" method="post">
        {all.map((p) => (
          <button key={p.slot} name="slot" value={p.slot} aria-current={p.slot === here || undefined}>
            <span>
              <b>{p.name}</b>
              <small>
                {p.town}, {findCountry(p.country)?.name}
              </small>
            </span>
            {p.slot === here && <Icon name="check" />}
          </button>
        ))}
      </form>
      <Link href="/staff/properties#add" prefetch={false} className="as-button">
        <Icon name="plus" /> Add property
      </Link>
      <Link href="/staff/properties" prefetch={false} className="places__all">
        Manage properties
      </Link>
    </div>
  );
}
