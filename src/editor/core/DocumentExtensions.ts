import { Extension } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { countWordsAndGraphemes } from './segmenter';

export type ParagraphVariant = 'normal' | 'title' | 'subtitle';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    documentLayout: {
      setIndent: (indent: number) => ReturnType;
      increaseIndent: () => ReturnType;
      decreaseIndent: () => ReturnType;
      setBlockLineHeight: (lineHeight: string | null) => ReturnType;
      setParagraphVariant: (variant: ParagraphVariant) => ReturnType;
    };
  }
}

export const DocumentLayoutExtension = Extension.create({
  name: 'documentLayout',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const raw = element.getAttribute('data-indent');
              const parsed = raw ? parseInt(raw, 10) : 0;
              return Number.isFinite(parsed) ? Math.max(0, Math.min(8, parsed)) : 0;
            },
            renderHTML: (attributes) => {
              const val = Number(attributes.indent ?? 0);
              if (!val || val <= 0) return {};
              return {
                'data-indent': String(val),
                style: `margin-left: ${val * 28}px;`,
              };
            },
          },
          lineHeight: {
            default: null,
            parseHTML: (element) => element.style.lineHeight || null,
            renderHTML: (attributes) => {
              if (!attributes.lineHeight) return {};
              return {
                style: `line-height: ${attributes.lineHeight};`,
              };
            },
          },
          textVariant: {
            default: 'normal',
            parseHTML: (element) => element.getAttribute('data-text-variant') || 'normal',
            renderHTML: (attributes) => {
              if (!attributes.textVariant || attributes.textVariant === 'normal') return {};
              return {
                'data-text-variant': attributes.textVariant,
                class: `doc-${attributes.textVariant}`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setIndent:
        (indent: number) =>
        ({ commands }) => {
          const clamped = Math.max(0, Math.min(8, indent));
          return (
            commands.updateAttributes('paragraph', { indent: clamped }) ||
            commands.updateAttributes('heading', { indent: clamped })
          );
        },

      increaseIndent:
        () =>
        ({ editor, state, dispatch }) => {
          if (editor.isActive('bulletList') || editor.isActive('orderedList')) {
            return editor.commands.sinkListItem('listItem');
          }
          if (editor.isActive('taskList')) {
            return editor.commands.sinkListItem('taskItem');
          }
          const { from, to } = state.selection;
          let changed = false;
          const tr = state.tr;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              const cur = Number(node.attrs.indent ?? 0);
              if (cur < 8) {
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: cur + 1 });
                changed = true;
              }
            }
          });
          if (changed && dispatch) dispatch(tr);
          return changed;
        },

      decreaseIndent:
        () =>
        ({ editor, state, dispatch }) => {
          if (editor.isActive('bulletList') || editor.isActive('orderedList')) {
            return editor.commands.liftListItem('listItem');
          }
          if (editor.isActive('taskList')) {
            return editor.commands.liftListItem('taskItem');
          }
          const { from, to } = state.selection;
          let changed = false;
          const tr = state.tr;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              const cur = Number(node.attrs.indent ?? 0);
              if (cur > 0) {
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: cur - 1 });
                changed = true;
              }
            }
          });
          if (changed && dispatch) dispatch(tr);
          return changed;
        },

      setBlockLineHeight:
        (lineHeight: string | null) =>
        ({ state, dispatch }) => {
          const { from, to } = state.selection;
          let changed = false;
          const tr = state.tr;
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'paragraph' || node.type.name === 'heading') {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight });
              changed = true;
            }
          });
          if (changed && dispatch) dispatch(tr);
          return changed;
        },

      setParagraphVariant:
        (variant: ParagraphVariant) =>
        ({ commands }) => {
          return commands.setNode('paragraph', { textVariant: variant });
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('table')) {
          return this.editor.commands.goToNextCell();
        }
        if (this.editor.isActive('bulletList') || this.editor.isActive('orderedList')) {
          return this.editor.commands.sinkListItem('listItem');
        }
        if (this.editor.isActive('taskList')) {
          return this.editor.commands.sinkListItem('taskItem');
        }
        return this.editor.commands.increaseIndent();
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('table')) {
          return this.editor.commands.goToPreviousCell();
        }
        if (this.editor.isActive('bulletList') || this.editor.isActive('orderedList')) {
          return this.editor.commands.liftListItem('listItem');
        }
        if (this.editor.isActive('taskList')) {
          return this.editor.commands.liftListItem('taskItem');
        }
        return this.editor.commands.decreaseIndent();
      },
    };
  },
});

export interface ExtractedHeading {
  id: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  pos: number;
}

export interface ExtractedDocStats {
  words: number;
  characters: number;
  charsNoSpaces: number;
  readingMinutes: number;
  headings: ExtractedHeading[];
}

export function extractDocumentStats(doc: ProseMirrorNode): ExtractedDocStats {
  const text = doc.textBetween(0, doc.content.size, '\n');
  const { words, characters } = countWordsAndGraphemes(text);
  const charsNoSpaces = text.replace(/\s+/g, '').length;
  const readingMinutes = Math.max(1, Math.ceil(words / 220));

  const headings: ExtractedHeading[] = [];
  let idx = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const level = Math.max(1, Math.min(6, Number(node.attrs.level ?? 1))) as 1 | 2 | 3 | 4 | 5 | 6;
      const headingText = node.textContent.trim() || `Untitled Section ${idx + 1}`;
      headings.push({
        id: `h-${pos}-${idx++}`,
        level,
        text: headingText,
        pos,
      });
      return false;
    }
    return true;
  });

  return {
    words,
    characters,
    charsNoSpaces,
    readingMinutes,
    headings,
  };
}
