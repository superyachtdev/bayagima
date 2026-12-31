import { sayHowItWas } from "@/app/(site)/reserve/actions";

type Props = {
  id: string;
  mine: { stars: number; text: string } | null;
  /** Where they can also write it for others. */
  link: string;
  failed: boolean;
};

/** After the stay: how it was. The link to other sites is for everyone, whatever they thought. */
export const GuestReview = ({ id, mine, link, failed }: Props) => (
  <section id="review" className="booked__cancel">
    <h2>{mine ? "Thank you for telling us" : "How was your stay?"}</h2>
    {mine ? (
      <p>We read every answer.</p>
    ) : (
      <form action={sayHowItWas} className="booked__tell">
        {failed && <p role="alert">That didn’t reach us. Please choose the stars and try again.</p>}
        <input type="hidden" name="id" value={id} />
        <fieldset className="stars">
          <legend>From one star to five</legend>
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n}>
              <input type="radio" name="stars" value={n} required aria-label={`${n} of 5`} />
              <span aria-hidden>★</span>
            </label>
          ))}
        </fieldset>
        <label>
          What did you like, and what should we do better?
          <textarea name="text" rows={4} maxLength={3000} />
        </label>
        <button className="go">Send</button>
      </form>
    )}
    {link && (
      <p>
        You can also{" "}
        <a href={link} target="_blank" rel="noreferrer">
          write a review for other travellers
        </a>
        .
      </p>
    )}
  </section>
);
