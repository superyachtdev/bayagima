import Link from "next/link";

/** The heading of the two booking pages, with a way across to the other one. */
export function StaySwitch({ title, here }: { title: string; here: "villa" | "hotel" }) {
  return (
    <div className="res__top">
      <h1>{title}</h1>
      <nav className="which" aria-label="Where to stay">
        <Link href="/reserve" aria-current={here === "villa" ? "page" : undefined}>
          The Villa
        </Link>
        <Link href="/hotel" aria-current={here === "hotel" ? "page" : undefined}>
          The Hotel, opening later
        </Link>
      </nav>
    </div>
  );
}
