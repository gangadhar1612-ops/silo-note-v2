import React, { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';

interface FindBarProps {
  editor: Editor | null;
  open: boolean;
  replaceMode: boolean;
  onToggleReplaceMode: () => void;
  onClose: () => void;
}

interface TextMatch {
  from: number;
  to: number;
}

function collectMatches(editor: Editor, query: string): TextMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const found: TextMatch[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.text) {
      const lower = node.text.toLowerCase();
      let idx = 0;
      while ((idx = lower.indexOf(q, idx)) !== -1) {
        found.push({ from: pos + idx, to: pos + idx + q.length });
        idx += q.length;
      }
    }
    return true;
  });
  return found;
}

export const FindBar: React.FC<FindBarProps> = ({
  editor,
  open,
  replaceMode,
  onToggleReplaceMode,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matches, setMatches] = useState<TextMatch[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (!open || !editor || !query.trim()) {
      setMatches([]);
      setActiveIdx(0);
      return;
    }

    const found = collectMatches(editor, query);
    setMatches(found);
    setActiveIdx(0);
    if (found.length > 0) {
      editor.chain().setTextSelection(found[0]).scrollIntoView().run();
    }
  }, [query, open, editor]);

  if (!open) return null;

  const jumpTo = (nextIdx: number) => {
    if (!editor || matches.length === 0) return;
    const wrapped = (nextIdx + matches.length) % matches.length;
    setActiveIdx(wrapped);
    editor.chain().setTextSelection(matches[wrapped]).scrollIntoView().run();
  };

  const handleReplaceCurrent = () => {
    if (!editor || matches.length === 0) return;
    const target = matches[activeIdx] ?? matches[0];
    editor
      .chain()
      .focus()
      .insertContentAt({ from: target.from, to: target.to }, replacement)
      .run();

    const refreshed = collectMatches(editor, query);
    setMatches(refreshed);
    const nextIdx = refreshed.length > 0 ? activeIdx % refreshed.length : 0;
    setActiveIdx(nextIdx);
    if (refreshed[nextIdx]) {
      editor.chain().setTextSelection(refreshed[nextIdx]).scrollIntoView().run();
    }
  };

  const handleReplaceAll = () => {
    if (!editor || matches.length === 0) return;
    const tr = editor.state.tr;
    // Apply from end to start so earlier document positions stay valid
    for (let i = matches.length - 1; i >= 0; i--) {
      const m = matches[i];
      tr.insertText(replacement, m.from, m.to);
    }
    editor.view.dispatch(tr);
    editor.commands.focus();
    setMatches([]);
    setActiveIdx(0);
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-2 px-3 sm:px-4 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
      <div className="flex flex-wrap items-center gap-1.5 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              jumpTo(e.shiftKey ? activeIdx - 1 : activeIdx + 1);
            }
            if (e.key === 'Escape') {
              onClose();
            }
          }}
          placeholder="Find in document..."
          autoFocus
          aria-label="Find text"
          className="w-40 sm:w-52 bg-transparent text-xs text-neutral-950 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
        />
        <span className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums whitespace-nowrap font-mono">
          {matches.length > 0 ? `${activeIdx + 1}/${matches.length}` : '0/0'}
        </span>
        <button
          type="button"
          onClick={() => jumpTo(activeIdx - 1)}
          disabled={matches.length === 0}
          className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-35 cursor-pointer"
          aria-label="Previous match"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => jumpTo(activeIdx + 1)}
          disabled={matches.length === 0}
          className="p-1 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-35 cursor-pointer"
          aria-label="Next match"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onToggleReplaceMode}
          className={`p-1 transition-colors cursor-pointer ${
            replaceMode
              ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
              : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800'
          }`}
          title="Toggle Replace"
          aria-label="Toggle Replace"
        >
          <Replace className="w-3.5 h-3.5" />
        </button>

        {replaceMode && (
          <>
            <div className="h-4 w-px bg-neutral-300 dark:bg-neutral-700 mx-0.5" />
            <input
              type="text"
              value={replacement}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleReplaceCurrent();
                }
                if (e.key === 'Escape') onClose();
              }}
              placeholder="Replace with..."
              aria-label="Replace text"
              className="w-36 sm:w-44 bg-transparent text-xs text-neutral-950 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={handleReplaceCurrent}
              className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-2 py-0.5 text-[11px] font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              Replace
            </button>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={handleReplaceAll}
              className="bg-indigo-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              Replace All
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          className="p-1 text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          aria-label="Close find bar"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
