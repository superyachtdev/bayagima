import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { stopEmails } from "./actions";
import { site } from "@/content/site";
import { getDb } from "@/db";
import { readByKey } from "@/lib/news";

export const metadata: Metadata = {
  title: "Emails from us",
  robots: { index: false },
  referrer: "no-referrer",
};

/** From the link at the end of our news. A button, because mail programs open links by themselves. */
export default async function NewsPage({ params }: PageProps<"/news/[key]">) {
  const { key } = await params;
  const person = await readByKey(getDb(), key);
  if (!person) notFound();

  return (
    <main className="res in booked">
      {person.stoppedAt ? (
        <>
          <h1>You won’t get these any more</h1>
          <p>
            We’ve stopped news and offers to {person.email}. We’ll still email you about stays you
            book. Changed your mind? Write to{" "}
            <a href={`mailto:${site.email}`}>{site.email}</a>.
          </p>
        </>
      ) : (
        <>
          <h1>Stop our news and offers?</h1>
          <p>They go to {person.email}. We’ll still email you about stays you book.</p>
          <form action={stopEmails}>
            <input type="hidden" name="key" value={key} />
            <button className="go">Stop them</button>
          </form>
        </>
      )}
    </main>
  );
}
