import type { ImageLoaderProps } from "next/image";

/**
 * Tells next/image where scripts/make-photos.mjs put a photo in each size.
 * "/_next/static/media/coast.1bmr45.webp" becomes "/photos/coast-1920.webp?v=1bmr45". The last part
 * changes when the photo does, so browsers can keep the file for a year.
 */
export default function photoLoader({ src, width }: ImageLoaderProps): string {
  const [, name, version] = /([^/.]+)\.([^/]+)\.\w+$/.exec(src) ?? [];
  if (!name) throw new Error(`${src} is not a photo from src/photos`);
  return `/photos/${name}-${width}.webp?v=${version}`;
}
