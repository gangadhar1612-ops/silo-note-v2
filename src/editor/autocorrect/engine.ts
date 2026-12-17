import nspell from 'nspell';
import enAffRaw from '../../../public/assets/dict/en.aff?raw';
import enDicRaw from '../../../public/assets/dict/en.dic?raw';
import freqEnRaw from '../../../public/assets/dict/freq-en.txt?raw';
import { FAST_PATH_MAP } from './fastPathMap';
import { SymSpellIndex } from './symspell';

export interface AutocorrectCheckResult {
  valid: boolean;
  replacement: string | null;
  source?: 'fast-path' | 'symspell' | 'split';
  suggestions: string[];
}

function isNonProseToken(token: string): boolean {
  if (!token || token.length > 32) return true;
  if (/[0-9_/@#$+=\\|<>~`*]/.test(token)) return true;
  if (!/^[A-Za-z]+(?:'[A-Za-z]+)?$/.test(token)) return true;
  if (token.length <= 4 && token === token.toUpperCase()) return true;
  if (/^[a-z]+[A-Z]/.test(token) || /^[A-Z][a-z]+[A-Z]/.test(token)) return true;
  return false;
}

export function preserveCase(original: string, replacement: string): string {
  if (replacement.startsWith("I'")) {
    if (original === original.toUpperCase() && original.length > 1) {
      return replacement.toUpperCase();
    }
    return replacement;
  }

  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export class OfflineAutocorrectEngine {
  private readonly symspell = new SymSpellIndex(2, 7);
  private spellchecker: ReturnType<typeof nspell> | null = null;
  private personalWords = new Set<string>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  get isReady(): boolean {
    return this.initialized;
  }

  setPersonalDictionary(words: Iterable<string>) {
    this.personalWords = new Set(Array.from(words, (w) => w.toLowerCase()));
  }

  addPersonalWord(word: string) {
    this.personalWords.add(word.toLowerCase());
  }

  removePersonalWord(word: string) {
    this.personalWords.delete(word.toLowerCase());
  }

  hasPersonalWord(word: string): boolean {
    return this.personalWords.has(word.toLowerCase());
  }

  /**
   * Initializes bundled Hunspell + SymSpell frequency dictionaries completely offline
   * with zero fetch() calls so connect-src 'none' CSP holds strictly.
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        if (enAffRaw && enDicRaw) {
          this.spellchecker = nspell(enAffRaw, enDicRaw);
        }

        if (freqEnRaw) {
          const lines = freqEnRaw.split('\n');
          const total = lines.length;
          const CHUNK_SIZE = 1500;
          const yieldFn =
            typeof window !== 'undefined'
              ? () => new Promise<void>((r) => window.setTimeout(r, 0))
              : () => Promise.resolve();

          for (let i = 0; i < total; i += CHUNK_SIZE) {
            const end = Math.min(total, i + CHUNK_SIZE);
            for (let rank = i; rank < end; rank++) {
              const word = lines[rank].trim();
              if (!word) continue;
              const freq = Math.round(1_000_000_000 / Math.pow(rank + 10, 1.1));
              const generateDist2 = rank < 16000;
              this.symspell.addEntry(word, freq, generateDist2);
            }
            if (end < total && typeof window !== 'undefined') {
              await yieldFn();
            }
          }
        }
      } catch {
        // Fast-Path Map remains active even if dictionary assets fail to parse
      } finally {
        this.initialized = true;
      }
    })();

    return this.initPromise;
  }

  private isKnownValidWord(word: string): boolean {
    const lower = word.toLowerCase();
    if (this.personalWords.has(lower)) return true;
    if (this.symspell.hasWord(lower)) return true;
    if (this.spellchecker) {
      if (this.spellchecker.correct(word) || this.spellchecker.correct(lower)) {
        return true;
      }
    }
    return false;
  }

  checkWord(rawWord: string): AutocorrectCheckResult {
    if (!rawWord || isNonProseToken(rawWord)) {
      return { valid: true, replacement: null, suggestions: [] };
    }

    const lower = rawWord.toLowerCase();
    if (this.personalWords.has(lower)) {
      return { valid: true, replacement: null, suggestions: [] };
    }

    const fastMatch = FAST_PATH_MAP.get(lower);
    if (fastMatch) {
      return {
        valid: false,
        replacement: preserveCase(rawWord, fastMatch),
        source: 'fast-path',
        suggestions: [preserveCase(rawWord, fastMatch)],
      };
    }

    if (this.isKnownValidWord(rawWord)) {
      return { valid: true, replacement: null, suggestions: [] };
    }

    if (lower.length <= 2) {
      return { valid: true, replacement: null, suggestions: [] };
    }

    const maxDist = lower.length <= 4 ? 1 : 2;
    const rawCandidates = this.initialized ? this.symspell.lookup(lower, maxDist) : [];

    const verified = rawCandidates.filter((c) => {
      if (c.distance === 0) return false;
      if (this.spellchecker) {
        return this.spellchecker.correct(c.term);
      }
      return c.frequency >= 15_000;
    });

    const suggestions = verified.slice(0, 4).map((c) => preserveCase(rawWord, c.term));

    if (verified.length > 0) {
      const top = verified[0];
      const second = verified[1];

      const passesDistanceFloor =
        top.distance === 1 ? top.frequency >= 12_000 : top.frequency >= 35_000;
      const passesAmbiguity =
        !second ||
        second.distance > top.distance ||
        top.frequency >= second.frequency * 5;

      if (passesDistanceFloor && passesAmbiguity) {
        return {
          valid: false,
          replacement: preserveCase(rawWord, top.term),
          source: 'symspell',
          suggestions,
        };
      }
    }

    if (this.initialized && lower.length >= 5) {
      const splitRes = this.symspell.lookupCompoundSplit(lower);
      if (splitRes) {
        const splitCased = preserveCase(rawWord, splitRes.split);
        return {
          valid: false,
          replacement: splitCased,
          source: 'split',
          suggestions: [splitCased, ...suggestions].slice(0, 4),
        };
      }
    }

    return { valid: false, replacement: null, suggestions };
  }

  getSuggestions(rawWord: string): string[] {
    const base = this.checkWord(rawWord);
    if (base.suggestions.length > 0) return base.suggestions;
    if (this.spellchecker) {
      return this.spellchecker.suggest(rawWord).slice(0, 4);
    }
    return [];
  }
}

export const autocorrectEngine = new OfflineAutocorrectEngine();
