import { foldDiacritics } from "./textNormalize";

/** OCR-comparable form that keeps word boundaries: which words appeared, in
 *  order, is the evidence, not case or punctuation. Accents fold first, so a
 *  localized word keeps its letters. Use normalizeForOcr to compare characters. */
export function normalizeOcrPhrase(value: unknown): string {
  return foldDiacritics(value)
    .toUpperCase()
    .replace(/[^A-Z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
