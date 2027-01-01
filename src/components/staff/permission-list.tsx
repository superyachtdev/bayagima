"use client";

import { useState } from "react";
import { complete, PERMISSIONS, readAreas, type Permission } from "@/lib/permissions";

/**
 * One tick for each thing a group can do. Ticking one also ticks what it is no use without, and
 * taking that away takes away what needs it. The server does the same.
 */
export function PermissionList({ start }: { start: Permission[] }) {
  const [can, setCan] = useState(start);
  const toggle = (p: Permission) =>
    setCan(
      can.includes(p)
        ? can.filter((other) => !complete([other]).includes(p))
        : complete([...can, p]),
    );
  return (
    <div className="areas">
      {readAreas().map((area) => {
        const isFull = area.permissions.every((p) => can.includes(p));
        return (
          <fieldset key={area.name}>
            <legend>{area.name}</legend>
            {area.permissions.map((p) => (
              <label key={p} className="tick">
                <input
                  type="checkbox"
                  name="can"
                  value={p}
                  checked={can.includes(p)}
                  onChange={() => toggle(p)}
                />
                {PERMISSIONS[p].name}
              </label>
            ))}
            {area.permissions.length > 1 && (
              <button
                type="button"
                className="plain small"
                onClick={() =>
                  setCan(
                    isFull
                      ? can.filter((p) => !complete([p]).some((q) => area.permissions.includes(q)))
                      : complete([...can, ...area.permissions]),
                  )
                }
              >
                {isFull ? "Untick all" : "Tick all"}
              </button>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
