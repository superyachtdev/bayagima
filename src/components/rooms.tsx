"use client";

import Image from "next/image";
import { useState } from "react";
import { rooms } from "@/content/villa";

/** A list of rooms that changes one large arched photo. */
export function Rooms() {
  const [open, setOpen] = useState(0);
  return (
    <div className="rooms">
      <ul className="rooms__list">
        {rooms.map((room, i) => (
          <li key={room.name} className={i === open ? "is-open" : undefined}>
            <button
              type="button"
              className="rm"
              aria-expanded={i === open}
              onClick={() => setOpen(i)}
            >
              <span className="rm__name">
                {room.name}
                <small>{room.bed}</small>
              </span>
              <span className="rm__txt">{room.text}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rooms__pics">
        {rooms.map((room, i) => (
          <Image
            key={room.name}
            src={room.photo}
            alt={room.alt}
            className={i === open ? "is-on" : undefined}
            sizes="(max-width: 900px) 150vw, 1000px"
            // The closed photos are clipped away, so lazy loading would wait until they are opened.
            loading="eager"
            fetchPriority="low"
            style={{ objectPosition: room.focus }}
          />
        ))}
      </div>
    </div>
  );
}
