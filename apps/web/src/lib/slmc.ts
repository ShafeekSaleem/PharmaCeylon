/**
 * "SLMC PH-10021" for a registration number, said once: numbers are stored as staff typed them, and
 * some already start with SLMC.
 */
export function slmcLabel(slmcNumber: string): string {
  return `SLMC ${slmcNumber.replace(/^SLMC[\s/-]*/i, "")}`;
}
