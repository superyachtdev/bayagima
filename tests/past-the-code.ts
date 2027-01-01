import { signIn } from "@/lib/staff";
import { letIn } from "@/lib/two-step";

/** Signs in with the password, as if the code from the app was right too. */
export async function signInFully(...[db, username, password, now]: Parameters<typeof signIn>) {
  const token = await signIn(db, username, password, now);
  if (token) await letIn(db, token, now);
  return token;
}
