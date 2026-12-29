// Makes every photo in src/photos ready in all the sizes the site uses, in public/photos.
// Runs before the site is built or started. Resizing a photo when a visitor asks for it took up
// to a second and a half, for each photo and each visitor.
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { parse } from "node:path";
import sharp from "sharp";

const from = "src/photos/";
const to = "public/photos/";
const widths = JSON.parse(await readFile("src/lib/photo-sizes.json", "utf8"));

const changed = (file) =>
  stat(file).then(
    ({ mtimeMs }) => mtimeMs,
    () => 0,
  );

await mkdir(to, { recursive: true });
const files = (await readdir(from)).filter((file) => /\.(webp|png|jpe?g)$/.test(file));
let made = 0;
await Promise.all(
  files.map(async (file) => {
    for (const width of widths) {
      const target = `${to}${parse(file).name}-${width}.webp`;
      if ((await changed(target)) > (await changed(from + file))) continue;
      await sharp(from + file)
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 78, effort: 5, smartSubsample: true })
        .toFile(target);
      made++;
    }
  }),
);
console.log(`Photos: ${files.length}, new sizes made: ${made}`);
