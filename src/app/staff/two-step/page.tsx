import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { leave } from "../actions";
import { currentStaff, currentWaiting } from "../session";
import { passCode } from "../two-step-actions";
import { NewApp } from "@/components/staff/new-app";
import { ResultForm } from "@/components/staff/result-form";
import { SquareCode } from "@/components/staff/square-code";
import { OWNER_ID } from "@/lib/staff";
import { appLink, hasApp, secretFor } from "@/lib/two-step";

export const metadata: Metadata = { title: "Authenticator app" };

/** The second step of signing in. The first time, it sets up the app. */
export default async function TwoStepPage({ searchParams }: PageProps<"/staff/two-step">) {
  const found = await currentWaiting();
  if (!found) redirect((await currentStaff()) ? "/staff/today" : "/staff/sign-in");
  const { who, db, token } = found;
  const forScreen = (await searchParams).for === "screen";
  const isSetUp = await hasApp(db, who.id);
  const secret = isSetUp ? null : await secretFor(db, who.id, token);

  const other = (
    <form action={leave}>
      <button className="plain">Use another login</button>
    </form>
  );

  return (
    <main className="door">
      <div>
        {isSetUp ? (
          <>
            <h1>One more step</h1>
            <p>Open the authenticator app on your phone, and type the six numbers for Bayagima.</p>
            <ResultForm action={passCode}>
              {forScreen && <input type="hidden" name="for" value="screen" />}
              <label>
                Code from the app
                <input
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={8}
                  autoFocus
                />
              </label>
              <button>Sign in</button>
              <details>
                <summary>I don’t have my phone</summary>
                <label>
                  One of your backup codes
                  <input name="backup" autoComplete="off" autoCapitalize="none" maxLength={20} />
                </label>
                <p>
                  {who.id === OWNER_ID
                    ? "No backup codes either? In Cloudflare, give the secret OWNER_PASSWORD a new value. Then sign in with it and set up the app again."
                    : "No backup codes either? Ask the owner or another manager to reset your app, under Logins."}
                </p>
                <button className="plain">Use a backup code</button>
              </details>
            </ResultForm>
            {other}
          </>
        ) : secret ? (
          <NewApp
            next={forScreen ? "/staff/clock-in?for=screen" : "/staff/today"}
            other={other}
          >
            <h1>Set up your app</h1>
            <p>
              {who.name}, your login needs a code from an app on your phone. You do this once.
            </p>
            <ol>
              <li>
                Get Google Authenticator, Microsoft Authenticator or the Passwords app of your
                iPhone.
              </li>
              <li>In the app, add an account and scan this square.</li>
            </ol>
            <div className="square">
              <SquareCode text={appLink(secret, who.username)} label="Code to scan with your app" />
            </div>
            <details>
              <summary>I can’t scan it</summary>
              <p>
                On this phone? <a href={appLink(secret, who.username)}>Open it in your app</a>. Or
                type this key into the app:
              </p>
              <p>
                <code>{secret.match(/.{4}/g)!.join(" ")}</code>
              </p>
            </details>
          </NewApp>
        ) : (
          <>
            <p>That took too long. Please sign in again.</p>
            {other}
          </>
        )}
      </div>
    </main>
  );
}
