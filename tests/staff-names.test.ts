import { describe, expect, it } from "vitest";
import { nameOnly, whatWithNames } from "@/lib/staff-names";

const people = [{ name: "Tim Wood", username: "timwood" }];
const shown = (what: string) => whatWithNames(what, people);

describe("names in the activity log", () => {
  it("shows who did it by name", () => {
    expect(nameOnly("Tim Wood (timwood)")).toBe("Tim Wood");
    expect(nameOnly("Ana (Desk) (ana.b)")).toBe("Ana (Desk)");
  });

  it("shows whose login it was by name, in new and older lines", () => {
    expect(shown("Made a login for Tim Wood (timwood), in the group Night (late)")).toBe(
      "Made a login for Tim Wood, in the group Night (late)",
    );
    expect(shown("Moved Tim Wood (timwood) to the group Director")).toBe(
      "Moved Tim Wood to the group Director",
    );
    expect(shown("Moved timwood to the group Director")).toBe("Moved Tim Wood to the group Director");
    expect(shown("Changed the password of timwood")).toBe("Changed the password of Tim Wood");
    expect(shown("Removed the login gone")).toBe("Removed the login gone");
  });

  it("leaves other lines alone", () => {
    const line = "Blocked 30 May 2027 to 1 Jun 2027 (2 nights)";
    expect(shown(line)).toBe(line);
    expect(shown("Changed the group Desk (late)")).toBe("Changed the group Desk (late)");
  });
});
