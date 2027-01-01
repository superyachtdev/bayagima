import { answerPhone } from "@/app/staff/order-actions";
import { ResultForm } from "./result-form";
import { inReadersWords } from "@/components/simple/answers";
import { W } from "@/components/simple/words";
import { getDb } from "@/db";
import { menuNow } from "@/lib/dish";
import type { HotelSettings } from "@/lib/hotel-settings";
import { fillLines } from "@/lib/order-lines";
import { readMenu } from "@/lib/orders";
import type { PhoneOrder } from "@/lib/phone-orders";
import { rupees } from "@/lib/rupees";
import { billName } from "@/lib/table-plan";
import { readOpenBills } from "@/lib/tables";

/** What guests at a table sent from their phone. Nothing is made until someone takes it. */
export async function PhoneOrders({ orders, settings }: { orders: PhoneOrder[]; settings: HotelSettings }) {
  if (orders.length === 0) return null;
  const db = getDb();
  const [menu, open] = await Promise.all([readMenu(db), readOpenBills(db, settings.rupees)]);
  return (
    <section>
      <h2>{W.fromPhones}</h2>
      <div className="rooms">
        {orders.map((o) => {
          const lines = fillLines(menuNow(menu, settings, o.at), o.lines, settings.rupees || 1);
          const name = billName(o.table);
          const bills = open.filter(({ table }) => table.name.toLowerCase() === name.toLowerCase());
          return (
            <article key={o.id} className="from-phone">
              <h3>{W.spot(name)}</h3>
              <p>
                <small>{W.moment(o.at)}</small>
              </p>
              {typeof lines === "string" ? (
                <p className="bad">{inReadersWords(lines)}</p>
              ) : (
                <ul className="list easy__order">
                  {lines.map((line, n) => (
                    <li key={n}>
                      <span>
                        <b>{line.count}</b> {line.name}
                        {line.note && <b className="line-note">{line.note}</b>}
                      </span>
                      <span>{rupees((line.lkr ?? 0) * line.count)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {o.note && <p>“{o.note}”</p>}
              <ResultForm action={answerPhone}>
                <input type="hidden" name="id" value={o.id} />
                <div className="easy__turns turns">
                  {typeof lines !== "string" &&
                    bills.map(({ table, owed }) => (
                      <button key={table.id} name="do" value={table.id}>
                        {W.sameGuests}, {owed}
                      </button>
                    ))}
                  {typeof lines !== "string" && (
                    <button name="do" value="new" className={bills.length > 0 ? "plain" : undefined}>
                      {bills.length > 0 ? W.newGuests : W.takeIt}
                    </button>
                  )}
                  <button name="do" value="no" className="plain">
                    {W.sayNo}
                  </button>
                </div>
              </ResultForm>
            </article>
          );
        })}
      </div>
    </section>
  );
}
