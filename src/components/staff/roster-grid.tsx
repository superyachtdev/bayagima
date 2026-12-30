"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { Result } from "@/app/staff/forms";
import { Icon } from "./icon";

type Shift = { from: string; until: string; sick: boolean; coveredBy: string | null; coversFor: string | null };
/** From clocking in and out. `due` means that they should be here now. */
type Clocked = { look: "ok" | "late" | "due" | "none" | "extra"; text: string };
type Row = {
  id: number;
  name: string;
  position: string;
  active: boolean;
  hours: string;
  /** One for each day of the week. */
  shifts: (Shift | null)[];
  clocked: (Clocked | null)[];
};
type Props = {
  days: { day: string; short: string; long: string; isToday: boolean }[];
  rows: Row[];
  usual: { from: string; until: string }[];
  action: (previous: Result, form: FormData) => Promise<Result>;
};
type Open = { row: number; day: number };

/** The week. A tap on a day opens a window with everything that can be done there. */
export function RosterGrid({ days, rows, usual, action }: Props) {
  const [open, setOpen] = useState<Open | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const week = days[0].day;
  // On a phone only a few days fit, so begin with today.
  useEffect(() => {
    const today = scroller.current?.querySelector<HTMLElement>("th.is-today");
    const names = scroller.current?.querySelector<HTMLElement>("th");
    scroller.current?.scrollTo({ left: today && names ? today.offsetLeft - names.offsetWidth : 0 });
  }, [week]);
  return (
    <>
      <div className="scroll" ref={scroller}>
        <table className="week">
          <thead>
            <tr>
              <th scope="col">Name</th>
              {days.map((d, n) => (
                <th key={d.day} scope="col" className={d.isToday ? "is-today" : undefined}>
                  {d.short}
                  <small>{rows.filter((r) => r.shifts[n] && !r.shifts[n].sick).length} working</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={row.id}>
                <th scope="row">
                  {row.name}
                  <small>
                    {row.position}, {row.hours}
                  </small>
                </th>
                {row.shifts.map((shift, d) => (
                  <td key={days[d].day}>
                    <button
                      type="button"
                      className={look(shift, row.clocked[d])}
                      disabled={!row.active && !shift}
                      aria-label={`${row.name}, ${days[d].long}: ${say(shift)}${row.clocked[d] ? `. Clocked: ${row.clocked[d].text}` : ""}`}
                      onClick={() => setOpen({ row: r, day: d })}
                    >
                      {shift && <Cell shift={shift} />}
                      {row.clocked[d]?.look === "extra" && <b>Extra</b>}
                      {row.clocked[d] && (
                        <small className={`clocked clocked--${row.clocked[d].look}`}>
                          {row.clocked[d].text}
                        </small>
                      )}
                      {!shift && !row.clocked[d] && <Icon name="plus" />}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {open && rows[open.row] && (
        <ShiftWindow
          key={`${rows[open.row].id} ${open.day}`}
          row={rows[open.row]}
          day={days[open.day]}
          shift={rows[open.row].shifts[open.day]}
          free={rows.filter((r) => r.active && !r.shifts[open.day])}
          usual={usual}
          action={action}
          close={() => setOpen(null)}
        />
      )}
    </>
  );
}

const look = (shift: Shift | null, clocked: Clocked | null) =>
  !shift ? `slot${clocked ? " slot--extra" : ""}` : !shift.sick ? `slot slot--${clocked?.look === "due" ? "gap" : "on"}` : shift.coveredBy ? "slot slot--sick" : "slot slot--gap";

const say = (shift: Shift | null) =>
  !shift
    ? "not working"
    : `${shift.from} to ${shift.until}${shift.sick ? `, sick, ${shift.coveredBy ? `${shift.coveredBy} covers` : "nobody covers yet"}` : ""}`;

const Cell = ({ shift }: { shift: Shift }) => (
  <>
    <b className={shift.sick ? "is-gone" : undefined}>
      {shift.from} – {shift.until}
    </b>
    {shift.sick && <small>{shift.coveredBy ? `Sick, ${shift.coveredBy} covers` : "Sick, nobody yet"}</small>}
    {!shift.sick && shift.coversFor && <small>For {shift.coversFor}</small>}
  </>
);

type WindowProps = {
  row: Row;
  day: Props["days"][number];
  shift: Shift | null;
  free: Row[];
  usual: Props["usual"];
  action: Props["action"];
  close: () => void;
};

function ShiftWindow({ row, day, shift, free, usual, action, close }: WindowProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [result, run, pending] = useActionState(action, null);
  const [sick, setSick] = useState(true);
  useEffect(() => dialog.current?.showModal(), []);
  useEffect(() => {
    if (result?.ok) dialog.current?.close();
  }, [result]);

  return (
    <dialog
      ref={dialog}
      className="shift"
      aria-labelledby="shift-name"
      onClose={close}
      onClick={(event) => {
        // A click beside the window lands on the dialog itself.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const { submitter } = event.nativeEvent as SubmitEvent;
          const form = new FormData(event.currentTarget, submitter);
          startTransition(() => run(form));
        }}
      >
        <fieldset disabled={pending}>
          <input type="hidden" name="person" value={row.id} />
          <input type="hidden" name="day" value={day.day} />
          <div className="shift__top">
            <h2 id="shift-name">{row.name}</h2>
            <button type="button" className="plain" aria-label="Close" onClick={() => dialog.current?.close()}>
              <Icon name="x" />
            </button>
          </div>
          <p>
            {day.long}
            {shift && `, ${shift.from} to ${shift.until}`}
            {shift?.sick && (shift.coveredBy ? `. Sick, ${shift.coveredBy} covers.` : ". Sick, and nobody covers yet.")}
          </p>
          {result && !result.ok && !pending && (
            <p role="alert" className="bad">
              {result.message}
            </p>
          )}

          {!shift?.sick && row.active && (
            <>
              {!shift && (
                <div className="shift__picks">
                  {usual.map(({ from, until }) => (
                    <button key={from + until} name="do" value={`${from}-${until}`} className="plain">
                      {from} – {until}
                    </button>
                  ))}
                </div>
              )}
              <details>
                <summary>{shift ? "Change the times" : "Other times"}</summary>
                <div className="shift__times">
                  <label>
                    From
                    <input name="from" type="time" defaultValue={shift?.from} />
                  </label>
                  <label>
                    Until
                    <input name="until" type="time" defaultValue={shift?.until} />
                  </label>
                  <button name="do" value="save">
                    Save
                  </button>
                </div>
              </details>
            </>
          )}

          {shift && row.active && (
            <>
              <h3>Who takes this shift instead?</h3>
              {shift.sick ? (
                <input type="hidden" name="sick" value="on" />
              ) : (
                <label className="tick">
                  <input
                    type="checkbox"
                    name="sick"
                    checked={sick}
                    onChange={(event) => setSick(event.target.checked)}
                  />
                  {row.name} is sick
                </label>
              )}
              <div className="shift__picks">
                {free.map((p) => (
                  <button key={p.id} name="do" value={`give ${p.id}`} className="plain">
                    <span>
                      {p.name}
                      <small>{p.position}</small>
                    </span>
                  </button>
                ))}
                {sick && !(shift.sick && !shift.coveredBy) && (
                  <button name="do" value="give" className="plain">
                    Nobody yet
                  </button>
                )}
              </div>
              {free.length === 0 && <p>Everyone else already works that day.</p>}
            </>
          )}
          {shift && (
            <div className="turns">
              {shift.sick && (
                <button name="do" value="back" className="plain">
                  Not sick after all
                </button>
              )}
              <button name="do" value="remove" className="plain">
                Remove this shift
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </dialog>
  );
}
