import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { cancelItem, moveLines } from "../order-actions";
import { requireStaff } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { OrderBell } from "@/components/staff/order-bell";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { PhoneOrders } from "@/components/staff/phone-orders";
import { ResultForm } from "@/components/staff/result-form";
import { Moments, StepTimes } from "@/components/staff/times";
import { getDb } from "@/db";
import { formatTime } from "@/lib/dates";
import { readSettings } from "@/lib/hotel-settings";
import { readFromPhones } from "@/lib/phone-orders";
import { readOrders, waitingKeys, type OpenOrder, type OrderItem, type OrderLine } from "@/lib/orders";

export const metadata: Metadata = { title: "Orders" };

const PLACES = [
  { name: "All", kind: undefined },
  { name: "Kitchen", kind: "food" },
  { name: "Bar", kind: "drinks" },
] as const;
const STATUS = { new: "", ready: "Ready", served: "Served", cancelled: "Cancelled" };
const LOOK = { new: undefined, ready: "is-ready-line", served: undefined, cancelled: "is-gone" };

/** What the kitchen and the bar have to make, and what has to be brought to guests. */
export default async function OrdersPage({ searchParams }: PageProps<"/staff/orders">) {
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
  const waits = (line: OrderItem) =>
    (!kind || line.kind === kind) && (line.status === "new" || line.status === "ready");
  const mine = open.filter((o) => o.lines.some(waits));

  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <KeepFresh seconds={15} />
      <main>
        <Head title="Orders" about={mine.length > 0 ? `${mine.length} open` : undefined}>
          <Link href="/staff/simple/tabs" className="as-button plain">
            Running tabs
          </Link>
          <Link href="/staff/simple/tables" className="as-button plain">
            Outside guests
          </Link>
          <Link href="/staff/orders/menu" className="as-button plain">
            Menu
          </Link>
          <Link href="/staff/orders/new" className="as-button">
            New order
          </Link>
        </Head>
        <Tabs
          label="Orders to show"
          tabs={PLACES.map((place) => ({
            href: place.kind ? `/staff/orders?show=${place.kind}` : "/staff/orders",
            name: place.name,
            here: place.kind === kind,
          }))}
        />
        <OrderBell waiting={[...waitingKeys(open, kind), ...phones.map((o) => `${o.id}:phone`)]} />
        <PhoneOrders orders={phones} settings={settings} />
        {mine.length === 0 && (
          <p className="card none">Nothing to do. New orders show up here by themselves.</p>
        )}
        <div className="rooms">
          {mine.map((o) => (
            <Order
              key={o.order.id}
              open={o}
              lines={o.lines.filter((l) => !kind || l.kind === kind)}
            />
          ))}
        </div>

        {done.length > 0 && (
          <details className="card">
            <summary>Done in the last 24 hours</summary>
            <ul className="list">
              {done.map(({ order: o, name, lines }) => (
                <li key={o.id}>
                  <span>
                    {o.room}, {name}
                    <Moments all={[{ what: "Ordered", at: o.at, who: o.who }]} />
                    {lines.map((l) => (
                      <span key={l.line} className="done-line">
                        {l.count} {l.name}
                        <StepTimes steps={l.steps} />
                      </span>
                    ))}
                  </span>
                  {lines.some((l) => l.status === "served") && (
                    <Move
                      order={o.id}
                      lines={lines.filter((l) => l.status === "served")}
                      status="ready"
                      label="Not served yet"
                      plain
                    />
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </>
  );
}

function Order({
  open: { order: o, name, allergies },
  lines,
}: {
  open: OpenOrder;
  lines: OrderLine[];
}) {
  const fresh = lines.filter((l) => l.status === "new");
  const ready = lines.filter((l) => l.status === "ready");
  // Green all over once nothing on it has to be made any more. Before that, only what is ready is.
  const isReady = ready.length > 0 && fresh.length === 0;
  return (
    <article className={isReady ? "is-ready-order" : undefined}>
      <div className="article__top">
        <h3>{o.place || o.room}</h3>
        {isReady && <span className="tag tag--ready">{STATUS.ready}</span>}
      </div>
      <p>
        {o.room}, {name}. Ordered {formatTime(o.at)} by {o.who}
      </p>
      {allergies && (
        <p>
          <b className="warn">Allergies: {allergies}</b>
        </p>
      )}
      <ul className="list">
        {lines.map((line) => (
          <li key={line.line} className={LOOK[line.status]}>
            <span>
              <b>{line.count}</b> {line.name}
              {line.note && <b className="line-note">{line.note}</b>}
              <StepTimes steps={line.steps} />
            </span>
            {line.status === "ready"
              ? !isReady && <span className="tag tag--ready">{STATUS.ready}</span>
              : STATUS[line.status] && <span>{STATUS[line.status]}</span>}
          </li>
        ))}
      </ul>
      {o.note && <p>“{o.note}”</p>}
      <div className="turns">
        {fresh.length > 0 && <Move order={o.id} lines={fresh} status="ready" label="Ready" />}
        {ready.length > 0 && <Move order={o.id} lines={ready} status="served" label="Served" />}
      </div>
      <details>
        <summary>Cancel something</summary>
        {[...fresh, ...ready].map((line) => (
          <ResultForm key={line.line} action={cancelItem}>
            <input type="hidden" name="order" value={o.id} />
            <input type="hidden" name="line" value={line.line} />
            <button className="plain">
              Cancel {line.count} {line.name}
            </button>
          </ResultForm>
        ))}
      </details>
    </article>
  );
}

type MoveProps = {
  order: string;
  lines: OrderItem[];
  status: "ready" | "served";
  label: string;
  plain?: boolean;
};

function Move({ order, lines, status, label, plain }: MoveProps) {
  return (
    <ResultForm action={moveLines}>
      <input type="hidden" name="order" value={order} />
      <input type="hidden" name="lines" value={lines.map((l) => l.line).join()} />
      <input type="hidden" name="status" value={status} />
      <button className={plain ? "plain" : undefined}>{label}</button>
    </ResultForm>
  );
}
