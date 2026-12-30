import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "../../session";
import { OrderDesk } from "@/components/simple/order-desk";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";

export const metadata: Metadata = { title: "New order" };

/** The same steps as in simple mode, with the menu of the backend around them. */
export default async function NewOrderPage({ searchParams }: PageProps<"/staff/orders/new">) {
  const who = await requireStaff("orders");
  return (
    <>
      <Bar who={who} here="/staff/orders" />
      <main className="easy">
        <Head title="New order">
          <Link href="/staff/orders" className="as-button plain">
            Back to the orders
          </Link>
        </Head>
        <OrderDesk query={await searchParams} simple={false} />
      </main>
    </>
  );
}
