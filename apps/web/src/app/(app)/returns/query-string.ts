export type SearchParams = Record<string, string | string[] | undefined>;

/** The query string as it came, repeated keys included. */
export function queryString(params: SearchParams): string {
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      out.append(key, v);
    }
  }
  return out.toString();
}
