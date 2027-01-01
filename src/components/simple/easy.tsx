import Link from "next/link";
import { leave } from "@/app/staff/actions";
import { Icon, type IconName } from "@/components/staff/icon";
import { SamePlace } from "@/components/staff/same-place";
import { SaveDeskList } from "@/components/staff/save-desk-list";
import type { StaffMember } from "@/lib/staff";
import { W } from "./words";
import { language } from "@/lib/language";
import { place } from "@/lib/place";

/** What the simple screens are made of. */

/** The line at the top. In simple mode it replaces the menu on every page. */
export function EasyBar({ who }: { who: StaffMember }) {
  return (
    <header className="easybar" lang={language()}>
      <SamePlace slot={place().slot} />
      {who.can.includes("bookings") && <SaveDeskList />}
      <Link href="/staff/simple" className="as-button plain">
        <Icon name="today" /> {W.home}
      </Link>
      <b>{who.name}</b>
      {!who.simple && (
        // Not a Link: the normal view is in English, and only a new page is sure to forget the other words.
        <a href="/staff/today" className="as-button plain">
          {W.normalView}
        </a>
      )}
      {who.shiftId ? (
        <Link href="/staff/clock-in" className="as-button plain" prefetch={false}>
          <Icon name="team" /> {W.changePerson}
        </Link>
      ) : (
        <form action={leave}>
          <button className="plain">
            <Icon name="leave" /> {W.signOut}
          </button>
        </form>
      )}
    </header>
  );
}

type PageProps = {
  who: StaffMember;
  /** Left out where the page ends with `Done`, which has its own. */
  title?: string;
  about?: string;
  back?: string;
  /** A button beside the title. */
  beside?: React.ReactNode;
  children: React.ReactNode;
};

export function EasyPage({ who, title, about, back, beside, children }: PageProps) {
  return (
    <>
      <EasyBar who={who} />
      <main className="easy" lang={language()}>
        {back && (
          <Link href={back} className="easy__back" prefetch={false}>
            <Icon name="back" /> {W.back}
          </Link>
        )}
        <div className="easy__top">
          <div>
            {title && <h1>{title}</h1>}
            {about && <p>{about}</p>}
          </div>
          {beside}
        </div>
        {children}
      </main>
    </>
  );
}

type BigProps = {
  href: string;
  icon?: IconName;
  name: string;
  plain?: boolean;
  children?: React.ReactNode;
};

/** A large button that opens another screen. */
export const Big = ({ href, icon, name, plain, children }: BigProps) => (
  <Link href={href} prefetch={false} className={plain ? "big big--plain" : "big"}>
    {icon && <Icon name={icon} />}
    <span>
      <b>{name}</b>
      {children && <small>{children}</small>}
    </span>
  </Link>
);

/** The end of a job: what happened, and what to do now. */
export const Done = ({ title, children }: { title: string; children?: React.ReactNode }) => (
  <div className="easy__done" role="status">
    <Icon name="check" />
    <h1>{title}</h1>
    {children}
  </div>
);
