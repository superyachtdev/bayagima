/**
 * Plays a small film by drawing it picture by picture. Some phones and computers refuse to start
 * a video by themselves, most of all in low power mode. That rule is about <video>, so the home
 * page draws the same film on a canvas instead until the video is allowed to play.
 *
 * Reads only the plain files we make for this: one H.264 track, a steady frame rate, no B-frames.
 * The README says how to make them.
 */

type Film = {
  codec: string;
  description: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  /** Milliseconds each picture stays on screen. */
  every: number;
  pictures: { key: boolean; data: Uint8Array<ArrayBuffer> }[];
};

export function readFilm(file: ArrayBuffer): Film {
  const view = new DataView(file);
  const u32 = (at: number) => view.getUint32(at);

  /** Where the contents of a box start and end. The path goes from outer to inner box. */
  function box(
    path: string[],
    from = 0,
    to = file.byteLength,
  ): [number, number] {
    for (let at = from; at + 8 <= to;) {
      const size = u32(at);
      const name = String.fromCharCode(...new Uint8Array(file, at + 4, 4));
      if (size < 8) break;
      if (name === path[0]) {
        const inside: [number, number] = [at + 8, at + size];
        return path.length === 1 ? inside : box(path.slice(1), ...inside);
      }
      at += size;
    }
    throw new Error(`No ${path[0]} in the film`);
  }

  const media = box(["moov", "trak", "mdia"]);
  const table = box(["minf", "stbl"], ...media);
  const [header] = box(["mdhd"], ...media);
  if (view.getUint8(header) !== 0) throw new Error("Unknown film header");
  const timescale = u32(header + 12);
  const [times] = box(["stts"], ...table);
  const every = (u32(times + 12) / timescale) * 1000;

  // The sample description holds one avc1 entry: 78 bytes of its own, then the avcC box.
  const [describe] = box(["stsd"], ...table);
  const [entry, entryEnd] = box(["avc1"], describe + 8, table[1]);
  const width = view.getUint16(entry + 24);
  const height = view.getUint16(entry + 26);
  const [config, configEnd] = box(["avcC"], entry + 78, entryEnd);
  const description = new Uint8Array(file, config, configEnd - config);
  const codec =
    "avc1." +
    [...description.slice(1, 4)]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");

  const [keys] = box(["stss"], ...table);
  const isKey = new Set(
    Array.from({ length: u32(keys + 4) }, (_, i) => u32(keys + 8 + i * 4) - 1),
  );
  const [sizes] = box(["stsz"], ...table);
  const [chunks] = box(["stco"], ...table);
  const [runs] = box(["stsc"], ...table);
  const pictures: Film["pictures"] = [];
  const count = u32(sizes + 8);
  let run = 0;
  for (let chunk = 0; chunk < u32(chunks + 4); chunk++) {
    // Each run says how many pictures its chunks hold, until the next run starts.
    if (run + 1 < u32(runs + 4) && u32(runs + 8 + (run + 1) * 12) === chunk + 1)
      run++;
    let at = u32(chunks + 8 + chunk * 4);
    for (
      let n = u32(runs + 12 + run * 12);
      n > 0 && pictures.length < count;
      n--
    ) {
      const i = pictures.length;
      const size = u32(sizes + 4) || u32(sizes + 12 + i * 4);
      pictures.push({
        key: isKey.has(i),
        data: new Uint8Array(file, at, size),
      });
      at += size;
    }
  }
  return { codec, description, width, height, every, pictures };
}

export type Drawing = { play(): void; pause(): void; close(): void };

/** Draws the film in a loop. `onFail` is called at most once, and nothing is drawn after it. */
export function drawFilm(
  canvas: HTMLCanvasElement,
  file: ArrayBuffer,
  { onStart, onFail }: { onStart: () => void; onFail: () => void },
): Drawing {
  let decoder: VideoDecoder | undefined;
  let waiting: VideoFrame[] = [];
  let playing = false;
  let closed = false;
  let next = 0;
  let sent = 0;
  let got = 0;
  let drawn = 0;
  let due = 0;
  let timer = 0;
  let firstTry = 0;

  function close() {
    closed = true;
    cancelAnimationFrame(timer);
    waiting.forEach((picture) => picture.close());
    waiting = [];
    if (decoder && decoder.state !== "closed") decoder.close();
  }
  function fail() {
    if (closed) return;
    close();
    onFail();
  }

  let film: Film;
  let paint: CanvasRenderingContext2D;
  function open() {
    film = readFilm(file);
    canvas.width = film.width;
    canvas.height = film.height;
    paint = canvas.getContext("2d", { alpha: false })!;
    decoder = new VideoDecoder({
      output(picture) {
        got++;
        if (closed) picture.close();
        else waiting.push(picture);
      },
      error: fail,
    });
    decoder.configure({
      codec: film.codec,
      description: film.description,
      codedWidth: film.width,
      codedHeight: film.height,
      optimizeForLatency: true,
    });
  }

  function tick(now: number) {
    if (closed || !playing) return;
    timer = requestAnimationFrame(tick);
    try {
      // A few pictures ahead, so memory stays small.
      while (waiting.length < 4 && sent - got < 12) {
        const { key, data } = film.pictures[next];
        const timestamp = Math.round(sent * film.every * 1000);
        decoder!.decode(
          new EncodedVideoChunk({
            type: key ? "key" : "delta",
            timestamp,
            data,
          }),
        );
        next = (next + 1) % film.pictures.length;
        sent++;
      }
      if (!drawn) {
        firstTry ||= now;
        if (now - firstTry > 3000) return fail();
      }
      if (now < due || !waiting.length) return;
      const picture = waiting.shift()!;
      paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
      picture.close();
      // Keep the rhythm, but don't rush to catch up after a pause.
      due = Math.max(due + film.every, now - film.every);
      if (++drawn === 1) onStart();
    } catch {
      fail();
    }
  }

  return {
    play() {
      if (closed || playing) return;
      try {
        if (!decoder) open();
      } catch {
        return fail();
      }
      playing = true;
      timer = requestAnimationFrame(tick);
    },
    pause() {
      playing = false;
      cancelAnimationFrame(timer);
    },
    close,
  };
}
