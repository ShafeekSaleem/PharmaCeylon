import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * C1 #397: loyalty balances and the points ledger may only change through `LoyaltyService`.
 *
 * It locks the member row, takes spent points from the right lots and keeps the cached balance
 * in step with the ledger in one transaction. A write that goes around it could let two counters
 * spend the same points, or make a balance disagree with its ledger. This check fails the lint
 * step when a ledger, allocation, member, sale-earning, tier-history or redemption-code write appears anywhere else, or a
 * reviewed file writes a table outside its list.
 */

const apiRoot = fileURLToPath(new URL("..", import.meta.url));
const sourceRoot = join(apiRoot, "src");

/** Each reviewed file and the tables it may write. Points move only through LoyaltyService.post. */
const ALLOWED = new Map([
  [
    "src/loyalty/loyalty.service.ts",
    new Set(["loyaltyLedgerEntry", "loyaltyPointAllocation", "customerLoyalty", "loyalty_ledger_entry", "loyalty_point_allocation", "customer_loyalty"]),
  ],
  [
    // Sale earning records, tier moves and the cached 12-month figures; points via LoyaltyService.
    "src/loyalty/loyalty-earning.service.ts",
    new Set(["loyaltySale", "customerLoyalty", "customerTierChange"]),
  ],
  [
    // Joining and leaving, the owner's hand-set tier and its history; points via LoyaltyService.
    "src/loyalty/loyalty-members.service.ts",
    new Set(["customerLoyalty", "customerTierChange"]),
  ],
  [
    // SMS codes for spending points: sent, checked, used once. Points via LoyaltyService.
    "src/loyalty/loyalty-redemption.service.ts",
    new Set(["loyaltyRedemptionCode"]),
  ],
]);

const WRITE =
  /\.(loyaltyLedgerEntry|loyaltyPointAllocation|customerLoyalty|customerTierChange|loyaltySale|loyaltyRedemptionCode)\.(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\s*\(/g;
const RAW_WRITE =
  /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(loyalty_ledger_entry|loyalty_point_allocation|customer_loyalty|customer_tier_change|loyalty_sale|loyalty_redemption_code)\b/gi;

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
  const allowed = ALLOWED.get(rel) ?? new Set();
  const source = readFileSync(path, "utf8");
  for (const pattern of [WRITE, RAW_WRITE]) {
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(source)) !== null) {
      const table = pattern === WRITE ? match[1] : match[2];
      if (allowed.has(table)) continue;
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

console.log(`Loyalty write check passed: only ${ALLOWED.size} reviewed files write loyalty tables.`);
