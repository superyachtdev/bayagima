import type { Person } from "@/lib/front-desk";

type Props = { i: number; person?: Person; name?: string; required?: boolean };

/** What we write down about one guest at check-in. */
export const PersonFields = ({ i, person: p, name = "", required }: Props) => (
  <div className="row">
    <label>
      Full name, as in the passport
      <input
        name={`name-${i}`}
        maxLength={120}
        required={required}
        defaultValue={p?.name ?? name}
      />
    </label>
    <label>
      Nationality
      <input name={`nationality-${i}`} maxLength={80} defaultValue={p?.nationality} />
    </label>
    <label>
      Passport number
      <input name={`passport-${i}`} maxLength={40} autoComplete="off" defaultValue={p?.passport} />
    </label>
    <label>
      Born on
      <input name={`bornOn-${i}`} type="date" defaultValue={p?.bornOn} />
    </label>
    <label>
      Home address
      <input name={`address-${i}`} maxLength={300} defaultValue={p?.address} />
    </label>
  </div>
);
