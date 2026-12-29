/**
 * Plays the film by drawing it picture by picture. Some phones and computers refuse to start a
 * video by themselves, most of all in low power mode. That rule is about <video>, so the home
 * page draws the same film on a canvas instead. The pictures are the full-quality ones.
 *
 * Reads only the files made by scripts/pack-film.py, in H.264.
 */

export type Track = {
  codec: string;
  description: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
};
/** Times are in microseconds, as the decoder wants them. */
export type Picture = {
  key: boolean;
  time: number;
  data: Uint8Array<ArrayBuffer>;
};

/** Takes the film in pieces of any size and gives out the pictures that are complete. */
export class FilmReader {
  track?: Track;
  pictures: Picture[] = [];
  /** When the last picture ends, in microseconds. */
  length = 0;

  #rest = new Uint8Array(0);
  #timescale = 1;
  #next: { key: boolean; time: number; at: number; size: number }[] = [];

  add(piece: Uint8Array) {
    const all = new Uint8Array(this.#rest.length + piece.length);
    all.set(this.#rest);
    all.set(piece, this.#rest.length);
    const view = new DataView(all.buffer);

    let at = 0;
    while (at + 8 <= all.length) {
      const size = view.getUint32(at);
      if (size < 8) throw new Error("Not a film");
      if (at + size > all.length) break;
      const name = nameAt(view, at);
      if (name === "moov") this.#header(view, at + 8, at + size);
      if (name === "moof") this.#list(view, at, at + size);
      if (name === "mdat") {
        // The list gives places counted from its own start; it was turned to this box's start.
        for (const { key, time, at: from, size: length } of this.#next) {
          const start = at + from;
          this.pictures.push({
            key,
            time,
            data: all.slice(start, start + length),
          });
        }
        this.#next = [];
      }
      at += size;
    }
    this.#rest = all.slice(at);
  }

  #header(view: DataView, from: number, to: number) {
    const media = find(view, ["trak", "mdia"], from, to);
    const [times] = find(view, ["mdhd"], ...media);
    this.#timescale = view.getUint32(
      times + (view.getUint8(times) === 1 ? 20 : 12),
    );
    // The description holds one avc1 entry: 78 bytes of its own, then the avcC box.
    const [describe, end] = find(view, ["minf", "stbl", "stsd"], ...media);
    const [entry, entryEnd] = find(view, ["avc1"], describe + 8, end);
    const [config, configEnd] = find(view, ["avcC"], entry + 78, entryEnd);
    const description = new Uint8Array(
      view.buffer.slice(config, configEnd) as ArrayBuffer,
    );
    const hex = [...description.slice(1, 4)].map((n) =>
      n.toString(16).padStart(2, "0"),
    );
    this.track = {
      codec: `avc1.${hex.join("")}`,
      description,
      width: view.getUint16(entry + 24),
      height: view.getUint16(entry + 26),
    };
  }

  #list(view: DataView, start: number, end: number) {
    const part = find(view, ["traf"], start + 8, end);

    // What holds for every picture in this part, unless its own row says otherwise.
    let [at] = find(view, ["tfhd"], ...part);
    const given = view.getUint32(at) & 0xffffff;
    at += 8;
    if (given & 0x1) at += 8;
    if (given & 0x2) at += 4;
    const usual = { duration: 0, size: 0, flags: 0 };
    if (given & 0x8) usual.duration = view.getUint32((at += 4) - 4);
    if (given & 0x10) usual.size = view.getUint32((at += 4) - 4);
    if (given & 0x20) usual.flags = view.getUint32((at += 4) - 4);

    const [clock] = find(view, ["tfdt"], ...part);
    let time =
      view.getUint8(clock) === 1
        ? Number(view.getBigUint64(clock + 4))
        : view.getUint32(clock + 4);

    [at] = find(view, ["trun"], ...part);
    const has = view.getUint32(at) & 0xffffff;
    const count = view.getUint32(at + 4);
    at += 8;
    let place = view.getInt32(at) - (end - start);
    at += 4;
    const first = has & 0x4 ? view.getUint32((at += 4) - 4) : undefined;
    for (let n = 0; n < count; n++) {
      const duration =
        has & 0x100 ? view.getUint32((at += 4) - 4) : usual.duration;
      const size = has & 0x200 ? view.getUint32((at += 4) - 4) : usual.size;
      const own = has & 0x400 ? view.getUint32((at += 4) - 4) : usual.flags;
      const shift = has & 0x800 ? view.getInt32((at += 4) - 4) : 0;
      const flags = n === 0 && first !== undefined ? first : own;
      this.#next.push({
        key: !(flags & 0x10000),
        time: Math.round(((time + shift) / this.#timescale) * 1e6),
        at: place,
        size,
      });
      place += size;
      time += duration;
    }
    this.length = Math.round((time / this.#timescale) * 1e6);
  }
}

function nameAt(view: DataView, at: number) {
  return String.fromCharCode(...[4, 5, 6, 7].map((n) => view.getUint8(at + n)));
}

/** Where the contents of a box start and end. The path goes from outer to inner box. */
function find(
  view: DataView,
  path: string[],
  from: number,
  to: number,
): [number, number] {
  for (let at = from; at + 8 <= to;) {
    const size = view.getUint32(at);
    if (size < 8) break;
    if (nameAt(view, at) === path[0]) {
      const inside: [number, number] = [at + 8, at + size];
      return path.length === 1 ? inside : find(view, path.slice(1), ...inside);
    }
    at += size;
  }
  throw new Error(`No ${path[0]} in the film`);
}

/** Draws a film in a loop. After `onFail` nothing more is drawn. */
export class FilmDrawing {
  #canvas: HTMLCanvasElement;
  #onStart: () => void;
  #onFail: () => void;
  #reader = new FilmReader();
  #whole = false;
  #decoder?: VideoDecoder;
  #ready: VideoFrame[] = [];
  #playing = false;
  #closed = false;
  #next = 0;
  #loops = 0;
  #sent = 0;
  #got = 0;
  #drawn = 0;
  /** The moment on the page's clock, in microseconds, that is the start of the film. */
  #start = NaN;
  #timer = 0;
  #since = 0;

  constructor(
    canvas: HTMLCanvasElement,
    on: { start: () => void; fail: () => void },
  ) {
    this.#canvas = canvas;
    this.#onStart = on.start;
    this.#onFail = on.fail;
  }

  /** At least one picture has been drawn, and more can follow. */
  get started() {
    return this.#drawn > 0 && !this.#closed;
  }

  add(piece: Uint8Array) {
    if (this.#closed) return;
    try {
      this.#reader.add(piece);
    } catch {
      this.#fail();
    }
  }

  /** The whole film is here, so it can start again at the end. */
  end() {
    this.#whole = true;
  }

  play() {
    if (this.#closed || this.#playing) return;
    if (typeof VideoDecoder === "undefined") return this.#fail();
    this.#playing = true;
    this.#start = NaN;
    this.#since = 0;
    this.#timer = requestAnimationFrame(this.#tick);
  }

  pause() {
    this.#playing = false;
    cancelAnimationFrame(this.#timer);
  }

  close() {
    this.pause();
    this.#closed = true;
    this.#ready.forEach((picture) => picture.close());
    this.#ready = [];
    if (this.#decoder && this.#decoder.state !== "closed")
      this.#decoder.close();
  }

  #fail = () => {
    if (this.#closed) return;
    this.close();
    this.#onFail();
  };

  #open({ codec, description, width, height }: Track) {
    this.#canvas.width = width;
    this.#canvas.height = height;
    this.#decoder = new VideoDecoder({
      output: (picture) => {
        this.#got++;
        if (this.#closed) picture.close();
        else this.#ready.push(picture);
      },
      error: this.#fail,
    });
    this.#decoder.configure({
      codec,
      description,
      codedWidth: width,
      codedHeight: height,
    });
  }

  /** Keeps a few pictures ready, and no more, because each one takes a lot of memory. */
  #feed() {
    const { pictures, length } = this.#reader;
    while (this.#ready.length < 5 && this.#sent - this.#got < 14) {
      if (this.#next === pictures.length) {
        if (!this.#whole) return;
        this.#next = 0;
        this.#loops++;
      }
      const { key, time, data } = pictures[this.#next++];
      const timestamp = time + this.#loops * length;
      this.#decoder!.decode(
        new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp, data }),
      );
      this.#sent++;
    }
  }

