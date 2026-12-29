import { type Day } from "@/lib/dates";

/** Facts used across the site. Change them here only. */
export const site = {
  name: "Bayagima",
  description:
    "A private six-bedroom villa with a pool, a chef and four staff, close to the beach in Ahangama, Sri Lanka.",
  address: "40 Sri Dharmarama Road, Ahangama, Sri Lanka",
  map: "https://www.google.com/maps/search/?api=1&query=Bayagima%2C+40+Sri+Dharmarama+Road%2C+Ahangama",
  email: "contact@bayagima.com",
  url: "https://bayagima.com",
  phone: { label: "+94 77 105 8081", href: "tel:+94771058081" },
  /** The button at the bottom right and the link in the footer. Set to null to hide both. */
  whatsapp: "https://wa.me/94771058081" as string | null,
  instagram: "https://www.instagram.com/bayagima/",
  /**
   * The person or company behind Bayagima, as registered, for the privacy policy and the terms.
   * Both pages leave the line out while this is null, and the law wants it there.
   */
  owner: null as { name: string; address: string } | null,
};

export const villa = {
  airbnb: "https://www.airbnb.com/rooms/47848874",
  /** Copied from the Airbnb listing by hand. */
  rating: { score: "4.98", reviews: 56 },
};

export function airbnbStay(arrive: Day, leave: Day): string {
  const url = new URL(villa.airbnb);
  url.searchParams.set("check_in", arrive);
  url.searchParams.set("check_out", leave);
  return url.href;
}
