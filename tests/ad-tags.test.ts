import { describe, expect, it } from "vitest";
import { adCode, mayCountAds, readGoogleTag, saleEvent, scrambled, shownAddress } from "@/lib/ad-tags";

const sold = { reference: "ABC234", value: 2285.8, currency: "USD", email: "a@x.example" };

describe("tags for ads", () => {
  it("lets the ad through to Google, but not dates or a booking's address", () => {
    const code = adCode("?gclid=Cj0_x-1&arrive=2027-02-01&utm_source=google&name=Ana");
    expect(code).toBe("gclid=Cj0_x-1&utm_source=google");
    expect(shownAddress("https://x.example", "/villa", code)).toBe(`https://x.example/villa?${code}`);
    expect(shownAddress("https://x.example", "/reserve/booking/secret", code)).toBe("https://x.example/reserve/booking");
    expect(shownAddress("https://x.example", "/news/secret/go/1")).toBe("https://x.example/news");
  });

  it("stays off where a yes is needed, and where the country is unknown", () => {
    expect(["AU", "NZ", "US", "LK", "SG"].filter((c) => !mayCountAds(c))).toEqual([]);
    expect(["GB", "DE", "FR", "RE", "NO", "CH", "JE", "XX", "T1", "", null, undefined].filter(mayCountAds)).toEqual([]);
  });

  it("tells Google Ads about a booking with the label, and Analytics without", () => {
    const what = { value: 2285.8, currency: "USD", transaction_id: "ABC234" };
    expect(saleEvent("AW-123456789", "AbC-D_e", sold)).toEqual(["conversion", { send_to: "AW-123456789/AbC-D_e", ...what }]);
    expect(saleEvent("G-ABCDEF", "", sold)).toEqual(["purchase", what]);
  });

  it("scrambles an email the way Google does", async () => {
    // sha256 of "janedoe@gmail.com", and of an address that keeps its dot.
    expect(await scrambled(" Jane.Doe@Gmail.com ")).toBe(await scrambled("janedoe@gmail.com"));
    expect(await scrambled("jane.doe@x.example")).not.toBe(await scrambled("janedoe@x.example"));
    expect(await scrambled("test@example.com")).toBe("973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b");
  });

  it("reads the id and label however they were copied", () => {
    const both = { googleTag: "AW-123456789", adsLabel: "AbC-D_efG" };
    expect(readGoogleTag("aw-123456789", " AbC-D_efG ")).toEqual(both);
    expect(readGoogleTag("", "'AW-123456789/AbC-D_efG'")).toEqual(both);
    expect(readGoogleTag("AW-123456789/AbC-D_efG", "")).toEqual(both);
    expect(readGoogleTag("AW-123456789", "AW-123456789/AbC-D_efG")).toEqual(both);
    expect(readGoogleTag("", "<script> gtag('event', 'conversion', { 'send_to': 'AW-123456789/AbC-D_efG', 'value': 1.0 }); </script>")).toEqual(both);
    expect(readGoogleTag("", "")).toEqual({ googleTag: "", adsLabel: "" });
    expect(readGoogleTag("AW-999999999", "AW-123456789/AbC-D_efG")).toContain("another id");
    expect(readGoogleTag("G-ABCDEF", "AbC")).toContain("AW-");
    expect(readGoogleTag("12345", "")).toContain("starts with");
  });
});
