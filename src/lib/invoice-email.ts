import "server-only";
import { site } from "@/content/site";
import type { InvoiceContent } from "./bills";
import type { Email } from "./email";
import { oneLine, testMark, write } from "./letter";
import { money } from "./rates";

/** An invoice or credit note as an email. The paper in the backend stays the original. */
export function invoiceEmail(serial: string, c: InvoiceContent, to: string): Email {
  const sign = c.credits ? -1 : 1;
  const say = (cents: number) => money(sign * cents, c.currency);
  const kind = `${c.confirmed ? "tax " : "sample "}${c.credits ? "credit note" : "invoice"}`;
  const company = [c.company.company, c.company.address, c.company.phone].filter(Boolean).join("\n");
  const facts: [string, string][] = [
    ["Number", serial],
    ["Booking", c.reference],
    ["From", company],
    ...(c.company.taxNumber ? ([["Our TIN", c.company.taxNumber]] as [string, string][]) : []),
    ["To", [c.name, c.address].filter(Boolean).join("\n")],
    ...(c.taxNumber ? ([["Your TIN", c.taxNumber]] as [string, string][]) : []),
    ...(c.credits ? ([["Cancels", c.credits]] as [string, string][]) : []),
    ...c.lines.map((line): [string, string] => [line.what, say(line.cents)]),
    ["Total", say(c.totalCents)],
    [`VAT ${c.rates.vat}%, included`, say(c.taxes.vat)],
    ...(c.credits ? [] : ([["Paid", say(c.paidCents)]] as [string, string][])),
  ];
  return {
    to: [to],
    replyTo: site.email,
    subject: `${testMark()}Your ${kind} ${serial}`,
    ...write({
      title: `Your ${kind}`,
      intro: `Dear ${oneLine(c.name)},`,
      more: c.confirmed
        ? "Here is the bill for your stay."
        : "Here is the bill for your stay. It is not a tax invoice.",
      facts,
      end: `Questions? Reply to this email or call ${site.phone.label}.`,
    }),
  };
}
