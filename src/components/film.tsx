"use client";

import { getImageProps, type StaticImageData } from "next/image";
import { useEffect, useRef, useState } from "react";
import { drawFilm, type Drawing } from "@/lib/film-frames";

/** Phones and upright tablets get an upright cut of the film, everything else the wide one. */
const UPRIGHT = "(max-width: 600px), (max-aspect-ratio: 4/5)";
const HEVC = 'video/mp4; codecs="hvc1.2.4.L150.B0"';

type Props = {
  /**
   * Path without its ending. Needs -wide and -tall, each as -light.mp4 (small, starts first),
   * .mp4 (H.264), -hevc.mp4 and .webp (last resort).
   */
  film: string;
  /** The first frame of each cut, shown until the film moves. */
  wide: StaticImageData;
  tall: StaticImageData;
  alt: string;
};

type Connection = { saveData?: boolean; effectiveType?: string };

/** What is on screen. Each one covers the photo below it. */
type Showing = "photo" | "light" | "full" | "drawing" | "picture";

/**
 * A silent film that loops at the top of a page. The first frame is a normal photo, so the page
 * opens as fast as it would without the film. Then, in this order:
 *
 * 1. A small version starts as soon as it is here, and the full one takes over from it.
 * 2. If the browser refuses to start a video, as iPhones do in low power mode, the small version
 *    is drawn picture by picture. The first tap or key press tries the real video again.
 * 3. If it can't be drawn either, a moving picture (.webp) is shown.
 *
 * Visitors who ask their device for less motion keep the photo and get a play button.
 */
