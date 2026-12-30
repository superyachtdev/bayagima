/**
 * The activity log keeps usernames, as in "Tim Wood (timwood)", because two people can share a
 * name. The page shows only the names.
 */
const USERNAME = "[a-z0-9._-]{2,40}";
const ABOUT = "Made a login for|Changed the password of|Removed the login|Moved";
const END = "(?=$|, in the group | to the group )";

const AFTER_NAME = new RegExp(` \\(${USERNAME}\\)$`);
const NAMED = new RegExp(`^((?:${ABOUT}) .+?) \\(${USERNAME}\\)${END}`);
/** Older lines have the username alone. */
const USERNAME_ONLY = new RegExp(`^(${ABOUT}) (${USERNAME})${END}`);

export const nameOnly = (who: string) => who.replace(AFTER_NAME, "");

export function whatWithNames(what: string, people: { name: string; username: string }[]): string {
  if (NAMED.test(what)) return what.replace(NAMED, "$1");
  return what.replace(USERNAME_ONLY, (_, did: string, username: string) => {
    const person = people.find((p) => p.username === username);
    return `${did} ${person?.name ?? username}`;
  });
}
