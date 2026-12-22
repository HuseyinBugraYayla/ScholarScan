import type { OcrLine, OcrResult } from '../types/models.ts';

export interface RawOcrLineInput {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

const MATH_SYMBOL_RE = /[=+\-*/^_√∑∫∂∆∞≈≠≤≥±÷×∈∉⊂⊃∪∩→←⇒⇔λμπθαβγδεωΩσΣφΦψΨ]/g;

/**
 * Evaluates a recognized OCR line to prevent outputting mangled mathematical equations
 * or unreliable handwritten guesses into the searchable PDF layer.
 * Original scanned page image is ALWAYS preserved regardless of OCR filtering.
 */
export function filterMathSafeLines(
  rawLines: RawOcrLineInput[],
  sourceWidth: number,
  sourceHeight: number,
  lang = 'tur+eng',
  minConfidence = 65,
): OcrResult {
  const acceptedLines: OcrLine[] = [];
  const skippedLines: OcrLine[] = [];

  for (const raw of rawLines) {
    const text = raw.text.trim().replace(/\s+/g, ' ');
    if (!text) continue;

    // Very short isolated symbols (like a lone '-', 'x', '2') are likely equation fragments
    if (text.length <= 2) {
      skippedLines.push({ ...raw, text, reason: 'fragmented' });
      continue;
    }

    const mathMatches = text.match(MATH_SYMBOL_RE) ?? [];
    const digits = (text.match(/\d/g) ?? []).length;
    const tokens = text.split(' ').filter(Boolean);
    const singleCharTokens = tokens.filter((t) => t.length === 1 && !/[aeioAEIOıİuUüÜöÖ]/.test(t)).length;
    const alphaChars = (text.match(/[a-zA-ZçğıöşüÇĞİÖŞÜ]/g) ?? []).length;

    const mathRatio = (mathMatches.length + digits * 0.45) / Math.max(1, text.length);
    const fragRatio = tokens.length >= 3 ? singleCharTokens / tokens.length : 0;

    if (mathMatches.length >= 2 || (mathMatches.length >= 1 && alphaChars < 6) || mathRatio > 0.28) {
      skippedLines.push({ ...raw, text, reason: 'math_suspected' });
      continue;
    }

    if (fragRatio > 0.45) {
      skippedLines.push({ ...raw, text, reason: 'fragmented' });
      continue;
    }

    if (raw.confidence < minConfidence) {
      skippedLines.push({ ...raw, text, reason: 'low_confidence' });
      continue;
    }

    acceptedLines.push({ ...raw, text });
  }

  return {
    acceptedLines,
    skippedLines,
    plainText: acceptedLines.map((l) => l.text).join('\n'),
    sourceWidth,
    sourceHeight,
    lang,
    processedAt: Date.now(),
  };
}
