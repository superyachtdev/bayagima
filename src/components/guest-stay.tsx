import { askStaff, leaveOnline } from "@/app/(site)/reserve/actions";
import type { Bill } from "@/lib/bills";
import type { Job } from "@/lib/jobs";

type Props = {
  id: string;
  rooms: { id: string; name: string; bill: Bill | null; asked: Job[] }[];
  /** What a guest can ask for with one tap. */
  choices: string[];
  /** Null when they can't check out themselves now. */
  leaving: "ready" | "owing" | null;
  say: (cents: number) => string;
  /** How the last tap went. */
  asked?: boolean;
  left?: boolean;
};

/** What a guest can do on their booking page while they are in the house. */
export function GuestStay({ id, rooms, choices, leaving, say, asked, left }: Props) {
  const several = rooms.length > 1;
  const open = rooms.flatMap((r) => r.asked.filter((j) => !j.doneAt));
  return (
    <div id="stay">
      {choices.length > 0 && (
        <section className="booked__cancel">
          <h2>Can we bring you something?</h2>
          {asked === true && <p role="status">Thank you. We’re on it.</p>}
          {asked === false && (
            <p role="alert">That didn’t reach us. Please call the front desk.</p>
          )}
          <form action={askStaff} className="booked__ask">
            <input type="hidden" name="id" value={id} />
            {several && (
              <label>
                For
                <select name="room">
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div>
              {choices.map((choice) => (
                <button key={choice} name="what" value={choice}>
                  {choice}
                </button>
              ))}
            </div>
          </form>
          <form action={askStaff} className="booked__tell">
            <input type="hidden" name="id" value={id} />
            <label>
              Something else
              <input name="other" required maxLength={200} />
            </label>
            <button className="go">Ask</button>
          </form>
          {open.length > 0 && <p>On its way: {open.map((j) => j.what).join(", ")}.</p>}
        </section>
      )}
      {rooms.map(
        ({ id: room, name, bill }) =>
          bill && (
            <section key={room} className="booked__cancel">
              <h2>{several ? `Your bill, ${name}` : "Your bill"}</h2>
              <dl className="booked__bill">
                {linesOf(bill).map((line) => (
                  <div key={line.key}>
                    <dt>{line.what}</dt>
                    <dd>{say(line.cents)}</dd>
                  </div>
                ))}
                <div>
                  <dt>Paid</dt>
                  <dd>{say(bill.paidCents)}</dd>
                </div>
                <div>
                  <dt>
                    <b>Still to pay</b>
                  </dt>
                  <dd>
                    <b>{say(bill.owedCents)}</b>
                  </dd>
                </div>
              </dl>
            </section>
          ),
      )}
      {leaving && (
        <section className="booked__cancel">
          <h2>Leaving today?</h2>
          {left === false && (
            <p role="alert">That didn’t work. Please stop at the front desk on your way out.</p>
          )}
          {leaving === "owing" ? (
            <p>Once your bill is paid, you can check out here without stopping at the desk.</p>
          ) : (
            <form action={leaveOnline} className="booked__tell">
              <p>Everything is paid. Leave your key in the room, and have a good trip.</p>
              <input type="hidden" name="id" value={id} />
              <button className="go">Check out</button>
            </form>
          )}
        </section>
      )}
    </div>
  );
}

/** What is on the bill, without lines that were taken off again. */
function linesOf(bill: Bill) {
  const gone = new Set(bill.charges.flatMap((c) => (c.takesOffId ? [c.id, c.takesOffId] : [])));
  return [
    ...(bill.roomCents > 0 ? [{ key: 0, what: "Room", cents: bill.roomCents }] : []),
    ...bill.charges
      .filter((c) => !gone.has(c.id))
      .map((c) => ({ key: c.id, what: c.what, cents: c.cents })),
  ];
}
