"use client";

import Image from "next/image";
import { useState } from "react";
import { places } from "@/content/villa";

/** Five arches side by side, one open at a time. */
export function Arcade() {
  const [open, setOpen] = useState(1);
  return (
    <div className="arcade">
      {places.map((place, i) => (
        <button
          key={place.name}
          type="button"
          className={i === open ? "bay is-open" : "bay"}
          aria-expanded={i === open}
          onClick={() => setOpen(i)}
          onMouseEnter={() => setOpen(i)}
        >
          <span className="bay__pic">
            <Image
              src={place.photo}
              alt=""
              sizes="(max-width: 900px) 180vw, 870px"
              style={{ objectPosition: place.focus }}
            />
          </span>
          <span className="bay__name">{place.name}</span>
          <span className="bay__txt">{place.text}</span>
        </button>
      ))}
    </div>
  );
}
