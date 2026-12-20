import { Prisma } from "@prisma/client";
import { compactSql } from "./compact-sql";

describe("compactSql", () => {
  it("drops layout and comments but keeps quoted text and values", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const sql = compactSql(Prisma.sql`
      SELECT 'po:' || p.id AS id,   concat(p.name, '  ·  ', 'it''s  here') AS detail,
        -- a comment with 'quotes' that must go
        p.status AS "due  Today"
      FROM purchase_order p
      WHERE p.tenant_id = ${id}::uuid AND p.qty > ${3}
    `);
    expect(sql.sql).toBe(
      `SELECT 'po:' || p.id AS id, concat(p.name, '  ·  ', 'it''s  here') AS detail, p.status AS "due  Today" FROM purchase_order p WHERE p.tenant_id = ?::uuid AND p.qty > ? `,
    );
    expect(sql.values).toEqual([id, 3]);
  });

  it("keeps nested pieces and their values in order", () => {
    const inner = Prisma.sql`
      SELECT ${"a"}   AS x`;
    const sql = compactSql(Prisma.sql`WITH w AS (${inner})
      SELECT * FROM w WHERE x = ${"b"}`);
    expect(sql.sql).toBe("WITH w AS ( SELECT ? AS x) SELECT * FROM w WHERE x = ?");
    expect(sql.values).toEqual(["a", "b"]);
  });

  it("leaves a statement it doesn't fully understand unchanged", () => {
    for (const sql of [
      Prisma.sql`SELECT 1 /* block */   FROM t`,
      Prisma.sql`SELECT $$ x $$   FROM t`,
      Prisma.sql`SELECT 'x ${"v"}'   FROM t`,
      Prisma.sql`SELECT 1 -- ${"v"}
        FROM t`,
    ]) {
      expect(compactSql(sql)).toBe(sql);
    }
  });
});
