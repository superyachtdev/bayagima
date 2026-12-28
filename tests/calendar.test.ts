import { describe, expect, it } from "vitest";
import { airbnbStay } from "@/content/site";
import { monthAt, nightTaken, stayIsFree, todayInSriLanka } from "@/lib/dates";
import { parseCalendar, writeCalendar } from "@/lib/ical";

const file = (...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");

describe("parseCalendar", () => {
  it("reads reservations and blocked periods as Airbnb sends them", () => {
    const text = file(
      event(
        "DTSTAMP:20261227T100000Z",
        "DTSTART;VALUE=DATE:20270104",
        "DTEND;VALUE=DATE:20270109",
        "SUMMARY:Reserved",
        "UID:1418fb94e984-c0ff@airbnb.com",
        "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/d",
        " etails/ABC\\nPhone Number (Last 4 Digits): 1234",
      ),
      event("DTSTART;VALUE=DATE:20270201", "DTEND;VALUE=DATE:20270202", "SUMMARY:Airbnb (Not available)"),
    );
    expect(parseCalendar(text)).toEqual([
      { start: "2027-01-04", end: "2027-01-09", reserved: true },
      { start: "2027-02-01", end: "2027-02-02", reserved: false },
    ]);
  });

  it("accepts a calendar with nothing in it", () => {
    expect(parseCalendar(file())).toEqual([]);
  });

  it("counts an event without an end as one night, and skips cancelled ones", () => {
    const text = file(
      event("DTSTART;VALUE=DATE:20270131"),
      event("DTSTART;VALUE=DATE:20270301", "DTEND;VALUE=DATE:20270305", "STATUS:CANCELLED"),
    );
    expect(parseCalendar(text)).toEqual([
      { start: "2027-01-31", end: "2027-02-01", reserved: false },
    ]);
  });

  it.each([
    ["an error page", "<html>Sorry</html>"],
    ["a file cut short", file(event("DTSTART;VALUE=DATE:20270104")).slice(0, -20)],
    ["an unreadable start", file(event("DTSTART;VALUE=DATE:soon"))],
    ["an unreadable end", file(event("DTSTART;VALUE=DATE:20270104", "DTEND;VALUE=DATE:later"))],
  ])("refuses %s", (_, text) => {
    expect(() => parseCalendar(text)).toThrow();
  });
});

describe("free nights", () => {
  const blocks = [{ start: "2027-01-10", end: "2027-01-12" }];

  it("frees the day guests leave", () => {
    expect(["09", "10", "11", "12"].map((d) => nightTaken(blocks, `2027-01-${d}`))).toEqual([
      false, true, true, false,
    ]);
  });

  it("allows leaving on the day others arrive, and arriving the day they leave", () => {
    expect(stayIsFree(blocks, "2027-01-08", "2027-01-10")).toBe(true);
    expect(stayIsFree(blocks, "2027-01-12", "2027-01-14")).toBe(true);
    expect(stayIsFree(blocks, "2027-01-08", "2027-01-11")).toBe(false);
    expect(stayIsFree(blocks, "2027-01-08", "2027-01-14")).toBe(false);
  });
});

describe("dates", () => {
  it("lays out months from Monday, across the end of a year", () => {
    const month = monthAt("2026-12-28", 2);
    expect(month).toMatchObject({ name: "February 2027", blanks: 0 });
    expect(month.days).toHaveLength(28);
    expect(month.days[27]).toBe("2027-02-28");
  });

  it("uses the villa's day, not the server's", () => {
    expect(todayInSriLanka(new Date("2026-12-27T21:00:00Z"))).toBe("2026-12-28");
  });

  it("carries the stay over to Airbnb", () => {
    expect(airbnbStay("2027-01-12", "2027-01-15", 4, 1)).toBe(
      "https://www.airbnb.com/rooms/47848874?check_in=2027-01-12&check_out=2027-01-15&adults=4&children=1",
    );
  });
});

describe("writeCalendar", () => {
  const now = new Date("2027-01-01T06:00:00.123Z");

  it("sends whole days, which is all Airbnb accepts", () => {
    const text = writeCalendar([{ start: "2027-03-01", end: "2027-03-05" }], now);
    expect(text).toContain("DTSTART;VALUE=DATE:20270301\r\nDTEND;VALUE=DATE:20270305\r\n");
    expect(text).toContain("DTSTAMP:20270101T060000Z\r\n");
    expect(parseCalendar(text)).toContainEqual({
      start: "2027-03-01",
      end: "2027-03-05",
      reserved: false,
    });
  });

  it("still holds an event when no nights are blocked, and it is in the past", () => {
    expect(parseCalendar(writeCalendar([], now))).toEqual([
      { start: "2026-01-01", end: "2026-01-02", reserved: false },
    ]);
  });
});
