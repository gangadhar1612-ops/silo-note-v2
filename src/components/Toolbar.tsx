import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Highlighter,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Palette,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  RemoveFormatting,
  SlidersHorizontal,
  Strikethrough,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import type { AutocorrectMode } from '../editor/autocorrect/AutocorrectPlugin';
import { compressDeviceImageToDataUrl } from '../editor/core/imageCompression';
import type { FocusScope } from '../editor/core/segmenter';
import type { PrivacyStyle } from '../editor/privacy/PrivacyPlugin';
import {
  addWordToPersonalDictionary,
  removeWordFromPersonalDictionary,
} from '../storage/personalDictionary';
import { usePrivacyStore, useVaultStore, useWorkspaceStore } from '../state/useStores';

interface ToolbarProps {
  editor: Editor | null;
  onReshuffleFonts: () => void;
  onOpenSecurityModel: () => void;
}

const STYLE_OPTIONS: Array<{ value: PrivacyStyle; label: string }> = [
  { value: 'scramble', label: 'Scramble' },
  { value: 'blind', label: 'Blind' },
  { value: 'blur', label: 'Soft Blur' },
  { value: 'mask', label: 'Dots' },
];

const SCOPE_OPTIONS: Array<{ value: FocusScope; label: string }> = [
  { value: '1-word', label: '1 Word' },
  { value: '3-words', label: '3 Words' },
  { value: '0-words', label: '0 Words' },
];

const AUTOCORRECT_OPTIONS: Array<{ value: AutocorrectMode; label: string; title: string }> = [
  {
    value: 'auto',
    label: 'Auto-Fix',
    title: 'Automatically fix common typos offline on Space or punctuation',
  },
  {
    value: 'underline',
    label: 'Underline',
    title: 'Underline unrecognized words with click-to-correct suggestions',
  },
  { value: 'off', label: 'Off', title: 'Turn off spellcheck and autocorrect' },
];

const TEXT_COLORS = [
  { label: 'Default', value: '' },
  { label: 'Ink Black', value: '#111827' },
  { label: 'Slate Gray', value: '#475569' },
  { label: 'Indigo', value: '#3730A3' },
  { label: 'Emerald', value: '#047857' },
  { label: 'Amber', value: '#B45309' },
  { label: 'Crimson', value: '#B91C1C' },
];

const HIGHLIGHT_COLORS = [
  { label: 'None', value: '' },
  { label: 'Butter', value: '#FEF08A' },
  { label: 'Mint', value: '#BBF7D0' },
  { label: 'Sky', value: '#BAE6FD' },
  { label: 'Lavender', value: '#E9D5FF' },
  { label: 'Rose', value: '#FECDD3' },
];

const LINE_HEIGHTS = ['1.0', '1.15', '1.5', '2.0'];
const ZOOM_OPTIONS = [75, 90, 100, 125, 150];

