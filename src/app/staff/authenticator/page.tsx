import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ownLogin, requireOwnLogin } from "../session";
import { renewApp } from "../two-step-actions";
import { Bar } from "@/components/staff/bar";
import { Head } from "@/components/staff/head";
import { ResultForm } from "@/components/staff/result-form";
import { readCodesLeft } from "@/lib/two-step";

export const metadata: Metadata = { title: "Authenticator app" };

/** Someone's own app: how many backup codes are left, and moving to another phone. */
export default async function AuthenticatorPage({ searchParams }: PageProps<"/staff/authenticator">) {
  const who = await requireOwnLogin();
  const own = await ownLogin();
  if (!own) redirect("/staff/today");
  const left = await readCodesLeft(own.db, own.who.id);
  return (
    <>
      <Bar who={who} here="/staff/authenticator" />
      <main>
        <Head title="Authenticator app" about="The app on your phone that you sign in with." />
        {(await searchParams).backup && (
          <div role="status" className="good">
            <p>You signed in with a backup code. If your phone is gone, set up the new one here.</p>
          </div>
        )}
        <section className="card">
          <h2>New phone or new backup codes</h2>
          <p>
            You have {left} backup {left === 1 ? "code" : "codes"} left. Type a code from your app,
            or a backup code, and you set up the app again with ten new ones. The old app and the
            old codes stop working, and your other devices are signed out.
          </p>
          <ResultForm action={renewApp} className="row">
            <label>
              Code from the app, or a backup code
              <input name="code" autoComplete="one-time-code" autoCapitalize="none" maxLength={20} required />
            </label>
            <button>Set up again</button>
          </ResultForm>
        </section>
      </main>
    </>
  );
}
