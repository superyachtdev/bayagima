import Link from "next/link";
import { leave } from "@/app/staff/actions";
import { EasyBar } from "@/components/simple/easy";
import { Brand, Places } from "./brand";
import { Icon } from "./icon";
import { MENU } from "./menu";
import { SamePlace } from "./same-place";
import { SaveDeskList } from "./save-desk-list";
import { OWNER_ID, type StaffMember } from "@/lib/staff";
import { place } from "@/lib/place";

/** The menu on the left, the line at the top, and on a phone the buttons at the bottom. */
export function Bar({ who, here }: { who: StaffMember; here: string }) {
  if (who.simple) return <EasyBar who={who} />;
  const seesDesk = who.can.includes("bookings");
  const groups = MENU.map((group) => ({
    ...group,
    pages: group.pages.filter(({ needs }) =>
      needs === "own login" || (needs === "owner" ? who.id === OWNER_ID : who.can.includes(needs)),
    ),
  })).filter((group) => group.pages.length > 0);
  const all = groups.flatMap((group) => group.pages);
  const link = (page: (typeof all)[number]) => (
    <Link
      key={page.href}
      href={page.href}
      prefetch={false}
      aria-current={page.href === here ? "page" : undefined}
    >
      <Icon name={page.icon} />
      <span>{page.name}</span>
    </Link>
  );

  return (
    <>
      <SamePlace slot={place().slot} />
      {seesDesk && <SaveDeskList />}
      {/* On a phone this is a popover. The key closes it when another page opens. */}
      <nav key={here} id="menu" popover="auto" className="side" aria-label="Backend">
        <div className="side__name">
          <Brand who={who} />
        </div>
        {groups.map((group) => (
          <div key={group.name}>
            <small>{group.name}</small>
            {group.pages.map(link)}
          </div>
        ))}
        <div>
          <Link
            href="/staff/help"
            prefetch={false}
            aria-current={here === "/staff/help" ? "page" : undefined}
          >
            <Icon name="note" />
            <span>Help and phone app</span>
          </Link>
        </div>
      </nav>

      <header className="topline">
        <div className="topline__name">
          <Brand who={who} />
        </div>
        {seesDesk && (
          <form action="/staff/bookings" role="search" className="seek">
            <Icon name="search" />
            <input
              name="q"
              type="search"
              aria-label="Find a booking by name, reference, email or phone"
              placeholder="Find a booking"
              maxLength={120}
            />
          </form>
        )}
        {who.can.includes("book") && (
          <Link href="/staff/bookings/new" className="as-button topline__new" prefetch={false}>
            <Icon name="plus" />
            <span>New booking</span>
          </Link>
        )}
        <form action={leave} className="me">
          <span className="me__face" aria-hidden="true">
            {who.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="me__name">
            {who.name}
            <small>{who.group}</small>
          </span>
          <button className="plain" aria-label="Sign out" title="Sign out">
            <Icon name="leave" />
          </button>
        </form>
      </header>

      <Places who={who} />

      <nav className="thumb" aria-label="Main pages">
        {all.slice(0, all.length > 5 ? 4 : 5).map(link)}
        {all.length > 5 && (
          <button type="button" popoverTarget="menu">
            <Icon name="menu" />
            <span>Menu</span>
          </button>
        )}
      </nav>
    </>
  );
}
