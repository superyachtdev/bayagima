import { editPartner } from "../actions";
import { ResultForm } from "@/components/staff/result-form";
import type { Partner } from "@/lib/partners";

export function PartnerForm({ partner: p }: { partner?: Partner }) {
  return (
    <ResultForm action={editPartner}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="row">
        <label>
          What they are
          <select name="kind" defaultValue={p?.kind ?? "agent"}>
            <option value="agent">Travel agent</option>
            <option value="company">Company</option>
            <option value="site">Booking site</option>
          </select>
        </label>
        <label>
          Name
          <input name="name" required minLength={2} maxLength={120} defaultValue={p?.name} />
        </label>
        <label>
          Who we talk to
          <input name="contact" maxLength={120} defaultValue={p?.contact} />
        </label>
        <label>
          Email
          <input name="email" type="email" maxLength={254} defaultValue={p?.email} />
        </label>
        <label>
          Phone
          <input name="phone" type="tel" maxLength={40} defaultValue={p?.phone} />
        </label>
      </div>
      <div className="row">
        <label>
          Commission, % of the room price
          <input
            name="commissionPercent"
            type="number"
            min={0}
            max={90}
            required
            defaultValue={p?.commissionPercent ?? 0}
          />
        </label>
        <label>
          % off the usual room price
          <input
            name="percentOff"
            type="number"
            min={0}
            max={90}
            required
            defaultValue={p?.percentOff ?? 0}
          />
        </label>
      </div>
      <div className="row">
        <label>
          Address for a company’s bills
          <input name="address" maxLength={300} defaultValue={p?.address} />
        </label>
        <label>
          Tax number for a company’s bills
          <input name="taxNumber" maxLength={40} defaultValue={p?.taxNumber} />
        </label>
      </div>
      <label>
        Notes
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={p?.notes} />
      </label>
      <div className="turns">
        <button>{p ? "Save" : "Add"}</button>
        {p?.active && (
          <button className="plain" name="do" value="remove">
            Take off the list
          </button>
        )}
      </div>
    </ResultForm>
  );
}
