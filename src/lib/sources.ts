/** How a booking can reach us. The browser may read this file. */
export const SOURCES = {
  phone: "Phone",
  whatsapp: "WhatsApp",
  email: "Email",
  "walk-in": "Walked in",
  social: "Instagram or Facebook",
  returning: "Has stayed before",
  friend: "A friend told them",
  agent: "Travel agent",
  company: "Company",
  group: "Wedding or group",
  site: "Booking site",
} as const;
export type Source = keyof typeof SOURCES;

/** "Phone", "Website", or "Staff" when nobody wrote down where a booking came from. */
export const sourceOf = (b: { source: string; cameFrom: string }): string =>
  Object.hasOwn(SOURCES, b.cameFrom)
    ? SOURCES[b.cameFrom as Source]
    : b.source === "website"
      ? "Website"
      : "Staff";

export const SOURCE_NAMES = Object.keys(SOURCES) as [Source, ...Source[]];
/** What staff choose from. The others come with an agent, a company or a group. */
export const TO_CHOOSE = SOURCE_NAMES.filter((s) => !["agent", "company", "group", "site"].includes(s));
