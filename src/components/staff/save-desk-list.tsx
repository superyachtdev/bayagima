"use client";

import { useEffect } from "react";

const LIST = "/staff/list";
const EVERY = 30 * 60_000;

async function save() {
  const store = await caches.open("desk");
  const last = (await store.match(LIST))?.headers.get("x-desk-list");
  if (last && Date.now() - Date.parse(last) < EVERY) return;
  const answer = await fetch(LIST);
  // Someone who is signed out gets the sign-in page, which must not replace the list.
  if (answer.ok && !answer.redirected) await store.put(LIST, answer);
}

/**
 * Keeps a copy of the desk list in this browser, at most half an hour old while any backend page
 * is open, and lets `public/staff/sw.js` show it when the internet is down.
 */
export function SaveDeskList() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("caches" in window)) return;
    navigator.serviceWorker.register("/staff/sw.js", { scope: "/staff" }).catch(() => {});
    const look = () => void save().catch(() => {});
    look();
    const timer = setInterval(look, 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return null;
}

/** On the sign-in page: a computer that is signed out keeps no guests’ names. */
export function DropDeskList() {
  useEffect(() => {
    if ("caches" in window) void caches.delete("desk").catch(() => {});
  }, []);
  return null;
}
