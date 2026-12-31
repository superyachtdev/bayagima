"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { closeRoomFor, moveBooking } from "@/app/staff/hotel-actions";
import { Icon } from "./icon";
import { ResultForm } from "./result-form";
import { State, type Look } from "./state";
import { addDays, formatDay, nightsBetween, type Day } from "@/lib/dates";
import type { Permission } from "@/lib/permissions";
import { countNights } from "@/lib/rates";
import { both } from "@/lib/rupees";
import { barOnTimeline } from "@/lib/rooms";

export type BoardStay = {
  id: string;
  room: string;
  /** The part of the stay in this room. */
  start: Day;
  end: Day;
  /** The whole stay. */
  arrive: Day;
  leave: Day;
  look: Look;
  name: string;
  reference: string;
  guests: number;
  phone: string;
  note: string;
  allergies: string;
  totalCents: number;
  owedCents: number;
  currency: string;
};
type BoardRoom = { key: string; name: string; cleaning: "dirty" | "clean" | "checked" };
type Type = { id: string; name: string; free: number[]; prices: number[]; rooms: BoardRoom[] };
type Props = {
  can: Permission[];
  today: Day;
  days: Day[];
  types: Type[];
  stays: BoardStay[];
  /** Rupees for one dollar. */
  rate: number;
};

/** Nights that someone marks in an empty row, by their number in the calendar. */
type Pick = { room: string; first: number; last: number };
/** A booking on its way to another place. */
type Move = { stay: BoardStay; room: string; shift: number };
type Side =
  | { show: "stay"; id: string }
  | { show: "pick"; pick: Pick }
  | { show: "move"; move: Move }
  | { show: "close" };

const LENGTHS = [7, 14, 30];
const CLEAN = { dirty: "to clean", clean: "clean", checked: "ready" };
/** A mouse that moves less than this is a click. */
const STILL = 5;

const short = (day: Day) => formatDay(day, { weekday: "short", day: "numeric", month: "short" });
const canMove = (s: BoardStay, can: Permission[]) =>
  s.look === "closed"
    ? can.includes("close-rooms")
    : (s.look === "confirmed" || s.look === "in") && can.includes("book");

