import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Placeholder from '@tiptap/extension-placeholder';
import { Color, FontFamily, FontSize, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpRight, BookPlus, Eye, Link2, Mic, Paperclip, Plus, Tag, X } from 'lucide-react';
import {
  AutocorrectExtension,
  dispatchAutocorrectMeta,
} from '../editor/autocorrect/AutocorrectExtension';
import { autocorrectEngine } from '../editor/autocorrect/engine';
import { DocumentLayoutExtension, extractDocumentStats } from '../editor/core/DocumentExtensions';
import { dispatchPrivacyMeta, PrivacyExtension } from '../editor/core/PrivacyExtension';
import {
  EMPTY_WIKI_AUTOCOMPLETE,
  InternalLinkExtension,
  type WikiAutocompleteState,
} from '../editor/links/InternalLinkExtension';
import {
  computeBacklinks,
  computeRelatedDocuments,
  normalizeLinkTitle,
} from '../editor/links/linkUtils';
import { clipboardGuard, type InternalClipboardEntry } from '../editor/privacy/ClipboardGuard';
import {
  StealthTranslitExtension,
  commitStealthCandidate,
  dispatchStealthTranslitMeta,
} from '../editor/transliteration/StealthTranslitPlugin';
import { db, type AttachmentRecord, type StoredDocumentRecord, type TagRecord } from '../storage/db';
import { addWordToPersonalDictionary } from '../storage/personalDictionary';
import { createOrUpdateTag, TAG_PALETTE, updateDocumentTags } from '../storage/tags';
import { usePrivacyStore, useVaultStore, useWorkspaceStore } from '../state/useStores';
import { FindBar } from './FindBar';
import { HorizontalRuler } from './HorizontalRuler';

interface EditorCanvasProps {
  docId: string;
  docTitle: string;
  initialContent: JSONContent;
  docTags?: string[];
  onEditorReady: (editor: Editor | null) => void;
  onContentChanged: (content: JSONContent, wordCount: number) => void;
  onNavigateWikiLink?: (targetTitle: string) => void;
  onSelectDoc?: (docId: string) => void;
  onOpenAttachments?: () => void;
  onOpenVoiceRecorder?: () => void;
}

interface TypoPopoverState {
  word: string;
  from: number;
  to: number;
  suggestions: string[];
  left: number;
  top: number;
}

const MARGIN_CLASSES = {
  narrow: 'px-4 sm:px-7 py-6 sm:py-8',
  normal: 'px-5 sm:px-12 py-7 sm:py-12',
  wide: 'px-6 sm:px-20 py-8 sm:py-14',
} as const;

