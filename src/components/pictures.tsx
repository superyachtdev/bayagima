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

/** The opening photo of a page, seen through one arch or spread across three. */
export function Arches({ photo, alt, count }: { photo: StaticImageData; alt: string; count: 1 | 3 }) {
  return (
    <div className={count === 1 ? "arches arches--one" : "arches"}>
      {Array.from({ length: count }, (_, i) => (
        <div className="arch" key={i}>
          <Image
            src={photo}
            alt={i === 0 ? alt : ""}
            // On a phone the photo is cropped at the sides, so it is wider than the screen.
            sizes="(max-width: 600px) 170vw, 100vw"
            preload={i === 0}
            loading={i === 0 ? undefined : "eager"}
            fetchPriority="high"
          />
        </div>
      ))}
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
