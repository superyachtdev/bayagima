import type { Metadata } from "next";
import Link from "next/link";
import { saveExtra, saveInvoiceSettings } from "../desk-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { KINDS } from "@/components/staff/bills";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import type { extras as extrasTable } from "@/db/schema";
import { readExtras } from "@/lib/bills";
import { addDays, formatDay, todayInSriLanka } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { OWNER_ID } from "@/lib/staff";
import { isFirst, localMoney } from "@/lib/place";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const who = await requireStaff("settings");
  const db = getDb();
  const [s, extras] = await Promise.all([readSettings(db), readExtras(db)]);

  const isOld = s.rateDay !== "" && s.rateDay < addDays(todayInSriLanka(), -2);

  return (
    <>
      <Bar who={who} here="/staff/settings" />
      <main>
        <Head title="Settings" about="Extras, taxes, invoices and guest details of the hotel.">
          {isFirst() && (
            <Link href="/staff/settings/website" className="as-button plain">
              Languages and ads
            </Link>
          )}
          {who.id === OWNER_ID && (
            <Link href="/staff/groups" className="as-button plain">
              Staff groups and permissions
            </Link>
          )}
        </Head>

        <section className="card" id="rate">
          <h2>Exchange rate</h2>
          <p>
            {s.rupees > 0 ? (
              <>
                One US dollar is <b>{s.rupees.toFixed(2)} {localMoney()}</b>
                {s.rateDay && `, from ${formatDay(s.rateDay, { day: "numeric", month: "long" })}`}.
              </>
            ) : (
              "We have no rate yet. It comes by itself in a few minutes."
            )}
          </p>
          {isOld && (
            <p className="bad">We couldn’t get a new rate since then, so we still use this one.</p>
          )}
          <p>
            A new rate comes every morning at four from{" "}
            <a href="https://frankfurter.dev">Frankfurter</a>, or if that is down,{" "}
            <a href="https://www.exchangerate-api.com">Rates By Exchange Rate API</a>. Paid bills
            keep the rate they were paid at.
          </p>
        </section>

        <section className="card">
          <h2>Extras</h2>
          <p>What staff can add to a bill with one click. Prices include all taxes.</p>
          {extras.map((extra) => (
            <ExtraForm key={`${extra.id}-${extra.cents}`} extra={extra} />
          ))}
          <h3>New extra</h3>
          <ExtraForm key={extras.length} />
        </section>

        <section className="card">
          <h2>Taxes and invoices</h2>
          {!s.confirmed && (
            <p className="bad">
              These are placeholders. Ask the accountant to confirm every line. Until then, invoices
              are marked as samples.
            </p>
          )}
          <ResultForm action={saveInvoiceSettings}>
            <div className="row">
              <label>
                Company name
                <input name="company" required maxLength={120} defaultValue={s.company} />
              </label>
              <label>
                Address
                <input name="address" maxLength={300} defaultValue={s.address} />
              </label>
              <label>
                Phone
                <input name="phone" maxLength={40} defaultValue={s.phone} />
              </label>
              <label>
                Our tax number (TIN)
                <input name="taxNumber" maxLength={20} defaultValue={s.taxNumber} />
              </label>
              <label>
                Code in the invoice numbers
                <input name="invoiceCode" required maxLength={15} defaultValue={s.invoiceCode} />
              </label>
            </div>
            <p>
              The service charge is added to room prices when a guest books. VAT and other taxes are
              inside our prices, and extras include all three. Changing these never changes the
              price of a booking that is already made.
            </p>
            <div className="row">
              <Percent name="service" label="Service charge, %" value={s.service} />
              <Percent name="otherTax" label="Other taxes, %" value={s.otherTax} />
              <Percent name="vat" label="VAT, %" value={s.vat} />
            </div>
            <label className="tick">
              <input type="checkbox" name="confirmed" defaultChecked={s.confirmed} />
              Our accountant has confirmed all of this, so make real tax invoices
            </label>
            <h3>Passport details</h3>
            <label>
              Delete them this many days after check-out. 0 keeps them. Ask a lawyer what the rules
              are
              <input
                name="keepPassportDays"
                type="number"
                min={0}
                max={3650}
                required
                defaultValue={s.keepPassportDays}
              />
            </label>
            <h3>When the internet is down</h3>
            <label>
              Who the front desk calls. This is printed on the desk list
              <input
                name="outagePerson"
                maxLength={120}
                placeholder="Name and phone number"
                defaultValue={s.outagePerson}
              />
            </label>
            <button>Save</button>
          </ResultForm>
        </section>
      </main>
    </>
  );
}

function Percent({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <label>
      {label}
      <input
        name={name}
        type="number"
        min={0}
        max={100}
        step="0.01"
        required
        defaultValue={value}
      />
    </label>
  );
}

function ExtraForm({ extra }: { extra?: typeof extrasTable.$inferSelect }) {
  return (
    <ResultForm action={saveExtra} className="row">
      {extra && <input type="hidden" name="id" value={extra.id} />}
      <label>
        Name
        <input name="name" required maxLength={120} defaultValue={extra?.name} />
      </label>
      <label>
        Kind
        <select name="kind" defaultValue={extra?.kind ?? "food"}>
          {Object.entries(KINDS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Price
        <input
          name="cents"
          inputMode="decimal"
          required
          defaultValue={extra ? extra.cents / 100 : undefined}
        />
      </label>
      <div className="turns">
        <button className={extra && "plain"}>{extra ? "Save" : "Add"}</button>
        {extra && (
          <button className="plain" name="do" value="remove">
            Remove
          </button>
        )}
      </div>
    </ResultForm>
  );
}
