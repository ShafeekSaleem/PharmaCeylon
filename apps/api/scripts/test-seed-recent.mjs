// Plays the demo's recent activity (`seed:recent`) on a throwaway database, twice.
//
// The seed drives the real services, so a changed rule can break it without breaking its types.
// A failed step ends the script with an error; this also checks that each section added something
// and that a second run finds nothing left to add.
//
//   SEED_RECENT_TEST_ACK=ephemeral-database npm run test:seed-recent -w api
//
// Needs a PostgreSQL server in DATABASE_URL. It creates `<your database>_seed_recent` next to it
// and drops it again; your own database is not touched.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

if (process.env.SEED_RECENT_TEST_ACK !== "ephemeral-database" || !process.env.DATABASE_URL) {
  throw new Error("Set SEED_RECENT_TEST_ACK=ephemeral-database and DATABASE_URL");
}

const cwd = fileURLToPath(new URL("..", import.meta.url));
const target = new URL(process.env.DATABASE_URL);
const name = `${target.pathname.slice(1)}_seed_recent`;
target.pathname = `/${name}`;
const server = new URL(target);
server.pathname = "/postgres";
// The pharmacy's clock, as the "Seed test server" workflow sets it.
const env = { ...process.env, DATABASE_URL: target.toString(), TZ: "Asia/Colombo" };

async function onServer(...statements) {
  const client = new pg.Client({ connectionString: server.toString() });
  await client.connect();
  try {
    for (const sql of statements) await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Runs the seed and reads its summary: { "Transfers": 4, ... } added per section. */
function seedRecent() {
  // A full day's till whatever the hour, so both runs plan the same sales.
  const run = spawnSync("npm", ["run", "seed:recent", "--", "--days=7", "--today-until=21:00"], { cwd, env, encoding: "utf8" });
  console.log(run.stdout);
  assert.equal(run.status, 0, `seed:recent failed:\n${run.stderr}`);
  return Object.fromEntries([...run.stdout.matchAll(/^ {2}(\S.*?) +(\d+) added/gm)].map(([, section, added]) => [section, Number(added)]));
}

await onServer(`DROP DATABASE IF EXISTS "${name}"`, `CREATE DATABASE "${name}"`);
try {
  execFileSync("npm", ["run", "prisma:deploy"], { cwd, env, stdio: "pipe" });
  execFileSync("npm", ["run", "prisma:seed"], { cwd, env, stdio: "pipe" });

  const first = seedRecent();
  for (const section of [
    "Sales",
    "Purchase orders",
    "Deliveries",
    "Transfers",
    "Transfers sent",
    "Transfers received",
    "Stocktakes",
    "Stocktake reviews",
    "Supplier returns",
    "Supplier returns sent",
    "Adjustments",
    "Loyalty members",
    "Loyalty purchases",
    "Loyalty points on earlier sales",
    "Loyalty corrections",
    "Loyalty hand-set tiers",
    "Loyalty members who left",
  ]) {
    assert.ok(first[section] > 0, `the first run added no "${section}"`);
  }

  const again = Object.entries(seedRecent()).filter(([, added]) => added > 0);
  assert.deepEqual(again, [], "a second run added something again");

  const db = new pg.Client({ connectionString: target.toString() });
  await db.connect();
  const { rows } = await db
    .query(`SELECT t.name, count(m.id)::int AS members FROM loyalty_tier t LEFT JOIN customer_loyalty m ON m.tier_id = t.id AND m.status = 'active' GROUP BY t.name, t.rank ORDER BY t.rank`)
    .finally(() => db.end());
  console.log(rows.map((tier) => `${tier.name}: ${tier.members}`).join(", "));
  assert.equal(rows.length, 4);
  for (const tier of rows) assert.ok(tier.members > 0, `nobody reached ${tier.name}`);

  execFileSync("npm", ["run", "reconcile:stock"], { cwd, env, stdio: "inherit" });
  execFileSync("npm", ["run", "reconcile:loyalty"], { cwd, env, stdio: "inherit" });
  console.log("ok - recent activity seeds every section once, and stock and points still add up");
} finally {
  await onServer(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}
