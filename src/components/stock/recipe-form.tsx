"use client";

import { useState } from "react";
import { changeRecipe } from "@/app/staff/stock-actions";
import { ResultForm } from "@/components/staff/result-form";
import { UNITS, type Unit } from "@/lib/amounts";

type Choice = { id: number; name: string; unit: Unit };
type Props = {
  place: string;
  item: number;
  dish: string;
  /** For what one choice of it adds. */
  option?: string;
  lines: { id: number; amount: number }[];
  choices: Choice[];
};

/** What goes into one of a dish or drink. */
export function RecipeForm({ place, item, dish, option, lines, choices }: Props) {
  const [rows, setRows] = useState(() =>
    [...lines, { id: 0, amount: 0 }].map((line, key) => ({ ...line, key })),
  );
  const unitOf = (id: number) => choices.find((c) => c.id === id)?.unit;
  return (
    <ResultForm action={changeRecipe}>
      <input type="hidden" name="place" value={place} />
      <input type="hidden" name="item" value={item} />
      {option && <input type="hidden" name="option" value={option} />}
      {rows.map((row) => {
        const unit = unitOf(row.id);
        return (
          <div key={row.key} className="recipe__row">
            <select
              name="ingredient"
              aria-label={`Ingredient of ${dish}`}
              value={row.id || ""}
              onChange={(event) =>
                setRows((now) =>
                  now.map((r) => (r.key === row.key ? { ...r, id: Number(event.target.value) } : r)),
                )
              }
            >
              <option value="">Choose an ingredient</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              name="amount"
              inputMode="decimal"
              aria-label={`Amount, in ${unit ? UNITS[unit] : "its unit"}`}
              defaultValue={row.amount ? row.amount / 1000 : ""}
              maxLength={12}
            />
            <span>{unit && (unit === "piece" ? "pieces" : unit)}</span>
            <button
              type="button"
              className="plain small"
              aria-label="Take this one out"
              onClick={() => setRows((now) => now.filter((r) => r.key !== row.key))}
            >
              ×
            </button>
          </div>
        );
      })}
      <div className="turns">
        <button>Save the recipe</button>
        <button
          type="button"
          className="plain"
          onClick={() =>
            setRows((now) => [
              ...now,
              { id: 0, amount: 0, key: Math.max(-1, ...now.map((r) => r.key)) + 1 },
            ])
          }
        >
          Another ingredient
        </button>
      </div>
    </ResultForm>
  );
}