export function Film({ film, wide, tall, alt }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLVideoElement>(null);
  const full = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const control = useRef({ play() {}, pause() {} });
  const stopped = useRef(false);
  const [showing, setShowing] = useState<Showing>("photo");
  const [button, setButton] = useState(false);
  const [paused, setPaused] = useState(false);
  const [picture, setPicture] = useState("");

  useEffect(() => {
    const box = frame.current;
    const small = light.current;
    const large = full.current;
    const paper = canvas.current;
    if (!box || !small || !large || !paper) return;

    const gone = new AbortController();
    const { signal } = gone;
    const { connection } = navigator as Navigator & { connection?: Connection };
    const cut = window.matchMedia(UPRIGHT).matches ? "tall" : "wide";
    const urls: string[] = [];
    let video = small;
    let data: ArrayBuffer | undefined;
    let drawing: Drawing | undefined;
    let standIn: Showing | undefined;
    let started = false;
    let upgrading = false;
    let moving = false;
    let visible = true;
    let patience = 0;

    // Phones only start a video by itself when it is silent and stays in the page. React sets
    // `muted` too late for some of them.
    for (const el of [small, large]) {
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
    }

    const wanted = () =>
      visible && !stopped.current && !document.hidden && !signal.aborted;

    function show(what: Showing) {
      if (signal.aborted) return;
      setShowing(what);
      setButton(true);
    }

    function draw() {
      if (!data || !paper || moving || !wanted()) return;
      drawing ??= drawFilm(paper, data, {
        onStart: () => {
          standIn = "drawing";
          if (!moving) show(standIn);
        },
        onFail: () => {
          if (signal.aborted) return;
          standIn = "picture";
          setPicture(`${film}-${cut}.webp`);
          if (!moving) show(standIn);
        },
      });
      drawing.play();
      if (standIn) show(standIn);
    }

    function play() {
      if (!wanted()) return;
      if (!started) return void start();
      if (!video.src) return;
      video.play().catch((error: Error) => {
        // Anything else means we paused it ourselves, or the file is at fault.
        if (error.name === "NotAllowedError") {
          moving = false;
          draw();
        }
      });
      if (moving) return;
      if (drawing) drawing.play();
      // Some browsers neither play nor say no.
      clearTimeout(patience);
      patience = window.setTimeout(draw, 1500);
    }

    function pause() {
      clearTimeout(patience);
      small!.pause();
      large!.pause();
      drawing?.pause();
    }

    // Safari only streams from servers that can send part of a file, which Cloudflare's static
    // files cannot. Loading a whole film first works everywhere and loops without a gap.
    async function get(file: string) {
      const response = await fetch(file, { signal });
      if (!response.ok) throw new Error(`${file}: ${response.status}`);
      return response.arrayBuffer();
    }
    function put(el: HTMLVideoElement, bytes: ArrayBuffer) {
      const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
      urls.push(url);
      el.src = url;
    }

    async function start() {
      started = true;
      try {
        data = await get(`${film}-${cut}-light.mp4`);
        if (signal.aborted) return;
        put(small!, data);
        play();
      } catch {
        // No connection. The photo stays, and coming back to the page tries again.
        started = false;
      }
    }

    async function upgrade() {
      const slow =
        connection?.effectiveType && connection.effectiveType !== "4g";
      if (upgrading || connection?.saveData || slow) return;
      upgrading = true;
      const files = [`${film}-${cut}.mp4`];
      if (large!.canPlayType(HEVC)) files.unshift(`${film}-${cut}-hevc.mp4`);
      const next = async () => {
        const file = files.shift();
        if (!file) return;
        try {
          const bytes = await get(file);
          if (!signal.aborted) put(large!, bytes);
        } catch {
          // The small version keeps playing.
        }
      };
      large!.addEventListener("error", next, { signal });
      large!.addEventListener(
        "canplay",
        () => {
          // Join the small version where it is, so the change is hard to see.
          large!.currentTime = small!.currentTime;
          if (wanted()) large!.play().catch(() => {});
          else video = large!;
        },
        { signal, once: true },
      );
      await next();
    }

    small.addEventListener(
      "playing",
      () => {
        if (video !== small) return;
        clearTimeout(patience);
        moving = true;
        drawing?.pause();
        show("light");
        upgrade();
      },
      { signal },
    );
    large.addEventListener(
      "playing",
      () => {
        clearTimeout(patience);
        moving = true;
        video = large;
        drawing?.pause();
        if (!wanted()) large.pause();
        show("full");
        // After the full version has faded in.
        window.setTimeout(() => small.pause(), 800);
      },
      { signal },
    );

    // A phone can stop the film while its owner is in another app, or when the battery gets low.
    document.addEventListener("visibilitychange", play, { signal });
    window.addEventListener("pageshow", play, { signal });
    for (const press of ["touchend", "click", "keydown"]) {
      document.addEventListener(press, () => !moving && play(), {
        signal,
        passive: true,
      });
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (stopped.current && !started) {
        setPaused(true);
        setButton(true);
      }
      if (visible) play();
      else pause();
    });
    control.current = { play, pause };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stopped.current = true;
    }
    observer.observe(box);

    return () => {
      gone.abort();
      clearTimeout(patience);
      observer.disconnect();
      drawing?.close();
      for (const el of [small, large]) {
        el.removeAttribute("src");
        el.load();
      }
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [film]);

  function toggle() {
    stopped.current = !stopped.current;
    setPaused(stopped.current);
    if (stopped.current) control.current.pause();
    else control.current.play();
  }

  const shared = {
    alt,
    sizes: "100vw",
    loading: "eager",
    fetchPriority: "high",
  } as const;
  const { props: upright } = getImageProps({ ...shared, src: tall });
  const { props: still } = getImageProps({ ...shared, src: wide });

  return (
    <div ref={frame} className="opening opening--full">
      <picture>
        <source media={UPRIGHT} srcSet={upright.srcSet} sizes={upright.sizes} />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- alt is in the props */}
        <img {...still} />
      </picture>
      {/* A moving picture can't be paused, so it is taken away and the photo shows. */}
      {picture && showing === "picture" && !paused && (
        // eslint-disable-next-line @next/next/no-img-element -- must stay as it is to move
        <img className="opening__moving" data-on src={picture} alt="" />
      )}
      <canvas
        ref={canvas}
        data-on={showing === "drawing" || undefined}
        aria-hidden="true"
      />
      <video
        ref={light}
        data-on={showing === "light" || showing === "full" || undefined}
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      <video
        ref={full}
        data-on={showing === "full" || undefined}
        muted
        loop
        playsInline
        aria-hidden="true"
      />
      {button && (
        <button
          type="button"
          className="opening__stop"
          aria-label={paused ? "Play the film" : "Pause the film"}
          onClick={toggle}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path
              d={
                paused
                  ? "M4.5 2.5v11l9-5.5z"
                  : "M4 3h2.6v10H4zM9.4 3H12v10H9.4z"
              }
            />
          </svg>
        </button>
      )}
    </div>
  );
}
