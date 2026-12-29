"use client";

import { getImageProps, type StaticImageData } from "next/image";
import { useEffect, useRef, useState } from "react";
import { FilmDrawing } from "@/lib/film-frames";
import { FILM_LOADED } from "./load-ahead";
import { canStart, load, streamTo, type Stream } from "@/lib/film-stream";

/** Phones and upright tablets get an upright cut of the film, everything else the wide one. */
const UPRIGHT = "(max-width: 600px), (max-aspect-ratio: 4/5)";

/** The two kinds of file for each cut. Both are in full quality; the first is newer and smaller. */
const KINDS = {
  wide: {
    hevc: 'video/mp4; codecs="hvc1.2.4.L150.B0"',
    h264: 'video/mp4; codecs="avc1.640032"',
  },
  tall: {
    hevc: 'video/mp4; codecs="hvc1.1.6.L123.B0"',
    h264: 'video/mp4; codecs="avc1.640028"',
  },
};
const SECONDS = 20;

type Props = {
  /** Path without its ending. Needs -wide and -tall, each as .mp4 (H.264) and -hevc.mp4. */
  film: string;
  /** The first frame of each cut, shown until the film plays. */
  wide: StaticImageData;
  tall: StaticImageData;
  alt: string;
};

/** What is on screen, on top of the photo. */
type Showing = "photo" | "stream" | "whole" | "drawing";

/**
 * A silent film that loops at the top of a page, always in full quality. The first frame is a
 * normal photo, so the page opens as fast as it would without the film.
 *
 * - The film starts while it is still loading, as soon as it can play to the end without a stop.
 *   From the second round on, the whole file plays, which loops without a gap. (Safari can't
 *   stream a plain file from Cloudflare, because its static files can't be sent in parts.)
 * - If the browser refuses to start a video, as iPhones do in low power mode, the film is drawn
 *   picture by picture. The first tap or key press tries the real video again.
 * - Visitors who ask their device for less motion keep the photo and get a play button.
 */
