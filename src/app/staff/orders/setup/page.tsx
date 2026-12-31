import type { Metadata } from "next";
import Link from "next/link";
import { saveGuestMenu, saveHappyHour, setPrinters } from "../../order-actions";
import { requireStaff } from "../../session";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { PlanEditor } from "@/components/staff/plan-editor";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { readSettings } from "@/lib/hotel-settings";
import { readMenu } from "@/lib/orders";
import { siteUrl } from "@/lib/site-url";
import { isFirst } from "@/lib/place";

export const metadata: Metadata = { title: "Restaurant setup" };

const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
] as const;

/** What is set once: tables, happy hour, the menu on phones and the printers. Hotel only. */
export default async function SetupPage() {
  const who = await requireStaff("menu");
  const db = getDb();
  const [s, menu, url] = await Promise.all([readSettings(db), readMenu(db), siteUrl()]);
  const categories = [...new Set(menu.map((item) => item.category).filter(Boolean))];
  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main>
        <Head title="Restaurant setup" about="For the hotel. Leave out what you don’t need.">
          <Link href="/staff/orders/menu" className="as-button plain">
            Back to the menu
          </Link>
        </Head>
        <section className="card">
          <h2>Tables</h2>
          <p>
            Tap a square to add a table. To move one, tap it and then an empty square. Staff can then
            tap a table to take an order or see its bill.
          </p>
          <PlanEditor start={s.tables} />
        </section>
        <section className="card">
          <h2>Happy hour</h2>
          <ResultForm action={saveHappyHour}>
            <div className="row">
              <label>
                Percent off, 0 for none
                <input name="percent" type="number" min={0} max={90} defaultValue={s.happyPercent} />
              </label>
              <label>
                From
                <input name="from" type="time" required defaultValue={s.happyFrom} />
              </label>
              <label>
                Until
                <input name="until" type="time" required defaultValue={s.happyUntil} />
              </label>
            </div>
            <fieldset className="ticks">
              <legend>On these days. None ticked is every day.</legend>
              {DAYS.map(([day, name]) => (
                <label key={day} className="tick">
                  <input type="checkbox" name="day" value={day} defaultChecked={s.happyDays.includes(day)} />{" "}
                  {name}
                </label>
              ))}
            </fieldset>
            {categories.length > 0 && (
              <fieldset className="ticks">
                <legend>For these. None ticked is every drink.</legend>
                {categories.map((name) => (
                  <label key={name} className="tick">
                    <input type="checkbox" name="for" value={name} defaultChecked={s.happyFor.includes(name)} />{" "}
                    {name}
                  </label>
                ))}
              </fieldset>
            )}
            <button>Save</button>
          </ResultForm>
        </section>
        {isFirst() && (
          <section className="card">
            <h2>Menu on guests’ phones</h2>
            <p>
              Guests scan a code on their table. An order from a phone waits until one of you takes it,
              so nothing is made by mistake.
            </p>
            <ResultForm action={saveGuestMenu} className="row">
              <label>
                Guests can
                <select name="guestMenu" defaultValue={s.guestMenu} key={s.guestMenu}>
                  <option value="off">Not open it</option>
                  <option value="read">Read the menu</option>
                  <option value="order">Read it and order from their table</option>
                </select>
              </label>
              <button>Save</button>
            </ResultForm>
            {s.guestMenu !== "off" && (
              <div className="turns">
                <Link href="/staff/orders/setup/codes" className="as-button plain">
                  Print the codes
                </Link>
                <a href="/menu" target="_blank" className="as-button plain">
                  See the menu
                </a>
              </div>
            )}
          </section>
        )}
        <section className="card">
          <h2>Ticket printers</h2>
          <p>
            For printers that fetch tickets over the internet with Star’s CloudPRNT. New orders then
            print by themselves in the kitchen and at the bar.
          </p>
          {s.printKey && (
            <dl className="facts">
              <dt>Kitchen</dt>
              <dd>
                <code>{`${url}/print/${s.printKey}/kitchen`}</code>
              </dd>
              <dt>Bar</dt>
              <dd>
                <code>{`${url}/print/${s.printKey}/bar`}</code>
              </dd>
            </dl>
          )}
          <ResultForm action={setPrinters}>
            {s.printKey ? (
              <button className="plain" name="do" value="off">
                Turn the printers off
              </button>
            ) : (
              <button className="plain" name="do" value="on">
                Get the addresses for the printers
              </button>
            )}
          </ResultForm>
        </section>
      </main>
    </>
  );
}
