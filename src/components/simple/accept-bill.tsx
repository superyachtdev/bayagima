import { acceptTable } from "@/app/staff/table-actions";
import { KeepFresh } from "@/components/staff/keep-fresh";
import { ResultForm } from "@/components/staff/result-form";
import type { Accepts } from "@/lib/customer-screen";
import { W } from "./words";

/** Before the money: the customer accepts the bill on the iPad, and the staff member here. */
export function AcceptBill({ id, bill, accepts: a }: { id: string; bill: number; accepts: Accepts }) {
  const step = (name: "show" | "staff" | "skip", text: string, plain = false) => (
    <ResultForm action={acceptTable}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="bill" value={bill} />
      <input type="hidden" name="step" value={name} />
      <input type="hidden" name="seen" value={a.seen} />
      <button className={plain ? "plain" : undefined}>{text}</button>
    </ResultForm>
  );
  return (
    <div className="accepts">
      {a.isShown ? (
        <>
          <KeepFresh seconds={3} />
          <ul className="list card">
            <li>
              <b>{W.customer}</b>
              <span className={a.guest ? "good" : "warn"} role="status">
                {a.guest ? W.accepted : W.waitingFor}
              </span>
            </li>
            <li>
              <b>{W.you}</b>
              {a.staff ? <span className="good">{W.accepted}</span> : step("staff", W.accept)}
            </li>
          </ul>
        </>
      ) : (
        step("show", W.showBill)
      )}
      <p>{W.thenPay}</p>
      <details className="fold">
        <summary>{W.screenBroken}</summary>
        {step("skip", W.withoutScreen, true)}
      </details>
    </div>
  );
}
