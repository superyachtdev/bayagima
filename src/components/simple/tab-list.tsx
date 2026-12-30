"use client";

import Link from "next/link";
import { useState } from "react";
import { W } from "./words";

type Tab = { id: string; room: string; name: string; total: string };

/** Rooms with a running tab, and a search by room or guest. */
export function TabList({ tabs }: { tabs: Tab[] }) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = tabs.filter((t) => {
    const text = `${t.room} ${t.name}`.toLowerCase();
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
          <Link key={t.id} href={`/staff/simple/tabs/${t.id}`} prefetch={false} className="big">
            <span>
              <b>{t.room}</b>
              <small>
                {t.name}. {t.total}
              </small>
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
