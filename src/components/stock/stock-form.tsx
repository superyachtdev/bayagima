"use client";

import { useState } from "react";
import { saveStock } from "@/app/staff/stock-actions";
import { W } from "@/components/simple/words";
import { ResultForm } from "@/components/staff/result-form";
import type { Unit } from "@/lib/amounts";

type Row = {
  id: number;
  name: string;
  about?: string;
  /** Left out for dishes and drinks, which only have a number. */
  unit?: Unit;
  pack?: string;
};
type Props = {
  place: string;
  job: string;
  /** New each time something was saved, which empties the fields for the next one. */
  entry: string;
  groups: { name: string; rows: Row[] }[];
};

/** A list with an amount for each. Whatever stays empty is left alone. */
export function StockForm({ place, job, entry, groups }: Props) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const isFound = (row: Row) => words.every((word) => row.name.toLowerCase().includes(word));
  const isEmpty = !groups.some((group) => group.rows.some(isFound));
  return (
    <>
      <label>
        {W.searchStock}
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          autoComplete="off"
          maxLength={80}
        />
      </label>
      <p role="status">{isEmpty && W.nothingFound}</p>
      <ResultForm action={saveStock} className="stock-form">
        <input type="hidden" name="place" value={place} />
        <input type="hidden" name="job" value={job} />
        <input type="hidden" name="ref" value={entry} />
        <div key={entry}>
          {/* What the search hides stays filled in. */}
          {groups.map((group) => (
            <section key={group.name} hidden={!group.rows.some(isFound)}>
              <h2>{group.name}</h2>
              <ul className="list">
                {group.rows.map((row) => (
                  <li key={row.id} hidden={!isFound(row)} className="stock-row">
                    <span>
                      <b>{row.name}</b>
                      {row.about && (
                        <>
                          <br />
                          <small>{row.about}</small>
                        </>
                      )}
                    </span>
                    {row.unit ? (
                      <span className="stock-row__in">
                        {row.pack && (
                          <Amount name={`packs-${row.id}`} of={row.name} unit={row.pack} />
                        )}
                        <Amount
                          name={`loose-${row.id}`}
                          of={row.name}
                          unit={row.unit === "piece" ? W.pieces : row.unit}
                        />
                      </span>
                    ) : (
                      <span className="stock-row__in">
                        <Amount name={`item-${row.id}`} of={row.name} unit={W.made} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <label>
            {W.stockNote}
            <input name="note" maxLength={200} />
          </label>
        </div>
        <div className="easy__turns easy__turns--stay">
          <button>{W.save}</button>
        </div>
      </ResultForm>
    </>
  );
}

const Amount = ({ name, of, unit }: { name: string; of: string; unit: string }) => (
  <label>
    <input
      name={name}
      inputMode="decimal"
      autoComplete="off"
      maxLength={12}
      aria-label={`${of}, ${unit}`}
      // Enter would send a list that is only half filled in.
      onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
    />
    <small>{unit}</small>
  </label>
);
