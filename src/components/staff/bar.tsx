import Link from "next/link";
import { leave } from "@/app/staff/actions";
import type { StaffMember } from "@/lib/staff";

const PAGES = [
  { href: "/staff", name: "Bookings" },
  { href: "/staff/dates", name: "Dates" },
  { href: "/staff/rates", name: "Rates", managers: true },
  { href: "/staff/logins", name: "Logins", managers: true },
];

export function Bar({ who, here }: { who: StaffMember; here: string }) {
  return (
    <header className="bar">
      <b>Bayagima</b>
      <nav aria-label="Backend">
        {PAGES.filter((page) => !page.managers || who.role === "manager").map((page) => (
          <Link
            key={page.href}
            href={page.href}
            aria-current={page.href === here ? "page" : undefined}
          >
            {page.name}
          </Link>
        ))}
      </nav>
      <form action={leave}>
        <span>{who.name}</span>
        <button className="plain">Sign out</button>
      </form>
    </header>
  );
}
