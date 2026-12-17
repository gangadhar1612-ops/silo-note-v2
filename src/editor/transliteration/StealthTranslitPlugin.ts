import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { workerTransliterateWord } from '../../workers/workerClient';
import { resolveKanglishFallback } from './kanglishToKannada';

export type InputScriptMode = 'en' | 'kn';

interface LastTransliteration {
  from: number;
  to: number;
  delimiterEnd: number;
  original: string;
  converted: string;
  delimiter: string;
}

interface SuppressedRevert {
  pos: number;
  word: string;
}

export interface StealthLivePayload {
  activeToken: string | null;
  from: number;
  to: number;
  candidates: string[];
  caretRect: { left: number; top: number; bottom: number } | null;
}

export type KannadaLivePayload = StealthLivePayload;

export const STEALTH_TRANSLIT_PLUGIN_KEY = new PluginKey<{
  script: InputScriptMode;
  lastTransliteration: LastTransliteration | null;
  suppressedRevert: SuppressedRevert | null;
}>('silobook-stealth-translit');

const DELIMITER_RE = /^[ \t.,!?;:]$/;
const ASCII_LETTER_RE = /[A-Za-z]/;
const KANNADA_CHAR_RE = /[\u0C80-\u0CFF]/;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

export function containsKannada(text: string): boolean {
  return KANNADA_CHAR_RE.test(text);
}

/**
 * Returns the UTF-16 offset of the start of the grapheme cluster immediately before `offset`.
 */
export function prevGraphemeBoundary(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length));
  if (clamped === 0) return 0;
  if (!graphemeSegmenter) {
    return Math.max(0, clamped - 1);
  }
  let prevStart = 0;
  for (const seg of graphemeSegmenter.segment(text)) {
    const segEnd = seg.index + seg.segment.length;
    if (seg.index < clamped) {
      prevStart = seg.index;
    }
    if (segEnd >= clamped) {
      break;
    }
  }
  return prevStart;
}

/**
 * Returns the UTF-16 offset of the end of the grapheme cluster starting at or containing `offset`.
 */
export function nextGraphemeBoundary(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(offset, text.length));
  if (clamped >= text.length) return text.length;
  if (!graphemeSegmenter) {
    return Math.min(text.length, clamped + 1);
  }
  for (const seg of graphemeSegmenter.segment(text)) {
    const segEnd = seg.index + seg.segment.length;
    if (segEnd > clamped) {
      return segEnd;
    }
  }
  return text.length;
}

function extractPrecedingLatinWord(
  state: EditorState,
  caretPos: number,
): { word: string; from: number; to: number } | null {
  const $pos = state.doc.resolve(caretPos);
  const parent = $pos.parent;
  if (!parent.isTextblock) return null;

  const blockStart = $pos.start();
  const offsetInBlock = $pos.parentOffset;
  if (offsetInBlock <= 0) return null;

  const textBefore = parent.textBetween(0, offsetInBlock, '\uFFFC', '\uFFFC');
  if (!textBefore || !ASCII_LETTER_RE.test(textBefore[textBefore.length - 1])) {
    return null;
  }

  let start = textBefore.length;
  while (start > 0 && ASCII_LETTER_RE.test(textBefore[start - 1])) {
    start--;
  }
  if (start === textBefore.length) return null;

  return {
    word: textBefore.slice(start),
    from: blockStart + start,
    to: caretPos,
  };
}

export interface StealthTranslitCallbacks {
  onTransliterated?: (info: { original: string; converted: string }) => void;
  onCandidatesChange?: (payload: StealthLivePayload) => void;
  onModeToggled?: (nextMode: InputScriptMode) => void;
}

export type TransliterationCallbacks = StealthTranslitCallbacks;

interface CachedResult {
  shouldConvert: boolean;
  candidates: string[];
}

