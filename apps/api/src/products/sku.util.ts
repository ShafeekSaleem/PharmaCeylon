import { Prisma } from "@prisma/client";

/**
 * The next code for a product nobody typed one for: ITM-00001 onwards. Two saves at once can read
 * the same number, so the caller retries when the unique SKU refuses it.
 */
export async function nextSku(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last: number | null }>>`
    SELECT MAX(SUBSTRING(sku FROM 5)::int) AS last FROM product
    WHERE tenant_id = ${tenantId}::uuid AND sku ~ '^ITM-[0-9]{5,8}$'`;
  return `ITM-${String((rows[0]?.last ?? 0) + 1).padStart(5, "0")}`;
}
