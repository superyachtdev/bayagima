import { writeToUs } from "@/app/(site)/reserve/actions";
import { place } from "@/lib/place";

type Props = {
  id: string;
  list: { id: number; who: string; text: string; at: Date }[];
  /** How sending the last one went. */
  sent?: boolean;
};

/** Writing with us on the booking page. */
export const GuestMessages = ({ id, list, sent }: Props) => (
  <section id="messages" className="booked__cancel">
    <h2>Write to us</h2>
    {list.length > 0 && (
      <ul className="talk" translate="no">
        {list.map((m) => (
          <li key={m.id} className={m.who ? "talk__us" : undefined}>
            <p>{m.text}</p>
            <small>
              {m.who ? "Bayagima" : "You"},{" "}
              {m.at.toLocaleString("en-GB", {
                timeZone: place().timeZone,
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          </li>
        ))}
      </ul>
    )}
    {sent === true && <p role="status">Thank you. We answer here, and by email.</p>}
    {sent === false && (
      <p role="alert">That didn’t reach us. Please try again in a minute, or call us.</p>
    )}
    <form action={writeToUs} className="booked__tell">
      <input type="hidden" name="id" value={id} />
      <label>
        Your message
        <textarea name="text" rows={3} required maxLength={4000} />
      </label>
      <button className="go">Send</button>
    </form>
  </section>
);
