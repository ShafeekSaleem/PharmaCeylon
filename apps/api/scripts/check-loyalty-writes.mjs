import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * C1 #397: loyalty balances and the points ledger may only change through `LoyaltyService`.
 *
 * It locks the member row, takes spent points from the right lots and keeps the cached balance
 * in step with the ledger in one transaction. A write that goes around it could let two counters
 * spend the same points, or make a balance disagree with its ledger. This check fails the lint
 * step when a ledger, allocation, member or tier-history write appears anywhere else.
 */

const apiRoot = fileURLToPath(new URL("..", import.meta.url));
const sourceRoot = join(apiRoot, "src");

const ALLOWED = new Map([["src/loyalty/loyalty.service.ts", "The loyalty service itself."]]);

const WRITE =
  /\.(loyaltyLedgerEntry|loyaltyPointAllocation|customerLoyalty|customerTierChange)\.(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\s*\(/g;
const RAW_WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(loyalty_ledger_entry|loyalty_point_allocation|customer_loyalty|customer_tier_change)\b/gi;

function sourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
    else if (entry.endsWith(".ts") && !entry.endsWith(".spec.ts")) files.push(path);
  }
  return files;
}

const violations = [];
for (const path of sourceFiles(sourceRoot)) {
  const rel = relative(apiRoot, path).replaceAll("\\", "/");
  if (ALLOWED.has(rel)) continue;
  const source = readFileSync(path, "utf8");
  for (const pattern of [WRITE, RAW_WRITE]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      const line = source.slice(0, match.index).split("\n").length;
      violations.push(`${rel}:${line} writes ${match[1]} ${match[2]} directly`);
    }
  }
}

if (violations.length > 0) {
  console.error("Loyalty write check failed:\n");
  for (const violation of violations) console.error(`  - ${violation}`);
  console.error("\nMove loyalty changes through LoyaltyService (src/loyalty/loyalty.service.ts).");
  process.exit(1);
}

console.log(`Loyalty write check passed: only ${ALLOWED.size} reviewed file writes loyalty tables.`);
