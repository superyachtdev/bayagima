import { describe, expect, it } from "vitest";
import { choicesFor, MENU, readMenu, SCREENS, suggestTucked } from "@/components/staff/menu";
import { ALL_PERMISSIONS, complete } from "@/lib/permissions";

const hrefs = (menu: ReturnType<typeof readMenu>) => ({
  main: menu.main.flatMap((section) => section.pages.map((page) => page.href)),
  more: menu.more.flatMap((section) => section.pages.map((page) => page.href)),
});
const pages = MENU.flatMap((section) => section.pages.map((page) => page.href));

describe("the menu of a group", () => {
  it("moves what is opened now and then under More where the menu is long", () => {
    const owner = hrefs(readMenu({ can: ALL_PERMISSIONS, owner: true, tucked: null }));
    expect(owner.more).toContain("/staff/groups");
    expect(owner.main).toContain("/staff/today");
    expect([...owner.main, ...owner.more].sort()).toEqual([...pages].sort());
  });

  it("leaves a short menu whole", () => {
    const can = complete(["discounts", "rooms"]);
    expect(hrefs(readMenu({ can, tucked: null }))).toEqual({
      main: ["/staff/inbox", "/staff/discounts", "/staff/rooms"],
      more: [],
    });
  });

  it("follows what the owner chose, and never adds a page they may not open", () => {
    const can = complete(["bookings", "guests"]);
    const menu = hrefs(readMenu({ can, tucked: ["/staff/guests", "/staff/reports"] }));
    expect(menu.more).toEqual(["/staff/guests"]);
    expect(menu.main).toEqual(["/staff/today", "/staff/calendar", "/staff/bookings", "/staff/inbox"]);
    // An empty choice means that everything stays in front.
    expect(hrefs(readMenu({ can: ALL_PERMISSIONS, tucked: [] })).more).toEqual([]);
  });

  it("has the buttons of simple mode to choose from, all in front at the start", () => {
    expect(choicesFor(["housekeeping", "repairs"], true).map((page) => page.name)).toEqual([
      "Rooms to clean",
      "Something is broken",
    ]);
    expect(choicesFor(ALL_PERMISSIONS, true)).toHaveLength(SCREENS.length);
    expect(suggestTucked({ can: ALL_PERMISSIONS }, true)).toEqual([]);
  });
});
