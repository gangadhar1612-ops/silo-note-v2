import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  Bold,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Heading1,
  Heading2,
  ImagePlus,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Shield,
  Underline,
} from 'lucide-react';
import { compressDeviceImageToDataUrl } from '../editor/core/imageCompression';
import { commitStealthCandidate } from '../editor/transliteration/StealthTranslitPlugin';
import { usePrivacyStore, useWorkspaceStore } from '../state/useStores';

interface MobileBottomToolbarProps {
  editor: Editor | null;
  onToggleShield: () => void;
}

export const MobileBottomToolbar: React.FC<MobileBottomToolbarProps> = ({
  editor,
  onToggleShield,
}) => {
  const { enabled: shieldOn, inputScript, setInputScript, kannadaLive } = usePrivacyStore();
  const { counts } = useWorkspaceStore();
  const [collapsed, setCollapsed] = useState(false);
  const [bottomOffset, setBottomOffset] = useState(0);
  const [imageErr, setImageErr] = useState<string | null>(null);
  const [, setSig] = useState('');

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const tapTimesRef = useRef<number[]>([]);

  const handleWordCountTap = () => {
    const now = Date.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 1800);
    recent.push(now);
    if (recent.length >= 5) {
      tapTimesRef.current = [];
      setInputScript(inputScript === 'kn' ? 'en' : 'kn');
    } else {
      tapTimesRef.current = recent;
    }
  };

  // Track mobile virtual keyboard height via visualViewport
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const syncViewport = () => {
      const offset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setBottomOffset(Math.round(offset));
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!editor) return;
    const sync = () => {
      setSig(
        [
          editor.isActive('heading', { level: 1 }) ? 1 : 0,
          editor.isActive('heading', { level: 2 }) ? 1 : 0,
          editor.isActive('bold') ? 1 : 0,
          editor.isActive('italic') ? 1 : 0,
          editor.isActive('underline') ? 1 : 0,
          editor.isActive('taskList') ? 1 : 0,
          editor.isActive('bulletList') ? 1 : 0,
          editor.isActive('orderedList') ? 1 : 0,
        ].join(':'),
      );
    };
    sync();
    editor.on('selectionUpdate', sync);
    editor.on('transaction', sync);
    return () => {
      editor.off('selectionUpdate', sync);
      editor.off('transaction', sync);
    };
  }, [editor]);

  const handlePhotoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    setImageErr(null);
    try {
      const src = await compressDeviceImageToDataUrl(file);
      editor.chain().focus().setImage({ src }).run();
    } catch (err) {
      setImageErr(err instanceof Error ? err.message : 'Could not add photo.');
      window.setTimeout(() => setImageErr(null), 2500);
    }
  };

  if (collapsed) {
    return (
      <div
        style={{ bottom: `${bottomOffset + 12}px` }}
        className="md:hidden fixed inset-x-3 z-30 flex items-center justify-between gap-2 pointer-events-none"
      >
        <div
          onClick={handleWordCountTap}
          className="pointer-events-auto flex items-center gap-1.5 border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#111111]/95 px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 shadow-sm select-none cursor-default"
        >
          <span>{counts.words} words</span>
          {inputScript === 'kn' && (
            <span className="text-neutral-400 dark:text-neutral-600" aria-hidden="true">
              •
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleShield}
            aria-pressed={shieldOn}
            aria-label={shieldOn ? 'Turn Hide Screen off' : 'Turn Hide Screen on'}
            className={`flex items-center justify-center min-w-[44px] min-h-[44px] px-3 text-xs font-semibold border shadow-md whitespace-nowrap cursor-pointer ${
              shieldOn
                ? 'border-indigo-800 bg-indigo-700 text-white'
                : 'border-neutral-900 dark:border-neutral-200 bg-neutral-950 dark:bg-white text-white dark:text-neutral-950'
            }`}
          >
            {shieldOn ? <Shield className="w-4 h-4 mr-1.5" /> : <EyeOff className="w-4 h-4 mr-1.5" />}
            <span>{shieldOn ? 'Hidden' : 'Hide'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand mobile formatting bar"
            className="flex items-center justify-center min-w-[44px] min-h-[44px] border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#111111] text-neutral-800 dark:text-neutral-200 shadow-md cursor-pointer"
          >
            <ChevronUp className="w-5 h-5" />
          </button>
        </div>
      </div>
    );
  }

  const chipCls = (active: boolean) =>
    `inline-flex items-center justify-center min-w-[44px] min-h-[44px] px-2.5 border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
        : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200'
    }`;

  return (
    <div
      style={{ bottom: `${bottomOffset}px` }}
      className="md:hidden fixed inset-x-0 z-30 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]"
    >
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handlePhotoPicked(e)}
        className="hidden"
      />

      {imageErr && (
        <div className="border-b border-rose-200 bg-rose-50 px-3 py-1 text-xs text-rose-700">
          {imageErr}
        </div>
      )}

      {/* Unlabeled 1-2-3 Candidate Strip inside Sticky Mobile Keyboard Bar */}
      {inputScript === 'kn' &&
        kannadaLive.activeToken &&
        kannadaLive.candidates.length > 0 &&
        editor && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-2 py-1">
            {kannadaLive.candidates.map((cand, idx) => (
              <button
                key={`${cand}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  commitStealthCandidate(
                    editor.view,
                    kannadaLive.from,
                    kannadaLive.to,
                    kannadaLive.activeToken!,
                    cand,
                    true,
                  );
                }}
                className={`inline-flex items-center min-h-[44px] px-3 text-sm border whitespace-nowrap shrink-0 cursor-pointer ${
                  idx === 0
                    ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-200 font-semibold'
                    : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100'
                }`}
              >
                <span>{`${idx + 1}. ${cand}`}</span>
              </button>
            ))}
          </div>
        )}

      {/* Horizontally Scrollable Formatting Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-2 py-1.5">
        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
          className={chipCls(Boolean(editor?.isActive('heading', { level: 1 })))}
          aria-label="Heading 1"
        >
          <Heading1 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          className={chipCls(Boolean(editor?.isActive('heading', { level: 2 })))}
          aria-label="Heading 2"
        >
          <Heading2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleBold().run()}
          className={chipCls(Boolean(editor?.isActive('bold')))}
          aria-label="Bold"
        >
          <Bold className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          className={chipCls(Boolean(editor?.isActive('italic')))}
          aria-label="Italic"
        >
          <Italic className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
          className={chipCls(Boolean(editor?.isActive('underline')))}
          aria-label="Underline"
        >
          <Underline className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleTaskList().run()}
          className={chipCls(Boolean(editor?.isActive('taskList')))}
          aria-label="Checklist"
        >
          <CheckSquare className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          className={chipCls(Boolean(editor?.isActive('bulletList')))}
          aria-label="Bulleted list"
        >
          <List className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          className={chipCls(Boolean(editor?.isActive('orderedList')))}
          aria-label="Numbered list"
        >
          <ListOrdered className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => editor?.chain().focus().increaseIndent().run()}
          className={chipCls(false)}
          aria-label="Increase indent"
        >
          <IndentIncrease className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => photoInputRef.current?.click()}
          className={chipCls(false)}
          aria-label="Add photo from device"
        >
          <ImagePlus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          className={chipCls(false)}
          aria-label="Collapse mobile toolbar"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {/* Quiet Mobile Footer Bar (Word-Count Indicator + Subtle Dot Indicator) */}
      <div className="flex items-center justify-between border-t border-neutral-100 dark:border-neutral-900 px-3 py-1 text-[11px] text-neutral-500 dark:text-neutral-400">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span onClick={handleWordCountTap} className="select-none cursor-default">
            {counts.words} words
          </span>
          <span aria-hidden="true">·</span>
          <span>{counts.characters} chars</span>
          {inputScript === 'kn' && (
            <span className="text-neutral-400 dark:text-neutral-600 select-none" aria-hidden="true">
              •
            </span>
          )}
        </div>
        <span className="text-emerald-700 dark:text-emerald-400 font-medium">Offline Ready</span>
      </div>
    </div>
  );
};
