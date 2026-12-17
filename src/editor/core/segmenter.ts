/**
 * Cached Intl.Segmenter singletons for grapheme-safe counting,
 * Active Caret Focus Window boundaries, and non-Latin/emoji run detection.
 */

export type FocusScope = '0-words' | '1-word' | '3-words' | 'sentence';

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null;

const sentenceSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'sentence' })
    : null;

export function countWordsAndGraphemes(text: string): { words: number; characters: number } {
  if (!text) return { words: 0, characters: 0 };

  let words = 0;
  if (wordSegmenter) {
    for (const seg of wordSegmenter.segment(text)) {
      if (seg.isWordLike) words++;
    }
  } else {
    words = text.trim() ? text.trim().split(/\s+/).length : 0;
  }

  let characters = 0;
  if (graphemeSegmenter) {
    for (const _ of graphemeSegmenter.segment(text)) {
      characters++;
    }
  } else {
    characters = Array.from(text).length;
  }

  return { words, characters };
}

export function getFocusRangeInBlock(
  blockText: string,
  offsetInBlock: number,
  scope: FocusScope,
): { start: number; end: number } | null {
  if (!blockText || scope === '0-words') return null;
  const clamped = Math.max(0, Math.min(offsetInBlock, blockText.length));

  if (scope === 'sentence') {
    if (sentenceSegmenter) {
      const segs = Array.from(sentenceSegmenter.segment(blockText));
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        const end = s.index + s.segment.length;
        const isLast = i === segs.length - 1;
        if (clamped >= s.index && (clamped < end || (isLast && clamped === end))) {
          return { start: s.index, end };
        }
      }
    }
    return { start: 0, end: blockText.length };
  }

  if (!wordSegmenter) {
    // Fallback regex word lookup
    let start = clamped;
    while (start > 0 && /\S/.test(blockText[start - 1])) start--;
    let end = clamped;
    while (end < blockText.length && /\S/.test(blockText[end])) end++;
    return start < end ? { start, end } : null;
  }

  const wordSegs: Array<{ index: number; end: number }> = [];
  for (const seg of wordSegmenter.segment(blockText)) {
    if (seg.isWordLike) {
      wordSegs.push({ index: seg.index, end: seg.index + seg.segment.length });
    }
  }
  if (wordSegs.length === 0) return null;

  // Find word containing caret, or immediately preceding caret if caret is on whitespace
  let targetIdx = -1;
  for (let i = 0; i < wordSegs.length; i++) {
    const w = wordSegs[i];
    if (clamped >= w.index && clamped <= w.end) {
      targetIdx = i;
      break;
    }
    if (w.end < clamped) {
      targetIdx = i;
    }
  }
  if (targetIdx === -1) targetIdx = 0;

  if (scope === '1-word') {
    return { start: wordSegs[targetIdx].index, end: wordSegs[targetIdx].end };
  }

  // 3-words: 1 word before, active word, 1 word after (within block)
  const fromIdx = Math.max(0, targetIdx - 1);
  const toIdx = Math.min(wordSegs.length - 1, targetIdx + 1);
  return { start: wordSegs[fromIdx].index, end: wordSegs[toIdx].end };
}

/**
 * Finds contiguous runs of characters outside basic Latin/ASCII (e.g. CJK,
 * Devanagari, Arabic, Cyrillic, Emoji) so CSS blur fallback can hide them
 * when Alphanumeric Font-Cmap Scramble is active.
 */
const NON_LATIN_OR_EMOJI_RE = /[^\u0000-\u024F\u2000-\u206F]+/gu;

export function findNonLatinRuns(text: string): Array<{ start: number; end: number }> {
  const runs: Array<{ start: number; end: number }> = [];
  NON_LATIN_OR_EMOJI_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = NON_LATIN_OR_EMOJI_RE.exec(text)) !== null) {
    if (match[0].trim().length > 0) {
      runs.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return runs;
}
