import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { autocorrectEngine } from './engine';

export type AutocorrectMode = 'auto' | 'underline' | 'off';

export interface LastAutocorrection {
  from: number;
  to: number;
  delimiterEnd: number;
  original: string;
  corrected: string;
  delimiter: string;
}

export interface AutocorrectPluginConfig {
  mode: AutocorrectMode;
  dictVersion: number;
}

export interface AutocorrectCallbacks {
  onApplied?: (info: { original: string; corrected: string }) => void;
  onReverted?: (info: { original: string; corrected: string }) => void;
  onTypoClicked?: (info: {
    word: string;
    from: number;
    to: number;
    rect: { left: number; bottom: number };
  }) => void;
}

export const AUTOCORRECT_PLUGIN_KEY = new PluginKey<{
  config: AutocorrectPluginConfig;
  lastCorrection: LastAutocorrection | null;
}>('veildoc-autocorrect');

const DELIMITER_RE = /^[ \t.,!?;:]$/;
const WORD_CHAR_RE = /[A-Za-z']/;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null;

function extractPrecedingWord(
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
  if (!textBefore || !WORD_CHAR_RE.test(textBefore[textBefore.length - 1])) {
    return null;
  }

  if (wordSegmenter) {
    let lastWordSeg: { index: number; segment: string } | null = null;
    for (const seg of wordSegmenter.segment(textBefore)) {
      if (seg.isWordLike || WORD_CHAR_RE.test(seg.segment)) {
        lastWordSeg = { index: seg.index, segment: seg.segment };
      }
    }
    if (lastWordSeg && lastWordSeg.index + lastWordSeg.segment.length === textBefore.length) {
      // Handle apostrophes split by Intl.Segmenter (e.g. "don" + "'" + "t" or "dont")
      let startIdx = lastWordSeg.index;
      if (startIdx >= 2 && textBefore[startIdx - 1] === "'" && /[A-Za-z]/.test(textBefore[startIdx - 2])) {
        let scan = startIdx - 2;
        while (scan > 0 && /[A-Za-z]/.test(textBefore[scan - 1])) scan--;
        startIdx = scan;
      }
      const word = textBefore.slice(startIdx);
      return {
        word,
        from: blockStart + startIdx,
        to: caretPos,
      };
    }
  }

  let start = textBefore.length;
  while (start > 0 && /[A-Za-z']/.test(textBefore[start - 1])) {
    start--;
  }
  if (start === textBefore.length) return null;
  return {
    word: textBefore.slice(start),
    from: blockStart + start,
    to: caretPos,
  };
}

function buildTypoUnderlineDecorations(state: EditorState, mode: AutocorrectMode): DecorationSet {
  if (mode !== 'underline' || !autocorrectEngine.isReady) {
    return DecorationSet.empty;
  }

  const decos: Decoration[] = [];
  const { selection } = state;

  state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const blockStart = pos + 1;

    node.forEach((child, childOffset) => {
      if (!child.isText || !child.text) return;
      const text = child.text;
      const absBase = blockStart + childOffset;

      // Match alpha/apostrophe runs
      const wordRe = /[A-Za-z][A-Za-z']*[A-Za-z]|[A-Za-z]{2,}/g;
      let m: RegExpExecArray | null;
      while ((m = wordRe.exec(text)) !== null) {
        const w = m[0];
        const from = absBase + m.index;
        const to = from + w.length;

        // Avoid underlining the word currently being typed at the caret
        if (selection.empty && selection.from >= from && selection.from <= to) {
          continue;
        }

        const res = autocorrectEngine.checkWord(w);
        if (!res.valid) {
          decos.push(
            Decoration.inline(from, to, {
              class: 'autocorrect-typo',
              'data-typo-word': w,
              'data-typo-from': String(from),
              'data-typo-to': String(to),
            }),
          );
        }
      }
    });

    return false;
  });

  return DecorationSet.create(state.doc, decos);
}

export function createAutocorrectPlugin(
  initialConfig: AutocorrectPluginConfig,
  callbacks: AutocorrectCallbacks = {},
): Plugin<{
  config: AutocorrectPluginConfig;
  lastCorrection: LastAutocorrection | null;
}> {
  let cachedUnderlines = DecorationSet.empty;

  return new Plugin<{
    config: AutocorrectPluginConfig;
    lastCorrection: LastAutocorrection | null;
  }>({
    key: AUTOCORRECT_PLUGIN_KEY,
    state: {
      init(_cfg, state) {
        cachedUnderlines = buildTypoUnderlineDecorations(state, initialConfig.mode);
        return { config: initialConfig, lastCorrection: null as LastAutocorrection | null };
      },
      apply(tr: Transaction, prev, _oldState, newState) {
        const meta = tr.getMeta(AUTOCORRECT_PLUGIN_KEY) as
          | {
              config?: Partial<AutocorrectPluginConfig>;
              lastCorrection?: LastAutocorrection | null;
            }
          | undefined;

        const nextConfig = meta?.config ? { ...prev.config, ...meta.config } : prev.config;
        let nextLast = prev.lastCorrection;

        if (meta && 'lastCorrection' in meta) {
          nextLast = meta.lastCorrection ?? null;
        } else if (tr.docChanged || tr.selectionSet) {
          // Clear immediate-backspace target once user moves away or types another character
          if (!tr.getMeta('autocorrect-keep-revert')) {
            nextLast = null;
          }
        }

        if (meta?.config || tr.docChanged || tr.selectionSet) {
          cachedUnderlines = buildTypoUnderlineDecorations(newState, nextConfig.mode);
        }

        return { config: nextConfig, lastCorrection: nextLast };
      },
    },
    props: {
      decorations() {
        return cachedUnderlines;
      },
      handleTextInput(view: EditorView, from: number, to: number, text: string) {
        if (view.composing) return false;
        const pluginState = AUTOCORRECT_PLUGIN_KEY.getState(view.state);
        if (!pluginState || pluginState.config.mode !== 'auto') return false;
        if (!DELIMITER_RE.test(text)) return false;
        if (from !== to) return false;

        const extracted = extractPrecedingWord(view.state, from);
        if (!extracted) return false;

        const res = autocorrectEngine.checkWord(extracted.word);
        if (!res.replacement || res.replacement === extracted.word) {
          return false;
        }

        const replacement = res.replacement;
        // Step 1: Close history and replace typo with corrected word
        const trReplace = closeHistory(
          view.state.tr.insertText(replacement, extracted.from, extracted.to),
        );
        view.dispatch(trReplace);

        // Step 2: Insert delimiter and record revert metadata in a separate closed undo step
        const wordEnd = extracted.from + replacement.length;
        const delimiterEnd = wordEnd + text.length;
        const lastCorrection: LastAutocorrection = {
          from: extracted.from,
          to: wordEnd,
          delimiterEnd,
          original: extracted.word,
          corrected: replacement,
          delimiter: text,
        };

        const trDelim = closeHistory(
          view.state.tr
            .insertText(text, wordEnd, wordEnd)
            .setMeta(AUTOCORRECT_PLUGIN_KEY, { lastCorrection })
            .setMeta('autocorrect-keep-revert', true),
        );
        view.dispatch(trDelim);

        callbacks.onApplied?.({ original: extracted.word, corrected: replacement });
        return true;
      },
      handleKeyDown(view: EditorView, event: KeyboardEvent) {
        if (view.composing) return false;
        const pluginState = AUTOCORRECT_PLUGIN_KEY.getState(view.state);
        if (!pluginState) return false;

        // Immediate Backspace single-tap revert (macOS/iOS style)
        if (
          event.key === 'Backspace' &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          pluginState.lastCorrection
        ) {
          const { selection } = view.state;
          const lc = pluginState.lastCorrection;
          if (selection.empty && selection.from === lc.delimiterEnd) {
            event.preventDefault();
            const restored = lc.original + lc.delimiter;
            const tr = closeHistory(
              view.state.tr
                .insertText(restored, lc.from, lc.delimiterEnd)
                .setMeta(AUTOCORRECT_PLUGIN_KEY, { lastCorrection: null }),
            );
            const targetPos = lc.from + restored.length;
            tr.setSelection(TextSelection.create(tr.doc, targetPos));
            view.dispatch(tr);
            callbacks.onReverted?.({ original: lc.original, corrected: lc.corrected });
            return true;
          }
        }

        // Enter delimiter autocorrect in Auto-Fix mode
        if (
          event.key === 'Enter' &&
          !event.shiftKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          pluginState.config.mode === 'auto'
        ) {
          const { selection } = view.state;
          if (selection.empty) {
            const extracted = extractPrecedingWord(view.state, selection.from);
            if (extracted) {
              const res = autocorrectEngine.checkWord(extracted.word);
              if (res.replacement && res.replacement !== extracted.word) {
                const tr = closeHistory(
                  view.state.tr.insertText(res.replacement, extracted.from, extracted.to),
                );
                view.dispatch(tr);
                callbacks.onApplied?.({ original: extracted.word, corrected: res.replacement });
                // Return false so ProseMirror proceeds to split the block on Enter
              }
            }
          }
        }

        return false;
      },
      handleClick(view: EditorView, _pos: number, event: MouseEvent) {
        const pluginState = AUTOCORRECT_PLUGIN_KEY.getState(view.state);
        if (!pluginState || pluginState.config.mode !== 'underline') return false;

        const target = event.target as HTMLElement | null;
        const typoSpan = target?.closest?.('.autocorrect-typo') as HTMLElement | null;
        if (!typoSpan) return false;

        const word = typoSpan.getAttribute('data-typo-word');
        const fromAttr = typoSpan.getAttribute('data-typo-from');
        const toAttr = typoSpan.getAttribute('data-typo-to');
        if (!word || !fromAttr || !toAttr) return false;

        const rect = typoSpan.getBoundingClientRect();
        callbacks.onTypoClicked?.({
          word,
          from: Number(fromAttr),
          to: Number(toAttr),
          rect: { left: rect.left, bottom: rect.bottom },
        });
        return false;
      },
    },
  });
}
