import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  Check,
  ChevronRight,
  ImagePlus,
  Link2,
  Printer,
  Star,
  Table2,
  Upload,
} from 'lucide-react';
import { compressDeviceImageToDataUrl } from '../editor/core/imageCompression';
import { DOC_TEMPLATES, type DocTemplate } from '../editor/core/templates';
import { usePrivacyStore, useWorkspaceStore } from '../state/useStores';

interface MenuBarProps {
  editor: Editor | null;
  activeDocStarred: boolean;
  onCreateDoc: (template: DocTemplate) => void;
  onImportFile: (file: File) => void;
  onDuplicateActive: () => void;
  onSaveAsTemplate?: () => void;
  onFocusTitle: () => void;
  onToggleStar: () => void;
  onDeleteActive: () => void;
  onOpenVersionHistory: () => void;
  onOpenPageSetup: () => void;
  onOpenExport: () => void;
  onOpenWordCount: () => void;
  onOpenPersonalDict: () => void;
  onOpenWelcomeTips: () => void;
  onOpenSecurityModel: () => void;
  onOpenShortcuts: () => void;
}

type MenuId = 'file' | 'edit' | 'view' | 'insert' | 'format' | 'tools' | 'help';

const ZOOM_LEVELS = [75, 90, 100, 125, 150];
const LINE_HEIGHTS = [
  { value: '1.0', label: 'Single (1.0)' },
  { value: '1.15', label: '1.15' },
  { value: '1.5', label: '1.5 (Comfortable)' },
  { value: '2.0', label: 'Double (2.0)' },
];

