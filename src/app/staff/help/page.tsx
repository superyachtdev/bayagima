import type { Metadata } from "next";
import Link from "next/link";
import { requireAnyone } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PhoneNotes } from "@/components/staff/phone-notes";
import { GUIDES } from "@/content/help";

export const metadata: Metadata = { title: "Help" };

/** How the usual things are done, and the backend on a phone. */
export default async function HelpPage() {
  const who = await requireAnyone();
  return (
    <>
      <Bar who={who} here="/staff/help" />
      <main>
        <Head title="Help and phone app" about="How to do the usual things, for someone new or in a hurry." />
        <section className="card">
          <h2>On your phone</h2>
          <p>
            Open this page on your phone. On an iPhone, press Share, then Add to Home Screen. On an
            Android phone, open the browser’s menu and press Install or Add to Home screen.
          </p>
          <PhoneNotes />
        </section>
        {GUIDES.filter((g) => who.can.includes(g.needs)).map((g) => (
          <details className="card" key={g.title}>
            <summary>{g.title}</summary>
            <ol>
              {g.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <Link href={g.href}>Open it</Link>
          </details>
        ))}
      </main>
    </>
  );
}
