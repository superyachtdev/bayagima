"use client";

import { useState } from "react";
import type { Result } from "@/app/staff/forms";
import { ResultForm } from "./result-form";

type Start = { to: string; cc: string; subject: string; text: string; answers: string };

/** Goes to a route, because an action takes no large files. */
async function send(_: Result, form: FormData): Promise<Result> {
  try {
    const answer = await fetch("/staff/inbox/own/send", { method: "POST", body: form });
    return (await answer.json()) as Result;
  } catch {
    return { ok: false, message: "We don’t know if it was sent. Look in Sent before you try again." };
  }
}

export function WriteMail({ start }: { start: Start }) {
  const [sent, setSent] = useState("");
  if (sent) {
    return (
      <p className="good" role="status">
        {sent}
      </p>
    );
  }
  return (
    <ResultForm
      action={async (before, form) => {
        const result = await send(before, form);
        if (result?.ok) setSent(result.message);
        return result;
      }}
    >
      <input type="hidden" name="answers" value={start.answers} />
      <label>
        To
        <input name="to" required maxLength={2000} defaultValue={start.to} autoCapitalize="none" autoComplete="off" />
      </label>
      <label>
        Copy to
        <input name="cc" maxLength={2000} defaultValue={start.cc} autoCapitalize="none" autoComplete="off" />
      </label>
      <label>
        Subject
        <input name="subject" maxLength={300} defaultValue={start.subject} />
      </label>
      <label>
        Text
        <textarea name="text" required rows={14} maxLength={100_000} defaultValue={start.text} autoFocus={start.to !== ""} />
      </label>
      <label>
        Files, up to 10 MB together
        <input type="file" name="files" multiple />
      </label>
      <button>Send</button>
    </ResultForm>
  );
}
