import nspell from 'nspell';
import enAffRaw from '../../public/assets/dict/en.aff?raw';
import enDicRaw from '../../public/assets/dict/en.dic?raw';
import freqEnRaw from '../../public/assets/dict/freq-en.txt?raw';
import knFreqB64 from '../../public/assets/dict/kn-freq.gz?b64';
import { FAST_PATH_MAP } from '../editor/autocorrect/fastPathMap';
import { preserveCase } from '../editor/autocorrect/engine';
import { SymSpellIndex } from '../editor/autocorrect/symspell';
import {
  COLLOQUIAL_LEXICON,
  COMMON_ENGLISH_CORE,
  CURATED_KANNADA_PRIORITY,
  getKannadaCandidates,
  phoneticSkeleton,
} from '../editor/transliteration/kanglishToKannada';

type WorkerRequest =
  | { type: 'INIT_DICTIONARIES'; requestId: string }
  | { type: 'SET_PERSONAL_DICT'; requestId: string; words: string[] }
  | { type: 'CHECK_WORD'; requestId: string; word: string }
  | { type: 'GET_SUGGESTIONS'; requestId: string; word: string }
  | { type: 'TRANSLITERATE_CANDIDATES'; requestId: string; word: string; limit?: number }
  | { type: 'TRANSLITERATE_WORD'; requestId: string; word: string };

const symspell = new SymSpellIndex(2, 7);
const enRankMap = new Map<string, number>();
let spellchecker: ReturnType<typeof nspell> | null = null;
let personalWords = new Set<string>();
let baseInitialized = false;

let knWords: string[] = [];
const knExactMap = new Map<string, number[]>();
const knSkelMap = new Map<string, number[]>();
let knInitPromise: Promise<void> | null = null;

function ensureBaseInitialized(): void {
  if (baseInitialized) return;
  try {
    if (enAffRaw && enDicRaw) {
      spellchecker = nspell(enAffRaw, enDicRaw);
    }
    if (freqEnRaw) {
      const lines = freqEnRaw.split('\n');
      for (let rank = 0; rank < lines.length; rank++) {
        const w = lines[rank].trim().toLowerCase();
        if (!w) continue;
        enRankMap.set(w, rank);
        const freq = Math.round(1_000_000_000 / Math.pow(rank + 10, 1.1));
        symspell.addEntry(w, freq, rank < 16000);
      }
    }
  } finally {
    baseInitialized = true;
  }
}

function pushTopIndex(map: Map<string, number[]>, key: string, idx: number, cap: number): void {
  if (!key) return;
  const arr = map.get(key);
  if (!arr) {
    map.set(key, [idx]);
    return;
  }
  if (arr.length < cap && arr[arr.length - 1] !== idx && !arr.includes(idx)) {
    arr.push(idx);
  }
}

async function gunzipBase64ToText(b64: string): Promise<string> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }

  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const outBuffer = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder('utf-8').decode(outBuffer);
  }

  return '';
}

function ensureKannadaInitialized(): Promise<void> {
  ensureBaseInitialized();
  if (knInitPromise) return knInitPromise;

  knInitPromise = (async () => {
    try {
      if (!knFreqB64) return;
      const rawText = await gunzipBase64ToText(knFreqB64);
      if (!rawText) return;

      const lines = rawText.split('\n');
      knWords = new Array<string>(lines.length);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const tabIdx = line.indexOf('\t');
        const kn = tabIdx === -1 ? line.trim() : line.slice(0, tabIdx).trim();
        knWords[i] = kn;
        if (tabIdx === -1) continue;
        const romans = line.slice(tabIdx + 1).split(',');
        for (let j = 0; j < romans.length; j++) {
          const r = romans[j].trim();
          if (!r) continue;
          pushTopIndex(knExactMap, r, i, 4);
          pushTopIndex(knSkelMap, phoneticSkeleton(r), i, 4);
        }
      }
    } catch {
      // Fall back gracefully to rule generator + colloquial lexicon
    }
  })();

  return knInitPromise;
}

function checkWordOffThread(rawWord: string): {
  valid: boolean;
  replacement: string | null;
  suggestions: string[];
} {
  ensureBaseInitialized();
  const lower = rawWord.toLowerCase();
  if (!rawWord || lower.length > 32 || personalWords.has(lower)) {
    return { valid: true, replacement: null, suggestions: [] };
  }
  const fastMatch = FAST_PATH_MAP.get(lower);
  if (fastMatch) {
    const fixed = preserveCase(rawWord, fastMatch);
    return { valid: false, replacement: fixed, suggestions: [fixed] };
  }
  if (symspell.hasWord(lower) || spellchecker?.correct(rawWord) || spellchecker?.correct(lower)) {
    return { valid: true, replacement: null, suggestions: [] };
  }
  if (lower.length <= 2) {
    return { valid: true, replacement: null, suggestions: [] };
  }
  const maxDist = lower.length <= 4 ? 1 : 2;
  const candidates = symspell.lookup(lower, maxDist).filter((c) => {
    if (c.distance === 0) return false;
    return spellchecker ? spellchecker.correct(c.term) : c.frequency >= 15_000;
  });
  const suggestions = candidates.slice(0, 4).map((c) => preserveCase(rawWord, c.term));
  const top = candidates[0];
  const second = candidates[1];
  const replacement =
    top &&
    (top.distance === 1 ? top.frequency >= 12_000 : top.frequency >= 35_000) &&
    (!second || second.distance > top.distance || top.frequency >= second.frequency * 5)
      ? preserveCase(rawWord, top.term)
      : null;

  return { valid: false, replacement, suggestions };
}

