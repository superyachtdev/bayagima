/** Plays a film while it is still loading. Made for the files from scripts/pack-film.py. */

type Source = typeof MediaSource;

/** iPhones have their own version of MediaSource, since iOS 17.1. */
function sourceFor(type: string): Source | undefined {
  const { ManagedMediaSource } = window as unknown as {
    ManagedMediaSource?: Source;
  };
  return [ManagedMediaSource, window.MediaSource].find((source) =>
    source?.isTypeSupported(type),
  );
}

export type Stream = {
  url: string;
  add(piece: Uint8Array<ArrayBuffer>): void;
  end(): void;
};

/** Gives nothing when this browser can't do it. Then the whole film has to load first. */
export function streamTo(
  video: HTMLVideoElement,
  type: string,
): Stream | undefined {
  const Source = sourceFor(type);
  if (!Source) return;
  const source = new Source();
  const waiting: Uint8Array<ArrayBuffer>[] = [];
  let buffer: SourceBuffer | undefined;
  let whole = false;

  const next = () => {
    if (!buffer || buffer.updating || source.readyState !== "open") return;
    try {
      const piece = waiting.shift();
      if (piece) buffer.appendBuffer(piece);
      else if (whole) source.endOfStream();
    } catch {
      // The browser has no room for more. The whole film takes over once it is here.
      buffer = undefined;
    }
  };
  source.addEventListener("sourceopen", () => {
    try {
      buffer = source.addSourceBuffer(type);
      buffer.addEventListener("updateend", next);
      next();
    } catch {
      buffer = undefined;
    }
  });

  // Without this, iPhones don't open their version of MediaSource.
  video.disableRemotePlayback = true;
  const url = URL.createObjectURL(source);
  video.src = url;
  return {
    url,
    add(piece) {
      waiting.push(piece);
      next();
    },
    end() {
      whole = true;
      next();
    },
  };
}

/** Loads a file and passes on each piece as it comes. */
export async function load(
  file: string,
  signal: AbortSignal,
  onPiece: (piece: Uint8Array<ArrayBuffer>, got: number, total: number) => void,
) {
  // Low, so that the photos on the screen are not held up by it.
  const response = await fetch(file, { signal, priority: "low" });
  if (!response.ok || !response.body)
    throw new Error(`${file}: ${response.status}`);
  const total = Number(response.headers.get("content-length")) || 0;
  const reader = response.body.getReader();
  for (let got = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return;
    got += value.length;
    onPiece(value, got, total);
  }
}

/**
 * Can the film start now and play to its end without stopping to load? True when the rest will be
 * here, with some room to spare, before it is needed.
 */
export function canStart(
  got: number,
  total: number,
  ms: number,
  filmSeconds: number,
): boolean {
  if (!total || got < 300_000) return got > 0 && got === total;
  const rest = (total - got) / (got / Math.max(ms, 1));
  return rest * 1.25 < filmSeconds * 1000;
}
