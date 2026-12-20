import { COUNTRY_CODES } from "@/lib/country-codes";

const dialCodesLongestFirst = [
  ...new Set(COUNTRY_CODES.map((country) => country.dial)),
].sort((a, b) => b.length - a.length);

/** Split "+23276123456" into its calling code and the rest. */
export function splitPhone(
  value: string,
  fallbackDial: string,
): { dial: string; national: string } {
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (compact.startsWith("+")) {
    const dial = dialCodesLongestFirst.find((code) => compact.startsWith(code));
    if (dial) return { dial, national: compact.slice(dial.length) };
    return { dial: fallbackDial, national: compact.replace(/\D/g, "") };
  }
  return { dial: fallbackDial, national: compact.replace(/\D/g, "") };
}

/** Join a calling code and typed digits into "+<code><digits>", or "" if empty. */
export function joinPhone(dial: string, national: string): string {
  // A single leading 0 is a local trunk prefix (076… → +23276…), except where
  // the 0 is part of the number itself (Italy, San Marino, Vatican City).
  const keepsZero = dial === "+39" || dial === "+378" || dial === "+379";
  const raw = national.replace(/\D/g, "");
  const digits = keepsZero ? raw : raw.replace(/^0/, "");
  return digits ? `${dial}${digits}` : "";
}
