import Image, { type StaticImageData } from "next/image";
import { Reveal } from "./reveal";

type Props = { photo: StaticImageData; alt: string; sizes: string; focus?: string };

/** A photo that opens upward as it comes into view. */
export function Picture({ photo, alt, sizes, focus }: Props) {
  return (
    <Reveal className="pic">
      <Image src={photo} alt={alt} sizes={sizes} style={{ objectPosition: focus }} />
    </Reveal>
  );
}

type OpeningProps = { photo: StaticImageData; alt: string; shape: "full" | "arch" };

/** The opening photo of a page: edge to edge, or seen through one wide arch. */
export function Opening({ photo, alt, shape }: OpeningProps) {
  return (
    <div className={`opening opening--${shape}`}>
      <Image
        src={photo}
        alt={alt}
        // On a phone the photo is cropped at the sides, so it is wider than the screen.
        sizes="(max-width: 600px) 170vw, 100vw"
        preload
        fetchPriority="high"
      />
    </div>
  );
}

/** Fourteen shuttered arches, one for each of the hotel's rooms. */
export function HotelArches() {
  return (
    <div className="house14" aria-hidden="true">
      {Array.from({ length: 14 }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}