export function Board({ can, today, days, types, stays, rate }: Props) {
  const router = useRouter();
  const [side, setSide] = useState<Side | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  /** The click that ends a drag must not open the booking. */
  const dragged = useRef(false);
  const byMouse = useRef(true);

  const count = days.length;
  const from = days[0];
  const at = (start: Day, length = count) => `/staff/calendar?from=${start}&days=${length}`;
  const rooms = types.flatMap((type) => type.rooms);
  const nameOf = (key: string) => rooms.find((r) => r.key === key)?.name ?? "";
  const taken = (room: string, day: Day) =>
    stays.some((s) => s.room === room && s.start <= day && day < s.end);
  const mayBook = can.includes("book");
  const mayClose = can.includes("close-rooms");
  const isFree = (room: string, i: number) =>
    (mayBook || mayClose) && i >= 0 && i < count && days[i] >= today && !taken(room, days[i]);

  const close = () => {
    setSide(null);
    setPick(null);
    setMove(null);
  };
  const open = (next: Side) => {
    setPick(next.show === "pick" ? next.pick : null);
    setMove(next.show === "move" ? next.move : null);
    setSide(next);
  };

  const nightAt = (row: HTMLElement, x: number) => {
    const box = row.getBoundingClientRect();
    return Math.min(Math.max(Math.floor(((x - box.left) / box.width) * count), 0), count - 1);
  };
  /** A finger also scrolls, so it marks one night, and only with a tap. */
  const tap = (event: React.MouseEvent<HTMLDivElement>, room: string) => {
    if (byMouse.current || event.target !== event.currentTarget) return;
    const night = nightAt(event.currentTarget, event.clientX);
    if (!isFree(room, night)) return close();
    open({ show: "pick", pick: { room, first: night, last: night } });
  };
  /** Marks the nights the mouse is drawn over, up to the first one that is taken. */
  const startPick = (event: React.PointerEvent<HTMLDivElement>, room: string) => {
    byMouse.current = event.pointerType === "mouse";
    if (!byMouse.current || event.button !== 0 || event.target !== event.currentTarget) return;
    const row = event.currentTarget;
    const start = nightAt(row, event.clientX);
    if (!isFree(room, start)) return close();
    let now: Pick = { room, first: start, last: start };
    event.preventDefault();
    setSide(null);
    setMove(null);
    setPick(now);
    const drag = (e: PointerEvent) => {
      const end = nightAt(row, e.clientX);
      const step = end < start ? -1 : 1;
      let last = start;
      while (last !== end && isFree(room, last + step)) last += step;
      now = { room, first: Math.min(start, last), last: Math.max(start, last) };
      setPick(now);
    };
    follow(drag, () => open({ show: "pick", pick: now }));
  };

  const startMove = (event: React.PointerEvent<HTMLAnchorElement>, stay: BoardStay) => {
    dragged.current = false;
    if (event.button !== 0 || event.pointerType !== "mouse" || !canMove(stay, can)) return;
    const { clientX: x, clientY: y } = event;
    const width = event.currentTarget.parentElement!.clientWidth / count;
    let now: Move = { stay, room: stay.room, shift: 0 };
    const drag = (e: PointerEvent) => {
      if (!dragged.current && Math.hypot(e.clientX - x, e.clientY - y) < STILL) return;
      dragged.current = true;
      const over = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.room);
      // Someone who is here already keeps the day they arrived.
      const shift = stay.look === "in" ? 0 : Math.round((e.clientX - x) / width);
      now = { stay, room: over?.dataset.room ?? now.room, shift };
      setSide(null);
      setPick(null);
      setMove(now);
    };
    follow(drag, () => {
      if (!dragged.current) return;
      if (now.room === stay.room && now.shift === 0) close();
      else open({ show: "move", move: now });
    });
  };

  const place = (start: Day, end: Day) => {
    const bar = barOnTimeline({ start, end }, from, count);
    if (!bar) return null;
    const share = (part: number) => `${(part / count) * 100}%`;
    return {
      style: { left: share(bar.left), width: `calc(${share(bar.length)} - 2px)` },
      look: [bar.startsEarlier && "from-earlier", bar.endsLater && "to-later"]
        .filter(Boolean)
        .join(" "),
    };
  };
  const past = Math.min(Math.max(nightsBetween(from, today), 0), count);
  const stay = side?.show === "stay" ? stays.find((s) => s.id === side.id) : undefined;
  const last = days[count - 1];
  const month = (day: Day) => formatDay(day, { month: "long", year: "numeric" });

  return (
    <>
      <div className="head">
        <h1>{month(from) === month(last) ? month(from) : `${month(from)} to ${month(last)}`}</h1>
        <div className="head__do">
          <span className="seg">
            <Link href={at(addDays(from, -count))} aria-label="Earlier">
              <Icon name="back" />
            </Link>
            <Link href={at(addDays(today, -1))}>Today</Link>
            <Link href={at(addDays(from, count))} aria-label="Later">
              <Icon name="next" />
            </Link>
          </span>
          <label className="inline">
            Go to
            <input
              type="date"
              defaultValue={from}
              onChange={(e) => e.target.value > "2020" && router.push(at(e.target.value))}
            />
          </label>
          <span className="seg">
            {LENGTHS.map((n) => (
              <Link key={n} href={at(from, n)} aria-current={n === count ? "page" : undefined}>
                {n} days
              </Link>
            ))}
          </span>
          {mayClose && (
            <button type="button" className="plain" onClick={() => open({ show: "close" })}>
              Close a room
            </button>
          )}
        </div>
      </div>

      <div className="board" tabIndex={0} role="region" aria-label="Rooms and nights">
        <div
          className="board__in"
          style={
            { "--days": count, "--least": count > 14 ? "44px" : "68px" } as React.CSSProperties
          }
        >
          <div className="board__row board__head">
            <div className="board__name">Rooms</div>
            <div className="board__days">
              {days.map((day) => (
                <span
                  key={day}
                  className={
                    day === today
                      ? "is-today"
                      : [0, 6].includes(new Date(day).getUTCDay())
                        ? "is-weekend"
                        : undefined
                  }
                >
                  <small>{formatDay(day, { weekday: "short" })}</small>
                  <b>{Number(day.slice(8))}</b>
                </span>
              ))}
            </div>
          </div>
          {types.map((type) => (
            <section key={type.id} aria-label={type.name}>
              <div className="board__row board__type">
                <div className="board__name">
                  <span title={type.name}>{type.name}</span>
                </div>
                <div className="board__days">
                  {type.free.map((free, i) => (
                    <span
                      key={days[i]}
                      className={free === 0 ? "is-full" : undefined}
                      title={`${free} free on ${short(days[i])}`}
                    >
                      {free}
                      <small>{Math.round(type.prices[i] / 100).toLocaleString("en-GB")}</small>
                    </span>
                  ))}
                </div>
              </div>
              {type.rooms.map((room) => (
                <div key={room.key} className="board__row">
                  <div className="board__name">
                    <i className={`is-${room.cleaning}`} title={`Today: ${CLEAN[room.cleaning]}`} />
                    <span title={room.name}>{room.name}</span>
                  </div>
                  <div
                    className="board__track"
                    data-room={room.key}
                    onPointerDown={(event) => startPick(event, room.key)}
                    onClick={(event) => tap(event, room.key)}
                  >
                    {past > 0 && (
                      <div className="board__past" style={{ width: `${(past / count) * 100}%` }} />
                    )}
                    {stays
                      .filter((s) => s.room === room.key)
                      .map((s) => {
                        const bar = place(s.start, s.end);
                        return (
                          bar && (
                            <a
                              key={s.id}
                              href={`/staff/bookings/${s.id}`}
                              draggable={false}
                              className={`stay stay--${s.look} ${bar.look} ${stay?.id === s.id ? "is-open" : ""}`}
                              style={bar.style}
                              title={`${s.name}, ${short(s.arrive)} to ${short(s.leave)}`}
                              onPointerDown={(event) => startMove(event, s)}
                              onClick={(event) => {
                                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                                event.preventDefault();
                                if (!dragged.current) open({ show: "stay", id: s.id });
                              }}
                            >
                              <span>{s.name}</span>
                              {s.look !== "closed" && s.look !== "held" && s.owedCents > 0 && (
                                <b title="Something to pay">$</b>
                              )}
                            </a>
                          )
                        );
                      })}
                    {pick?.room === room.key && (
                      <div
                        className="board__pick"
                        style={place(days[pick.first], addDays(days[pick.last], 1))?.style}
                      />
                    )}
                    {move?.room === room.key && (
                      <div
                        className={`stay stay--${move.stay.look} is-moving`}
                        style={
                          place(
                            addDays(move.stay.start, move.shift),
                            addDays(move.stay.end, move.shift),
                          )?.style
                        }
                      >
                        <span>{move.stay.name}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
      <div className="legend">
        <span>
          <i className="stay stay--confirmed" /> Booked
        </span>
        <span>
          <i className="stay stay--in" /> Checked in
        </span>
        <span>
          <i className="stay stay--out" /> Checked out
        </span>
        <span>
          <i className="stay stay--held" /> Waiting for payment
        </span>
        <span>
          <i className="stay stay--closed" /> Closed
        </span>
        <span>$ Something to pay</span>
        <span>In the grey rows: rooms free, and the price of the night</span>
      </div>

      {side && (side.show !== "stay" || stay) && (
        <Panel key={JSON.stringify(side)} close={close}>
          {side.show === "stay" && stay && (
            <StayCard can={can} stay={stay} room={nameOf(stay.room)} today={today} rate={rate} />
          )}
          {side.show === "pick" && (
            <PickCard
              can={can}
              room={side.pick.room}
              name={nameOf(side.pick.room)}
              arrive={days[side.pick.first]}
              leave={addDays(days[side.pick.last], 1)}
            />
          )}
          {side.show === "move" && (
            <MoveCard move={side.move} name={nameOf} stays={stays} cancel={close} />
          )}
          {side.show === "close" && <CloseCard types={types} today={today} />}
        </Panel>
      )}
    </>
  );
}

/** Follows the mouse until its button is let go. */
function follow(drag: (event: PointerEvent) => void, drop: () => void) {
  const stop = () => {
    window.removeEventListener("pointermove", drag);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
  };
  const end = () => {
    stop();
    drop();
  };
  window.addEventListener("pointermove", drag);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

/** The card on the right. The calendar stays usable beside it. */
function Panel({ close, children }: { close: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    // On the window, because a button that is waiting loses the focus.
    const leave = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [close]);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside ref={box} className="panel" tabIndex={-1} role="dialog" aria-label="Details">
      <button
        type="button"
        className="plain panel__x"
        aria-label="Close this panel"
        onClick={close}
      >
        <Icon name="x" />
      </button>
      {children}
    </aside>
  );
}

type StayProps = { can: Permission[]; stay: BoardStay; room: string; today: Day; rate: number };

function StayCard({ can, stay: s, room, today, rate }: StayProps) {
  const href = `/staff/bookings/${s.id}`;
  const isClosed = s.look === "closed";
  const say = (cents: number) => both(cents, s.currency, rate);
  return (
    <>
      <StateOf look={s.look} />
      <h2>{isClosed ? `${room} is closed` : s.name}</h2>
      {s.allergies && <p className="bad">Allergies: {s.allergies}</p>}
      <dl className="facts">
        <Line name="Dates">
          {short(s.arrive)} to {short(s.leave)}
          <br />
          {s.arrive === s.leave ? "same day" : countNights(nightsBetween(s.arrive, s.leave))}
        </Line>
        <Line name="Room">{room}</Line>
        {isClosed && s.name !== "Closed" && <Line name="Why">{s.name}</Line>}
        {!isClosed && (
          <>
            <Line name="Guests">{s.guests}</Line>
            {s.phone && (
              <Line name="Phone">
                <a href={`tel:${s.phone.replace(/[^+\d]/g, "")}`}>{s.phone}</a>
              </Line>
            )}
            {s.note && <Line name="Note">{s.note}</Line>}
            <Line name="Total">{say(s.totalCents)}</Line>
            <Line name="To pay">
              {s.owedCents > 0
                ? say(s.owedCents)
                : s.owedCents < 0
                  ? `We owe ${say(-s.owedCents)}`
                  : "Paid"}
            </Line>
            <Line name="Reference">{s.reference}</Line>
          </>
        )}
      </dl>
      <div className="turns">
        {can.includes("check-in") &&
          s.look === "confirmed" &&
          s.arrive <= today &&
          today <= s.leave && (
            <Link href={`${href}#desk`} className="as-button">
              Check in
            </Link>
          )}
        {can.includes("check-in") && s.look === "in" && s.leave <= today && (
          <Link href={`${href}#desk`} className="as-button">
            Check out
          </Link>
        )}
        <Link href={href} className="as-button plain">
          {isClosed && can.includes("close-rooms") ? "Change or open again" : "Open the booking"}
        </Link>
      </div>
      {canMove(s, can) && <small>Drag it on the calendar to change the room or the dates.</small>}
    </>
  );
}

const StateOf = ({ look }: { look: Look }) => (
  <State
    of={{
      status: look === "in" || look === "out" ? "confirmed" : look === "no-show" ? "cancelled" : look,
      arrivedAt: look === "in" ? new Date(0) : null,
      leftAt: look === "out" ? new Date(0) : null,
      noShowAt: look === "no-show" ? new Date(0) : null,
    }}
  />
);

const Line = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

type PickProps = { can: Permission[]; room: string; name: string; arrive: Day; leave: Day };

function PickCard({ can, room, name, arrive, leave }: PickProps) {
  return (
    <>
      <h2>{name}</h2>
      <p>
        {short(arrive)} to {short(leave)}, {countNights(nightsBetween(arrive, leave))}
      </p>
      {can.includes("book") && (
        <div className="turns">
          <Link
            href={`/staff/bookings/new?room=${room}&arrive=${arrive}&leave=${leave}`}
            className="as-button"
          >
            <Icon name="plus" /> New booking
          </Link>
        </div>
      )}
      {can.includes("close-rooms") && (
        <>
          <h3>Close the room</h3>
          <p>For repairs or our own use. Nobody can book it on these nights.</p>
          <ResultForm action={closeRoomFor}>
            <input type="hidden" name="room" value={room} />
            <input type="hidden" name="first" value={arrive} />
            <input type="hidden" name="last" value={addDays(leave, -1)} />
            <label>
              Why
              <input name="why" maxLength={200} />
            </label>
            <button className="plain">Close the room</button>
          </ResultForm>
        </>
      )}
    </>
  );
}

type MoveProps = {
  move: Move;
  name: (room: string) => string;
  stays: BoardStay[];
  cancel: () => void;
};

function MoveCard({ move: { stay: s, room, shift }, name, stays, cancel }: MoveProps) {
  const arrive = addDays(s.arrive, shift);
  const leave = addDays(s.leave, shift);
  // The page reads the calendar again after a change, so the booking is then where it should be.
  const now = stays.find((other) => other.id === s.id);
  const isDone = now?.room === room && now.arrive === arrive && now.leave === leave;
  return (
    <>
      <h2>{isDone ? "Changed" : `Move ${s.look === "closed" ? "the closed nights" : s.name}?`}</h2>
      <dl className="facts">
        <Line name="Room">{room === s.room ? name(room) : `${name(s.room)} to ${name(room)}`}</Line>
        <Line name="Dates">
          {short(arrive)} to {short(leave)}
          {shift !== 0 && (
            <>
              <br />
              <small>
                Was {short(s.arrive)} to {short(s.leave)}
              </small>
            </>
          )}
        </Line>
      </dl>
      <ResultForm action={moveBooking}>
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="room" value={room} />
        <input type="hidden" name="arrive" value={arrive} />
        <input type="hidden" name="leave" value={leave} />
        {!isDone && (
          <>
            {s.look !== "closed" && (
              <label>
                Price
                <select name="price" defaultValue="keep">
                  <option value="keep">Keep the price as it is</option>
                  <option value="normal">Normal price for the new dates and room</option>
                </select>
              </label>
            )}
            <div className="turns">
              <button>Move</button>
              <button type="button" className="plain" onClick={cancel}>
                Leave it as it was
              </button>
            </div>
          </>
        )}
      </ResultForm>
      {isDone && (
        <div className="turns">
          <button type="button" onClick={cancel}>
            Done
          </button>
        </div>
      )}
    </>
  );
}

function CloseCard({ types, today }: { types: Type[]; today: Day }) {
  return (
    <>
      <h2>Close a room</h2>
      <p>For repairs or our own use. Nobody can book it on these nights.</p>
      <ResultForm action={closeRoomFor}>
        <label>
          Room
          <select name="room" required defaultValue="">
            <option value="" disabled>
              Choose
            </option>
            {types.map((type) => (
              <optgroup key={type.id} label={type.name}>
                {type.rooms.map((room) => (
                  <option key={room.key} value={room.key}>
                    {room.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          First night
          <input name="first" type="date" min={today} required />
        </label>
        <label>
          Last night
          <input name="last" type="date" min={today} required />
        </label>
        <label>
          Why
          <input name="why" maxLength={200} />
        </label>
        <button>Close the room</button>
      </ResultForm>
    </>
  );
}
