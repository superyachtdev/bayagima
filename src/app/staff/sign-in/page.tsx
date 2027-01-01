import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { enter } from "../actions";
import { currentWaiting } from "../session";
import { DropDeskList } from "@/components/staff/save-desk-list";
import { ResultForm } from "@/components/staff/result-form";
import { ownerPassword } from "@/lib/staff";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/staff/sign-in">) {
  const { for: next } = await searchParams;
  if (await currentWaiting()) redirect(`/staff/two-step${next === "screen" ? "?for=screen" : ""}`);
  return (
    <main className="door">
      <DropDeskList />
      <div>
        <h1>Bayagima</h1>
        <p>Sign in to the backend.</p>
        {ownerPassword() ? (
          <ResultForm action={enter}>
            {next === "screen" && <input type="hidden" name="for" value="screen" />}
            <label>
              Username
              <input name="username" autoComplete="username" autoCapitalize="none" required />
            </label>
            <label>
              Password
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <button>Sign in</button>
          </ResultForm>
        ) : (
          <p>
            The backend isn’t set up yet. In Cloudflare, open the bayagima Worker, then Settings,
            Variables and Secrets, and add a secret named OWNER_PASSWORD with at least 16
            characters.
          </p>
        )}
      </div>
    </main>
  );
}
