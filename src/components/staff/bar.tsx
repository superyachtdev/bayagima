import Link from "next/link";
import { leave } from "@/app/staff/actions";
import { EasyBar } from "@/components/simple/easy";
import { Brand, Places } from "./brand";
import { Icon } from "./icon";
import { readMenu, type Page } from "./menu";
import { SamePlace } from "./same-place";
import { SaveDeskList } from "./save-desk-list";
import { OWNER_ID, type StaffMember } from "@/lib/staff";
import { place } from "@/lib/place";

/** The menu on the left, the line at the top, and on a phone the buttons at the bottom. */
export function Bar({ who, here }: { who: StaffMember; here: string }) {
  if (who.simple) return <EasyBar who={who} />;
  const seesDesk = who.can.includes("bookings");
  const { main, more } = readMenu({ can: who.can, owner: who.id === OWNER_ID, tucked: who.tucked });
  const all = main.flatMap((group) => group.pages);
  const isLong = all.length > 5 || more.length > 0;
  const help: Omit<Page, "needs">[] = [
    { href: "/staff/help", name: "Help and phone app", icon: "note" },
    ...(who.twoStep
      ? [{ href: "/staff/authenticator", name: "Authenticator app", icon: "logins" as const }]
      : []),
  ];
  // Help stands with the other pages that are opened now and then, where there are any.
  const rest = more.length > 0 ? [...more, { name: "Help", pages: help }] : [];
  const current = rest.flatMap((group) => group.pages).find((page) => page.href === here);
  const link = (page: Omit<Page, "needs">) => (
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
        {main.map((group) => (
          <div key={group.name}>
            <small>{group.name}</small>
            {group.pages.map(link)}
          </div>
        ))}
        {rest.length === 0 ? (
          <div>{help.map(link)}</div>
        ) : (
          <div className="side__more">
            <button type="button" popoverTarget="more" aria-current={current ? "page" : undefined}>
              <Icon name="menu" />
              <span>{current ? `More: ${current.name}` : "More"}</span>
              <Icon name="next" />
            </button>
          </div>
        )}
      </nav>
      {/* It opens beside the menu, so that the menu itself never grows. On a phone it covers it. */}
      {rest.length > 0 && (
        <nav key={`${here} more`} id="more" popover="auto" className="more" aria-label="More pages">
          <button type="button" className="plain more__back" popoverTarget="more">
            <Icon name="back" /> Back
          </button>
          {rest.map((group) => (
            <div key={group.name}>
              <small>{group.name}</small>
              {group.pages.map(link)}
            </div>
          ))}
        </nav>
      )}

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
        {all.slice(0, isLong ? 4 : 5).map(link)}
        {isLong && (
          <button type="button" popoverTarget="menu">
            <Icon name="menu" />
            <span>Menu</span>
          </button>
        )}
      </nav>
    </>
  );
}
