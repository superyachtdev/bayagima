import type { Metadata } from "next";
import { requireStaff } from "../../session";
import { EasyPage } from "@/components/simple/easy";
import { OrderDesk } from "@/components/simple/order-desk";
import { W } from "@/components/simple/words";

export const metadata: Metadata = { title: "Take an order" };

export default async function OrderPage({ searchParams }: PageProps<"/staff/simple/order">) {
  const who = await requireStaff("orders");
  return (
    <EasyPage who={who} title={W.takeOrder}>
      <OrderDesk query={await searchParams} simple />
    </EasyPage>
  );
}
