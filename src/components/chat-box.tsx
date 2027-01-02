"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { site } from "@/content/site";

const WHATSAPP =
  "M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z";
const KEY =
  "M7.5 7a5 5 0 1 0 4.6 7H15v3h3v-3h3v-3.5h-8.9A5 5 0 0 0 7.5 7zm0 3.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z";

const QUESTION =
  "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 11v2h2v-2zm1-8a3.5 3.5 0 0 0-3.5 3.5h2A1.5 1.5 0 1 1 12 12h-1v2h2v-.2A3.5 3.5 0 0 0 12 7z";

type Talk = { /** Null for a question without a booking. */ reference: string | null; list: { id: number; isOurs: boolean; text: string; at: number }[] };
type Problem = "wrong" | "locked" | "busy" | "full" | "failed";
type Said = { talk?: Talk | null; problem?: Problem };

/** How often an open chat looks for our answer. */
const LOOK_EVERY = 12_000;

const ask = async (what?: object): Promise<Said> => {
  try {
    const answer = await fetch("/chat", {
      cache: "no-store",
      ...(what && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(what),
      }),
    });
    return answer.ok ? ((await answer.json()) as Said) : { problem: "failed" };
  } catch {
    return { problem: "failed" };
  }
};

const PROBLEMS: Record<Problem, string> = {
  wrong:
    "We can’t find a booking with that email and reference. Please check both. If you booked on Airbnb, please write to us there.",
  locked: "That was too many tries. Please wait 15 minutes, or email or call us.",
  busy: "That was a bit fast. Please wait a minute and try again.",
  full: "We have your messages and will answer soon. You can write again after that.",
  failed: "That didn’t reach us. Please try again.",
};

/** The first choice, a question from anyone, or the way to the chat of a booking. */
export type Step = "ways" | "ask" | "booking";

/** What "Message us" opens: WhatsApp, a question, or the chat about a booking. */
export function ChatBox({ close, first }: { close: () => void; first: Step }) {
  const [step, setStep] = useState(first);
  /** Undefined until we know whether this browser has a chat open. */
  const [talk, setTalk] = useState<Talk | null>();
  const [problem, setProblem] = useState<Problem>();
  const [isBusy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLUListElement>(null);
  const inTalk = !!talk;
  /** Goes up with everything we ask for, so that a slow look never covers a newer answer. */
  const turn = useRef(0);

  useEffect(() => {
    const look = async () => {
      const mine = ++turn.current;
      const said = await ask();
      if (mine === turn.current && said.talk !== undefined) setTalk(said.talk);
    };
    if (!inTalk) {
      void look();
      return;
    }
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void look();
    }, LOOK_EVERY);
    return () => clearInterval(timer);
  }, [inTalk]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  // Each step starts at its title, for people who listen to the page or use the keyboard.
  useEffect(() => title.current?.focus({ preventScroll: true }), [step, inTalk]);
  const last = talk?.list.at(-1)?.id;
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [last]);

  const send = async (what: object): Promise<Said> => {
    setBusy(true);
    setProblem(undefined);
    turn.current++;
    const said = await ask(what);
    turn.current++;
    if (said.talk !== undefined) setTalk(said.talk);
    setProblem(said.problem);
    setBusy(false);
    return said;
  };
  const begin = (event: FormEvent<HTMLFormElement>, how: "open" | "ask") => {
    event.preventDefault();
    void send({ do: how, ...Object.fromEntries(new FormData(event.currentTarget)) });
  };
  const write = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get("text") ?? "").trim();
    if (!text) return;
    const said = await send({ do: "send", text });
    if (!said.problem && said.talk) form.reset();
  };
  const leave = async () => {
    const said = await send({ do: "leave" });
    if (!said.problem) setStep("ways");
  };

  const wrong = problem && <p role="alert">{PROBLEMS[problem]}</p>;
  const heading = (text: string) => (
    <h2 ref={title} tabIndex={-1}>
      {text}
    </h2>
  );
  const foot = (go: string) => (
    <div className="chatbox__foot">
      <button
        type="button"
        className="chatbox__back"
        onClick={() => {
          setProblem(undefined);
          setStep("ways");
        }}
      >
        Back
      </button>
      <button className="go" disabled={isBusy}>
        {go}
      </button>
    </div>
  );
  return (
    <section
      id="chat"
      className="chatbox"
      role="dialog"
      aria-label="Message us"
    >
      {talk ? (
        <>
          {heading("Write to us")}
          <p>
            {talk.reference && `Booking ${talk.reference}. `}We answer here, and by email.
          </p>
          {talk.list.length > 0 && (
            <ul className="talk" translate="no" ref={end} tabIndex={0} aria-label="Messages" aria-live="polite">
              {talk.list.map((m) => (
                <li key={m.id} className={m.isOurs ? "talk__us" : undefined}>
                  <p>{m.text}</p>
                  <small>
                    {m.isOurs ? "Bayagima" : "You"},{" "}
                    {new Date(m.at).toLocaleString("en-GB", {
                      timeZone: "Asia/Colombo",
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </small>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={write}>
            <label>
              Your message
              <textarea name="text" rows={2} required maxLength={4000} />
            </label>
            {wrong}
            <div className="chatbox__foot">
              <button type="button" className="chatbox__back" disabled={isBusy} onClick={leave}>
                Leave this chat
              </button>
              <button className="go" disabled={isBusy}>
                Send
              </button>
            </div>
          </form>
        </>
      ) : step === "ask" ? (
        <>
          {heading("Ask us anything")}
          <p>We answer here, and by email.</p>
          <form onSubmit={(event) => begin(event, "ask")}>
            <label>
              Your name
              <input name="name" required maxLength={120} autoComplete="name" />
            </label>
            <label>
              Email
              <input name="email" type="email" required maxLength={200} autoComplete="email" />
            </label>
            <label>
              Your question
              <textarea name="text" rows={3} required maxLength={4000} />
            </label>
            <div className="trap" aria-hidden="true">
              <input name="website" tabIndex={-1} autoComplete="off" aria-label="Leave this empty" />
            </div>
            {wrong}
            {foot("Send")}
          </form>
        </>
      ) : step === "booking" ? (
        <>
          {heading("Your booking")}
          <p>Both are in your confirmation email.</p>
          <form onSubmit={(event) => begin(event, "open")}>
            <label>
              Email
              <input name="email" type="email" required maxLength={200} autoComplete="email" />
            </label>
            <label>
              Booking reference
              <input
                name="reference"
                required
                maxLength={40}
                placeholder=" "
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
            {wrong}
            {foot("Open chat")}
          </form>
        </>
      ) : (
        <>
          {heading("Message us")}
          <div className="chatbox__ways">
            {site.whatsapp && (
              <a href={site.whatsapp} target="_blank" rel="noopener">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={WHATSAPP} />
                </svg>
                <span>
                  <span>WhatsApp</span>
                  <small>For any question</small>
                </span>
              </a>
            )}
            <button type="button" onClick={() => setStep("ask")}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={QUESTION} />
              </svg>
              <span>
                <span>Ask a question</span>
                <small>Without a booking</small>
              </span>
            </button>
            <button type="button" onClick={() => setStep("booking")}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={KEY} />
              </svg>
              <span>
                <span>I have a booking</span>
                <small>Chat with us here</small>
              </span>
            </button>
          </div>
        </>
      )}
    </section>
  );
}