export const MenuBar: React.FC<MenuBarProps> = ({
  editor,
  activeDocStarred,
  onCreateDoc,
  onImportFile,
  onDuplicateActive,
  onSaveAsTemplate,
  onFocusTitle,
  onToggleStar,
  onDeleteActive,
  onOpenVersionHistory,
  onOpenPageSetup,
  onOpenExport,
  onOpenWordCount,
  onOpenPersonalDict,
  onOpenWelcomeTips,
  onOpenSecurityModel,
  onOpenShortcuts,
}) => {
  const {
    showRuler,
    setShowRuler,
    zoom,
    setZoom,
    zenMode,
    setZenMode,
    themeMode,
    setThemeMode,
    setFindOpen,
    setSidebarTab,
    setSidebarOpen,
  } = useWorkspaceStore();
  const { autocorrectMode, setAutocorrectMode } = usePrivacyStore();

  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [tableHover, setTableHover] = useState<{ rows: number; cols: number } | null>(null);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const barRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setLinkDialogOpen(false);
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

  const closeAndRun = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const handleImagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    try {
      const src = await compressDeviceImageToDataUrl(file);
      editor.chain().focus().setImage({ src }).run();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not add that photo.');
      window.setTimeout(() => setNotice(null), 3000);
    }
  };

  const handleImportPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onImportFile(file);
  };

  const applyLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const raw = linkUrlInput.trim();
    if (!raw) {
      editor.chain().focus().unsetLink().run();
    } else {
      const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      editor.chain().focus().setLink({ href }).run();
    }
    setLinkDialogOpen(false);
    setLinkUrlInput('');
  };

  const menuBtnCls = (id: MenuId) =>
    `px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
      openMenu === id
        ? 'bg-neutral-200 dark:bg-neutral-800 text-neutral-950 dark:text-white'
        : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800/80'
    }`;

  const itemCls =
    'w-full flex items-center justify-between gap-4 px-3 py-1.5 text-left text-xs text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap';

  const insideTable = Boolean(editor?.isActive('table'));

  return (
    <div
      ref={barRef}
      className="hidden md:flex relative items-center justify-between border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] px-3 sm:px-5 py-0.5 select-none"
      role="menubar"
      aria-label="Document menus"
    >
      {/* Hidden device pickers */}
      <input
        ref={importInputRef}
        type="file"
        accept=".docx,.md,.markdown,.txt,.html,.htm"
        onChange={handleImportPicked}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => void handleImagePicked(e)}
        className="hidden"
      />

      <div className="flex items-center gap-0.5">
        {/* FILE */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'file'}
            onClick={() => setOpenMenu((m) => (m === 'file' ? null : 'file'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('file');
            }}
            className={menuBtnCls('file')}
          >
            File
          </button>
          {openMenu === 'file' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-60 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                New Document
              </div>
              {DOC_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => closeAndRun(() => onCreateDoc(tpl))}
                  className={itemCls}
                >
                  <span>{tpl.label}</span>
                  <ChevronRight className="w-3 h-3 text-neutral-400" />
                </button>
              ))}
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(() => importInputRef.current?.click())}
                className={itemCls}
              >
                <span className="inline-flex items-center gap-2">
                  <Upload className="w-3.5 h-3.5 text-neutral-500" />
                  Open from Device (.docx, .md, .txt)
                </span>
              </button>
              <button type="button" onClick={() => closeAndRun(onOpenExport)} className={itemCls}>
                <span>Download to Device / Safe Backup...</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button type="button" onClick={() => closeAndRun(onDuplicateActive)} className={itemCls}>
                <span>Make a Copy</span>
              </button>
              {onSaveAsTemplate && (
                <button type="button" onClick={() => closeAndRun(onSaveAsTemplate)} className={itemCls}>
                  <span>Save as Custom Template</span>
                </button>
              )}
              <button type="button" onClick={() => closeAndRun(onFocusTitle)} className={itemCls}>
                <span>Rename</span>
              </button>
              <button type="button" onClick={() => closeAndRun(onToggleStar)} className={itemCls}>
                <span className="inline-flex items-center gap-2">
                  <Star className={`w-3.5 h-3.5 ${activeDocStarred ? 'fill-amber-400 text-amber-500' : 'text-neutral-500'}`} />
                  {activeDocStarred ? 'Remove Star' : 'Add Star'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(onDeleteActive)}
                className={`${itemCls} text-rose-700 dark:text-rose-400`}
              >
                <span>Move to Trash</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(onOpenVersionHistory)}
                className={itemCls}
              >
                <span>Version History</span>
              </button>
              <button type="button" onClick={() => closeAndRun(onOpenPageSetup)} className={itemCls}>
                <span>Page Setup</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => window.print())}
                className={itemCls}
              >
                <span className="inline-flex items-center gap-2">
                  <Printer className="w-3.5 h-3.5 text-neutral-500" />
                  Print
                </span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+P</span>
              </button>
            </div>
          )}
        </div>

        {/* EDIT */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'edit'}
            onClick={() => setOpenMenu((m) => (m === 'edit' ? null : 'edit'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('edit');
            }}
            className={menuBtnCls('edit')}
          >
            Edit
          </button>
          {openMenu === 'edit' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-56 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <button
                type="button"
                disabled={!editor?.can().undo()}
                onClick={() => closeAndRun(() => editor?.chain().focus().undo().run())}
                className={`${itemCls} disabled:opacity-40`}
              >
                <span>Undo</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+Z</span>
              </button>
              <button
                type="button"
                disabled={!editor?.can().redo()}
                onClick={() => closeAndRun(() => editor?.chain().focus().redo().run())}
                className={`${itemCls} disabled:opacity-40`}
              >
                <span>Redo</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+Y</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().selectAll().run())}
                className={itemCls}
              >
                <span>Select All</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+A</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => setFindOpen(true, false))}
                className={itemCls}
              >
                <span>Find</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+F</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => setFindOpen(true, true))}
                className={itemCls}
              >
                <span>Find and Replace</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+H</span>
              </button>
            </div>
          )}
        </div>

        {/* VIEW */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'view'}
            onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('view');
            }}
            className={menuBtnCls('view')}
          >
            View
          </button>
          {openMenu === 'view' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-56 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <button
                type="button"
                onClick={() => closeAndRun(() => setShowRuler(!showRuler))}
                className={itemCls}
              >
                <span>Show Page Ruler</span>
                {showRuler && <Check className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />}
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => {
                    setSidebarTab('outline');
                    setSidebarOpen(true);
                  })
                }
                className={itemCls}
              >
                <span>Show Document Outline</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                Zoom
              </div>
              <div className="px-3 py-1 flex items-center gap-1">
                {ZOOM_LEVELS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => closeAndRun(() => setZoom(z))}
                    className={`px-1.5 py-0.5 text-[11px] font-mono border cursor-pointer ${
                      zoom === z
                        ? 'border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold'
                        : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    {z}%
                  </button>
                ))}
              </div>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(() => setZenMode(true))}
                className={itemCls}
              >
                <span>Focus Mode (Distraction-Free)</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                Theme
              </div>
              {(['light', 'dark', 'system', 'reading', 'focus'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => closeAndRun(() => setThemeMode(t))}
                  className={itemCls}
                >
                  <span className="capitalize">{t} Theme</span>
                  {themeMode === t && <Check className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* INSERT */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'insert'}
            onClick={() => setOpenMenu((m) => (m === 'insert' ? null : 'insert'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('insert');
            }}
            className={menuBtnCls('insert')}
          >
            Insert
          </button>
          {openMenu === 'insert' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-60 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <button
                type="button"
                onClick={() => closeAndRun(() => imageInputRef.current?.click())}
                className={itemCls}
              >
                <span className="inline-flex items-center gap-2">
                  <ImagePlus className="w-3.5 h-3.5 text-neutral-500" />
                  Photo from Device
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => {
                    const prev = editor?.getAttributes('link').href as string | undefined;
                    setLinkUrlInput(prev ?? '');
                    setLinkDialogOpen(true);
                  })
                }
                className={itemCls}
              >
                <span className="inline-flex items-center gap-2">
                  <Link2 className="w-3.5 h-3.5 text-neutral-500" />
                  Web Link
                </span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().insertContent('[[').run())}
                className={itemCls}
              >
                <span>Internal Note Link ([[)</span>
              </button>

              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />

              {/* Interactive 6x6 Table Picker */}
              <div className="px-3 py-1.5">
                <div className="flex items-center justify-between text-xs text-neutral-700 dark:text-neutral-300 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Table2 className="w-3.5 h-3.5 text-neutral-500" />
                    Table
                  </span>
                  <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-400 tabular-nums">
                    {tableHover ? `${tableHover.rows} × ${tableHover.cols}` : 'Pick size'}
                  </span>
                </div>
                <div
                  className="grid grid-cols-6 gap-1 w-fit"
                  onMouseLeave={() => setTableHover(null)}
                >
                  {Array.from({ length: 36 }).map((_, idx) => {
                    const r = Math.floor(idx / 6) + 1;
                    const c = (idx % 6) + 1;
                    const active =
                      tableHover !== null && r <= tableHover.rows && c <= tableHover.cols;
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Insert ${r} by ${c} table`}
                        onMouseEnter={() => setTableHover({ rows: r, cols: c })}
                        onClick={() =>
                          closeAndRun(() => {
                            editor
                              ?.chain()
                              .focus()
                              .insertTable({ rows: r, cols: c, withHeaderRow: true })
                              .run();
                            setTableHover(null);
                          })
                        }
                        className={`h-4 w-4 border transition-colors cursor-pointer ${
                          active
                            ? 'border-indigo-700 bg-indigo-500/80'
                            : 'border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {insideTable && (
                <>
                  <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
                  <button
                    type="button"
                    onClick={() => closeAndRun(() => editor?.chain().focus().addRowAfter().run())}
                    className={itemCls}
                  >
                    <span>Add Row Below</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeAndRun(() => editor?.chain().focus().addColumnAfter().run())}
                    className={itemCls}
                  >
                    <span>Add Column Right</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeAndRun(() => editor?.chain().focus().deleteRow().run())}
                    className={itemCls}
                  >
                    <span>Delete Row</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeAndRun(() => editor?.chain().focus().deleteColumn().run())}
                    className={itemCls}
                  >
                    <span>Delete Column</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeAndRun(() => editor?.chain().focus().deleteTable().run())}
                    className={`${itemCls} text-rose-700 dark:text-rose-400`}
                  >
                    <span>Delete Table</span>
                  </button>
                </>
              )}

              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleTaskList().run())}
                className={itemCls}
              >
                <span>Checklist</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().setHorizontalRule().run())}
                className={itemCls}
              >
                <span>Horizontal Divider Line</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleBlockquote().run())}
                className={itemCls}
              >
                <span>Quote Block</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleCodeBlock().run())}
                className={itemCls}
              >
                <span>Code Block</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() =>
                    editor
                      ?.chain()
                      .focus()
                      .insertContent(
                        new Date().toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }),
                      )
                      .run(),
                  )
                }
                className={itemCls}
              >
                <span>Current Date &amp; Time</span>
              </button>
            </div>
          )}
        </div>

        {/* FORMAT */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'format'}
            onClick={() => setOpenMenu((m) => (m === 'format' ? null : 'format'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('format');
            }}
            className={menuBtnCls('format')}
          >
            Format
          </button>
          {openMenu === 'format' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-60 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm max-h-[75vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleBold().run())}
                className={itemCls}
              >
                <span>Bold</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+B</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleItalic().run())}
                className={itemCls}
              >
                <span>Italic</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+I</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleUnderline().run())}
                className={itemCls}
              >
                <span>Underline</span>
                <span className="font-mono text-[10px] text-neutral-400">Ctrl+U</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleStrike().run())}
                className={itemCls}
              >
                <span>Strikethrough</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleSuperscript().run())}
                className={itemCls}
              >
                <span>Superscript</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().toggleSubscript().run())}
                className={itemCls}
              >
                <span>Subscript</span>
              </button>

              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                Paragraph Styles
              </div>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => editor?.chain().focus().setParagraphVariant('normal').run())
                }
                className={itemCls}
              >
                <span>Normal Text</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => editor?.chain().focus().setParagraphVariant('title').run())
                }
                className={itemCls}
              >
                <span>Title</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => editor?.chain().focus().setParagraphVariant('subtitle').run())
                }
                className={itemCls}
              >
                <span>Subtitle</span>
              </button>
              {([1, 2, 3, 4, 5, 6] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() =>
                    closeAndRun(() => editor?.chain().focus().toggleHeading({ level: lvl }).run())
                  }
                  className={itemCls}
                >
                  <span>Heading {lvl}</span>
                </button>
              ))}

              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                Align &amp; Line Spacing
              </div>
              <div className="px-3 py-1 flex items-center gap-1">
                {(['left', 'center', 'right', 'justify'] as const).map((al) => (
                  <button
                    key={al}
                    type="button"
                    onClick={() =>
                      closeAndRun(() => editor?.chain().focus().setTextAlign(al).run())
                    }
                    className="px-2 py-0.5 text-[11px] capitalize border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    {al}
                  </button>
                ))}
              </div>
              {LINE_HEIGHTS.map((lh) => (
                <button
                  key={lh.value}
                  type="button"
                  onClick={() =>
                    closeAndRun(() => editor?.chain().focus().setBlockLineHeight(lh.value).run())
                  }
                  className={itemCls}
                >
                  <span>Line Spacing: {lh.label}</span>
                </button>
              ))}

              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().increaseIndent().run())}
                className={itemCls}
              >
                <span>Increase Indent</span>
                <span className="font-mono text-[10px] text-neutral-400">Tab</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(() => editor?.chain().focus().decreaseIndent().run())}
                className={itemCls}
              >
                <span>Decrease Indent</span>
                <span className="font-mono text-[10px] text-neutral-400">Shift+Tab</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  closeAndRun(() => editor?.chain().focus().unsetAllMarks().clearNodes().run())
                }
                className={itemCls}
              >
                <span>Clear Formatting</span>
              </button>
            </div>
          )}
        </div>

        {/* TOOLS */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'tools'}
            onClick={() => setOpenMenu((m) => (m === 'tools' ? null : 'tools'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('tools');
            }}
            className={menuBtnCls('tools')}
          >
            Tools
          </button>
          {openMenu === 'tools' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-64 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <button type="button" onClick={() => closeAndRun(onOpenWordCount)} className={itemCls}>
                <span>Word Count</span>
              </button>
              <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
              <div className="px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                Auto-Fix Spelling
              </div>
              {(
                [
                  { id: 'auto', label: 'Auto-Fix Typos' },
                  { id: 'underline', label: 'Underline Only' },
                  { id: 'off', label: 'Off' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => closeAndRun(() => setAutocorrectMode(m.id))}
                  className={itemCls}
                >
                  <span>{m.label}</span>
                  {autocorrectMode === m.id && (
                    <Check className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
                  )}
                </button>
              ))}
              <button
                type="button"
                onClick={() => closeAndRun(onOpenPersonalDict)}
                className={itemCls}
              >
                <span>Personal Dictionary</span>
              </button>
            </div>
          )}
        </div>

        {/* HELP */}
        <div className="relative">
          <button
            type="button"
            role="menuitem"
            aria-expanded={openMenu === 'help'}
            onClick={() => setOpenMenu((m) => (m === 'help' ? null : 'help'))}
            onMouseEnter={() => {
              if (openMenu) setOpenMenu('help');
            }}
            className={menuBtnCls('help')}
          >
            Help
          </button>
          {openMenu === 'help' && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-56 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] py-1 shadow-sm">
              <button
                type="button"
                onClick={() => closeAndRun(onOpenWelcomeTips)}
                className={itemCls}
              >
                <span>Quick Welcome Tips</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(onOpenSecurityModel)}
                className={itemCls}
              >
                <span>Privacy Guide</span>
              </button>
              <button
                type="button"
                onClick={() => closeAndRun(onOpenShortcuts)}
                className={itemCls}
              >
                <span>Keyboard Shortcuts</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {notice && (
        <span className="text-xs font-medium text-rose-700 dark:text-rose-400">{notice}</span>
      )}

      {/* Inline Web Link Dialog (Zero window.prompt) */}
      {linkDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4">
          <form
            onSubmit={applyLink}
            className="w-full max-w-sm border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-5"
          >
            <h3 className="text-sm font-semibold text-neutral-950 dark:text-white">Insert Web Link</h3>
            <input
              type="url"
              value={linkUrlInput}
              onChange={(e) => setLinkUrlInput(e.target.value)}
              placeholder="https://example.com"
              autoFocus
              className="mt-3 w-full border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-950 dark:text-white focus:border-indigo-700 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  editor?.chain().focus().unsetLink().run();
                  setLinkDialogOpen(false);
                }}
                className="border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                Remove Link
              </button>
              <button
                type="button"
                onClick={() => setLinkDialogOpen(false)}
                className="border border-neutral-300 dark:border-neutral-700 px-3 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 cursor-pointer"
              >
                Apply
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