export function createStealthTranslitPlugin(
  initialScript: InputScriptMode,
  callbacks: StealthTranslitCallbacks = {},
) {
  const workerCache = new Map<string, CachedResult>();
  const inflight = new Set<string>();

  const getSyncResolution = (word: string): CachedResult => {
    const key = word.toLowerCase();
    const hit = workerCache.get(key);
    if (hit) return hit;
    return resolveKanglishFallback(word);
  };

  const primeWorkerLookup = (view: EditorView, word: string) => {
    const key = word.toLowerCase();
    if (workerCache.has(key) || inflight.has(key)) return;
    inflight.add(key);

    void workerTransliterateWord(word)
      .then((res) => {
        if (workerCache.size > 500) {
          workerCache.clear();
        }
        workerCache.set(key, {
          shouldConvert: res.shouldConvert,
          candidates: res.candidates,
        });

        // Refresh live pill if caret is still at the same Latin word
        const pluginState = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state);
        if (pluginState?.script !== 'kn' || !view.state.selection.empty) return;
        const cur = extractPrecedingLatinWord(view.state, view.state.selection.from);
        if (cur && cur.word.toLowerCase() === key) {
          emitLive(view);
        }
      })
      .catch(() => {
        // Fallback cache remains deterministic offline
      })
      .finally(() => {
        inflight.delete(key);
      });
  };

  const emitLive = (view: EditorView) => {
    if (!callbacks.onCandidatesChange) return;
    const pluginState = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state);
    if (!pluginState || pluginState.script !== 'kn' || !view.state.selection.empty) {
      callbacks.onCandidatesChange({
        activeToken: null,
        from: 0,
        to: 0,
        candidates: [],
        caretRect: null,
      });
      return;
    }

    const extracted = extractPrecedingLatinWord(view.state, view.state.selection.from);
    if (!extracted || extracted.word.length < 1) {
      callbacks.onCandidatesChange({
        activeToken: null,
        from: 0,
        to: 0,
        candidates: [],
        caretRect: null,
      });
      return;
    }

    primeWorkerLookup(view, extracted.word);
    const { candidates } = getSyncResolution(extracted.word);

    let caretRect: { left: number; top: number; bottom: number } | null = null;
    try {
      const coords = view.coordsAtPos(view.state.selection.from);
      caretRect = { left: coords.left, top: coords.top, bottom: coords.bottom };
    } catch {
      caretRect = null;
    }

    callbacks.onCandidatesChange({
      activeToken: extracted.word,
      from: extracted.from,
      to: extracted.to,
      candidates,
      caretRect,
    });
  };

  return new Plugin({
    key: STEALTH_TRANSLIT_PLUGIN_KEY,
    state: {
      init(): {
        script: InputScriptMode;
        lastTransliteration: LastTransliteration | null;
        suppressedRevert: SuppressedRevert | null;
      } {
        return {
          script: initialScript,
          lastTransliteration: null,
          suppressedRevert: null,
        };
      },
      apply(tr: Transaction, prev) {
        const meta = tr.getMeta(STEALTH_TRANSLIT_PLUGIN_KEY) as
          | {
              script?: InputScriptMode;
              lastTransliteration?: LastTransliteration | null;
              suppressedRevert?: SuppressedRevert | null;
            }
          | undefined;

        let script = prev.script;
        let lastTransliteration = prev.lastTransliteration;
        let suppressedRevert = prev.suppressedRevert;

        if (meta?.script !== undefined) {
          script = meta.script;
        }
        if (meta && 'lastTransliteration' in meta) {
          lastTransliteration = meta.lastTransliteration ?? null;
        } else if (tr.docChanged) {
          lastTransliteration = null;
        }

        if (meta && 'suppressedRevert' in meta) {
          suppressedRevert = meta.suppressedRevert ?? null;
        } else if (tr.docChanged) {
          suppressedRevert = null;
        }

        return { script, lastTransliteration, suppressedRevert };
      },
    },
    view() {
      return {
        update(view, prevState) {
          const prevPlugin = STEALTH_TRANSLIT_PLUGIN_KEY.getState(prevState);
          const curPlugin = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state);
          if (
            view.state.doc !== prevState.doc ||
            !view.state.selection.eq(prevState.selection) ||
            prevPlugin?.script !== curPlugin?.script
          ) {
            emitLive(view);
          }
        },
      };
    },
    props: {
      handleTextInput(view: EditorView, from: number, to: number, text: string): boolean {
        if (view.composing) return false;
        const pluginState = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state);
        if (!pluginState) return false;

        // 1. Secret inline trigger: typing `//kn` followed by Space deletes `//kn` & toggles mode
        if (text === ' ' && from === to) {
          const $pos = view.state.doc.resolve(from);
          if ($pos.parent.isTextblock && $pos.parentOffset >= 4) {
            const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\uFFFC', '\uFFFC');
            if (textBefore.endsWith('//kn')) {
              const nextMode: InputScriptMode = pluginState.script === 'kn' ? 'en' : 'kn';
              const deleteFrom = from - 4;
              const tr = closeHistory(view.state.tr.delete(deleteFrom, from));
              tr.setSelection(TextSelection.create(tr.doc, deleteFrom));
              tr.setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, {
                script: nextMode,
                lastTransliteration: null,
                suppressedRevert: null,
              });
              view.dispatch(tr);
              callbacks.onModeToggled?.(nextMode);
              return true;
            }
          }
        }

        if (pluginState.script !== 'kn') return false;
        if (!DELIMITER_RE.test(text)) return false;
        if (from !== to) return false;

        const target = extractPrecedingLatinWord(view.state, from);
        if (!target) return false;

        // Respect immediate revert so pressing Space right after Backspace keeps English spelling
        if (
          pluginState.suppressedRevert &&
          pluginState.suppressedRevert.pos === target.to &&
          pluginState.suppressedRevert.word === target.word
        ) {
          const tr = view.state.tr.insertText(text, from, to);
          tr.setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, { suppressedRevert: null });
          view.dispatch(tr);
          return true;
        }

        const res = getSyncResolution(target.word);
        if (!res.shouldConvert || res.candidates.length === 0) return false;

        const converted = res.candidates[0];
        if (!converted || converted === target.word) return false;

        const tr = closeHistory(view.state.tr);
        const inserted = `${converted}${text}`;
        tr.insertText(inserted, target.from, target.to);
        const nextCursor = target.from + inserted.length;
        tr.setSelection(TextSelection.create(tr.doc, nextCursor));
        tr.setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, {
          lastTransliteration: {
            from: target.from,
            to: target.from + converted.length,
            delimiterEnd: nextCursor,
            original: target.word,
            converted,
            delimiter: text,
          },
          suppressedRevert: null,
        });
        view.dispatch(tr);
        callbacks.onTransliterated?.({ original: target.word, converted });
        return true;
      },

      handleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
        if (view.composing) return false;
        const pluginState = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state);
        if (!pluginState) return false;

        const { selection } = view.state;

        // A. Enter boundary conversion when active token converts to Kannada
        if (
          pluginState.script === 'kn' &&
          event.key === 'Enter' &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          selection.empty
        ) {
          const target = extractPrecedingLatinWord(view.state, selection.from);
          if (target) {
            const isSuppressed =
              pluginState.suppressedRevert &&
              pluginState.suppressedRevert.pos === target.to &&
              pluginState.suppressedRevert.word === target.word;
            if (!isSuppressed) {
              const res = getSyncResolution(target.word);
              if (res.shouldConvert && res.candidates[0] && res.candidates[0] !== target.word) {
                const tr = closeHistory(
                  view.state.tr.insertText(res.candidates[0], target.from, target.to),
                );
                tr.setSelection(TextSelection.create(tr.doc, target.from + res.candidates[0].length));
                view.dispatch(tr);
                // Let ProseMirror continue processing Enter to split block after conversion
              }
            }
          }
          return false;
        }

        // B. Number-key candidate selection ('1', '2', '3') while actively typing a word
        if (
          pluginState.script === 'kn' &&
          (event.key === '1' || event.key === '2' || event.key === '3') &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          selection.empty
        ) {
          const target = extractPrecedingLatinWord(view.state, selection.from);
          if (target) {
            const res = getSyncResolution(target.word);
            const idx = Number(event.key) - 1;
            const chosen = res.candidates[idx];
            if (chosen) {
              event.preventDefault();
              commitStealthCandidate(view, target.from, target.to, target.word, chosen, true);
              return true;
            }
          }
        }

        // C. One-key revert to original Latin letters on immediate Backspace after conversion
        if (
          event.key === 'Backspace' &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !event.shiftKey &&
          pluginState.lastTransliteration
        ) {
          const last = pluginState.lastTransliteration;
          if (selection.empty && selection.from === last.delimiterEnd) {
            event.preventDefault();
            const tr = closeHistory(view.state.tr);
            tr.insertText(last.original, last.from, last.delimiterEnd);
            const restoredPos = last.from + last.original.length;
            tr.setSelection(TextSelection.create(tr.doc, restoredPos));
            tr.setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, {
              lastTransliteration: null,
              suppressedRevert: { pos: restoredPos, word: last.original },
            });
            view.dispatch(tr);
            return true;
          }
        }

        // D. Intl.Segmenter grapheme-cluster-safe Backspace, Delete, ArrowLeft, ArrowRight on Kannada text
        if (event.ctrlKey || event.metaKey || event.altKey) {
          return false;
        }

        if (event.key === 'Backspace' && !event.shiftKey && selection.empty) {
          const $pos = selection.$from;
          if ($pos.parent.isTextblock && $pos.parentOffset > 0) {
            const blockStart = $pos.start();
            const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\uFFFC', '\uFFFC');
            const prevStart = prevGraphemeBoundary(textBefore, textBefore.length);
            const cluster = textBefore.slice(prevStart);
            if (containsKannada(cluster) && cluster.length > 1) {
              event.preventDefault();
              const tr = view.state.tr.delete(blockStart + prevStart, selection.from);
              tr.setSelection(TextSelection.create(tr.doc, blockStart + prevStart));
              view.dispatch(tr);
              return true;
            }
          }
        }

        if (event.key === 'Delete' && !event.shiftKey && selection.empty) {
          const $pos = selection.$from;
          const parentLen = $pos.parent.content.size;
          if ($pos.parent.isTextblock && $pos.parentOffset < parentLen) {
            const blockStart = $pos.start();
            const textAfter = $pos.parent.textBetween(
              $pos.parentOffset,
              parentLen,
              '\uFFFC',
              '\uFFFC',
            );
            const nextEnd = nextGraphemeBoundary(textAfter, 0);
            const cluster = textAfter.slice(0, nextEnd);
            if (containsKannada(cluster) && cluster.length > 1) {
              event.preventDefault();
              const tr = view.state.tr.delete(selection.from, selection.from + nextEnd);
              tr.setSelection(TextSelection.create(tr.doc, blockStart + $pos.parentOffset));
              view.dispatch(tr);
              return true;
            }
          }
        }

        if (event.key === 'ArrowLeft') {
          const $head = selection.$head;
          if ($head.parent.isTextblock && $head.parentOffset > 0) {
            const blockStart = $head.start();
            const textBefore = $head.parent.textBetween(0, $head.parentOffset, '\uFFFC', '\uFFFC');
            const prevStart = prevGraphemeBoundary(textBefore, textBefore.length);
            const cluster = textBefore.slice(prevStart);
            if (containsKannada(cluster) && cluster.length > 1) {
              event.preventDefault();
              const targetHead = blockStart + prevStart;
              const targetAnchor = event.shiftKey ? selection.anchor : targetHead;
              const tr = view.state.tr.setSelection(
                TextSelection.create(view.state.doc, targetAnchor, targetHead),
              );
              view.dispatch(tr);
              return true;
            }
          }
        }

        if (event.key === 'ArrowRight') {
          const $head = selection.$head;
          const parentLen = $head.parent.content.size;
          if ($head.parent.isTextblock && $head.parentOffset < parentLen) {
            const blockStart = $head.start();
            const textAfter = $head.parent.textBetween(
              $head.parentOffset,
              parentLen,
              '\uFFFC',
              '\uFFFC',
            );
            const nextEnd = nextGraphemeBoundary(textAfter, 0);
            const cluster = textAfter.slice(0, nextEnd);
            if (containsKannada(cluster) && cluster.length > 1) {
              event.preventDefault();
              const targetHead = blockStart + $head.parentOffset + nextEnd;
              const targetAnchor = event.shiftKey ? selection.anchor : targetHead;
              const tr = view.state.tr.setSelection(
                TextSelection.create(view.state.doc, targetAnchor, targetHead),
              );
              view.dispatch(tr);
              return true;
            }
          }
        }

        return false;
      },
    },
  });
}

