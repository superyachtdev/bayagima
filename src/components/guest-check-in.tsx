import { checkInOnline } from "@/app/(site)/reserve/actions";

type Props = {
  id: string;
  /** `known` are the names we have already. */
  rooms: { id: string; room: string; guests: number; known: string[] }[];
  saved: boolean;
};

/** Checking in before arrival, so that at the desk only the passports are left to show. */
export function GuestCheckIn({ id, rooms, saved }: Props) {
  const isDone = rooms.every((r) => r.known.length > 0);
  const form = (
    <form action={checkInOnline} className="booked__tell">
      <input type="hidden" name="id" value={id} />
      {rooms.map((r) => (
        <div key={r.id} className="ahead">
          {rooms.length > 1 && <h3>{r.room}</h3>}
          {Array.from({ length: r.guests }, (_, i) => (
            <fieldset key={i}>
              <legend>Guest {i + 1}</legend>
              <Field
                name={`${r.id}-name-${i}`}
                label="Full name, as in the passport"
                max={120}
                required={i === 0}
              />
              <Field name={`${r.id}-nationality-${i}`} label="Nationality" max={80} />
              <Field name={`${r.id}-passport-${i}`} label="Passport number" max={40} />
              <Field name={`${r.id}-bornOn-${i}`} label="Date of birth" type="date" />
              <Field name={`${r.id}-address-${i}`} label="Home address" max={300} />
            </fieldset>
          ))}
        </div>
      ))}
      <button className="go">Save</button>
    </form>
  );
  return (
    <section id="check-in" className="booked__cancel">
      <h2>Check in online</h2>
      {isDone ? (
        <>
          <p role={saved ? "status" : undefined}>
            {saved && "Thank you. "}We have the details of{" "}
            {rooms.flatMap((r) => r.known).join(", ")}. Please bring the passports. We’ll have your
            key ready.
          </p>
          <details>
            <summary>Enter them again</summary>
            {form}
          </details>
        </>
      ) : (
        <>
          <p>
            Hotels in Sri Lanka keep a record of who stays. Fill it in here, and at the desk you
            only show your passports.
          </p>
          <details>
            <summary>Fill in our details</summary>
            {form}
          </details>
        </>
      )}
    </section>
  );
}

type FieldProps = { name: string; label: string; max?: number; type?: string; required?: boolean };

const Field = ({ name, label, max, type, required }: FieldProps) => (
  <label>
    {label}
    <input name={name} maxLength={max} type={type} required={required} autoComplete="off" />
  </label>
);
