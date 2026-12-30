"use client";

import Link from "next/link";
import { useState } from "react";
import { W } from "./words";

type Tab = { href: string; name: string; about: string; label?: string };

/** Rooms and villa guests with a running tab, and a search by room or guest. */
export function TabList({ tabs }: { tabs: Tab[] }) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = tabs.filter((t) => {
    const text = `${t.name} ${t.about} ${t.label ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  return (
    <>
      <label>
        {W.searchTabs}
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          autoComplete="off"
          maxLength={120}
        />
      </label>
      <p role="status">{found.length === 0 && W.noTabFound}</p>
      <div className="bigs">
        {found.map((t) => (
          <Link key={t.href} href={t.href} prefetch={false} className="big">
            <span>
              <b>
                {t.name} {t.label && <span className="tag tag--in">{t.label}</span>}
              </b>
              <small>{t.about}</small>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
