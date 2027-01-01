/** The plan of the restaurant has this many squares. It fits an iPad. */
export const PLAN = { across: 8, down: 6 };
export type PlanTable = { name: string; seats: number; x: number; y: number };

/** The name on its bill, see `openTable`. */
export const billName = (table: string) => `Table ${table}`;

/** A bill can be split into this many equal parts. */
export const MOST_PEOPLE = 20;
