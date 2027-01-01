"use client";

import { useState } from "react";
import { COUNTRIES, findCountry, townOf } from "@/content/countries";

/** The country, and what follows from it. Only large countries ask for the time zone. */
export function CountryFields() {
  const [code, setCode] = useState("");
  const country = findCountry(code);
  return (
    <>
      <label>
        Country
        <select name="country" required value={code} onChange={(e) => setCode(e.target.value)}>
          <option value="" disabled>
            Choose
          </option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {country && country.zones.length > 1 && (
        <label>
          Same time as in
          <select name="timeZone" key={code} required defaultValue="">
            <option value="" disabled>
              Choose
            </option>
            {country.zones.map((zone) => (
              <option key={zone} value={zone}>
                {townOf(zone)}
              </option>
            ))}
          </select>
        </label>
      )}
      {country && (
        <p>
          The menu and the card machine are in {country.currency} there. Room prices stay in US
          dollars.
        </p>
      )}
    </>
  );
}