export const Toolbar: React.FC<ToolbarProps> = ({
  editor,
  onReshuffleFonts,
  onOpenSecurityModel,
}) => {
  const {
    enabled: shieldOn,
    style,
    revealScope,
    blurPx,
    blockExternalCopy,
    suppressScreenReader,
    autocorrectMode,
    personalWords,
    setStyle,
    setRevealScope,
    setBlurPx,
    setBlockExternalCopy,
    setSuppressScreenReader,
    setAutocorrectMode,
    setPersonalWords,
  } = usePrivacyStore();
  const { vaultEnabled, unlocked } = useVaultStore();
  const { zenMode, zoom, setZoom } = useWorkspaceStore();

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [optionsTab, setOptionsTab] = useState<'shield' | 'dictionary'>('shield');
  const [newDictWord, setNewDictWord] = useState('');
  const [linkPromptOpen, setLinkPromptOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [textColorOpen, setTextColorOpen] = useState(false);
  const [highlightOpen, setHighlightOpen] = useState(false);
  const [imageErr, setImageErr] = useState<string | null>(null);
  const [, setFormatSig] = useState('');

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editor) return;
    const computeSig = () => {
      const ts = editor.getAttributes('textStyle');
      const hl = editor.getAttributes('highlight');
      const pAttrs = editor.getAttributes('paragraph');
      const hAttrs = editor.getAttributes('heading');
      return [
        editor.isActive('bold') ? 1 : 0,
        editor.isActive('italic') ? 1 : 0,
        editor.isActive('underline') ? 1 : 0,
        editor.isActive('strike') ? 1 : 0,
        editor.isActive('bulletList') ? 1 : 0,
        editor.isActive('orderedList') ? 1 : 0,
        editor.isActive('taskList') ? 1 : 0,
        editor.isActive('link') ? 1 : 0,
        editor.isActive('heading', { level: 1 })
          ? 'h1'
          : editor.isActive('heading', { level: 2 })
            ? 'h2'
            : editor.isActive('heading', { level: 3 })
              ? 'h3'
              : editor.isActive('heading', { level: 4 })
                ? 'h4'
                : editor.isActive('heading', { level: 5 })
                  ? 'h5'
                  : editor.isActive('heading', { level: 6 })
                    ? 'h6'
                    : String(pAttrs?.textVariant ?? 'normal'),
        editor.isActive({ textAlign: 'center' })
          ? 'c'
          : editor.isActive({ textAlign: 'right' })
            ? 'r'
            : editor.isActive({ textAlign: 'justify' })
              ? 'j'
              : 'l',
        String(ts?.fontFamily ?? ''),
        String(ts?.fontSize ?? ''),
        String(ts?.color ?? ''),
        String(hl?.color ?? ''),
        String(pAttrs?.lineHeight ?? hAttrs?.lineHeight ?? ''),
        editor.can().undo() ? 1 : 0,
        editor.can().redo() ? 1 : 0,
      ].join(':');
    };

    const sync = () => {
      const next = computeSig();
      setFormatSig((prev) => (prev === next ? prev : next));
    };

    sync();
    editor.on('selectionUpdate', sync);
    editor.on('transaction', sync);
    return () => {
      editor.off('selectionUpdate', sync);
      editor.off('transaction', sync);
    };
  }, [editor]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setTextColorOpen(false);
        setHighlightOpen(false);
        setOptionsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTextColorOpen(false);
        setHighlightOpen(false);
        setOptionsOpen(false);
        setLinkPromptOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  if (zenMode) return null;

  const textStyleAttrs = editor?.getAttributes('textStyle') ?? {};
  const highlightAttrs = editor?.getAttributes('highlight') ?? {};
  const pAttrs = editor?.getAttributes('paragraph') ?? {};
  const hAttrs = editor?.getAttributes('heading') ?? {};

  const currentBlockStyle = editor?.isActive('heading', { level: 1 })
    ? 'h1'
    : editor?.isActive('heading', { level: 2 })
      ? 'h2'
      : editor?.isActive('heading', { level: 3 })
        ? 'h3'
        : editor?.isActive('heading', { level: 4 })
          ? 'h4'
          : editor?.isActive('heading', { level: 5 })
            ? 'h5'
            : editor?.isActive('heading', { level: 6 })
              ? 'h6'
              : pAttrs.textVariant === 'title'
                ? 'title'
                : pAttrs.textVariant === 'subtitle'
                  ? 'subtitle'
                  : 'normal';

  const handleStyleChange = (val: string) => {
    if (!editor) return;
    if (val === 'normal' || val === 'title' || val === 'subtitle') {
      editor.chain().focus().setParagraphVariant(val).run();
    } else if (/^h[1-6]$/.test(val)) {
      const level = Number(val.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6;
      editor.chain().focus().setHeading({ level }).run();
    }
  };

  const currentFontFamilyRaw = String(textStyleAttrs.fontFamily ?? '');
  const currentFontFamily = currentFontFamilyRaw.includes('Georgia')
    ? 'serif'
    : currentFontFamilyRaw.includes('monospace') || currentFontFamilyRaw.includes('JetBrains')
      ? 'mono'
      : 'sans';

  const handleFontFamilyChange = (val: string) => {
    if (!editor) return;
    if (val === 'sans') {
      editor.chain().focus().unsetFontFamily().run();
    } else if (val === 'serif') {
      editor.chain().focus().setFontFamily('Georgia, Cambria, "Times New Roman", serif').run();
    } else if (val === 'mono') {
      editor.chain().focus().setFontFamily('"JetBrains Mono", ui-monospace, monospace').run();
    }
  };

  const parsedSize = parseInt(String(textStyleAttrs.fontSize ?? '16'), 10);
  const currentFontSize = Number.isFinite(parsedSize) ? parsedSize : 16;

  const stepFontSize = (delta: number) => {
    if (!editor) return;
    const next = Math.max(12, Math.min(32, currentFontSize + delta));
    editor.chain().focus().setFontSize(`${next}px`).run();
  };

  const currentLineHeight = String(pAttrs.lineHeight ?? hAttrs.lineHeight ?? '1.5');

  const handleImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    setImageErr(null);
    try {
      const src = await compressDeviceImageToDataUrl(file);
      editor.chain().focus().setImage({ src }).run();
    } catch (err) {
      setImageErr(err instanceof Error ? err.message : 'Could not add that photo.');
      window.setTimeout(() => setImageErr(null), 3000);
    }
  };

  const applyLink = () => {
    if (!editor) return;
    const trimmed = linkUrl.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
    } else {
      const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      editor.chain().focus().setLink({ href }).run();
    }
    setLinkPromptOpen(false);
    setLinkUrl('');
  };

  const handleAddPersonalWord = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newDictWord.trim();
    if (!clean) return;
    const updated = await addWordToPersonalDictionary(clean, vaultEnabled, unlocked);
    setPersonalWords(updated);
    setNewDictWord('');
  };

  const handleRemovePersonalWord = async (word: string) => {
    const updated = await removeWordFromPersonalDictionary(word, vaultEnabled, unlocked);
    setPersonalWords(updated);
  };

  const btnCls = (active: boolean) =>
    `p-1.5 border transition-colors shrink-0 cursor-pointer ${
      active
        ? 'border-indigo-700/40 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
        : 'border-transparent text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800'
    }`;

  return (
    <div
      ref={toolbarRef}
      className="hidden md:block relative border-b border-neutral-200 dark:border-neutral-800 bg-[#FAFAFA] dark:bg-[#0A0A0A] px-3 sm:px-5 py-1.5"
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleImagePicked(e)}
        className="hidden"
      />

      <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
        {/* Left: Google Docs-style Rich Formatting Strip */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
            className="p-1.5 border border-transparent text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 disabled:opacity-35 cursor-pointer"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
            className="p-1.5 border border-transparent text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 disabled:opacity-35 cursor-pointer"
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className={btnCls(false)}
            title="Print (Ctrl+P)"
            aria-label="Print"
          >
            <Printer className="w-4 h-4" />
          </button>

          <select
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            aria-label="Page zoom"
            title="Zoom"
            className="ml-1 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-1.5 py-1 text-xs font-mono text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            {ZOOM_OPTIONS.map((z) => (
              <option key={z} value={z}>
                {z}%
              </option>
            ))}
          </select>

          <div className="mx-1.5 h-4 w-px bg-neutral-300 dark:bg-neutral-700 shrink-0" />

          {/* Text Style */}
          <select
            value={currentBlockStyle}
            onChange={(e) => handleStyleChange(e.target.value)}
            aria-label="Text style"
            className="border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 py-1 text-xs font-medium text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            <option value="normal">Normal text</option>
            <option value="title">Title</option>
            <option value="subtitle">Subtitle</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="h4">Heading 4</option>
            <option value="h5">Heading 5</option>
            <option value="h6">Heading 6</option>
          </select>

          {/* Font Family */}
          <select
            value={currentFontFamily}
            onChange={(e) => handleFontFamilyChange(e.target.value)}
            aria-label="Font family"
            className="ml-1 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2 py-1 text-xs font-medium text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="mono">Mono</option>
          </select>

          {/* Font Size Stepper */}
          <div className="ml-1 inline-flex items-center border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => stepFontSize(-2)}
              className="px-1.5 py-1 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Decrease font size"
              title="Smaller text"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="px-1.5 font-mono text-[11px] tabular-nums text-neutral-800 dark:text-neutral-200">
              {currentFontSize}
            </span>
            <button
              type="button"
              onClick={() => stepFontSize(2)}
              className="px-1.5 py-1 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              aria-label="Increase font size"
              title="Larger text"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>

          <div className="mx-1.5 h-4 w-px bg-neutral-300 dark:bg-neutral-700 shrink-0" />

          {/* Basic Inline Formatting */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBold().run()}
            className={btnCls(!!editor?.isActive('bold'))}
            title="Bold (Ctrl+B)"
            aria-label="Bold"
          >
            <Bold className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleItalic().run()}
            className={btnCls(!!editor?.isActive('italic'))}
            title="Italic (Ctrl+I)"
            aria-label="Italic"
          >
            <Italic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
            className={btnCls(!!editor?.isActive('underline'))}
            title="Underline (Ctrl+U)"
            aria-label="Underline"
          >
            <Underline className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleStrike().run()}
            className={btnCls(!!editor?.isActive('strike'))}
            title="Strikethrough"
            aria-label="Strikethrough"
          >
            <Strikethrough className="w-4 h-4" />
          </button>

          {/* Text Color */}
          <button
            type="button"
            onClick={() => {
              setHighlightOpen(false);
              setTextColorOpen((v) => !v);
            }}
            className={btnCls(Boolean(textStyleAttrs.color))}
            title="Text color"
            aria-label="Text color"
          >
            <Palette className="w-4 h-4" style={{ color: textStyleAttrs.color || undefined }} />
          </button>

          {/* Highlight Color */}
          <button
            type="button"
            onClick={() => {
              setTextColorOpen(false);
              setHighlightOpen((v) => !v);
            }}
            className={btnCls(Boolean(highlightAttrs.color))}
            title="Highlight color"
            aria-label="Highlight color"
          >
            <Highlighter className="w-4 h-4" />
          </button>

          <div className="mx-1.5 h-4 w-px bg-neutral-300 dark:bg-neutral-700 shrink-0" />

          <button
            type="button"
            onClick={() => {
              const prev = editor?.getAttributes('link').href as string | undefined;
              setLinkUrl(prev ?? '');
              setLinkPromptOpen((o) => !o);
            }}
            className={btnCls(!!editor?.isActive('link'))}
            title="Web Link"
            aria-label="Web Link"
          >
            <Link2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className={btnCls(false)}
            title="Photo from Device"
            aria-label="Add photo from device"
          >
            <ImagePlus className="w-4 h-4" />
          </button>

          <div className="mx-1.5 h-4 w-px bg-neutral-300 dark:bg-neutral-700 shrink-0" />

          {/* Alignment */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign('left').run()}
            className={btnCls(!!editor?.isActive({ textAlign: 'left' }))}
            title="Align Left"
            aria-label="Align Left"
          >
            <AlignLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign('center').run()}
            className={btnCls(!!editor?.isActive({ textAlign: 'center' }))}
            title="Align Center"
            aria-label="Align Center"
          >
            <AlignCenter className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign('right').run()}
            className={btnCls(!!editor?.isActive({ textAlign: 'right' }))}
            title="Align Right"
            aria-label="Align Right"
          >
            <AlignRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().setTextAlign('justify').run()}
            className={btnCls(!!editor?.isActive({ textAlign: 'justify' }))}
            title="Justify"
            aria-label="Justify"
          >
            <AlignJustify className="w-4 h-4" />
          </button>

          {/* Line Spacing */}
          <select
            value={currentLineHeight}
            onChange={(e) => editor?.chain().focus().setBlockLineHeight(e.target.value).run()}
            aria-label="Line spacing"
            title="Line spacing"
            className="ml-1 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-1.5 py-1 text-xs font-mono text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-indigo-700 cursor-pointer"
          >
            {LINE_HEIGHTS.map((lh) => (
              <option key={lh} value={lh}>
                {lh}×
              </option>
            ))}
          </select>

          <div className="mx-1.5 h-4 w-px bg-neutral-300 dark:bg-neutral-700 shrink-0" />

          {/* Lists & Indent */}
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
            className={btnCls(!!editor?.isActive('taskList'))}
            title="Checklist"
            aria-label="Checklist"
          >
            <CheckSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
            className={btnCls(!!editor?.isActive('bulletList'))}
            title="Bulleted List"
            aria-label="Bulleted List"
          >
            <List className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            className={btnCls(!!editor?.isActive('orderedList'))}
            title="Numbered List"
            aria-label="Numbered List"
          >
            <ListOrdered className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().decreaseIndent().run()}
            className={btnCls(false)}
            title="Decrease Indent (Shift+Tab)"
            aria-label="Decrease Indent"
          >
            <IndentDecrease className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().increaseIndent().run()}
            className={btnCls(false)}
            title="Increase Indent (Tab)"
            aria-label="Increase Indent"
          >
            <IndentIncrease className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => editor?.chain().focus().unsetAllMarks().clearNodes().run()}
            className={btnCls(false)}
            title="Clear Formatting"
            aria-label="Clear Formatting"
          >
            <RemoveFormatting className="w-4 h-4" />
          </button>
        </div>

        {/* Right: Auto-Fix Spelling & Hide Screen Controls */}
        <div className="flex items-center gap-2 shrink-0 pl-2 border-l border-neutral-300 dark:border-neutral-700">
          <div
            className="flex items-center border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 p-0.5"
            role="group"
            aria-label="Auto-Fix Spelling mode"
          >
            {AUTOCORRECT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                title={opt.title}
                onClick={() => setAutocorrectMode(opt.value)}
                className={`px-2 py-1 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autocorrectMode === opt.value
                    ? 'bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white font-medium'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOptionsOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              optionsOpen || shieldOn
                ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                : 'border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
            title="Hide Screen style & Personal Dictionary"
            aria-label="Hide Screen options & Personal Dictionary"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Hide Options</span>
          </button>
        </div>
      </div>

      {imageErr && (
        <div className="mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-400">{imageErr}</div>
      )}

      {/* Text Color Swatch Popover */}
      {textColorOpen && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-2">
          <span className="text-[11px] font-medium text-neutral-500 mr-1">Text:</span>
          {TEXT_COLORS.map((c) => (
            <button
              key={c.label}
              type="button"
              title={c.label}
              aria-label={`Text color ${c.label}`}
              onClick={() => {
                if (!editor) return;
                if (!c.value) editor.chain().focus().unsetColor().run();
                else editor.chain().focus().setColor(c.value).run();
                setTextColorOpen(false);
              }}
              className="h-5 w-5 border border-neutral-300 dark:border-neutral-700 cursor-pointer flex items-center justify-center text-[10px]"
              style={{ backgroundColor: c.value || '#FFFFFF' }}
            >
              {!c.value && '×'}
            </button>
          ))}
        </div>
      )}

      {/* Highlight Color Swatch Popover */}
      {highlightOpen && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-2">
          <span className="text-[11px] font-medium text-neutral-500 mr-1">Highlight:</span>
          {HIGHLIGHT_COLORS.map((c) => (
            <button
              key={c.label}
              type="button"
              title={c.label}
              aria-label={`Highlight ${c.label}`}
              onClick={() => {
                if (!editor) return;
                if (!c.value) editor.chain().focus().unsetHighlight().run();
                else editor.chain().focus().toggleHighlight({ color: c.value }).run();
                setHighlightOpen(false);
              }}
              className="h-5 w-5 border border-neutral-300 dark:border-neutral-700 cursor-pointer flex items-center justify-center text-[10px] text-neutral-800"
              style={{ backgroundColor: c.value || '#FFFFFF' }}
            >
              {!c.value && '×'}
            </button>
          ))}
        </div>
      )}

      {/* Inline Link Editor Popover */}
      {linkPromptOpen && (
        <div className="mt-2 flex items-center gap-2 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-2 max-w-md">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applyLink();
              if (e.key === 'Escape') setLinkPromptOpen(false);
            }}
            placeholder="https://example.com"
            autoFocus
            className="flex-1 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1 text-xs text-neutral-950 dark:text-neutral-100 focus:outline-none focus:border-indigo-700"
          />
          <button
            type="button"
            onClick={applyLink}
            className="bg-indigo-700 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={() => {
              editor?.chain().focus().unsetLink().run();
              setLinkPromptOpen(false);
            }}
            className="border border-neutral-300 dark:border-neutral-700 px-2.5 py-1 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            Remove
          </button>
        </div>
      )}

      {/* Hide Screen Options & Personal Dictionary Popover */}
      {optionsOpen && (
        <div className="absolute right-4 top-full z-30 mt-1.5 w-80 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-4 shadow-md">
          <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-2.5">
            <div className="flex items-center border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setOptionsTab('shield')}
                className={`px-2.5 py-1 transition-colors cursor-pointer ${
                  optionsTab === 'shield'
                    ? 'bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                Hide Screen
              </button>
              <button
                type="button"
                onClick={() => setOptionsTab('dictionary')}
                className={`px-2.5 py-1 transition-colors cursor-pointer tabular-nums ${
                  optionsTab === 'dictionary'
                    ? 'bg-white dark:bg-neutral-950 text-neutral-950 dark:text-white font-semibold'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                Dictionary ({personalWords.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOptionsOpen(false)}
              className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
              aria-label="Close options"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {optionsTab === 'shield' ? (
            <div className="mt-3 space-y-3 text-xs">
              <div>
                <div className="mb-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
                  Hiding Style
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setStyle(opt.value)}
                      className={`border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        style === opt.value
                          ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-semibold'
                          : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {style !== 'blind' && (
                <div>
                  <div className="mb-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
                    Readable Area Around Cursor
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SCOPE_OPTIONS.map((s) => (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => setRevealScope(s.value)}
                        className={`border px-2 py-1 text-center cursor-pointer ${
                          revealScope === s.value
                            ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-semibold'
                            : 'border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {style === 'blur' && (
                <div>
                  <div className="flex items-center justify-between font-semibold text-neutral-900 dark:text-neutral-100">
                    <span>Blur Strength</span>
                    <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                      {blurPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={12}
                    step={1}
                    value={blurPx}
                    onChange={(e) => setBlurPx(Number(e.target.value))}
                    aria-label="Blur strength"
                    className="mt-1.5 w-full accent-indigo-700 cursor-pointer"
                  />
                </div>
              )}

              <label className="flex items-start justify-between gap-3 cursor-pointer pt-1">
                <div>
                  <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                    Pause Device Copy When Hidden
                  </div>
                  <div className="text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Keeps copied text inside the editor while Hide Screen is on.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={blockExternalCopy}
                  onChange={(e) => setBlockExternalCopy(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-indigo-700 cursor-pointer"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                    Mute Screen-Reader Output
                  </div>
                  <div className="text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Silence spoken accessibility reading while Hide Screen is on.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={suppressScreenReader}
                  onChange={(e) => setSuppressScreenReader(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-indigo-700 cursor-pointer"
                />
              </label>

              <div className="pt-2.5 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onReshuffleFonts();
                    setOptionsOpen(false);
                  }}
                  className="inline-flex items-center gap-1.5 border border-neutral-300 dark:border-neutral-700 px-2.5 py-1.5 font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Scramble
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOptionsOpen(false);
                    onOpenSecurityModel();
                  }}
                  className="text-indigo-700 dark:text-indigo-400 font-semibold hover:underline cursor-pointer"
                >
                  Privacy Guide
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-3 text-xs">
              <p className="text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                Undo an auto-fix twice with Backspace to save a word automatically.{' '}
                {vaultEnabled ? 'Protected by your app password.' : 'Saved on this device.'}
              </p>

              <form onSubmit={(e) => void handleAddPersonalWord(e)} className="mt-2.5 flex gap-1.5">
                <input
                  type="text"
                  value={newDictWord}
                  onChange={(e) => setNewDictWord(e.target.value)}
                  placeholder="Add name, slang, or term..."
                  disabled={vaultEnabled && !unlocked}
                  className="flex-1 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1 text-xs text-neutral-950 dark:text-neutral-100 focus:border-indigo-700 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={vaultEnabled && !unlocked}
                  className="bg-neutral-950 dark:bg-white px-2.5 py-1 text-xs font-semibold text-white dark:text-neutral-950 hover:opacity-90 disabled:opacity-40 cursor-pointer"
                >
                  Add
                </button>
              </form>

              <div className="mt-3 max-h-40 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800">
                {personalWords.length === 0 ? (
                  <p className="py-3 text-center text-[11px] text-neutral-400 dark:text-neutral-500">
                    No custom words saved yet.
                  </p>
                ) : (
                  personalWords.map((word) => (
                    <div key={word} className="flex items-center justify-between py-1.5 text-xs">
                      <span className="text-neutral-900 dark:text-neutral-200 font-medium">{word}</span>
                      <button
                        type="button"
                        onClick={() => void handleRemovePersonalWord(word)}
                        className="p-1 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        aria-label={`Remove ${word}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
