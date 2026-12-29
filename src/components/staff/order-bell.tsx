"use client";

import { useEffect, useRef, useState } from "react";

const SEEN = "seen-orders";
/** The alert repeats until someone says they saw it. */
const AGAIN = 4_000;

function readSeen(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    return Array.isArray(kept) ? kept.map(String) : [];
  } catch {
    return [];
  }
}

/** Three loud notes, made here so that there is no sound file to load. */
function ring(audio: AudioContext) {
  [880, 1175, 1568].forEach((pitch, i) => {
    const start = audio.currentTime + i * 0.22;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = "square";
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.5, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.4);
  });
}

/**
 * Rings for new orders until someone at this screen taps “Got it”. Browsers only allow sound
 * after a tap, so it has to be turned on each time the page is opened.
 */
export function OrderBell({ waiting }: { waiting: string[] }) {
  const audio = useRef<AudioContext | null>(null);
  const [on, setOn] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const fresh = waiting.filter((key) => !seen.includes(key));
  const rings = on && fresh.length > 0;

  useEffect(() => {
    if (!rings) return;
    const play = async () => {
      const sound = audio.current;
      if (!sound) return;
      // A phone call or another app can have stopped it.
      if (sound.state !== "running") await sound.resume();
      ring(sound);
    };
    const again = () => void play().catch(() => setOn(false));
    again();
    const timer = setInterval(again, AGAIN);
    return () => clearInterval(timer);
  }, [rings]);

  // Without this the screen goes dark, and new orders are not looked for any more.
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let isOver = false;
    const keep = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await navigator.wakeLock.request("screen");
      if (isOver) void next.release();
      else lock = next;
    };
    const look = () => void keep().catch(() => {});
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      isOver = true;
      document.removeEventListener("visibilitychange", look);
      void lock?.release().catch(() => {});
    };
  }, [on]);

  useEffect(() => () => void audio.current?.close().catch(() => {}), []);

  if (!on) {
    return (
      <div className="bell">
        <p>The sound is off, so new orders come in silently.</p>
        <button
          type="button"
          onClick={() => {
            audio.current ??= new AudioContext();
            void audio.current.resume();
            ring(audio.current);
            setSeen(readSeen());
            setOn(true);
          }}
        >
          Turn the sound on
        </button>
      </div>
    );
  }
  if (!rings) return <p className="bell bell--quiet">The sound is on. Keep this page open.</p>;
  // One order can wait at the kitchen and at the bar.
  const orders = new Set(fresh.map((key) => key.split(":")[0])).size;
  return (
    <div className="bell bell--rings" role="alert">
      <b>{orders === 1 ? "New order" : `${orders} new orders`}</b>
      <button
        type="button"
        onClick={() => {
          const all = [...readSeen(), ...fresh].slice(-200);
          setSeen(all);
          try {
            localStorage.setItem(SEEN, JSON.stringify(all));
          } catch {
            // Then it only remembers until the page is closed.
          }
        }}
      >
        Got it
      </button>
    </div>
  );
}
