import "server-only";
import { oneLine } from "./letter";

export type MailFile = { name: string; type: string; content: Uint8Array };
export type Letter = {
  id: string;
  from: string;
  fromName?: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  answers?: string | null;
  files?: MailFile[];
};

const isPlain = (value: string) => /^[\x20-\x7e]*$/.test(value);
/** Subjects and names can have any letters, in pieces of at most 75 characters. */
const coded = (value: string) =>
  isPlain(value)
    ? value
    : (value.match(/.{1,14}/gu) ?? [])
        .map((piece) => `=?UTF-8?B?${Buffer.from(piece).toString("base64")}?=`)
        .join("\r\n ");
const in76 = (content: Uint8Array | string) => Buffer.from(content as string).toString("base64").replace(/.{76}/g, "$&\r\n");

/** For the header that names a file. Names can have any letters. */
export const attached = (name: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

/** An email as mail programs send and keep it. */
export function asEmail(letter: Letter, now = new Date()): string {
  const { id, from, fromName, to, cc, subject, text, answers, files = [] } = letter;
  const name = fromName && (isPlain(fromName) ? `"${fromName.replace(/["\\]/g, "")}"` : coded(oneLine(fromName)));
  const words = ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", in76(text), ""];
  const edge = `=_${id.replace(/[^a-z0-9]/gi, "").slice(0, 40)}`;
  const body =
    files.length === 0
      ? words
      : [
          `Content-Type: multipart/mixed; boundary="${edge}"`,
          "",
          `--${edge}`,
          ...words,
          ...files.flatMap((file) => [
            `--${edge}`,
            `Content-Type: ${/^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : "application/octet-stream"}`,
            `Content-Disposition: ${attached(file.name)}`,
            "Content-Transfer-Encoding: base64",
            "",
            in76(file.content),
            "",
          ]),
          `--${edge}--`,
          "",
        ];
  return [
    `Message-ID: ${id}`,
    `Date: ${now.toUTCString().replace("GMT", "+0000")}`,
    `From: ${name ? `${name} <${oneLine(from)}>` : oneLine(from)}`,
    `To: ${oneLine(to)}`,
    ...(cc ? [`Cc: ${oneLine(cc)}`] : []),
    `Subject: ${coded(oneLine(subject))}`,
    ...(answers ? [`In-Reply-To: ${oneLine(answers)}`, `References: ${oneLine(answers)}`] : []),
    "MIME-Version: 1.0",
    ...body,
  ].join("\r\n");
}
