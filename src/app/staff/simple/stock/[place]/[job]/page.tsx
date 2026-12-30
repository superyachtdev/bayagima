import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "../../../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { StockForm } from "@/components/stock/stock-form";
import { getDb } from "@/db";
import { amountText } from "@/lib/amounts";
import { readMenu } from "@/lib/orders";
import { readIngredients, readRecipes } from "@/lib/stock";

export const metadata: Metadata = { title: "Stock" };

const Where = z.object({
  place: z.enum(["hotel", "villa"]),
  job: z.enum(["dishes", "used", "delivery", "waste", "count"]),
});
const KINDS = ["food", "drinks"] as const;

/** Everything on the shelf with an amount to fill in. The normal pages use it too. */
export default async function StockJobPage({
  params,
}: PageProps<"/staff/simple/stock/[place]/[job]">) {
  const where = Where.safeParse(await params);
  if (!where.success) notFound();
  const { place, job } = where.data;
  const who = await requireStaff(`${place}-stock`);
  const db = getDb();

  let groups;
  if (job === "dishes") {
    // Without a recipe there is nothing to take out.
    const [menu, recipes] = await Promise.all([readMenu(db), readRecipes(db, place)]);
    groups = KINDS.map((kind) => ({
      name: W[kind],
      rows: menu
        .filter((m) => m.kind === kind && recipes.has(m.id))
        .map(({ id, name, about }) => ({ id, name, about })),
    }));
  } else {
    const all = await readIngredients(db, place);
    groups = KINDS.map((kind) => ({
      name: kind === "food" ? W.kitchen : W.bar,
      rows: all
        .filter((i) => i.kind === kind)
        .map(({ id, name, unit, pack, packSize }) => ({
          id,
          name,
          unit,
          pack,
          about: pack && W.onePack(pack, amountText(packSize, unit), unit === "piece"),
        })),
    }));
  }

  return (
    <EasyPage
      who={who}
      title={W.jobs[job].name}
      about={`${W.stockOf[place]}. ${W.jobs[job].help}`}
      back={who.simple ? `/staff/simple/stock/${place}` : `/staff/stock/${place}`}
    >
      <StockForm
        place={place}
        job={job}
        entry={crypto.randomUUID()}
        groups={groups.filter((group) => group.rows.length > 0)}
      />
    </EasyPage>
  );
}
