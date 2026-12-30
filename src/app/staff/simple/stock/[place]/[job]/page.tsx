import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "../../../../session";
import { EasyPage } from "@/components/simple/easy";
import { W } from "@/components/simple/words";
import { StockForm } from "@/components/stock/stock-form";
import { getDb } from "@/db";
import { amountText } from "@/lib/amounts";
import { readIngredients } from "@/lib/stock";

export const metadata: Metadata = { title: "Stock" };

const Where = z.object({
  place: z.enum(["hotel", "villa"]),
  job: z.enum(["delivery", "waste", "count"]),
});

/** Everything on the shelf with an amount to fill in. The normal pages use it too. */
export default async function StockJobPage({
  params,
}: PageProps<"/staff/simple/stock/[place]/[job]">) {
  const where = Where.safeParse(await params);
  if (!where.success) notFound();
  const { place, job } = where.data;
  const who = await requireStaff(`${place}-stock`);
  const all = await readIngredients(getDb(), place);
  const groups = (["food", "drinks"] as const).map((kind) => ({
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
