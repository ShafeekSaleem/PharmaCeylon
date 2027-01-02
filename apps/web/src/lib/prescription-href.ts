/** Where a prescription opens: its panel over the register. It has no page of its own. */
export function prescriptionHref(prescriptionId: string): string {
  return `/prescriptions?rx=${encodeURIComponent(prescriptionId)}`;
}
