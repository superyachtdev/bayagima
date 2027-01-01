"use client";

import { useState } from "react";
import { moveGuests } from "@/app/staff/table-actions";
import { ResultForm } from "@/components/staff/result-form";
import { billName, type PlanTable } from "@/lib/table-plan";
import { TablePlan } from "./table-plan";
import { W } from "./words";

type Props = {
  id: string;
  name: string;
  plan: PlanTable[];
  /** The other tables with an open bill. */
  open: { id: string; name: string; owed: string }[];
  /** False if this bill is split or partly paid. */
  canJoin: boolean;
};

/** Another table for these guests, and what happens to the bill if somebody sits there. */
export function MoveForm({ id, name, plan, open, canJoin }: Props) {
  const [table, setTable] = useState("");
  const to = table.trim().replace(/^table\s*/i, "");
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const there = to ? open.filter((t) => same(t.name, billName(to))) : [];
  const places = plan.filter((t) => !same(billName(t.name), name));
  return (
    <ResultForm action={moveGuests}>
      <input type="hidden" name="id" value={id} />
      <h2>{W.whichTable}</h2>
      {places.length > 0 && (
        <TablePlan tables={places} open={open} chosen={to} onPick={setTable} />
      )}
      <label>
        {W.tableNumber}
        <input
          name="table"
          value={table}
          onChange={(event) => setTable(event.target.value)}
          inputMode="numeric"
          autoComplete="off"
          maxLength={20}
          required
        />
      </label>
      {there.length > 0 && (
        <p className="warn" role="status">
          {W.othersThere(W.spot(there[0].name))} {!canJoin && W.cantJoin}
        </p>
      )}
      <div className="easy__turns">
        {there.length === 0 ? (
          <button disabled={!to || same(billName(to), name)}>{to ? W.moveTo(W.spot(billName(to))) : W.moveTable}</button>
        ) : (
          <>
            {canJoin &&
              there.map((t) => (
                <button key={t.id} name="join" value={t.id}>
                  {W.joinThem(t.owed)}
                </button>
              ))}
            <button name="join" value="no" className={canJoin ? "plain" : undefined}>
              {W.stayApart}
            </button>
          </>
        )}
      </div>
    </ResultForm>
  );
}
