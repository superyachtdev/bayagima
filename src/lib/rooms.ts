import { nightsBetween, type Block, type Day } from "./dates";

/** Nights one room of a type is taken, by a guest or because we closed it. */
export type RoomBlock = Block & { unit: number };

/** The units free for every night of a stay, with the best fit first. */
export function freeRooms(
  units: number[],
  blocks: RoomBlock[],
  arrive: Day,
  leave: Day,
): number[] {
  return units
    .map((unit) => ({ unit, gap: gapAround(blocks, unit, arrive, leave) }))
    .filter((room): room is { unit: number; gap: number } => room.gap !== null)
    .sort((a, b) => a.gap - b.gap)
    .map((room) => room.unit);
}

/** An empty room counts as this many free nights, so a room with bookings nearby is used first. */
const WIDE_OPEN = 1000;

/**
 * Free nights left on both sides of the stay, or null if the room is taken. Filling the
 * smallest gap keeps other rooms open for long stays.
 */
function gapAround(blocks: RoomBlock[], unit: number, arrive: Day, leave: Day): number | null {
  let before = WIDE_OPEN;
  let after = WIDE_OPEN;
  for (const block of blocks) {
    if (block.unit !== unit) continue;
    if (block.start < leave && arrive < block.end) return null;
    if (block.end <= arrive) before = Math.min(before, nightsBetween(block.end, arrive));
    else after = Math.min(after, nightsBetween(leave, block.start));
  }
  return before + after;
}

/** Where a stay sits on a timeline that starts on `from`, in days. Null if it is out of view. */
export function barOnTimeline(block: Block, from: Day, days: number) {
  const start = nightsBetween(from, block.start);
  const end = nightsBetween(from, block.end);
  if (end <= 0 || start >= days) return null;
  return {
    column: Math.max(start, 0),
    span: Math.min(end, days) - Math.max(start, 0),
    startsEarlier: start < 0,
    endsLater: end > days,
  };
}
