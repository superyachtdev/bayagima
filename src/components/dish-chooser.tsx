"use client";

import { useEffect, useRef, useState } from "react";
import { plus, type Choices } from "@/lib/dish";

type Props = {
  name: string;
  choices: Choices;
  words: { add: string; cancel: string; extra: string };
  onAdd: (one: string[], extra: string[]) => void;
  onClose: () => void;
};

/** What guests choose about a dish, such as the size. The first of each list is chosen already. */
export function DishChooser({ name, choices, words, onAdd, onClose }: Props) {
  const box = useRef<HTMLDialogElement>(null);
  const [one, setOne] = useState(() => choices.one.map((list) => list[0].name));
  const [extra, setExtra] = useState<string[]>([]);
  useEffect(() => box.current?.showModal(), []);
  return (
    <dialog ref={box} className="chooser" onClose={onClose} aria-label={name}>
      <h2>{name}</h2>
      {choices.one.map((list, n) => (
        <div key={n} className="chooser__list" role="radiogroup">
          {list.map((option) => (
            <label key={option.name}>
              <input
                type="radio"
                name={`choice-${n}`}
                checked={one[n] === option.name}
                onChange={() => setOne((now) => now.map((o, at) => (at === n ? option.name : o)))}
              />
              {option.name}
              <small>{plus(option)}</small>
            </label>
          ))}
        </div>
      ))}
      {choices.extra.length > 0 && (
        <div className="chooser__list">
          <p>{words.extra}</p>
          {choices.extra.map((option) => (
            <label key={option.name}>
              <input
                type="checkbox"
                checked={extra.includes(option.name)}
                onChange={(event) =>
                  setExtra((now) =>
                    event.target.checked
                      ? [...now, option.name]
                      : now.filter((o) => o !== option.name),
                  )
                }
              />
              {option.name}
              <small>{plus(option)}</small>
            </label>
          ))}
        </div>
      )}
      <div className="chooser__do">
        <button type="button" onClick={() => onAdd(one, extra)}>
          {words.add}
        </button>
        <button type="button" className="plain" onClick={() => box.current?.close()}>
          {words.cancel}
        </button>
      </div>
    </dialog>
  );
}
