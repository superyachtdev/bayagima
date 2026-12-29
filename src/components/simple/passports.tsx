"use client";

import { useRef, useState } from "react";
import { checkGuestIn } from "@/app/staff/desk-actions";
import { PersonFields } from "@/components/staff/person-fields";
import { ResultForm } from "@/components/staff/result-form";
import type { Person } from "@/lib/front-desk";
import { W } from "./words";

type Props = { id: string; count: number; name: string; people: Person[]; anyway: boolean };

/** One guest at a time. All of it is one form, which only the last screen sends. */
export function Passports({ id, count, name, people, anyway }: Props) {
  const [at, setAt] = useState(0);
  const top = useRef<HTMLHeadingElement>(null);
  const go = (to: number) => {
    setAt(to);
    top.current?.scrollIntoView();
  };
  const isLast = at === count - 1;
  return (
    <ResultForm action={checkGuestIn}>
      <input type="hidden" name="id" value={id} />
      {anyway && <input type="hidden" name="anyway" value="on" />}
      <h2 ref={top}>{W.passport(at + 1, count)}</h2>
      <p>
        {W.passportHelp} {at > 0 && W.passportMore}
      </p>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} hidden={i !== at}>
          <PersonFields i={i} person={people[i]} name={i === 0 ? name : ""} required={i === 0} />
        </div>
      ))}
      <div className="easy__turns">
        {/* The keys keep a tap on “Next” from also pressing the button that takes its place. */}
        {isLast ? (
          <button key="in">{W.checkIn}</button>
        ) : (
          <button
            key="next"
            type="button"
            onClick={(event) => {
              // A hidden field can’t say what is wrong with it, so look before going on.
              const fields = event.currentTarget.form!.querySelectorAll<HTMLInputElement>(
                `[name$="-${at}"]`,
              );
              if (![...fields].every((field) => field.reportValidity())) return;
              go(at + 1);
            }}
          >
            {W.next}
          </button>
        )}
        {at > 0 && (
          <button type="button" className="plain" onClick={() => go(at - 1)}>
            {W.back}
          </button>
        )}
      </div>
    </ResultForm>
  );
}