  #tick = (now: number) => {
    if (this.#closed || !this.#playing) return;
    this.#timer = requestAnimationFrame(this.#tick);
    try {
      if (!this.#decoder) {
        if (!this.#reader.track || !this.#reader.pictures.length) return;
        this.#open(this.#reader.track);
      }
      this.#feed();
      this.#since ||= now;
      if (!this.#drawn && now - this.#since > 4000) return this.#fail();
      if (!this.#ready.length) return;

      const clock = now * 1000;
      // After a pause, or when the next pictures came late, go on from the picture we have.
      const late =
        clock - this.#start - this.#ready[this.#ready.length - 1].timestamp;
      if (Number.isNaN(this.#start) || late > 250_000) {
        this.#start = clock - this.#ready[0].timestamp;
      }
      const due = clock - this.#start;
      if (this.#ready[0].timestamp > due) return;
      // A screen that shows fewer pictures a second skips some, so the film keeps its speed.
      while (this.#ready.length > 1 && this.#ready[1].timestamp <= due)
        this.#ready.shift()!.close();
      const picture = this.#ready.shift()!;
      this.#canvas
        .getContext("2d", { alpha: false })!
        .drawImage(picture, 0, 0, this.#canvas.width, this.#canvas.height);
      picture.close();
      if (++this.#drawn === 1) this.#onStart();
    } catch {
      this.#fail();
    }
  };
}
