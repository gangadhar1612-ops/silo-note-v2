/**
 * Pure TypeScript SymSpell (Symmetric Delete Spelling Correction)
 * with frequency-ranked dictionary, Damerau-Levenshtein edit distance,
 * prefix indexing, and missing-space two-word splitting.
 */

export interface SymSpellSuggestion {
  term: string;
  distance: number;
  frequency: number;
}

function damerauLevenshtein(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[lenA][lenB];
}

export class SymSpellIndex {
  private readonly maxEditDistance: number;
  private readonly prefixLength: number;
  private readonly words = new Map<string, number>();
  private readonly deletes = new Map<string, string[]>();
  private maxWordLength = 0;

  constructor(maxEditDistance = 2, prefixLength = 7) {
    this.maxEditDistance = maxEditDistance;
    this.prefixLength = prefixLength;
  }

  get size(): number {
    return this.words.size;
  }

  hasWord(term: string): boolean {
    return this.words.has(term);
  }

  getFrequency(term: string): number {
    return this.words.get(term) ?? 0;
  }

  /**
   * Add a word with frequency score. To keep initialization fast and memory
   * compact, edit-distance-2 deletes are generated for the top-frequency core
   * (`generateDist2 = true`), while long-tail words still receive edit-distance-1 deletes.
   */
  addEntry(term: string, frequency: number, generateDist2 = true): void {
    const existing = this.words.get(term);
    if (existing !== undefined) {
      if (frequency > existing) this.words.set(term, frequency);
      return;
    }
    this.words.set(term, frequency);
    if (term.length > this.maxWordLength) {
      this.maxWordLength = term.length;
    }

    const prefix = term.length > this.prefixLength ? term.slice(0, this.prefixLength) : term;
    const maxDel = generateDist2 ? this.maxEditDistance : 1;
    const delSet = this.generateDeletes(prefix, maxDel);
    for (const del of delSet) {
      let list = this.deletes.get(del);
      if (!list) {
        list = [term];
        this.deletes.set(del, list);
      } else {
        list.push(term);
      }
    }
  }

  private generateDeletes(word: string, maxEdit: number): Set<string> {
    const result = new Set<string>();
    const queue: Array<[string, number]> = [[word, 0]];
    while (queue.length > 0) {
      const [curr, depth] = queue.pop()!;
      if (depth >= maxEdit || curr.length <= 1) continue;
      for (let i = 0; i < curr.length; i++) {
        const del = curr.slice(0, i) + curr.slice(i + 1);
        if (!result.has(del)) {
          result.add(del);
          if (depth + 1 < maxEdit) {
            queue.push([del, depth + 1]);
          }
        }
      }
    }
    return result;
  }

  lookup(input: string, maxDist = this.maxEditDistance): SymSpellSuggestion[] {
    const term = input.toLowerCase();
    if (this.words.has(term)) {
      return [{ term, distance: 0, frequency: this.words.get(term)! }];
    }
    if (term.length - maxDist > this.maxWordLength) {
      return [];
    }

    const consideredDeletes = new Set<string>();
    const consideredSuggestions = new Set<string>();
    const suggestions: SymSpellSuggestion[] = [];

    const prefix = term.length > this.prefixLength ? term.slice(0, this.prefixLength) : term;
    const candidatesToCheck: string[] = [prefix];
    consideredDeletes.add(prefix);

    let queueIdx = 0;
    while (queueIdx < candidatesToCheck.length) {
      const candidate = candidatesToCheck[queueIdx++];
      const distSoFar = prefix.length - candidate.length;

      const dictMatches = this.deletes.get(candidate);
      if (dictMatches) {
        for (let i = 0; i < dictMatches.length; i++) {
          const suggestion = dictMatches[i];
          if (consideredSuggestions.has(suggestion)) continue;
          consideredSuggestions.add(suggestion);

          if (Math.abs(suggestion.length - term.length) > maxDist) continue;
          const dist = damerauLevenshtein(term, suggestion, maxDist);
          if (dist <= maxDist) {
            suggestions.push({
              term: suggestion,
              distance: dist,
              frequency: this.words.get(suggestion) ?? 1,
            });
          }
        }
      }

      if (distSoFar < maxDist && candidate.length > 1) {
        for (let i = 0; i < candidate.length; i++) {
          const del = candidate.slice(0, i) + candidate.slice(i + 1);
          if (!consideredDeletes.has(del)) {
            consideredDeletes.add(del);
            candidatesToCheck.push(del);
          }
        }
      }
    }

    suggestions.sort((a, b) => {
      if (a.distance !== b.distance) return a.distance - b.distance;
      return b.frequency - a.frequency;
    });

    return suggestions;
  }

  /**
   * Detects accidental missing-space splits (e.g. "whereis" -> "where is")
   * when both halves are high-frequency English words.
   */
  lookupCompoundSplit(input: string): { split: string; score: number } | null {
    const term = input.toLowerCase();
    if (term.length < 5 || term.length > 20 || this.words.has(term)) return null;

    let bestSplit: string | null = null;
    let bestScore = 0;

    for (let i = 2; i <= term.length - 2; i++) {
      const left = term.slice(0, i);
      const right = term.slice(i);
      const freqL = this.words.get(left);
      const freqR = this.words.get(right);
      if (freqL && freqR) {
        // Require both parts to be reasonably common words (avoid obscure 2-letter splits)
        const minFreq = Math.min(freqL, freqR);
        if (minFreq >= 80_000) {
          const combinedScore = Math.sqrt(freqL * freqR);
          if (combinedScore > bestScore) {
            bestScore = combinedScore;
            bestSplit = `${left} ${right}`;
          }
        }
      }
    }

    return bestSplit ? { split: bestSplit, score: bestScore } : null;
  }
}
