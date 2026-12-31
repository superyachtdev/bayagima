"use client";

import { useState, useTransition } from "react";
import { answerGuest, suggestAnswer, translateMessage } from "@/app/staff/message-actions";
import { ResultForm } from "./result-form";

/** Where staff write back. The AI can fill the box, and they read and send it. */
export function AnswerBox({ id, ai, waiting }: { id: number; ai: boolean; waiting: boolean }) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [thinking, start] = useTransition();
  return (
    <ResultForm
      action={async (before, form) => {
        const result = await answerGuest(before, form);
        if (result?.ok) setText("");
        return result;
      }}
    >
      <input type="hidden" name="id" value={id} />
      <label>
        Your answer
        <textarea
          name="text"
          rows={5}
          maxLength={4000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {problem && <p className="bad">{problem}</p>}
      <div className="turns">
        <button>Send</button>
        {ai && (
          <button
            type="button"
            className="plain"
            disabled={thinking}
            onClick={() =>
              start(async () => {
                const draft = await suggestAnswer(id);
                setProblem("problem" in draft ? draft.problem : "");
                if ("text" in draft) setText(draft.text);
              })
            }
          >
            {thinking ? "Thinking…" : "Suggest an answer"}
          </button>
        )}
        {waiting && (
          <button name="do" value="done" className="plain">
            Needs no answer
          </button>
        )}
      </div>
    </ResultForm>
  );
}

/** Shows a message in English below it. */
export function InEnglish({ id, message }: { id: number; message: number }) {
  const [said, setSaid] = useState("");
  const [busy, start] = useTransition();
  if (said) return <p className="talk__also">{said}</p>;
  return (
    <button
      type="button"
      className="plain small"
      disabled={busy}
      onClick={() =>
        start(async () => {
          const answer = await translateMessage(id, message);
          setSaid("text" in answer ? answer.text : answer.problem);
        })
      }
    >
      {busy ? "Translating…" : "In English"}
    </button>
  );
}
