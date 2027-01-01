import type { Metadata } from "next";
import { z } from "zod";
import { cancelItem, moveLines } from "../../order-actions";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { Tabs } from "@/components/staff/head";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { OrderBell } from "@/components/staff/order-bell";
import { PhoneOrders } from "@/components/staff/phone-orders";
import { ResultForm } from "@/components/staff/result-form";
import { StepTimes } from "@/components/staff/times";
import { getDb } from "@/db";
import { formatTime } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { readFromPhones } from "@/lib/phone-orders";
import { readOrders, waitingKeys, type OpenOrder, type OrderItem } from "@/lib/orders";

export const metadata: Metadata = { title: "Kitchen and bar" };

const PLACES = [
  { name: W.everything, kind: undefined },
  { name: W.kitchen, kind: "food" },
  { name: W.bar, kind: "drinks" },
] as const;

/** What to make and what to bring. Made to stay open on a tablet in the kitchen. */
export default async function SimpleOrdersPage({
  searchParams,
}: PageProps<"/staff/simple/orders">) {
  const who = await requireStaff("orders");
  const kind = z
    .enum(["food", "drinks"])
    .optional()
    .catch(undefined)
    .parse((await searchParams).show);
  const db = getDb();
  const [{ open, done }, settings, phones] = await Promise.all([
    readOrders(db),
    readSettings(db),
    readFromPhones(db),
  ]);
  const having = (orders: OpenOrder[], status: OrderItem["status"]) =>
    orders
      .map((o) => ({
        ...o,
        lines: o.lines.filter((l) => l.status === status && (!kind || l.kind === kind)),
      }))
      .filter((o) => o.lines.length > 0);
  const make = having(open, "new");
  const bring = having(open, "ready");
  const cancelled = having([...open, ...done], "cancelled")
    .sort((a, b) => b.order.at.getTime() - a.order.at.getTime())
    .slice(0, 5);
  const served = having([...open, ...done], "served")
    .sort((a, b) => b.order.at.getTime() - a.order.at.getTime())
    .slice(0, 5);

  return (
    <EasyPage who={who} title={W.orders}>
      <KeepFresh seconds={15} />
      <Tabs
        label={W.orders}
        tabs={PLACES.map((place) => ({
          href: `/staff/simple/orders${place.kind ? `?show=${place.kind}` : ""}`,
          name: place.name,
          here: place.kind === kind,
        }))}
      />
      <OrderBell waiting={[...waitingKeys(open, kind), ...phones.map((o) => `${o.id}:phone`)]} />
      <PhoneOrders orders={phones} settings={settings} />
      <h2>{W.toMake}</h2>
      {make.length === 0 && <p>{W.nothingToMake}</p>}
      <div className="rooms">
        {make.map((o) => (
          <Order key={o.order.id} open={o}>
            <Move open={o} status="ready" label={W.isMade} />
            <details>
              <summary>{W.cancelSomething}</summary>
              {o.lines.map((line) => (
                <ResultForm key={line.line} action={cancelItem}>
                  <input type="hidden" name="order" value={o.order.id} />
                  <input type="hidden" name="line" value={line.line} />
                  <button className="plain">{W.cancelLine(`${line.count} ${line.name}`)}</button>
                </ResultForm>
              ))}
            </details>
          </Order>
        ))}
      </div>
      {bring.length > 0 && (
        <>
          <h2>{W.toBring}</h2>
          <div className="rooms">
            {bring.map((o) => (
              <Order key={o.order.id} open={o} isReady>
                <Move open={o} status="served" label={W.isBrought} />
                <Move open={o} status="new" label={W.notMade} plain />
              </Order>
            ))}
          </div>
        </>
      )}
      {served.length > 0 && (
        <details className="easy__more">
          <summary>{W.justDone}</summary>
          <div className="rooms">
            {served.map((o) => (
              <Order key={o.order.id} open={o}>
                <Move open={o} status="ready" label={W.notBrought} plain />
              </Order>
            ))}
          </div>
        </details>
      )}
      {cancelled.length > 0 && (
        <details className="easy__more">
          <summary>{W.justCancelled}</summary>
          <div className="rooms">
            {cancelled.map((o) => (
              <Order key={o.order.id} open={o} />
            ))}
          </div>
        </details>
      )}
    </EasyPage>
  );
}

type OrderProps = { open: OpenOrder; isReady?: boolean; children?: React.ReactNode };

function Order({ open, isReady, children }: OrderProps) {
  const { order: o, name, allergies, lines } = open;
  return (
    <article className={isReady ? "is-ready-order" : undefined}>
      <div className="article__top">
        <h3>{o.place || o.room}</h3>
        {isReady && <span className="tag tag--ready">{W.steps.ready}</span>}
      </div>
      <p>
        {o.room}, {name}
        <br />
        <small>{W.orderedAt(formatTime(o.at), o.who)}</small>
      </p>
      {allergies && <p className="bad">{W.allergies(allergies)}</p>}
      <ul className="list easy__order">
        {lines.map((line) => (
          <li key={line.line}>
            <span>
              <b>{line.count}</b> {line.name}
              {line.note && <b className="line-note">{line.note}</b>}
              <StepTimes steps={line.steps} />
            </span>
          </li>
        ))}
      </ul>
      {o.note && <p>“{o.note}”</p>}
      {children}
    </article>
  );
}

type MoveProps = {
  open: OpenOrder;
  status: "new" | "ready" | "served";
  label: string;
  plain?: boolean;
};

const Move = ({ open: { order, lines }, status, label, plain }: MoveProps) => (
  <ResultForm action={moveLines}>
    <input type="hidden" name="order" value={order.id} />
    <input type="hidden" name="lines" value={lines.map((l) => l.line).join()} />
    <input type="hidden" name="status" value={status} />
    <button className={plain ? "plain" : undefined}>{label}</button>
  </ResultForm>
);