export function Film({ film, wide, tall, alt }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const stream = useRef<HTMLVideoElement>(null);
  const whole = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const control = useRef({ play() {}, pause() {} });
  const stopped = useRef(false);
  const [showing, setShowing] = useState<Showing>("photo");
  const [button, setButton] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const box = frame.current;
    const early = stream.current;
    const full = whole.current;
    const paper = canvas.current;
    if (!box || !early || !full || !paper) return;

    const gone = new AbortController();
    const { signal } = gone;
    const cut = window.matchMedia(UPRIGHT).matches ? "tall" : "wide";
    const urls: string[] = [];
    let kind: "hevc" | "h264" = full.canPlayType(KINDS[cut].hevc)
      ? "hevc"
      : "h264";
    let loading: AbortController | undefined;
    let pieces: Uint8Array<ArrayBuffer>[] = [];
    let live: Stream | undefined;
    let drawing: FilmDrawing | undefined;
    let video = early;
    /** Enough of the film is here to start. */
    let enough = false;
    let complete = false;
    let refused = false;
    let moving = false;
    let visible = true;
    let patience = 0;

    // Phones only start a video by itself when it is silent and stays in the page. React sets
    // `muted` too late for some of them.
    for (const el of [early, full]) {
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

    async function begin() {
      loading?.abort();
      const job = new AbortController();
      loading = job;
      pieces = [];
      enough = complete = false;
      video = early!;
      live = refused ? undefined : streamTo(early!, KINDS[cut][kind]);
      if (live) urls.push(live.url);
      const from = performance.now();
      try {
        await load(
          `${film}-${cut}${kind === "hevc" ? "-hevc" : ""}.mp4`,
          job.signal,
          (piece, got, total) => {
            if (job.signal.aborted || signal.aborted) return;
            pieces.push(piece);
            live?.add(piece);
            drawing?.add(piece);
            if (
              !enough &&
              canStart(got, total, performance.now() - from, SECONDS)
            ) {
              enough = true;
              play();
            }
          },
        );
      } catch {
        // No connection. The photo stays, and coming back to the page tries again.
        if (loading === job && !moving) loading = undefined;
        return;
      }
      if (job.signal.aborted || signal.aborted) return;
      enough = complete = true;
      live?.end();
      drawing?.end();
      window.dispatchEvent(new Event(FILM_LOADED));
      const url = URL.createObjectURL(new Blob(pieces, { type: "video/mp4" }));
      urls.push(url);
      full!.src = url;
      if (!moving) {
        // The early start didn't work out here, or everything came at once.
        if (!live || early!.error) video = full!;
        play();
      }
    }

    /** The browser won't start a video by itself, so draw the film. */
    function draw() {
      if (moving || !wanted()) return;
      refused = true;
      if (!drawing) {
        drawing = new FilmDrawing(paper!, {
          start: () => !moving && show("drawing"),
          // Too old a browser. The photo stays until the first tap.
          fail: () => {},
        });
        if (kind === "h264") {
          pieces.forEach((piece) => drawing!.add(piece));
          if (complete) drawing.end();
        } else {
          kind = "h264";
          begin();
        }
      } else if (drawing.started) show("drawing");
      if (enough) drawing.play();
    }

    function start(el: HTMLVideoElement) {
      el.play().catch((error: Error) => {
        // Anything else means we paused it ourselves, or the file is at fault.
        if (error.name !== "NotAllowedError") return;
        moving = false;
        draw();
      });
    }

    function play() {
      if (!wanted()) return;
      if (!loading) return void begin();
      if (!enough) return;
      if (refused) {
        if (complete) {
          video = full!;
          start(full!);
        }
        if (!moving) draw();
        return;
      }
      start(video);
      // Some browsers neither play nor say no.
      clearTimeout(patience);
      patience = window.setTimeout(
        () => video.readyState > 2 && video.paused && draw(),
        2500,
      );
    }

    function pause() {
      clearTimeout(patience);
      early!.pause();
      full!.pause();
      drawing?.pause();
    }

    // Ask early if this browser starts videos by itself, so the other way loses no time.
    early.addEventListener(
      "loadeddata",
      () => {
        if (enough || refused || !wanted()) return;
        early.play().then(
          () => !enough && early.pause(),
          (error: Error) => error.name === "NotAllowedError" && draw(),
        );
      },
      { signal },
    );
    early.addEventListener(
      "playing",
      () => {
        if (!enough || refused) return;
        moving = true;
        show("stream");
      },
      { signal },
    );
    early.addEventListener(
      "ended",
      () => {
        video = full;
        play();
      },
      { signal },
    );
    full.addEventListener(
      "playing",
      () => {
        moving = true;
        drawing?.pause();
        if (!wanted()) full.pause();
        show("whole");
      },
      { signal },
    );
    // If the browser had no room for the whole stream, the whole file goes on from there.
    early.addEventListener(
      "waiting",
      () => {
        window.setTimeout(() => {
          if (
            signal.aborted ||
            !complete ||
            video !== early ||
            early.readyState > 2
          )
            return;
          full.currentTime = early.currentTime;
          video = full;
          play();
        }, 1000);
      },
      { signal },
    );
    early.addEventListener(
      "error",
      () => {
        // Leaving the page empties the video, which also counts as an error.
        if (signal.aborted || !early.getAttribute("src")) return;
        video = full;
        moving = false;
        if (complete) play();
      },
      { signal },
    );
    full.addEventListener(
      "error",
      () => {
        if (signal.aborted || !full.getAttribute("src") || kind === "h264")
          return;
        kind = "h264";
        moving = false;
        begin();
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
      if (stopped.current && !loading) {
        setPaused(true);
        setButton(true);
      }
      if (visible) play();
      else pause();
    });
    control.current = { play, pause };
    stopped.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    observer.observe(box);

    return () => {
      gone.abort();
      loading?.abort();
      clearTimeout(patience);
      observer.disconnect();
      drawing?.close();
      for (const el of [early, full]) {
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
      <canvas
        ref={canvas}
        data-on={showing === "drawing" || undefined}
        aria-hidden="true"
      />
      <video
        ref={stream}
        data-on={showing === "stream" || showing === "whole" || undefined}
        muted
        playsInline
        aria-hidden="true"
      />
      <video
        ref={whole}
        className="opening__whole"
        data-on={showing === "whole" || undefined}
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
