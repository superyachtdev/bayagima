import type { Db } from "@/db";
import { properties } from "@/db/schema";

/** Off-peak all year and no service fee at the villa, for tests that are about something else. */
export const plainPrices = (db: Db) =>
  db.update(properties).set({ offPeakFrom: "01-01", offPeakUntil: "12-31", servicePercent: 0 });
