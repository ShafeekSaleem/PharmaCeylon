/** The two numbers the Catalogue page edits, as typed. Blank means "not set". */
export type CatalogueDraft = { vatRate: string; margin: string };

/** null for blank, the number for 0 to 100, undefined when it is not a valid percentage. */
export function parsePercent(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isNaN(value) || value < 0 || value > 100 ? undefined : value;
}

export function catalogueChanges(saved: CatalogueDraft, draft: CatalogueDraft): string[] {
  const out: string[] = [];
  if (saved.vatRate.trim() !== draft.vatRate.trim()) out.push("VAT rate");
  if (saved.margin.trim() !== draft.margin.trim()) out.push("target margin");
  return out;
}
