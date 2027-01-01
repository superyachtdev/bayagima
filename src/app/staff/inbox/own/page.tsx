import type { Metadata } from "next";
import Link from "next/link";
import { connectOwn, forgetOwn } from "../actions";
import { requireOwnLogin } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { InboxTabs } from "@/components/staff/inbox-tabs";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { BOXES, isBox, listMail, readOwnMailbox, whatWentWrong } from "@/lib/own-mail";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "My email" };

const when = (at: Date | null) =>
  at?.toLocaleString("en-GB", {
    timeZone: place().timeZone,
    day: "numeric",
    month: "short",
    year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The mailbox of whoever signed in. */
export default async function OwnMailPage({ searchParams }: PageProps<"/staff/inbox/own">) {
  const who = await requireOwnLogin();
  const query = await searchParams;
  const box = isBox(query.box) ? query.box : "inbox";
  const page = Math.min(Math.max(Math.trunc(Number(query.page)) || 1, 1), 10_000);
  const words = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const mine = await readOwnMailbox(getDb(), who.id);
  const { list, more, problem } = mine
    ? await listMail(mine, { box, page, words }).then(
        (found) => ({ ...found, problem: "" }),
        (error: unknown) => ({ list: [], more: false, problem: whatWentWrong(error) }),
      )
    : { list: [], more: false, problem: "" };
  const to = (change: { box?: string; page?: number }) =>
    `/staff/inbox/own?${new URLSearchParams({ box, ...(change.box ? {} : words && { q: words }), ...(change as object) })}`;

  return (
    <>
      <Bar who={who} here="/staff/inbox" />
      <main>
        <Head title="Inbox" about={mine ? `${mine.user}. Only this login sees it.` : "Your own email, next to messages from guests."}>
          {mine && (
            <Link href="/staff/inbox/own/write" className="as-button" prefetch={false}>
              Write an email
            </Link>
          )}
        </Head>
        <InboxTabs here="own" who={who} />
        {problem && <p className="bad">{problem}</p>}
        {mine && !problem && (
          <section className="card">
            <KeepFresh seconds={120} />
            <div className="mail-top">
              <nav aria-label="Folders">
                {Object.entries(BOXES).map(([key, name]) => (
                  <Link key={key} href={to({ box: key })} prefetch={false} aria-current={key === box ? "page" : undefined}>
                    {name}
                  </Link>
                ))}
              </nav>
              <form action="/staff/inbox/own" role="search">
                <input type="hidden" name="box" value={box} />
                <input type="search" name="q" defaultValue={words} maxLength={100} aria-label={`Search ${BOXES[box]}`} placeholder="Search" />
              </form>
            </div>
            {list.length === 0 && <p>{words ? "Nothing found." : "No emails here."}</p>}
            <ul className="list mail-list">
              {list.map((m) => (
                <li key={m.uid} className={m.seen ? undefined : "is-new"}>
                  <Link href={`/staff/inbox/own/read?box=${box}&id=${m.uid}`} prefetch={false}>
                    <span>{box === "sent" ? `To ${m.to.map((p) => p.name).join(", ")}` : m.from.name}</span>
                    <span>
                      {!m.seen && <span className="sr-only">New: </span>}
                      {m.subject}
                    </span>
                    <small>{when(m.at)}</small>
                  </Link>
                </li>
              ))}
            </ul>
            {(page > 1 || more) && (
              <div className="turns">
                {page > 1 && <Link href={to({ page: page - 1 })} prefetch={false}>Newer</Link>}
                {more && <Link href={to({ page: page + 1 })} prefetch={false}>Older</Link>}
              </div>
            )}
          </section>
        )}
        {(!mine || problem) && (
          <section className="card">
            <h2>Connect your mailbox</h2>
            <p>
              Use the email address and password you have at Spacemail. Only people who sign in as{" "}
              {who.username} will see it, so don’t do this on a login that you share.
            </p>
            <ResultForm action={connectOwn}>
              <label>
                Your name, as people see it
                <input name="name" required maxLength={80} autoComplete="name" defaultValue={mine?.name ?? (who.name === "Owner" ? "" : who.name)} />
              </label>
              <label>
                Email address
                <input name="user" type="email" required maxLength={200} autoComplete="off" defaultValue={mine?.user} />
              </label>
              <label>
                Password of the mailbox
                <input name="password" type="password" required maxLength={200} autoComplete="off" />
              </label>
              <button>Connect</button>
            </ResultForm>
          </section>
        )}
        {mine && (
          <details className="card">
            <summary>Setup</summary>
            <p>
              Your emails stay at Spacemail, and Apple Mail or your phone go on as before. If your
              password there changes, or someone gives you a new one here, connect again.
            </p>
            <form action={forgetOwn}>
              <button className="plain">Take my mailbox off</button>
            </form>
          </details>
        )}
      </main>
    </>
  );
}
