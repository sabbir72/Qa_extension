export interface OcrTextLine {
  text: string;
  confidence: number;
  xPct: number;
  yPct: number;
}

export interface OcrTextMismatch {
  kind: 'changed' | 'only-in-a' | 'only-in-b';
  imageA?: OcrTextLine;
  imageB?: OcrTextLine;
}

export interface OcrTextComparison {
  same: boolean;
  hasText: boolean;
  matchingLineCount: number;
  imageALineCount: number;
  imageBLineCount: number;
  lowConfidenceLineCount: number;
  mismatches: OcrTextMismatch[];
}

function normalizeText(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function getPositionDistance(a: OcrTextLine, b: OcrTextLine): number {
  return Math.hypot((a.xPct - b.xPct) / 100, (a.yPct - b.yPct) / 100);
}

export function compareOcrTextLines(
  imageA: OcrTextLine[],
  imageB: OcrTextLine[]
): OcrTextComparison {
  const linesA = imageA.filter((line) => normalizeText(line.text));
  const linesB = imageB.filter((line) => normalizeText(line.text));
  const availableB = new Set(linesB.map((_, index) => index));
  const unmatchedA: OcrTextLine[] = [];
  let matchingLineCount = 0;

  for (const lineA of linesA) {
    const normalizedA = normalizeText(lineA.text);
    const matchingIndex = linesB.findIndex(
      (lineB, index) =>
        availableB.has(index) && normalizeText(lineB.text) === normalizedA
    );

    if (matchingIndex >= 0) {
      availableB.delete(matchingIndex);
      matchingLineCount += 1;
    } else {
      unmatchedA.push(lineA);
    }
  }

  const unmatchedB = Array.from(availableB, (index) => linesB[index]);
  const mismatches: OcrTextMismatch[] = [];

  for (const lineA of unmatchedA) {
    let closestIndex = -1;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < unmatchedB.length; index += 1) {
      const distance = getPositionDistance(lineA, unmatchedB[index]);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestIndex = index;
      }
    }

    if (closestIndex >= 0 && closestDistance <= 0.15) {
      mismatches.push({
        kind: 'changed',
        imageA: lineA,
        imageB: unmatchedB.splice(closestIndex, 1)[0],
      });
    } else {
      mismatches.push({ kind: 'only-in-a', imageA: lineA });
    }
  }

  for (const lineB of unmatchedB) {
    mismatches.push({ kind: 'only-in-b', imageB: lineB });
  }

  const lowConfidenceLineCount = [...linesA, ...linesB].filter(
    (line) => line.confidence < 60
  ).length;

  return {
    same: mismatches.length === 0 && linesA.length > 0 && linesB.length > 0,
    hasText: linesA.length > 0 || linesB.length > 0,
    matchingLineCount,
    imageALineCount: linesA.length,
    imageBLineCount: linesB.length,
    lowConfidenceLineCount,
    mismatches,
  };
}