export function commitStealthCandidate(
  view: EditorView,
  from: number,
  to: number,
  original: string,
  candidate: string,
  appendSpace = true,
): void {
  if (from < 0 || to > view.state.doc.content.size || from >= to) return;
  const suffix = appendSpace ? ' ' : '';
  const inserted = `${candidate}${suffix}`;
  const tr = closeHistory(view.state.tr.insertText(inserted, from, to));
  const nextCursor = from + inserted.length;
  tr.setSelection(TextSelection.create(tr.doc, nextCursor));
  tr.setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, {
    lastTransliteration:
      candidate === original
        ? null
        : {
            from,
            to: from + candidate.length,
            delimiterEnd: nextCursor,
            original,
            converted: candidate,
            delimiter: suffix,
          },
    suppressedRevert: candidate === original ? { pos: from + candidate.length, word: original } : null,
  });
  view.dispatch(tr);
  view.focus();
}

export const commitKannadaCandidate = commitStealthCandidate;

export interface StealthTranslitExtensionOptions {
  initialScript: InputScriptMode;
  callbacks?: StealthTranslitCallbacks;
}

export const StealthTranslitExtension = Extension.create<StealthTranslitExtensionOptions>({
  name: 'silobookStealthTranslit',

  addOptions() {
    return {
      initialScript: 'en',
      callbacks: {},
    };
  },

  addProseMirrorPlugins() {
    return [createStealthTranslitPlugin(this.options.initialScript, this.options.callbacks)];
  },
});

export function dispatchStealthTranslitMeta(
  editor: { view?: EditorView } | null | undefined,
  script: InputScriptMode,
): void {
  if (!editor?.view) return;
  const view = editor.view;
  const current = STEALTH_TRANSLIT_PLUGIN_KEY.getState(view.state)?.script;
  if (current === script) return;
  const tr = view.state.tr
    .setMeta(STEALTH_TRANSLIT_PLUGIN_KEY, {
      script,
      lastTransliteration: null,
      suppressedRevert: null,
    })
    .setMeta('addToHistory', false);
  view.dispatch(tr);
}
