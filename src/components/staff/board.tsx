"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { closeRoomFor, moveBooking } from "@/app/staff/hotel-actions";
import { Icon } from "./icon";
import { ResultForm } from "./result-form";
import { LookTag, type Look } from "./state";
import { BoardFind, type Found } from "./board-find";
import { HoldCard, NewHold } from "./hold";
import { boardAddress, fits, NO_FILTER, type BoardFilter } from "@/lib/board-filter";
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
  /** When a hold ends, as a day and a time there. */
  until: { day: Day; time: string };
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
  filter: BoardFilter;
  /** The booking that someone looked for. Its card is open from the start. */
  opened: string;
};

/** Nights that someone marks in an empty row, by their number in the calendar. */
type Pick = { room: string; first: number; last: number };
/** A booking on its way to another place. */
type Move = {
  stay: BoardStay;
  room: string;
  /** How many nights later the stay starts and ends. */
  head: number;
  tail: number;
};
type Side =
  /** `stuck` after someone tried to drag it to where it can't go. */
  | { show: "stay"; id: string; stuck?: boolean }
  | { show: "pick"; pick: Pick }
  | { show: "move"; move: Move }
  | { show: "close" };

const LENGTHS = [7, 14, 30];
const CLEAN = { dirty: "to clean", clean: "clean", checked: "ready" };
/** A mouse that moves less than this is a click. */
const STILL = 5;
/** How long a finger rests on a booking to lift it, and how much it may shake meanwhile. */
const HOLD = 350;
const SHAKY = 8;
/** This near to an edge, the calendar scrolls by so much at a time. */
const EDGE = 36;
const SCROLL = 7;
/** What stays in sight below the booking that a card is about. */
const ROOM_BELOW = 24;

const short = (day: Day) => formatDay(day, { weekday: "short", day: "numeric", month: "short" });
const canMove = (s: BoardStay, can: Permission[]) =>
  s.look === "closed"
    ? can.includes("close-rooms")
    : (s.look === "confirmed" || s.look === "in" || s.look === "on-hold") && can.includes("book");

/** Why a drag changed nothing. Without this, the calendar looks broken. */
const whyStuck = (s: BoardStay, can: Permission[]) =>
  s.look === "held"
    ? "It waits for the guest’s payment, so it can’t move yet. Once they have paid, you can drag it. To free the room now, open the booking."
    : s.look === "out"
      ? "This guest has checked out, so the booking stays where it is."
      : !canMove(s, can)
        ? "Your login can’t move this. Please ask a manager."
        : "This guest has checked in, so the day they arrived stays. Drag up or down for another room, or pull the right end to change the day they leave.";

/**
 * Which ends can be pulled. A stay in several rooms has to be changed on its own page, because here
 * it would all move into one room. For someone who is here, only the nights to come change.
 */
const endsOf = (s: BoardStay, can: Permission[], today: Day) => {
  if (!canMove(s, can) || (s.end !== s.leave && !isSameDay(s))) return { head: false, tail: false };
  const isWhole = s.start === s.arrive;
  return { head: isWhole && s.look !== "in", tail: isWhole || (s.look === "in" && s.start <= today) };
};

/** Such a stay still has the room for one night, so `end` is the morning after `leave`. */
const isSameDay = (s: BoardStay) => s.arrive === s.leave;

/**
 * The dates after a move. A same-day stay that gets longer ends where its bar does, so it becomes a
 * normal one.
 */
const datesAfter = ({ stay: s, head, tail }: Omit<Move, "room">) => ({
  arrive: addDays(s.arrive, head),
  leave: addDays(head !== tail && isSameDay(s) ? s.end : s.leave, tail),
});

/** How far that end can go: at least one night stays, none is in the past, and none is taken. */
function stretch(s: BoardStay, end: "head" | "tail", nights: number, stays: BoardStay[], today: Day) {
  const step = nights < 0 ? -1 : 1;
  const isTaken = (night: Day) =>
    stays.some((o) => o.id !== s.id && o.room === s.room && o.start <= night && night < o.end);
  let shift = 0;
  while (shift !== nights) {
    const next = shift + step;
    const { arrive, leave } = datesAfter({
      stay: s,
      head: end === "head" ? next : 0,
      tail: end === "tail" ? next : 0,
    });
    if (arrive >= leave) break;
    if (end === "head" && step < 0 && (arrive < today || isTaken(arrive))) break;
    if (end === "tail" && step > 0 && isTaken(addDays(leave, -1))) break;
    if (end === "tail" && step < 0 && s.look === "in" && leave < today) break;
    shift = next;
  }
  return shift;
}

