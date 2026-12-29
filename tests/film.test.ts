import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { readFilm } from "@/lib/film-frames";

test.each([
  ["tall", 640, 800],
  ["wide", 1280, 640],
])(
  "the small %s film can be drawn picture by picture",
  (cut, width, height) => {
    const bytes = readFileSync(`public/film/villa-2-${cut}-light.mp4`);
    const film = readFilm(new Uint8Array(bytes).buffer);
    expect(film).toMatchObject({
      width,
      height,
      codec: expect.stringMatching(/^avc1\.[0-9a-f]{6}$/),
    });
    expect(film.every).toBeCloseTo(1000 / 24, 1);
    expect(film.pictures).toHaveLength(480);
    expect(film.pictures[0].key).toBe(true);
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
  expect(() => readFilm(new ArrayBuffer(64))).toThrow();
});
