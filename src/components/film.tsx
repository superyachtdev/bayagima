"use client";

import { getImageProps, type StaticImageData } from "next/image";
import { useEffect, useRef, useState } from "react";

/** Phones and upright tablets get an upright cut of the film, everything else the wide one. */
const UPRIGHT = "(max-width: 600px), (max-aspect-ratio: 4/5)";
const HEVC = 'video/mp4; codecs="hvc1.2.4.L150.B0"';

type Props = {
  /** Path without its ending. Needs -wide and -tall, each as .mp4 (H.264) and -hevc.mp4. */
  film: string;
  /** The first frame of each cut, shown until the film plays, or in its place. */
  wide: StaticImageData;
  tall: StaticImageData;
  alt: string;
};

/**
 * A silent film that loops at the top of a page. The first frame is a normal photo, so the page
 * opens as fast as it would without the film. Visitors who ask for less motion or less data
 * keep the photo.
 */
export function Film({ film, wide, tall, alt }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stopped = useRef(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = video.current;
    const box = frame.current;
    const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (!el || !box || connection?.saveData) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const gone = new AbortController();
    const { signal } = gone;
    const cut = window.matchMedia(UPRIGHT).matches ? "tall" : "wide";
    const files = [`${film}-${cut}.mp4`];
    if (el.canPlayType(HEVC)) files.unshift(`${film}-${cut}-hevc.mp4`);
    let url = "";
    let visible = true;

    // Play can be refused, for example in a phone's low power mode. The photo then stays.
    const play = () => {
      if (el.src && visible && !stopped.current) el.play().catch(() => {});
    };

    // Safari only streams from servers that can send part of a file, which Cloudflare's static
    // files cannot. Loading the whole film first works everywhere and loops without a gap.
    const load = async () => {
      const file = files.shift();
      if (!file) return;
      try {
        const response = await fetch(file, { signal });
        if (!response.ok) return;
        const data = await response.blob();
        if (signal.aborted) return;
        URL.revokeObjectURL(url);
        url = URL.createObjectURL(data);
        el.src = url;
        play();
      } catch {
        // No connection, or the visitor has left the page. The photo stays.
      }
    };

    el.addEventListener("error", load, { signal });
    el.addEventListener("playing", () => setReady(true), { signal });
    if (document.readyState === "complete") load();
    else window.addEventListener("load", load, { once: true, signal });

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) play();
      else el.pause();
    });
    observer.observe(box);

    return () => {
      gone.abort();
      observer.disconnect();
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
    };
  }, [film]);

  function toggle() {
    stopped.current = !stopped.current;
    setPaused(stopped.current);
    if (stopped.current) video.current?.pause();
    else video.current?.play().catch(() => {});
  }

  const shared = { alt, sizes: "100vw", loading: "eager", fetchPriority: "high" } as const;
  const { props: upright } = getImageProps({ ...shared, src: tall });
  const { props: still } = getImageProps({ ...shared, src: wide });

  return (
    <div ref={frame} className="opening opening--full">
      <picture>
        <source media={UPRIGHT} srcSet={upright.srcSet} sizes={upright.sizes} />
        {/* eslint-disable-next-line jsx-a11y/alt-text -- alt is in the props */}
        <img {...still} />
      </picture>
      <video ref={video} data-ready={ready} muted loop playsInline aria-hidden="true" />
      {ready && (
        <button
          type="button"
          className="opening__stop"
          aria-label={paused ? "Play the film" : "Pause the film"}
          onClick={toggle}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d={paused ? "M4.5 2.5v11l9-5.5z" : "M4 3h2.6v10H4zM9.4 3H12v10H9.4z"} />
          </svg>
        </button>
      )}
    </div>
  );
}
