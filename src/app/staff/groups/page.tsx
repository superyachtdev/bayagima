import type { Metadata } from "next";
import Link from "next/link";
import { deleteGroup, saveGroup } from "../actions";
import { requireOwner } from "../session";
import { Bar } from "@/components/staff/bar";
import { Head, Tabs } from "@/components/staff/head";
import { PermissionList } from "@/components/staff/permission-list";
import { ResultForm } from "@/components/staff/result-form";
import { getDb } from "@/db";
import { LARGEST_CODE, listStaff, readGroups } from "@/lib/staff";

export const metadata: Metadata = { title: "Groups" };

/** What each group of staff can do. Only the owner gets here. */
export default async function GroupsPage({ searchParams }: PageProps<"/staff/groups">) {
  const who = await requireOwner();
  const db = getDb();
  const [groups, people] = await Promise.all([readGroups(db), listStaff(db)]);
  const wanted = (await searchParams).group;
  const group =
    wanted === "new" ? undefined : (groups.find((g) => String(g.id) === wanted) ?? groups[0]);
  const members = people.filter((p) => group && p.groupId === group.id);

  return (
    <>
      <Bar who={who} here="/staff/groups" />
      <main>
        <Head
          title="Groups"
          about="What each group of staff can see and do. Only you, the owner, can change this."
        >
          <Link href="/staff/logins" className="as-button plain">
            Logins
          </Link>
          <Link href="/staff/groups?group=new" className="as-button">
            New group
          </Link>
        </Head>
        <section className="card card--flush">
          <Tabs
            label="Groups"
            tabs={[
              ...groups.map((g) => ({
                href: `/staff/groups?group=${g.id}`,
                name: g.name,
                count: people.filter((p) => p.groupId === g.id).length,
                here: g.id === group?.id,
              })),
              ...(group
                ? []
                : [{ href: "/staff/groups?group=new", name: "New group", here: true }]),
            ]}
          />
          <div className="card__body" key={group?.id ?? "new"}>
            <ResultForm action={saveGroup}>
              {group && <input type="hidden" name="id" value={group.id} />}
              <label>
                Name
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={40}
                  defaultValue={group?.name}
                  placeholder="Such as Night desk"
                />
              </label>
              {group && (
                <p>
                  {members.length > 0
                    ? `In this group: ${members.map((p) => p.name).join(", ")}.`
                    : "Nobody is in this group yet. Put people in it under Logins."}
                </p>
              )}
              <label className="tick">
                <input type="checkbox" name="simple" defaultChecked={group?.simple} />
                <span>
                  <b>Simple mode</b>
                  <br />
                  Big buttons and one step at a time, for the front desk, service and the villa.{" "}
                  <Link href="/staff/simple" prefetch={false}>
                    See how it looks
                  </Link>
                </span>
              </label>
              <PermissionList start={group?.can ?? []} />
              <label>
                Largest discount code they can make, in percent. Leave it empty for no limit.
                <input
                  name="codeLimit"
                  type="number"
                  min={1}
                  max={LARGEST_CODE}
                  defaultValue={group?.codeLimit ?? ""}
                />
              </label>
              <button>{group ? "Save group" : "Make group"}</button>
            </ResultForm>
            {group && members.length === 0 && (
              <ResultForm action={deleteGroup}>
                <input type="hidden" name="id" value={group.id} />
                <button className="plain">Delete this group</button>
              </ResultForm>
            )}
          </div>
        </section>
      </main>
    </>
  );
}
