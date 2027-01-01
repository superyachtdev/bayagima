// Brings the database of every property up to date: `node scripts/migrate.mjs --local` or `--remote`.
import { spawnSync } from "node:child_process";

const DATABASES = ["DB", "DB_2", "DB_3", "DB_4", "DB_5"];

for (const name of DATABASES) {
  const { status } = spawnSync("npx", ["wrangler", "d1", "migrations", "apply", name, process.argv[2] ?? "--local"], {
    stdio: "inherit",
  });
  if (status !== 0) process.exit(status ?? 1);
}