/** Someone else has the room on one of those nights. */
const isInTheWay = ({ stay: s, room, head, tail }: Move, stays: BoardStay[]) =>
  stays.some(
    (o) => o.id !== s.id && o.room === room && o.start < addDays(s.end, tail) && addDays(s.start, head) < o.end,
  );

export function Board({ can, today, days, types, stays, rate, filter: asked, opened }: Props) {
  const router = useRouter();
  const [side, setSide] = useState<Side | null>(opened ? { show: "stay", id: opened } : null);
  const [filter, setFilter] = useState(asked);
  const [pick, setPick] = useState<Pick | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  /** The click that ends a drag must not open the booking. */
  const dragged = useRef(false);
  const byMouse = useRef(true);
  const board = useRef<HTMLDivElement>(null);
  /** While a finger holds something, it must not scroll. */
  const holding = useRef(false);
  useEffect(() => {
    const box = board.current!;
    const stay = (event: TouchEvent) => {
      if (holding.current && event.cancelable) event.preventDefault();
    };
    // React would add it as one that may not stop the scrolling.
    box.addEventListener("touchmove", stay, { passive: false });
    return () => box.removeEventListener("touchmove", stay);
  }, []);

  const count = days.length;
  const from = days[0];
  const at = (start: Day, length = count) => boardAddress(start, length, filter);
  const changeFilter = (next: BoardFilter) => {
    setFilter(next);
    window.history.replaceState(null, "", boardAddress(from, count, next));
  };
  const shown = types
    .filter((type) => !filter.type || type.id === filter.type)
    .map((type) => ({
      ...type,
      rooms: type.rooms.filter((r) => !filter.clean || r.cleaning === filter.clean),
    }))
    .filter((type) => type.rooms.length > 0);
  const inSight = new Set(shown.flatMap((type) => type.rooms.map((r) => r.key)));
  const fitting = new Set(stays.filter((s) => inSight.has(s.room) && fits(s, filter)).map((s) => s.id));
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

  /** Opens what the search found, on other dates if it has to. */
  const choose = (found: Found) => {
    const here = stays.find((s) => s.id === found.id);
    if (!here) return router.push(boardAddress(addDays(found.arrive, -1), count, undefined, found.id));
    if (!fitting.has(here.id)) changeFilter(NO_FILTER);
    open({ show: "stay", id: here.id });
  };
  const openId = side?.show === "stay" ? side.id : "";
  useEffect(() => {
    if (!openId) return;
    board.current!
      .querySelector(`[data-stay="${openId}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [openId]);

  const nightAt = (row: HTMLElement, x: number) => {
    const box = row.getBoundingClientRect();
    return Math.min(Math.max(Math.floor(((x - box.left) / box.width) * count), 0), count - 1);
  };
  /**
   * A mouse takes hold at once. A finger also scrolls, so it has to rest for a moment first, and
   * from then on the calendar stays still under it.
   */
  const take = (event: React.PointerEvent, start: () => void) => {
    if (event.pointerType === "mouse") return start();
    const { clientX: x, clientY: y } = event;
    const stop = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", moved);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    const moved = (e: PointerEvent) => Math.hypot(e.clientX - x, e.clientY - y) > SHAKY && stop();
    const timer = setTimeout(() => {
      stop();
      dragged.current = true;
      navigator.vibrate?.(15);
      start();
    }, HOLD);
    window.addEventListener("pointermove", moved);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  /** Follows the mouse or finger until it lets go, and scrolls when it comes near an edge. */
  const follow = (drag: (event: PointerEvent) => void, drop: () => void, cancel: () => void) => {
    const box = board.current!;
    holding.current = true;
    let first: PointerEvent | undefined;
    let last: PointerEvent | undefined;
    let frame = 0;
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      if (!first || !last) return;
      const edge = box.getBoundingClientRect();
      const names = box.querySelector(".board__name")!.clientWidth;
      // Someone who starts near an edge and pulls away from it wants no scrolling.
      const toward = (at: number, start: number, low: number, high: number) =>
        at < low + EDGE && at < start - STILL
          ? -SCROLL
          : at > high - EDGE && at > start + STILL
            ? SCROLL
            : 0;
      const { scrollLeft, scrollTop } = box;
      box.scrollBy(
        toward(last.clientX, first.clientX, edge.left + names, edge.right),
        toward(last.clientY, first.clientY, edge.top + EDGE, Math.min(edge.bottom, window.innerHeight)),
      );
      if (box.scrollLeft !== scrollLeft || box.scrollTop !== scrollTop) drag(last);
    };
    const go = (event: PointerEvent) => {
      first ??= event;
      last = event;
      drag(event);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      holding.current = false;
      window.removeEventListener("pointermove", go);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", lost);
    };
    const end = () => {
      stop();
      drop();
    };
    // The phone took the finger away from us, so nobody chose this place.
    const lost = () => {
      stop();
      cancel();
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("pointermove", go);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", lost);
  };

  /** A tap marks one night. */
  const tap = (event: React.MouseEvent<HTMLDivElement>, room: string) => {
    if (byMouse.current || dragged.current || event.target !== event.currentTarget) return;
    const night = nightAt(event.currentTarget, event.clientX);
    if (!isFree(room, night)) return close();
    open({ show: "pick", pick: { room, first: night, last: night } });
  };
  /** Marks the nights that someone draws over, up to the first one that is taken. */
  const startPick = (event: React.PointerEvent<HTMLDivElement>, room: string) => {
    byMouse.current = event.pointerType === "mouse";
    dragged.current = false;
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const row = event.currentTarget;
    const start = nightAt(row, event.clientX);
    if (!isFree(room, start)) return byMouse.current ? close() : undefined;
    if (byMouse.current) event.preventDefault();
    take(event, () => {
      let now: Pick = { room, first: start, last: start };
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
      follow(drag, () => open({ show: "pick", pick: now }), close);
    });
  };

  /** `end` is the end of the stay that someone pulls. Without it the whole stay moves. */
  const startMove = (event: React.PointerEvent<HTMLElement>, stay: BoardStay, end?: "head" | "tail") => {
    dragged.current = false;
    byMouse.current = event.pointerType === "mouse";
    if (event.button !== 0) return;
    const isFixed = !canMove(stay, can);
    /** They pulled it far enough to expect something. */
    let tried = false;
    const { clientX: x, clientY: y } = event;
    const width = event.currentTarget.closest<HTMLElement>(".board__track")!.clientWidth / count;
    const scrolled = board.current!.scrollLeft;
    let now: Move = { stay, room: stay.room, head: 0, tail: 0 };
    const show = () => {
      setSide(null);
      setPick(null);
      setMove(now);
    };
    const drag = (e: PointerEvent) => {
      if (!dragged.current && Math.hypot(e.clientX - x, e.clientY - y) < STILL) return;
      dragged.current = true;
      const nights = Math.round((e.clientX - x + board.current!.scrollLeft - scrolled) / width);
      if (isFixed) {
        tried = true;
        return;
      }
      if (end) {
        now = { ...now, [end]: stretch(stay, end, nights, stays, today) };
      } else {
        const over = document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.room);
        // Someone who is here already keeps the day they arrived.
        const shift = stay.look === "in" ? 0 : nights;
        tried = nights !== shift;
        now = { stay, room: over?.dataset.room ?? now.room, head: shift, tail: shift };
      }
      show();
    };
    const go = () => {
      if (dragged.current && !isFixed) show();
      follow(
        drag,
        () => {
          if (!dragged.current) return;
          if (now.room !== stay.room || now.head !== 0 || now.tail !== 0) open({ show: "move", move: now });
          else if (tried) open({ show: "stay", id: stay.id, stuck: true });
          else if (byMouse.current) close();
          else open({ show: "stay", id: stay.id });
        },
        close,
      );
    };
    // The ends only take a finger once the stay is chosen, so they need no rest.
    if (end) {
      event.stopPropagation();
      go();
    } else take(event, go);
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

      <BoardFind
        types={types}
        filter={filter}
        change={changeFilter}
        choose={choose}
        count={fitting.size}
      />
      {(mayBook || mayClose) && (
        <p className="board-hint">
          <span className="by-mouse">
            Drag a booking to another room or date, or pull one of its ends to change how long it is.
          </span>
          <span className="by-finger">
            Hold a booking, then drag it to another room or date. To change how long it is, tap it and
            pull one of its ends.
          </span>
        </p>
      )}
      <div ref={board} className="board" tabIndex={0} role="region" aria-label="Rooms and nights">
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
          {shown.length === 0 && <p className="none">No room fits this filter.</p>}
          {shown.map((type) => (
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
                        const ends = endsOf(s, can, today);
                        const isMoving = move?.stay.id === s.id;
                        return (
                          bar && (
                            // Not a link: phones and Safari drag links around themselves, and then
                            // take the finger or the mouse away from us.
                            <div
                              key={s.id}
                              role="button"
                              tabIndex={0}
                              data-stay={s.id}
                              className={`${fitting.has(s.id) ? "" : "is-other"} stay stay--${s.look} ${canMove(s, can) ? "can-move" : ""} ${bar.look} ${stay?.id === s.id || isMoving ? "is-open" : ""} ${isMoving ? "is-from" : ""}`}
                              style={bar.style}
                              title={`${s.name}, ${short(s.arrive)} to ${short(s.leave)}`}
                              onPointerDown={(event) => startMove(event, s)}
                              onContextMenu={(event) => {
                                // Holding something opens a menu on some phones.
                                if (!byMouse.current) event.preventDefault();
                              }}
                              onClick={(event) => {
                                if (dragged.current) return;
                                if (event.metaKey || event.ctrlKey) window.open(`/staff/bookings/${s.id}`);
                                else open({ show: "stay", id: s.id });
                              }}
                              onKeyDown={(event) => {
                                if (event.key !== "Enter" && event.key !== " ") return;
                                event.preventDefault();
                                open({ show: "stay", id: s.id });
                              }}
                            >
                              <span>{s.name}</span>
                              {s.look !== "closed" && s.look !== "held" && s.look !== "on-hold" && s.owedCents > 0 && (
                                <b title="Something to pay">$</b>
                              )}
                              {ends.head && !bar.look.includes("from-earlier") && (
                                <i className="stay__end" onPointerDown={(event) => startMove(event, s, "head")} />
                              )}
                              {ends.tail && !bar.look.includes("to-later") && (
                                <i
                                  className="stay__end stay__end--last"
                                  onPointerDown={(event) => startMove(event, s, "tail")}
                                />
                              )}
                            </div>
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
                        className={`stay stay--${move.stay.look} is-moving ${isInTheWay(move, stays) ? "is-in-the-way" : ""}`}
                        style={
                          place(
                            addDays(move.stay.start, move.head),
                            addDays(move.stay.end, move.tail),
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
          <i className="stay stay--on-hold" /> On hold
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
            <StayCard
              can={can}
              stay={stay}
              room={nameOf(stay.room)}
              today={today}
              rate={rate}
              stuck={side.stuck}
            />
          )}
          {side.show === "pick" && (
            <PickCard
              can={can}
              room={side.pick.room}
              name={nameOf(side.pick.room)}
              today={today}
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
    box.current?.focus({ preventScroll: true });
    // On a phone it comes from below, and must not cover what it is about.
    const card = box.current!.getBoundingClientRect();
    const about = document.querySelector(".stay.is-moving, .stay.is-open, .board__pick");
    if (card.left === 0 && about) {
      const hidden = about.getBoundingClientRect().bottom + ROOM_BELOW - card.top;
      if (hidden > 0) window.scrollBy({ top: hidden });
    }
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

type StayProps = {
  can: Permission[];
  stay: BoardStay;
  room: string;
  today: Day;
  rate: number;
  stuck?: boolean;
};

function StayCard({ can, stay: s, room, today, rate, stuck }: StayProps) {
  const href = `/staff/bookings/${s.id}`;
  const isClosed = s.look === "closed";
  const isHold = s.look === "on-hold";
  const say = (cents: number) => both(cents, s.currency, rate);
  return (
    <>
      <LookTag look={s.look} />
      <h2>{isClosed ? `${room} is closed` : s.name}</h2>
      {stuck && <p className="bad">{whyStuck(s, can)}</p>}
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
            {isHold ? (
              <Line name="Held until">
                {short(s.until.day)}, {s.until.time}
              </Line>
            ) : (
              <Line name="Guests">{s.guests}</Line>
            )}
            {s.phone && (
              <Line name="Phone">
                <a href={`tel:${s.phone.replace(/[^+\d]/g, "")}`}>{s.phone}</a>
              </Line>
            )}
            {s.note && <Line name="Note">{s.note}</Line>}
            {!isHold && (
              <>
                <Line name="Total">{say(s.totalCents)}</Line>
                <Line name="To pay">
                  {s.owedCents > 0
                    ? say(s.owedCents)
                    : s.owedCents < 0
                      ? `We owe ${say(-s.owedCents)}`
                      : "Paid"}
                </Line>
              </>
            )}
            <Line name="Reference">{s.reference}</Line>
          </>
        )}
      </dl>
      {isHold && can.includes("book") && (
        <HoldCard
          id={s.id}
          kept={{ name: s.name, phone: s.phone, note: s.note, ...s.until }}
          today={today}
          arrive={s.arrive}
        />
      )}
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
          {isClosed && can.includes("close-rooms") ? "Change or open again" : isHold ? "Open the hold" : "Open the booking"}
        </Link>
        {!isClosed && !isHold && can.includes("messages") && (
          <Link href={`${href}/comms`} className="as-button plain">
            Guest comms
          </Link>
        )}
      </div>
      {canMove(s, can) && !stuck && (
        <small>
          <span className="by-mouse">Drag it on the calendar to change the room or the dates.</span>
          <span className="by-finger">Hold and drag it on the calendar to change the room or the dates.</span>
        </small>
      )}
    </>
  );
}

const Line = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

type PickProps = { can: Permission[]; room: string; name: string; today: Day; arrive: Day; leave: Day };

function PickCard({ can, room, name, today, arrive, leave }: PickProps) {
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
      {can.includes("book") && (
        <details className="fold">
          <summary>Hold it without payment</summary>
          <p>Nobody else can book it until the time you choose. Then it is free again by itself.</p>
          <NewHold room={room} arrive={arrive} leave={leave} today={today} />
        </details>
      )}
      {can.includes("close-rooms") && (
        <details className="fold" open={!can.includes("book")}>
          <summary>Close the room</summary>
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
        </details>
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

function MoveCard({ move, name, stays, cancel }: MoveProps) {
  const { stay: s, room, head, tail } = move;
  const { arrive, leave } = datesAfter(move);
  const isLonger = tail - head;
  // The page reads the calendar again after a change, so the booking is then where it should be.
  const now = stays.find((other) => other.id === s.id);
  const isDone = now?.room === room && now.arrive === arrive && now.leave === leave;
  return (
    <>
      <h2>{isDone ? "Changed" : `${isLonger ? "Change" : "Move"} ${s.look === "closed" ? "the closed nights" : s.name}?`}</h2>
      <dl className="facts">
        <Line name="Room">{room === s.room ? name(room) : `${name(s.room)} to ${name(room)}`}</Line>
        <Line name="Dates">
          {short(arrive)} to {short(leave)}
          {isLonger !== 0 && `, ${countNights(nightsBetween(arrive, leave))}`}
          {(head !== 0 || tail !== 0) && (
            <>
              <br />
              <small>
                Was {short(s.arrive)} to {short(s.leave)}
              </small>
            </>
          )}
        </Line>
      </dl>
      {!isDone && isInTheWay(move, stays) ? (
        <>
          <p className="bad">{name(room)} is not free on all of those nights.</p>
          <div className="turns">
            <button type="button" onClick={cancel}>
              Leave it as it was
            </button>
          </div>
        </>
      ) : (
      <ResultForm action={moveBooking}>
        <input type="hidden" name="id" value={s.id} />
        <input type="hidden" name="room" value={room} />
        <input type="hidden" name="arrive" value={arrive} />
        <input type="hidden" name="leave" value={leave} />
        {!isDone && (
          <>
            {s.look !== "closed" && s.look !== "on-hold" && (
              <label>
                Price
                <select name="price" required defaultValue={isLonger ? "" : "keep"}>
                  {/* With more or fewer nights, someone has to think about it. */}
                  {isLonger !== 0 && (
                    <option value="" disabled>
                      Choose
                    </option>
                  )}
                  <option value="keep">Keep the price as it is</option>
                  <option value="normal">Normal price for the new dates and room</option>
                </select>
              </label>
            )}
            <div className="turns">
              <button>{isLonger ? "Save" : "Move"}</button>
              <button type="button" className="plain" onClick={cancel}>
                Leave it as it was
              </button>
            </div>
          </>
        )}
      </ResultForm>
      )}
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
