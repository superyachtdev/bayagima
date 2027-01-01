"use client";

import { useState } from "react";
import Link from "next/link";
import { choicesFor, suggestTucked } from "./menu";
import { PermissionList } from "./permission-list";
import type { Permission } from "@/lib/permissions";

type Props = { start: { can: Permission[]; simple: boolean; tucked?: string[] | null } };

/** What a group can do, and which of it is right in front of them. */
export function GroupChoices({ start }: Props) {
  const [can, setCan] = useState(start.can);
  const [simple, setSimple] = useState(start.simple);
  // Null follows our suggestion, also when other things are ticked.
  const [chosen, setChosen] = useState(start.tucked ?? null);
  const choices = choicesFor(can, simple);
  const tucked = chosen ?? suggestTucked({ can }, simple);
  const rest = simple ? "Other jobs" : "More";

  return (
    <>
      <label className="tick">
        <input
          type="checkbox"
          name="simple"
          checked={simple}
          onChange={() => {
            setSimple(!simple);
            // The two views have different pages.
            setChosen(null);
          }}
        />
        <span>
          <b>Simple mode</b>
          <br />
          Big buttons and one step at a time, for the front desk, service and the villa.{" "}
          <Link href="/staff/simple" prefetch={false}>
            See how it looks
          </Link>
        </span>
      </label>
      <PermissionList can={can} setCan={setCan} />
      <input type="hidden" name="menu" value={chosen ? "own" : "suggested"} />
      {choices.length > 1 && (
        <fieldset className="in-menu">
          <legend>{simple ? "On their first screen" : "In their menu"}</legend>
          <p>
            Untick what this group rarely opens. They can still open it, under {rest}.
          </p>
          <div className="in-menu__pages">
            {choices.map(({ href, name }) => (
              <label key={href} className="tick">
                <input
                  type="checkbox"
                  name="shown"
                  value={href}
                  checked={!tucked.includes(href)}
                  onChange={() =>
                    setChosen(
                      tucked.includes(href)
                        ? tucked.filter((other) => other !== href)
                        : [...tucked, href],
                    )
                  }
                />
                {name}
              </label>
            ))}
          </div>
          {chosen && (
            <button type="button" className="plain small" onClick={() => setChosen(null)}>
              Back to our suggestion
            </button>
          )}
        </fieldset>
      )}
    </>
  );
}
