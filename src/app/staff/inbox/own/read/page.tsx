import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { changeOwn } from "../../actions";
import { requireOwnLogin } from "../../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { asPage, isBox, readMail, readOwnMailbox, whatWentWrong } from "@/lib/own-mail";
import { place } from "@/lib/place";

export const metadata: Metadata = { title: "My email" };

const size = (bytes: number) =>
  bytes < 1_000_000 ? `${Math.ceil(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;

export default async function ReadPage({ searchParams }: PageProps<"/staff/inbox/own/read">) {
  const who = await requireOwnLogin();
  const { box, id, pictures } = await searchParams;
  const mine = await readOwnMailbox(getDb(), who.id);
  if (!mine || !isBox(box) || typeof id !== "string" || !/^\d{1,10}$/.test(id)) redirect("/staff/inbox/own");
  const { mail, problem } = await readMail(mine, box, Number(id)).then(
    (found) => ({ mail: found, problem: found ? "" : "This email was moved, or it is too large to open here." }),
    (error: unknown) => ({ mail: null, problem: whatWentWrong(error) }),
  );
  const here = `box=${box}&id=${id}`;
  const people = mail && [...mail.to, ...mail.cc].map((p) => p.address || p.name);
  const several = mail && new Set([...people!, mail.from.address].filter((a) => a.toLowerCase() !== mine.user)).size > 1;

  return (
    <>
      <Bar who={who} here="/staff/inbox" />
      <main>
        <Head title={mail?.subject ?? "Email"}>
          <Link href={`/staff/inbox/own?box=${box}`} className="as-button plain" prefetch={false}>
            Back to the list
          </Link>
        </Head>
        {problem && <p className="bad">{problem}</p>}
        {mail && (
          <section className="card">
            <p>
              <b>{mail.from.name}</b> {mail.from.address !== mail.from.name && mail.from.address}
              <br />
              <small>
                To {people!.join(", ")}
                {mail.at &&
                  `, ${mail.at.toLocaleString("en-GB", { timeZone: place().timeZone, dateStyle: "medium", timeStyle: "short" })}`}
              </small>
            </p>
            {mail.html ? (
              <>
                {pictures !== "1" && /(src|background)\s*=\s*["']?https?:|url\(["']?https?:/i.test(mail.html) && (
                  <p>
                    <small>
                      Pictures are off, because they can tell the sender that you read this.{" "}
                      <Link href={`/staff/inbox/own/read?${here}&pictures=1`} prefetch={false}>
                        Show them
                      </Link>
                    </small>
                  </p>
                )}
                <iframe
                  className="mail-page"
                  title="The email"
                  sandbox="allow-popups allow-popups-to-escape-sandbox"
                  srcDoc={asPage(mail.html, pictures === "1")}
                />
              </>
            ) : (
              <p className="mail-text">{mail.text}</p>
            )}
            {mail.files.length > 0 && (
              <ul className="list">
                {mail.files.map((file, i) => (
                  <li key={i}>
                    <a href={`/staff/inbox/own/file?${here}&file=${i}`} download={file.name}>
                      {file.name}
                    </a>
                    <small>{size(file.content.length)}</small>
                  </li>
                ))}
              </ul>
            )}
            <ResultForm action={changeOwn}>
              <input type="hidden" name="uid" value={id} />
              <input type="hidden" name="box" value={box} />
              <div className="turns">
                <Link href={`/staff/inbox/own/write?${here}`} className="as-button" prefetch={false}>
                  Answer
                </Link>
                {several && (
                  <Link href={`/staff/inbox/own/write?${here}&all=1`} className="as-button plain" prefetch={false}>
                    Answer everyone
                  </Link>
                )}
                <button name="do" value="unread" className="plain">
                  Mark as new
                </button>
                {box !== "bin" && (
                  <button name="do" value="bin" className="plain">
                    Move to the bin
                  </button>
                )}
              </div>
            </ResultForm>
          </section>
        )}
      </main>
    </>
  );
}
