import { expect, it } from "vitest";
import { barOnTimeline, freeRooms } from "@/lib/rooms";

const taken = (unit: number, start: string, end: string) => ({ unit, start, end });

it("offers only rooms free for every night, and lets guests arrive the day others leave", () => {
  const blocks = [
    taken(1, "2027-03-01", "2027-03-05"),
    taken(2, "2027-03-06", "2027-03-08"),
  ];
  expect(freeRooms([1, 2], blocks, "2027-03-05", "2027-03-07")).toEqual([1]);
  expect(freeRooms([1, 2], blocks, "2027-03-04", "2027-03-07")).toEqual([]);
});

it("fills the tightest gap first, so long stays still fit elsewhere", () => {
  const blocks = [
    taken(2, "2027-03-01", "2027-03-05"),
    taken(2, "2027-03-08", "2027-03-10"),
    taken(3, "2027-03-01", "2027-03-04"),
  ];
  expect(freeRooms([1, 2, 3], blocks, "2027-03-05", "2027-03-08")).toEqual([2, 3, 1]);
});

it("cuts stays at the edges of the timeline", () => {
  const stay = { start: "2027-02-27", end: "2027-03-03" };
  expect(barOnTimeline(stay, "2027-03-01", 14)).toEqual({
    left: 0,
    length: 2.5,
    startsEarlier: true,
    endsLater: false,
  });
  // On the day they leave, half a day is left.
  expect(barOnTimeline(stay, "2027-03-03", 14)?.length).toBe(0.5);
  expect(barOnTimeline(stay, "2027-03-04", 14)).toBeNull();
  expect(barOnTimeline(stay, "2027-02-20", 7)).toBeNull();
});
