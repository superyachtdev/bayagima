import { describe, expect, it } from "vitest";
import { mainAddress, redirect } from "@/lib/address.mjs";

const MAIN = "https://bayagima.com";
const FIRST = "https://bayagima.example.workers.dev";

const go = (url: string, setting?: string, method = "GET") => {
  const answer = redirect(new Request(url, { method }), setting);
  return answer && [answer.status, answer.headers.get("location")];
};

describe("the site's address", () => {
  it("reads SITE_URL however it was typed", () => {
    expect(mainAddress("https://bayagima.com/")).toBe(MAIN);
    expect(mainAddress(" bayagima.com ")).toBe(MAIN);
    expect(mainAddress("")).toBeNull();
    expect(mainAddress(undefined)).toBeNull();
    expect(mainAddress("https://")).toBeNull();
  });

  it("changes nothing until SITE_URL is set", () => {
    expect(go(`${FIRST}/reserve`)).toBeNull();
    expect(go("https://www.bayagima.com/")).toBeNull();
  });

  it("sends visitors from any other address to the main one, on the same page", () => {
    expect(go(`${FIRST}/reserve?room=2`, MAIN)).toEqual([302, `${MAIN}/reserve?room=2`]);
    expect(go("https://www.bayagima.com/staff", MAIN)).toEqual([302, `${MAIN}/staff`]);
    expect(go("http://bayagima.com/", MAIN)).toEqual([302, `${MAIN}/`]);
    expect(go(`${MAIN}/reserve`, MAIN)).toBeNull();
    expect(go(`${FIRST}//evil.example/x`, MAIN)).toEqual([302, `${MAIN}//evil.example/x`]);
  });

  it("leaves Stripe, Airbnb and open forms alone", () => {
    expect(go(`${FIRST}/calendar/villa.ics`, MAIN)).toBeNull();
    expect(go(`${FIRST}/stripe`, MAIN, "POST")).toBeNull();
    expect(go(`${FIRST}/reserve`, MAIN, "POST")).toBeNull();
  });

  it("sends old pages to the matching new ones, in one step", () => {
    expect(go(`${MAIN}/rooms.php?x=1`, MAIN)).toEqual([301, `${MAIN}/villa#rooms`]);
    expect(go("https://www.bayagima.com/contact.php", MAIN)).toEqual([302, `${MAIN}/#contact`]);
    expect(go(`${FIRST}/about.php`)).toEqual([301, `${FIRST}/villa`]);
  });
});
