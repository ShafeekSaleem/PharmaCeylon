import { Prisma } from "@prisma/client";

/**
 * Returns the same statement with its layout removed: each run of spaces, tabs and line breaks
 * outside quotes becomes one space, and `--` comments are dropped. Quoted text ('…' and "…") and
 * the bound values are left exactly as they were.
 *
 * Long statements built for readability, like Daily work's, are sent to the database on every
 * call, and the hosted test server pays for every byte it sends to its database. Layout is a
 * third of that statement.
 *
 * If it meets anything it doesn't handle (a block comment, dollar quoting, or a value placed
 * inside quotes or a comment), it returns the statement unchanged.
 */
export function compactSql(sql: Prisma.Sql): Prisma.Sql {
  const compacted: string[] = [];
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < sql.strings.length; index += 1) {
    const text = sql.strings[index];
    let out = "";
    let pendingSpace = false;
    for (let at = 0; at < text.length; at += 1) {
      const char = text[at];
      if (quote) {
        out += char;
        if (char === quote) quote = null;
        continue;
      }
      if (char === "'" || char === '"') {
        if (pendingSpace && out.length) out += " ";
        pendingSpace = false;
        quote = char;
        out += char;
        continue;
      }
      if (char === "-" && text[at + 1] === "-") {
        const end = text.indexOf("\n", at);
        // A comment that runs into a value would change what the value is next to.
        if (end === -1) return sql;
        at = end;
        pendingSpace = true;
        continue;
      }
      if ((char === "/" && text[at + 1] === "*") || char === "$") return sql;
      if (char === " " || char === "\t" || char === "\n" || char === "\r") {
        pendingSpace = true;
        continue;
      }
      if (pendingSpace && out.length) out += " ";
      pendingSpace = false;
      out += char;
    }
    // A value never sits inside quotes in these statements; if one does, leave it all alone.
    if (quote && index < sql.strings.length - 1) return sql;
    // Keep one space where layout separated text from the value that follows or precedes it.
    if (pendingSpace) out += " ";
    if (/^[ \t\r\n]/.test(text) && !out.startsWith(" ") && index > 0) out = ` ${out}`;
    compacted.push(out);
  }
  if (quote) return sql;
  // Prisma.sql takes the pieces as a template's strings; the values are already flat.
  return Prisma.sql(
    Object.assign([...compacted], { raw: compacted }) as unknown as TemplateStringsArray,
    ...sql.values,
  );
}
