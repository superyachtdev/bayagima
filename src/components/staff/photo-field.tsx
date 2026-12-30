"use client";

import { useState } from "react";

/** As text, a little under what the server takes. */
const MOST_CHARACTERS = 850_000;

/** Makes the photo small on the phone, so it sends quickly and without its location data. */
async function shrink(file: File, longestSide: number): Promise<string> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, longestSide / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.75, 0.5, 0.3]) {
    const photo = canvas.toDataURL("image/jpeg", quality);
    if (photo.length <= MOST_CHARACTERS) return photo;
  }
  throw new Error("The photo is too large");
}

type Props = {
  label?: string;
  /** The photo gets no wider or higher than this. */
  longestSide?: number;
};

export function PhotoField({ label = "Photo, if it helps", longestSide = 1280 }: Props) {
  const [photo, setPhoto] = useState("");
  const [failed, setFailed] = useState(false);
  return (
    <>
      <label>
        {label}
        <input
          type="file"
          accept="image/*"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            setPhoto("");
            setFailed(false);
            if (!file) return;
            try {
              setPhoto(await shrink(file, longestSide));
            } catch {
              setFailed(true);
            }
          }}
        />
      </label>
      <input type="hidden" name="photo" value={photo} />
      {failed && (
        <p role="alert" className="bad">
          This photo can’t be used. Please try another.
        </p>
      )}
      {/* The photo is already in the page, so there is nothing for next/image to do. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={photo} alt="The photo you chose" className="photo" />}
    </>
  );
}