function transliterateOffThread(rawWord: string): {
  shouldConvert: boolean;
  candidates: string[];
  lookupMs: number;
} {
  const t0 = performance.now();
  if (!rawWord || !/^[A-Za-z]+$/.test(rawWord)) {
    return { shouldConvert: false, candidates: [], lookupMs: performance.now() - t0 };
  }

  const lower = rawWord.toLowerCase();
  const knSeen = new Set<string>();
  const addKn = (val: string | undefined) => {
    if (val && val !== rawWord && !knSeen.has(val) && knSeen.size < 4) {
      knSeen.add(val);
    }
  };

  // 1. Spoken lexicon exact match first (e.g. nanu -> ನಾನು, uta -> ಊಟ, madde -> ಮಾಡ್ದೆ)
  if (COLLOQUIAL_LEXICON[lower]) {
    addKn(COLLOQUIAL_LEXICON[lower]);
  }

  // 2. 36,500-word compressed Kannada frequency dictionary (exact O(1) lookup)
  const exactHits = knExactMap.get(lower);
  if (exactHits) {
    for (const idx of exactHits) addKn(knWords[idx]);
  }

  // 3. Phonetic skeleton match across 36,500-word dictionary (short/long vowel & aspiration tolerances)
  if (knSeen.size < 2 && lower.length >= 2) {
    const skelHits = knSkelMap.get(phoneticSkeleton(lower));
    if (skelHits) {
      for (const idx of skelHits) addKn(knWords[idx]);
    }
  }

  // 4. Deterministic phonetic rule generator fallback & alternatives
  for (const c of getKannadaCandidates(rawWord, 3)) {
    addKn(c);
  }

  const knList = Array.from(knSeen);
  const isPriorityKannada = CURATED_KANNADA_PRIORITY.has(lower);
  const isEnglish =
    !isPriorityKannada &&
    (rawWord.length === 1 ||
      COMMON_ENGLISH_CORE.has(lower) ||
      enRankMap.has(lower) ||
      Boolean(spellchecker?.correct(rawWord)) ||
      Boolean(spellchecker?.correct(lower)));

  if (isEnglish) {
    const candidates = [rawWord, ...knList.slice(0, 2)].slice(0, 3);
    return {
      shouldConvert: false,
      candidates,
      lookupMs: Number((performance.now() - t0).toFixed(3)),
    };
  }

  const candidates = [...knList.slice(0, 2), rawWord]
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 3);

  return {
    shouldConvert: candidates.length > 0 && candidates[0] !== rawWord,
    candidates,
    lookupMs: Number((performance.now() - t0).toFixed(3)),
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    switch (msg.type) {
      case 'INIT_DICTIONARIES': {
        await ensureKannadaInitialized();
        self.postMessage({ type: 'DICTIONARIES_READY', requestId: msg.requestId });
        break;
      }
      case 'SET_PERSONAL_DICT': {
        personalWords = new Set(msg.words.map((w) => w.toLowerCase()));
        self.postMessage({ type: 'PERSONAL_DICT_SET', requestId: msg.requestId });
        break;
      }
      case 'CHECK_WORD': {
        const result = checkWordOffThread(msg.word);
        self.postMessage({ type: 'WORD_CHECKED', requestId: msg.requestId, ...result });
        break;
      }
      case 'GET_SUGGESTIONS': {
        ensureBaseInitialized();
        const checked = checkWordOffThread(msg.word);
        const suggestions =
          checked.suggestions.length > 0
            ? checked.suggestions
            : spellchecker
              ? spellchecker.suggest(msg.word).slice(0, 4)
              : [];
        self.postMessage({ type: 'SUGGESTIONS_READY', requestId: msg.requestId, suggestions });
        break;
      }
      case 'TRANSLITERATE_CANDIDATES': {
        await ensureKannadaInitialized();
        const res = transliterateOffThread(msg.word);
        self.postMessage({
          type: 'TRANSLITERATED_CANDIDATES',
          requestId: msg.requestId,
          candidates: res.candidates.slice(0, msg.limit ?? 3),
        });
        break;
      }
      case 'TRANSLITERATE_WORD': {
        await ensureKannadaInitialized();
        const res = transliterateOffThread(msg.word);
        self.postMessage({
          type: 'TRANSLITERATION_RESULT',
          requestId: msg.requestId,
          ...res,
        });
        break;
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'SPELL_WORKER_ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Dictionary worker failed',
    });
  }
};
