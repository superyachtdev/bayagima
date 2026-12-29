import Link from "next/link";

type HeadProps = { title: React.ReactNode; about?: React.ReactNode; children?: React.ReactNode };

/** The top of a backend page: its name, a line about it, and its buttons on the right. */
export function Head({ title, about, children }: HeadProps) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        {about && <p>{about}</p>}
      </div>
      {children && <div className="head__do no-print">{children}</div>}
    </div>
  );
}

type TabsProps = {
  label: string;
  tabs: { href: string; name: string; count?: number; here: boolean }[];
};

/** Links that switch what a page shows. The choice stays in the address. */
export function Tabs({ label, tabs }: TabsProps) {
  return (
    <nav className="tabline no-print" aria-label={label}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          scroll={false}
          prefetch={false}
          aria-current={tab.here ? "page" : undefined}
        >
          {tab.name}
          {tab.count !== undefined && <span className="count-of">{tab.count}</span>}
        </Link>
      ))}
    </nav>
  );
}
