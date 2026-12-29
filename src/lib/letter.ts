import "server-only";
import { site } from "@/content/site";
import { inTestMode } from "./stripe";

export type Letter = {
  title: string;
  intro: string;
  /** More text. An empty line starts a new paragraph. */
  more?: string;
  facts: [string, string][];
  link?: [string, string];
  /** A second link, less prominent. */
  alsoLink?: [string, string];
  end: string;
  /** The address that stops emails like this one. */
  stop?: string;
};

/** Names are typed by guests, and a subject has to stay on one line. */
export const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
export const testMark = () => (inTestMode() ? "TEST: " : "");

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\r?\n/g, "<br>");

/** The same letter as a web page and as plain text. Mail programs only understand simple styles. */
export function write({ title, intro, more, facts, link, alsoLink, end, stop }: Letter) {
  const cell = "padding:10px 0;border-top:1px solid #dfe3dd;vertical-align:top;";
  const paragraphs = (more ?? "")
    .replaceAll("\r\n", "\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:#f4f5f2;">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;border-collapse:collapse;background:#ffffff;"><tr><td style="padding:36px 32px;font:16px/1.6 Helvetica,Arial,sans-serif;color:#141a17;">
<p style="margin:0 0 28px;font:22px Georgia,serif;letter-spacing:3px;color:#2b5145;">${site.name}</p>
<h1 style="margin:0 0 12px;font:normal 30px/1.2 Georgia,serif;">${escape(title)}</h1>
${[intro, ...paragraphs]
  .filter(Boolean)
  .map((paragraph) => `<p style="margin:0 0 24px;">${escape(paragraph)}</p>`)
  .join("\n")}
<table role="presentation" width="100%" style="border-collapse:collapse;font-size:15px;line-height:1.5;">
${facts.map(([name, value]) => `<tr><td style="${cell}width:36%;color:#56605b;">${escape(name)}</td><td style="${cell}">${escape(value)}</td></tr>`).join("\n")}
</table>
${link ? `<p style="margin:28px 0;"><a href="${escape(link[1])}" style="display:inline-block;padding:13px 26px;border-radius:30px;background:#2b5145;color:#ffffff;text-decoration:none;">${escape(link[0])}</a></p>\n` : ""}${alsoLink ? `<p style="margin:0 0 24px;"><a href="${escape(alsoLink[1])}" style="color:#2b5145;">${escape(alsoLink[0])}</a></p>\n` : ""}<p style="margin:0;color:#56605b;">${escape(end)}</p>
${stop ? `<p style="margin:16px 0 0;font-size:13px;color:#56605b;"><a href="${escape(stop)}" style="color:#56605b;">Stop these emails</a></p>\n` : ""}</td></tr></table>
</body>
</html>`;
  const text = [
    title,
    intro,
    ...paragraphs,
    facts.map(([name, value]) => `${name}: ${value}`).join("\n"),
    link && `${link[0]}: ${link[1]}`,
    alsoLink && `${alsoLink[0]}: ${alsoLink[1]}`,
    end,
    stop ? `Stop these emails: ${stop}` : site.name,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { html, text };
}
