import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOwnLogin } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { WriteMail } from "@/components/staff/write-mail";
import { getDb } from "@/db";
import { isBox, readMail, readOwnMailbox, startAnswer } from "@/lib/own-mail";

export const metadata: Metadata = { title: "Write an email" };

export default async function WritePage({ searchParams }: PageProps<"/staff/inbox/own/write">) {
  const who = await requireOwnLogin();
  const { box, id, all } = await searchParams;
  const mine = await readOwnMailbox(getDb(), who.id);
  if (!mine) redirect("/staff/inbox/own");
  const isAnswer = isBox(box) && typeof id === "string" && /^\d{1,10}$/.test(id);
  const mail = isAnswer ? await readMail(mine, box, Number(id)).catch(() => null) : null;
  return (
    <>
      <Bar who={who} here="/staff/inbox" />
      <main>
        <Head title={isAnswer ? "Answer" : "Write an email"} about={`From ${mine.name}, ${mine.user}`}>
          <Link href="/staff/inbox/own" className="as-button plain" prefetch={false}>
            Back to the list
          </Link>
        </Head>
        {isAnswer && !mail ? (
          <p className="bad">We can’t open the email you want to answer. Please try again.</p>
        ) : (
          <section className="card">
            <WriteMail start={mail ? startAnswer(mail, mine.user, all === "1") : { to: "", cc: "", subject: "", text: "", answers: "" }} />
          </section>
        )}
      </main>
    </>
  );
}
