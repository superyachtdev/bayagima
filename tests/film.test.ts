import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { FilmReader } from "@/lib/film-frames";
import { canStart } from "@/lib/film-stream";

test.each([
  ["tall", 960, 1200, 600],
  ["wide", 1920, 960, 1200],
])(
  "the %s film can be drawn picture by picture",
  (cut, width, height, count) => {
    const bytes = readFileSync(`public/film/villa-5-${cut}.mp4`);
    const film = new FilmReader();
    // In pieces that end anywhere, as they come from the network.
    for (let at = 0; at < bytes.length; at += 70_001)
      film.add(bytes.subarray(at, at + 70_001));

    expect(film.track).toMatchObject({ width, height });
    expect(film.track?.codec).toBe(
      cut === "tall" ? "avc1.640028" : "avc1.640032",
    );
    expect(film.pictures).toHaveLength(count);
    expect(film.pictures[0]).toMatchObject({ key: true, time: 0 });
    expect(film.length / 1e6).toBeCloseTo(20.02, 1);
    expect(new Set(film.pictures.map(({ time }) => time)).size).toBe(count);
    // Every picture is a whole number of parts, each starting with its own length.
    for (const { data } of film.pictures) {
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      let at = 0;
      while (at < data.byteLength) at += 4 + view.getUint32(at);
      expect(at).toBe(data.byteLength);
    }
  },
);

test("a file that is not a film is refused", () => {
  expect(() => new FilmReader().add(new Uint8Array(64))).toThrow();
});

describe("when the film may start", () => {
  const MB = 1_000_000;
  test("early on a fast connection", () => {
    expect(canStart(0.5 * MB, 10 * MB, 200, 20)).toBe(true);
  });
  test("later on a slow one, so that it never stops half way", () => {
    // 200 KB a second: 10 MB takes 50 seconds.
    expect(canStart(1 * MB, 10 * MB, 5_000, 20)).toBe(false);
    expect(canStart(7 * MB, 10 * MB, 35_000, 20)).toBe(true);
  });
  test("when all of it is here, also if the size was not known", () => {
    expect(canStart(1000, 1000, 1, 20)).toBe(true);
    expect(canStart(5 * MB, 0, 1000, 20)).toBe(false);
  });
});
