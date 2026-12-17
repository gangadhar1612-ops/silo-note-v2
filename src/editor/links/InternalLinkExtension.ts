import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export interface WikiAutocompleteState {
  active: boolean;
  query: string;
  from: number;
  to: number;
  caretRect: { left: number; top: number; bottom: number } | null;
}

export const EMPTY_WIKI_AUTOCOMPLETE: WikiAutocompleteState = {
  active: false,
  query: '',
  from: 0,
  to: 0,
  caretRect: null,
};

const internalLinkKey = new PluginKey('siloInternalLinks');
const WIKI_REGEX = /\[\[([^[\]|]+?)(?:\|([^[\]]+?))?\]\]/g;

export interface InternalLinkCallbacks {
  onAutocompleteChange?: (state: WikiAutocompleteState) => void;
  onNavigateLink?: (targetTitle: string) => void;
}

export const InternalLinkExtension = Extension.create<{ callbacks?: InternalLinkCallbacks }>({
  name: 'siloInternalLink',

  addOptions() {
    return {
      callbacks: undefined,
    };
  },

  addProseMirrorPlugins() {
    const callbacks = this.options.callbacks;

    return [
      new Plugin({
        key: internalLinkKey,

        props: {
          decorations(state) {
            const decos: Decoration[] = [];
            state.doc.descendants((node, pos) => {
              if (!node.isText || !node.text) return;
              WIKI_REGEX.lastIndex = 0;
              let match: RegExpExecArray | null;
              while ((match = WIKI_REGEX.exec(node.text)) !== null) {
                const start = pos + match.index;
                const end = start + match[0].length;
                const target = (match[1] ?? '').trim();
                decos.push(
                  Decoration.inline(start, end, {
                    class:
                      'silo-wiki-link underline decoration-dotted underline-offset-4 cursor-pointer font-medium text-[var(--silo-accent)]',
                    'data-wiki-target': target,
                    title: `Open "${target}" (Click)`,
                  }),
                );
              }
            });
            return DecorationSet.create(state.doc, decos);
          },

          handleClick(_view, _pos, event) {
            const targetEl = event.target as HTMLElement | null;
            const linkEl = targetEl?.closest?.('[data-wiki-target]') as HTMLElement | null;
            if (!linkEl) return false;
            const targetTitle = linkEl.getAttribute('data-wiki-target');
            if (targetTitle) {
              event.preventDefault();
              callbacks?.onNavigateLink?.(targetTitle);
              return true;
            }
            return false;
          },
        },

        view() {
          return {
            update(view) {
              if (!callbacks?.onAutocompleteChange) return;
              const { selection, doc } = view.state;
              if (!selection.empty) {
                callbacks.onAutocompleteChange(EMPTY_WIKI_AUTOCOMPLETE);
                return;
              }
              const head = selection.head;
              const $pos = doc.resolve(head);
              const blockStart = $pos.start();
              const textBefore = doc.textBetween(blockStart, head, '\n', '\0');
              const openIdx = textBefore.lastIndexOf('[[');
              const closeIdx = textBefore.lastIndexOf(']]');

              if (openIdx >= 0 && openIdx > closeIdx) {
                const query = textBefore.slice(openIdx + 2);
                if (!query.includes('\n') && query.length <= 60) {
                  const from = blockStart + openIdx;
                  let caretRect: { left: number; top: number; bottom: number } | null = null;
                  try {
                    const coords = view.coordsAtPos(head);
                    caretRect = {
                      left: coords.left,
                      top: coords.top,
                      bottom: coords.bottom,
                    };
                  } catch {
                    caretRect = null;
                  }
                  callbacks.onAutocompleteChange({
                    active: true,
                    query,
                    from,
                    to: head,
                    caretRect,
                  });
                  return;
                }
              }
              callbacks.onAutocompleteChange(EMPTY_WIKI_AUTOCOMPLETE);
            },
          };
        },
      }),
    ];
  },
});
