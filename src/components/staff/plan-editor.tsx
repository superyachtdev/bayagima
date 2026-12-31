"use client";

import { useState } from "react";
import { ResultForm } from "./result-form";
import { saveTables } from "@/app/staff/order-actions";
import { PLAN, type PlanTable } from "@/lib/table-plan";

/** Tap an empty square to add a table. Tap a table to change it, and then a square to move it there. */
export function PlanEditor({ start }: { start: PlanTable[] }) {
  const [tables, setTables] = useState(start);
  const [chosen, setChosen] = useState<number | null>(null);
  const table = chosen === null ? undefined : tables[chosen];
  const change = (to: Partial<PlanTable>) =>
    setTables((now) => now.map((t, n) => (n === chosen ? { ...t, ...to } : t)));
  const nextName = () => {
    const taken = new Set(tables.map((t) => t.name));
    let n = 1;
    while (taken.has(String(n))) n++;
    return String(n);
  };
  return (
    <ResultForm action={saveTables}>
      <input type="hidden" name="tables" value={JSON.stringify(tables)} />
      <div className="plan plan--edit">
        {Array.from({ length: PLAN.across * PLAN.down }, (_, square) => {
          const [x, y] = [square % PLAN.across, Math.floor(square / PLAN.across)];
          const n = tables.findIndex((t) => t.x === x && t.y === y);
          return n >= 0 ? (
            <button
              key={square}
              type="button"
              className={n === chosen ? "plan__table is-chosen" : "plan__table"}
              aria-pressed={n === chosen}
              onClick={() => setChosen(n === chosen ? null : n)}
            >
              <b>{tables[n].name}</b>
              <small>{tables[n].seats}</small>
            </button>
          ) : (
            <button
              key={square}
              type="button"
              className="plan__free"
              aria-label={table ? `Move table ${table.name} here` : "Add a table here"}
              onClick={() => {
                if (table) {
                  change({ x, y });
                  return;
                }
                setTables([...tables, { name: nextName(), seats: 2, x, y }]);
                setChosen(tables.length);
              }}
            >
              {table ? "" : "+"}
            </button>
          );
        })}
      </div>
      {table && (
        <div className="row">
          <label>
            Name or number
            <input value={table.name} maxLength={20} onChange={(e) => change({ name: e.target.value })} />
          </label>
          <label>
            Seats
            <input
              type="number"
              min={1}
              max={30}
              value={table.seats}
              onChange={(e) => change({ seats: Math.min(Math.max(Number(e.target.value) || 1, 1), 30) })}
            />
          </label>
          <div className="turns">
            <button type="button" className="plain" onClick={() => setChosen(null)}>
              Done
            </button>
            <button
              type="button"
              className="plain"
              onClick={() => {
                setTables(tables.filter((t) => t !== table));
                setChosen(null);
              }}
            >
              Remove
            </button>
          </div>
        </div>
      )}
      <button>Save the plan</button>
    </ResultForm>
  );
}
