import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { findNonLatinRuns, getFocusRangeInBlock, type FocusScope } from '../core/segmenter';

export type PrivacyStyle = 'scramble' | 'blind' | 'blur' | 'mask';

export interface PrivacyPluginConfig {
  enabled: boolean;
  style: PrivacyStyle;
  revealScope: FocusScope;
  peekSentence: boolean;
  blurPx: number;
  suppressScreenReader: boolean;
}

export const PRIVACY_PLUGIN_KEY = new PluginKey<PrivacyPluginConfig>('veildoc-privacy');

function buildDecorations(state: EditorState, cfg: PrivacyPluginConfig): DecorationSet {
  if (!cfg.enabled) {
    return DecorationSet.empty;
  }

  const decorations: Decoration[] = [];
  let blockIdx = 0;

  // 1. O(paragraphs) node decorations assigning rotated shuffled font slots 0..3
  //    and styling hooks for blur/mask modes.
  state.doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const slot = blockIdx % 4;
      blockIdx++;
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          'data-privacy-slot': String(slot),
          class: 'privacy-block',
        }),
      );

      // For scramble & blind modes, also apply CSS blur fallback on non-Latin scripts & emoji
      if (cfg.style === 'scramble' || cfg.style === 'blind') {
        node.descendants((child, childRelPos) => {
          if (child.isText && child.text) {
            const runs = findNonLatinRuns(child.text);
            for (const r of runs) {
              const absFrom = pos + 1 + childRelPos + r.start;
              const absTo = pos + 1 + childRelPos + r.end;
              decorations.push(
                Decoration.inline(absFrom, absTo, {
                  class: 'privacy-nonlatin-fallback',
                }),
              );
            }
          }
          return true;
        });
      }
      return false; // do not descend into children of textblock for node slots
    }
    return true;
  });

  // 2. O(1) Active Caret Focus Window (or Hold-to-Peek full sentence)
  const effectiveScope: FocusScope = cfg.peekSentence
    ? 'sentence'
    : cfg.style === 'blind'
      ? '0-words'
      : cfg.revealScope;

  if (effectiveScope !== '0-words') {
    const { $from } = state.selection;
    const parent = $from.parent;
    if (parent.isTextblock) {
      const blockStart = $from.start();
      const blockText = parent.textContent;
      const offsetInBlock = $from.parentOffset;
      const focus = getFocusRangeInBlock(blockText, offsetInBlock, effectiveScope);
      if (focus && focus.end > focus.start) {
        // Map plain-text offsets inside parent to ProseMirror document positions
        // accounting for inline leaf nodes if any (textBetween / child walk).
        let textCursor = 0;
        let docFrom = -1;
        let docTo = -1;

        parent.forEach((child, childOffset) => {
          if (docFrom !== -1 && docTo !== -1) return;
          if (child.isText && child.text) {
            const nextTextCursor = textCursor + child.text.length;
            if (docFrom === -1 && focus.start >= textCursor && focus.start <= nextTextCursor) {
              docFrom = blockStart + childOffset + (focus.start - textCursor);
            }
            if (docTo === -1 && focus.end >= textCursor && focus.end <= nextTextCursor) {
              docTo = blockStart + childOffset + (focus.end - textCursor);
            }
            textCursor = nextTextCursor;
          } else if (child.isLeaf) {
            textCursor += child.textContent.length;
          }
        });

        if (docFrom !== -1 && docTo !== -1 && docTo > docFrom) {
          decorations.push(
            Decoration.inline(docFrom, docTo, {
              class: 'privacy-reveal',
            }),
          );
        }
      }
    }
  }

  return DecorationSet.create(state.doc, decorations);
}

export function createPrivacyPlugin(initialConfig: PrivacyPluginConfig): Plugin<PrivacyPluginConfig> {
  let cachedDecorations = DecorationSet.empty;
  let lastViewComposing = false;

  return new Plugin<PrivacyPluginConfig>({
    key: PRIVACY_PLUGIN_KEY,
    state: {
      init(_config, state) {
        cachedDecorations = buildDecorations(state, initialConfig);
        return initialConfig;
      },
      apply(tr: Transaction, prev: PrivacyPluginConfig, _oldState, newState) {
        const meta = tr.getMeta(PRIVACY_PLUGIN_KEY) as Partial<PrivacyPluginConfig> | undefined;
        const next: PrivacyPluginConfig = meta ? { ...prev, ...meta } : prev;

        // Avoid mutating focus decorations mid-IME composition
        if (lastViewComposing && !meta) {
          cachedDecorations = cachedDecorations.map(tr.mapping, tr.doc);
          return next;
        }

        if (meta || tr.docChanged || tr.selectionSet) {
          cachedDecorations = buildDecorations(newState, next);
        }
        return next;
      },
    },
    props: {
      decorations(state) {
        return cachedDecorations;
      },
      attributes(state) {
        const cfg = PRIVACY_PLUGIN_KEY.getState(state);
        if (!cfg?.enabled) {
          return {
            spellcheck: 'true',
            autocorrect: 'on',
            autocomplete: 'on',
          };
        }
        const classes = ['privacy-active', `privacy-style-${cfg.style}`];
        const attrs: Record<string, string> = {
          class: classes.join(' '),
          spellcheck: 'false',
          autocorrect: 'off',
          autocomplete: 'off',
          autocapitalize: 'off',
          'data-privacy-shield': 'on',
        };
        if (cfg.suppressScreenReader) {
          attrs['aria-hidden'] = 'true';
        }
        return attrs;
      },
      handleDOMEvents: {
        compositionstart(view: EditorView) {
          lastViewComposing = true;
          return false;
        },
        compositionend(view: EditorView) {
          lastViewComposing = false;
          // Refresh focus decoration once composition commits
          const tr = view.state.tr
            .setMeta(PRIVACY_PLUGIN_KEY, {})
            .setMeta('addToHistory', false);
          view.dispatch(tr);
          return false;
        },
      },
    },
  });
}