export const EditorCanvas: React.FC<EditorCanvasProps> = ({
  docId,
  docTitle,
  initialContent,
  docTags = [],
  onEditorReady,
  onContentChanged,
  onNavigateWikiLink,
  onSelectDoc,
  onOpenAttachments,
  onOpenVoiceRecorder,
}) => {
  const {
    enabled: shieldOn,
    style,
    revealScope,
    peekSentence,
    blurPx,
    blockExternalCopy,
    suppressScreenReader,
    fontsReady,
    autocorrectMode,
    inputScript,
    dictVersion,
    kannadaLive,
    setPeekSentence,
    setPersonalWords,
    setKannadaLive,
    setInputScript,
  } = usePrivacyStore();
  const { vaultEnabled, unlocked, touchActivity } = useVaultStore();
  const {
    findOpen,
    findReplaceMode,
    setFindOpen,
    showRuler,
    zenMode,
    zoom,
    pageSetup,
    counts,
    preferences,
    unlockedTextIndex,
    setCounts,
    setOutlineHeadings,
  } = useWorkspaceStore();

  const allDocs = useLiveQuery(() => db.documents.toArray(), [], [] as StoredDocumentRecord[]);
  const allTags = useLiveQuery(
    () => db.tags.filter((t) => !t.deletedAt).toArray(),
    [],
    [] as TagRecord[],
  );
  const docAttachments = useLiveQuery(
    () => db.attachments.where('docId').equals(docId).filter((a) => !a.deletedAt).toArray(),
    [docId],
    [] as AttachmentRecord[],
  );

  const [blockedCopy, setBlockedCopy] = useState<InternalClipboardEntry | null>(null);
  const [autocorrectToast, setAutocorrectToast] = useState<string | null>(null);
  const [typoPopover, setTypoPopover] = useState<TypoPopoverState | null>(null);
  const [wikiAuto, setWikiAuto] = useState<WikiAutocompleteState>(EMPTY_WIKI_AUTOCOMPLETE);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  const countTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const wordCountRef = useRef(0);
  const revertCountsRef = useRef<Map<string, number>>(new Map());
  const wordTapTimesRef = useRef<number[]>([]);
  const latestShieldRef = useRef({ shieldOn, blockExternalCopy, inputScript });
  latestShieldRef.current = { shieldOn, blockExternalCopy, inputScript };

  const latestVaultRef = useRef({ vaultEnabled, unlocked });
  latestVaultRef.current = { vaultEnabled, unlocked };

  const navigateLinkRef = useRef(onNavigateWikiLink);
  navigateLinkRef.current = onNavigateWikiLink;

  const handleWordCountTap = () => {
    const now = Date.now();
    const recent = wordTapTimesRef.current.filter((t) => now - t < 1800);
    recent.push(now);
    if (recent.length >= 5) {
      wordTapTimesRef.current = [];
      setInputScript(latestShieldRef.current.inputScript === 'kn' ? 'en' : 'kn');
    } else {
      wordTapTimesRef.current = recent;
    }
  };

  const showAutocorrectToast = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setAutocorrectToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setAutocorrectToast(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const handleCallbacksRef = useRef({
    onApplied: ({ original, corrected }: { original: string; corrected: string }) => {
      if (latestShieldRef.current.shieldOn) {
        showAutocorrectToast('Auto-fixed · Backspace to undo');
      } else {
        showAutocorrectToast(`Fixed "${original}" → "${corrected}" · Backspace to undo`);
      }
    },
    onReverted: async ({ original }: { original: string; corrected: string }) => {
      const key = original.toLowerCase();
      const nextCount = (revertCountsRef.current.get(key) ?? 0) + 1;
      revertCountsRef.current.set(key, nextCount);

      if (nextCount >= 2) {
        revertCountsRef.current.delete(key);
        const { vaultEnabled: vEnabled, unlocked: vUnlocked } = latestVaultRef.current;
        const updated = await addWordToPersonalDictionary(original, vEnabled, vUnlocked);
        setPersonalWords(updated);
        showAutocorrectToast(
          latestShieldRef.current.shieldOn
            ? 'Saved to Personal Dictionary'
            : `Saved "${original}" to Personal Dictionary`,
        );
      } else {
        showAutocorrectToast(
          latestShieldRef.current.shieldOn
            ? 'Undone (undo twice to keep word)'
            : `Kept "${original}" (undo twice to save)`,
        );
      }
    },
    onTypoClicked: ({
      word,
      from,
      to,
      rect,
    }: {
      word: string;
      from: number;
      to: number;
      rect: { left: number; bottom: number };
    }) => {
      const suggestions = autocorrectEngine.getSuggestions(word);
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      setTypoPopover({
        word,
        from,
        to,
        suggestions,
        left: Math.min(Math.max(12, rect.left), Math.max(12, vw - 240)),
        top: Math.min(rect.bottom + 6, Math.max(12, vh - 200)),
      });
    },
  });

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4, 5, 6] },
          link: { openOnClick: false, autolink: true },
        }),
        TextAlign.configure({
          types: ['heading', 'paragraph'],
        }),
        Placeholder.configure({
          placeholder: 'Start writing privately... Type [[ to link another note.',
        }),
        TextStyle,
        Color,
        FontFamily,
        FontSize,
        Highlight.configure({ multicolor: true }),
        Subscript,
        Superscript,
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        Image.configure({ allowBase64: true }),
        DocumentLayoutExtension,
        InternalLinkExtension.configure({
          callbacks: {
            onAutocompleteChange: (st) => setWikiAuto(st),
            onNavigateLink: (title) => navigateLinkRef.current?.(title),
          },
        }),
        PrivacyExtension.configure({
          initialConfig: {
            enabled: shieldOn,
            style,
            revealScope,
            peekSentence,
            blurPx,
            suppressScreenReader,
          },
        }),
        StealthTranslitExtension.configure({
          initialScript: inputScript,
          callbacks: {
            onCandidatesChange: (payload) => {
              setKannadaLive(payload);
            },
            onModeToggled: (nextMode) => {
              setInputScript(nextMode);
            },
          },
        }),
        AutocorrectExtension.configure({
          initialConfig: {
            mode: autocorrectMode,
            dictVersion,
          },
          callbacks: {
            onApplied: (info) => handleCallbacksRef.current.onApplied(info),
            onReverted: (info) => {
              void handleCallbacksRef.current.onReverted(info);
            },
            onTypoClicked: (info) => handleCallbacksRef.current.onTypoClicked(info),
          },
        }),
      ],
      content: initialContent,
      onCreate({ editor: ed }) {
        onEditorReady(ed);
        const stats = extractDocumentStats(ed.state.doc);
        wordCountRef.current = stats.words;
        setCounts({
          words: stats.words,
          characters: stats.characters,
          charsNoSpaces: stats.charsNoSpaces,
          readingMinutes: stats.readingMinutes,
        });
        setOutlineHeadings(stats.headings);
      },
      onUpdate({ editor: ed }) {
        touchActivity();
        setTypoPopover(null);
        const json = ed.getJSON();

        if (countTimerRef.current !== null) {
          window.clearTimeout(countTimerRef.current);
        }
        countTimerRef.current = window.setTimeout(() => {
          const stats = extractDocumentStats(ed.state.doc);
          wordCountRef.current = stats.words;
          setCounts({
            words: stats.words,
            characters: stats.characters,
            charsNoSpaces: stats.charsNoSpaces,
            readingMinutes: stats.readingMinutes,
          });
          setOutlineHeadings(stats.headings);
          onContentChanged(ed.getJSON(), stats.words);
        }, 300);

        onContentChanged(json, wordCountRef.current);
      },
      onSelectionUpdate() {
        touchActivity();
      },
    },
    [docId],
  );

  useEffect(() => {
    setTypoPopover(null);
    setWikiAuto(EMPTY_WIKI_AUTOCOMPLETE);
    return () => {
      if (countTimerRef.current !== null) {
        window.clearTimeout(countTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      onEditorReady(null);
    };
  }, [docId, onEditorReady]);

  // Sync privacy settings to ProseMirror PrivacyPlugin via non-mutating metadata transaction
  useEffect(() => {
    dispatchPrivacyMeta(editor, {
      enabled: shieldOn,
      style,
      revealScope,
      peekSentence,
      blurPx,
      suppressScreenReader,
    });
  }, [editor, shieldOn, style, revealScope, peekSentence, blurPx, suppressScreenReader, fontsReady]);

  // Sync autocorrect mode & dictionary updates to AutocorrectPlugin
  useEffect(() => {
    setTypoPopover(null);
    dispatchAutocorrectMeta(editor, {
      mode: autocorrectMode,
      dictVersion,
    });
  }, [editor, autocorrectMode, dictVersion]);

  useEffect(() => {
    dispatchStealthTranslitMeta(editor, inputScript);
  }, [editor, inputScript]);

  // Close underline suggestion popover on Escape or outside click
  useEffect(() => {
    if (!typoPopover) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTypoPopover(null);
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-typo-popover]') || target?.closest?.('.autocorrect-typo')) {
        return;
      }
      setTypoPopover(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [typoPopover]);

  // ClipboardGuard listener
  useEffect(() => {
    clipboardGuard.setOnBlocked((entry) => {
      setBlockedCopy(entry);
    });
    return () => clipboardGuard.setOnBlocked(null);
  }, []);

  // Intercept DOM copy inside editor while Hide Screen + Clipboard Guard are active
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;

    const handleCopy = (e: ClipboardEvent) => {
      const { shieldOn: isOn, blockExternalCopy: guardOn } = latestShieldRef.current;
      if (!isOn || !guardOn) return;

      const { from, to, empty } = editor.state.selection;
      if (empty) return;
      const selectedText = editor.state.doc.textBetween(from, to, '\n');
      if (!selectedText) return;

      e.preventDefault();
      clipboardGuard.captureBlockedCopy(selectedText, '');
      if (e.clipboardData) {
        e.clipboardData.setData(
          'text/plain',
          '[silo-book: Copy paused while Hide Screen is on]',
        );
      }
    };

    dom.addEventListener('copy', handleCopy);
    return () => dom.removeEventListener('copy', handleCopy);
  }, [editor]);

  // Hold Alt/Option to Peek active sentence
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && latestShieldRef.current.shieldOn) {
        setPeekSentence(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') {
        setPeekSentence(false);
      }
    };
    const resetPeek = () => setPeekSentence(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', resetPeek);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetPeek);
    };
  }, [setPeekSentence]);

  const wikiSuggestions = useMemo(() => {
    if (!wikiAuto.active) return [];
    const q = wikiAuto.query.trim().toLowerCase();
    return allDocs
      .filter((d) => !d.deletedAt && d.id !== docId)
      .filter((d) => !q || (d.title || 'Untitled Document').toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 7);
  }, [allDocs, docId, wikiAuto.active, wikiAuto.query]);

  const insertWikiSuggestion = (title: string) => {
    if (!editor || !wikiAuto.active) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: wikiAuto.from, to: wikiAuto.to }, `[[${title}]] `)
      .run();
    setWikiAuto(EMPTY_WIKI_AUTOCOMPLETE);
  };

  const currentDocRecord = useMemo(
    () => allDocs.find((d) => d.id === docId) ?? null,
    [allDocs, docId],
  );

  const backlinks = useMemo(
    () => computeBacklinks(docTitle, docId, allDocs, unlockedTextIndex),
    [docTitle, docId, allDocs, unlockedTextIndex],
  );

  const relatedDocs = useMemo(
    () => (currentDocRecord ? computeRelatedDocuments(currentDocRecord, allDocs) : []),
    [currentDocRecord, allDocs],
  );

  const activeTags = docTags.length > 0 ? docTags : currentDocRecord?.tags ?? [];

  const handleToggleDocTag = async (tagName: string) => {
    const next = activeTags.includes(tagName)
      ? activeTags.filter((t) => t !== tagName)
      : [...activeTags, tagName];
    await updateDocumentTags(docId, next);
  };

  const handleCreateAndAttachTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagInput.trim();
    if (!clean) return;
    const existing = allTags.find((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (!existing) {
      const color = TAG_PALETTE[allTags.length % TAG_PALETTE.length];
      await createOrUpdateTag(clean, color);
    }
    const targetName = existing ? existing.name : clean;
    if (!activeTags.includes(targetName)) {
      await updateDocumentTags(docId, [...activeTags, targetName]);
    }
    setNewTagInput('');
  };

  const applyUnderlineSuggestion = (choice: string) => {
    if (!editor || !typoPopover) return;
    const { from, to } = typoPopover;
    const docSize = editor.state.doc.content.size;
    if (from >= 0 && to <= docSize && from <= to) {
      const tr = closeHistory(editor.view.state.tr.insertText(choice, from, to));
      editor.view.dispatch(tr);
      editor.commands.focus();
    }
    setTypoPopover(null);
  };

  const ignoreUnderlineWord = async () => {
    if (!typoPopover) return;
    const updated = await addWordToPersonalDictionary(typoPopover.word, vaultEnabled, unlocked);
    setPersonalWords(updated);
    setTypoPopover(null);
    editor?.commands.focus();
  };

  const paperThemeClass =
    pageSetup.background === 'warm'
      ? 'paper-warm'
      : pageSetup.background === 'dark'
        ? 'paper-dark'
        : 'paper-white';

  const baseWidth = pageSetup.widthPx ?? preferences.editorWidth ?? 760;
  const paperMaxWidth = Math.round(baseWidth * (zoom / 100));
  const paperPadding = MARGIN_CLASSES[pageSetup.margins] ?? MARGIN_CLASSES.normal;

  const baseFontFamily =
    preferences.editorFont === 'serif'
      ? 'Georgia, Cambria, "Times New Roman", serif'
      : preferences.editorFont === 'mono'
        ? '"JetBrains Mono", ui-monospace, monospace'
        : undefined;
  const computedFontSize = Math.round((preferences.editorFontSize || 16) * (zoom / 100));

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const kannadaPillPos = kannadaLive.caretRect
    ? {
        left: Math.min(Math.max(12, kannadaLive.caretRect.left), Math.max(12, vw - 290)),
        top:
          kannadaLive.caretRect.bottom + 54 < vh
            ? kannadaLive.caretRect.bottom + 8
            : Math.max(12, kannadaLive.caretRect.top - 48),
      }
    : null;

  const wikiPopoverPos = wikiAuto.caretRect
    ? {
        left: Math.min(Math.max(12, wikiAuto.caretRect.left), Math.max(12, vw - 280)),
        top:
          wikiAuto.caretRect.bottom + 210 < vh
            ? wikiAuto.caretRect.bottom + 6
            : Math.max(12, wikiAuto.caretRect.top - 180),
      }
    : null;

  return (
    <div className="relative flex-1 flex flex-col min-h-0 bg-[var(--silo-canvas)]">
      <FindBar
        editor={editor}
        open={findOpen}
        replaceMode={findReplaceMode}
        onToggleReplaceMode={() => setFindOpen(true, !findReplaceMode)}
        onClose={() => setFindOpen(false)}
      />

      <HorizontalRuler margins={pageSetup.margins} visible={showRuler && !zenMode} />

      {/* Scrollable Centered Paper Viewport */}
      <div
        className="flex-1 overflow-y-auto px-2.5 sm:px-6 lg:px-10 py-3 sm:py-8 pb-24 md:pb-10"
        onClick={(e) => {
          if (e.target === e.currentTarget) editor?.commands.focus();
        }}
      >
        {/* Subtle Tags & Quick Actions Strip above paper */}
        {!zenMode && (
          <div
            style={{ maxWidth: `${paperMaxWidth}px` }}
            className="mx-auto mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--silo-muted)]"
          >
            <div className="flex flex-wrap items-center gap-1.5 relative">
              {activeTags.map((tagName) => {
                const tagDef = allTags.find((t) => t.name === tagName);
                return (
                  <button
                    key={tagName}
                    type="button"
                    onClick={() => void handleToggleDocTag(tagName)}
                    className="inline-flex items-center gap-1 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--silo-ink)] hover:border-rose-500 cursor-pointer"
                    title="Click to remove tag"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0"
                      style={{ backgroundColor: tagDef?.color ?? 'var(--silo-accent)' }}
                    />
                    <span>#{tagName}</span>
                    <X className="w-2.5 h-2.5 opacity-60" />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setTagMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] hover:text-[var(--silo-ink)] border border-transparent hover:border-[var(--silo-border)] cursor-pointer"
              >
                <Tag className="w-3 h-3" />
                <span>{activeTags.length === 0 ? 'Add tag' : 'Tags'}</span>
              </button>

              {tagMenuOpen && (
                <div className="absolute left-0 top-full z-30 mt-1 w-64 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-2.5 shadow-md">
                  <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-900 dark:text-neutral-100">
                      Document Tags
                    </span>
                    <button
                      type="button"
                      onClick={() => setTagMenuOpen(false)}
                      className="p-0.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                  <form onSubmit={(e) => void handleCreateAndAttachTag(e)} className="flex gap-1 mb-2">
                    <input
                      type="text"
                      value={newTagInput}
                      onChange={(e) => setNewTagInput(e.target.value)}
                      placeholder="New or existing tag..."
                      className="flex-1 min-w-0 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2 py-1 text-xs text-neutral-950 dark:text-white focus:outline-none focus:border-indigo-700"
                    />
                    <button
                      type="submit"
                      className="silo-accent-bg px-2 py-1 text-[11px] font-semibold text-white cursor-pointer"
                    >
                      Add
                    </button>
                  </form>
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {allTags.map((t) => {
                      const assigned = activeTags.includes(t.name);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void handleToggleDocTag(t.name)}
                          className={`w-full flex items-center justify-between px-2 py-1 text-xs cursor-pointer ${
                            assigned
                              ? 'bg-indigo-50 dark:bg-indigo-950/40 font-semibold text-indigo-800 dark:text-indigo-200'
                              : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 truncate">
                            <span className="h-2 w-2 shrink-0" style={{ backgroundColor: t.color }} />
                            <span className="truncate">{t.name}</span>
                          </span>
                          <span className="text-[10px] font-mono">{assigned ? 'On' : '+'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {onOpenVoiceRecorder && (
                <button
                  type="button"
                  onClick={onOpenVoiceRecorder}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] border border-[var(--silo-border)] bg-[var(--silo-surface)] text-[var(--silo-ink)] hover:opacity-80 cursor-pointer"
                  title="Record an offline voice note"
                >
                  <Mic className="w-3 h-3" />
                  <span>Voice Note</span>
                </button>
              )}
              {onOpenAttachments && (
                <button
                  type="button"
                  onClick={onOpenAttachments}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] border border-[var(--silo-border)] bg-[var(--silo-surface)] text-[var(--silo-ink)] hover:opacity-80 cursor-pointer tabular-nums"
                  title="Manage attached files & media"
                >
                  <Paperclip className="w-3 h-3" />
                  <span>Attachments ({docAttachments.length})</span>
                </button>
              )}
            </div>
          </div>
        )}

        <div
          onClick={() => editor?.commands.focus()}
          style={
            {
              '--privacy-blur': `${blurPx}px`,
              maxWidth: `${paperMaxWidth}px`,
              fontSize: `${computedFontSize}px`,
              lineHeight: preferences.editorLineHeight || '1.6',
              fontFamily: baseFontFamily,
            } as React.CSSProperties
          }
          className={`veildoc-editor ${paperThemeClass} ${paperPadding} mx-auto w-full border transition-colors ${
            shieldOn
              ? 'border-indigo-700 dark:border-indigo-500'
              : 'border-neutral-300 dark:border-neutral-800'
          }`}
        >
          <EditorContent editor={editor} />
        </div>

        {/* Backlinks & Connected Thoughts Footer */}
        {!zenMode && (backlinks.length > 0 || relatedDocs.length > 0) && (
          <div
            style={{ maxWidth: `${paperMaxWidth}px` }}
            className="mx-auto mt-6 border-t border-[var(--silo-border)] pt-4 space-y-4 text-xs"
          >
            {backlinks.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[var(--silo-muted)] mb-2">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Backlinks ({backlinks.length})</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {backlinks.map((bl) => (
                    <button
                      key={bl.docId}
                      type="button"
                      onClick={() => onSelectDoc?.(bl.docId)}
                      className="text-left border border-[var(--silo-border)] bg-[var(--silo-surface)] p-2.5 hover:border-[var(--silo-accent)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold text-[var(--silo-ink)]">
                        <span className="truncate">{bl.title}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[var(--silo-muted)]" />
                      </div>
                      {bl.snippet && (
                        <p className="mt-1 text-[11px] text-[var(--silo-muted)] line-clamp-2">
                          {bl.snippet}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {relatedDocs.length > 0 && (
              <div>
                <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--silo-muted)] mb-2">
                  Related Notes
                </div>
                <div className="flex flex-wrap gap-2">
                  {relatedDocs.map((rel) => (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => onSelectDoc?.(rel.id)}
                      className="inline-flex items-center gap-1.5 border border-[var(--silo-border)] bg-[var(--silo-surface)] px-2.5 py-1 text-xs text-[var(--silo-ink)] hover:border-[var(--silo-accent)] cursor-pointer"
                    >
                      <span>{rel.title || 'Untitled Document'}</span>
                      <ArrowUpRight className="w-3 h-3 text-[var(--silo-muted)]" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* [[Internal Link]] Autocomplete Popover */}
      {wikiAuto.active && wikiPopoverPos && editor && (
        <div
          style={{ left: `${wikiPopoverPos.left}px`, top: `${wikiPopoverPos.top}px` }}
          className="fixed z-40 w-64 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-1.5 text-xs shadow-md"
        >
          <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-neutral-500 border-b border-neutral-200 dark:border-neutral-800">
            Link to Note
          </div>
          <div className="max-h-44 overflow-y-auto py-1 space-y-0.5">
            {wikiSuggestions.map((d) => (
              <button
                key={d.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  insertWikiSuggestion(d.title || 'Untitled Document');
                }}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <span className="truncate font-medium">{d.title || 'Untitled Document'}</span>
                <Link2 className="w-3 h-3 text-neutral-400 shrink-0" />
              </button>
            ))}
            {wikiAuto.query.trim().length > 0 &&
              !wikiSuggestions.some(
                (d) => normalizeLinkTitle(d.title) === normalizeLinkTitle(wikiAuto.query),
              ) && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insertWikiSuggestion(wikiAuto.query.trim());
                  }}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 text-left font-semibold text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Link new note "{wikiAuto.query.trim()}"</span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Unlabeled Minimal Floating Candidate Pill Near Caret */}
      {inputScript === 'kn' &&
        kannadaLive.activeToken &&
        kannadaLive.candidates.length > 0 &&
        kannadaPillPos &&
        editor && (
          <div
            style={{ left: `${kannadaPillPos.left}px`, top: `${kannadaPillPos.top}px` }}
            className="hidden md:flex fixed z-40 items-center gap-1 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] px-1.5 py-1 text-xs shadow-sm"
          >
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
                className={`inline-flex items-center px-2 py-1 whitespace-nowrap cursor-pointer ${
                  idx === 0
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-semibold'
                    : 'text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <span>{`${idx + 1}. ${cand}`}</span>
              </button>
            ))}
          </div>
        )}

      {/* Underline-Mode Typo Correction Popover */}
      {typoPopover && (
        <div
          data-typo-popover
          style={{ left: `${typoPopover.left}px`, top: `${typoPopover.top}px` }}
          className="fixed z-40 w-56 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-1.5 text-xs"
        >
          <div className="px-2 py-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800 truncate">
            {typoPopover.suggestions.length > 0
              ? `Suggestions for "${typoPopover.word}"`
              : `No matches for "${typoPopover.word}"`}
          </div>
          {typoPopover.suggestions.length > 0 && (
            <div className="py-1 space-y-0.5">
              {typoPopover.suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => applyUnderlineSuggestion(sug)}
                  className="w-full px-2 py-1.5 text-left font-medium text-neutral-950 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-900 hover:text-indigo-700 dark:hover:text-indigo-400 cursor-pointer"
                >
                  {sug}
                </button>
              ))}
            </div>
          )}
          <div className="pt-1 border-t border-neutral-200 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => void ignoreUnderlineWord()}
              className="w-full inline-flex items-center gap-1.5 px-2 py-1.5 text-left font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
            >
              <BookPlus className="w-3.5 h-3.5 text-indigo-700 dark:text-indigo-400" />
              <span>Keep in Dictionary</span>
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Auto-Fix Toast */}
      {autocorrectToast && !blockedCopy && (
        <div className="pointer-events-none fixed bottom-16 md:bottom-12 left-1/2 -translate-x-1/2 z-30 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] px-3 py-1.5 text-xs font-medium text-neutral-800 dark:text-neutral-200 whitespace-nowrap">
          {autocorrectToast}
        </div>
      )}

      {/* Clipboard Guard Toast */}
      {blockedCopy && (
        <div className="fixed bottom-16 md:bottom-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] px-3.5 py-2 text-xs">
          <span className="text-neutral-800 dark:text-neutral-200">
            Copy paused while Hide Screen is on.
          </span>
          <button
            type="button"
            onClick={() => {
              void clipboardGuard.allowCopyOnce(blockedCopy.text);
              setBlockedCopy(null);
            }}
            className="font-semibold text-indigo-700 dark:text-indigo-400 hover:underline whitespace-nowrap cursor-pointer"
          >
            Copy Once
          </button>
          <button
            type="button"
            onClick={() => setBlockedCopy(null)}
            className="text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Quiet Desktop Bottom Status Bar (Mobile uses MobileBottomToolbar) */}
      <div className="hidden md:flex items-center justify-between gap-4 border-t border-[var(--silo-border)] bg-[var(--silo-surface)] px-4 py-1.5 text-xs text-[var(--silo-muted)]">
        <div className="flex items-center gap-2 tabular-nums font-mono">
          <span onClick={handleWordCountTap} className="select-none cursor-default">
            {counts.words} words
          </span>
          <span aria-hidden="true">·</span>
          <span>{counts.characters} chars</span>
          <span aria-hidden="true">·</span>
          <span>{counts.readingMinutes} min read</span>
          {backlinks.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{backlinks.length} backlinks</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="text-emerald-700 dark:text-emerald-400 font-sans font-medium">
            Offline Ready
          </span>
          {inputScript === 'kn' && (
            <span className="text-neutral-400 dark:text-neutral-600 select-none" aria-hidden="true">
              •
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {shieldOn && (
            <button
              type="button"
              onMouseDown={() => setPeekSentence(true)}
              onMouseUp={() => setPeekSentence(false)}
              onMouseLeave={() => setPeekSentence(false)}
              className="inline-flex items-center gap-1.5 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-2.5 py-1 text-[11px] font-medium text-neutral-800 dark:text-neutral-200 select-none active:bg-indigo-700 active:text-white cursor-pointer"
              title="Hold Alt (or press and hold) to peek active sentence"
            >
              <Eye className="w-3 h-3" />
              <span>{peekSentence ? 'Peeking Sentence' : 'Hold Alt to Peek'}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
