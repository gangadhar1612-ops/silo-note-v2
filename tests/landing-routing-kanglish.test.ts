import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { Schema } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { describe, expect, it, vi } from 'vitest';
import { OfflineAutocorrectEngine } from '../src/editor/autocorrect/engine';
import {
  getKannadaCandidates,
  resolveKanglishFallback,
  transliterateKanglishText,
  transliterateKanglishWord,
} from '../src/editor/transliteration/kanglishToKannada';
import {
  containsKannada,
  createStealthTranslitPlugin,
  nextGraphemeBoundary,
  prevGraphemeBoundary,
  STEALTH_TRANSLIT_PLUGIN_KEY,
} from '../src/editor/transliteration/StealthTranslitPlugin';

const testSchema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: {
      group: 'block',
      content: 'text*',
      toDOM: () => ['p', 0],
    },
    text: { group: 'inline' },
  },
});

function createHeadlessEditorView(initialScript: 'en' | 'kn' = 'en') {
  const onModeToggled = vi.fn();
  const onTransliterated = vi.fn();
  const onCandidatesChange = vi.fn();
  const plugin = createStealthTranslitPlugin(initialScript, {
    onModeToggled,
    onTransliterated,
    onCandidatesChange,
  });

  let state = EditorState.create({
    schema: testSchema,
    doc: testSchema.node('doc', null, [testSchema.node('paragraph')]),
    plugins: [plugin],
  });

  const fakeView = {
    composing: false,
    get state() {
      return state;
    },
    dispatch(tr: Parameters<EditorState['apply']>[0]) {
      state = state.apply(tr);
    },
    focus() {},
    coordsAtPos() {
      return { left: 100, top: 100, bottom: 120 };
    },
  } as unknown as EditorView;

  const typeString = (text: string) => {
    for (const ch of text) {
      const { from, to } = fakeView.state.selection;
      const deflt = () => fakeView.state.tr.insertText(ch, from, to);
      const handled = plugin.props.handleTextInput?.call(plugin, fakeView, from, to, ch, deflt);
      if (!handled) {
        fakeView.dispatch(deflt());
      }
    }
  };

  const pressKey = (
    key: string,
    mods: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
  ) => {
    let prevented = false;
    const event = {
      key,
      shiftKey: Boolean(mods.shiftKey),
      ctrlKey: Boolean(mods.ctrlKey),
      metaKey: Boolean(mods.metaKey),
      altKey: Boolean(mods.altKey),
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as KeyboardEvent;

    const handled = plugin.props.handleKeyDown?.call(plugin, fakeView, event) ?? false;
    if (!handled && !prevented) {
      if (key === 'Backspace' && fakeView.state.selection.from > 1) {
        const pos = fakeView.state.selection.from;
        fakeView.dispatch(fakeView.state.tr.delete(pos - 1, pos));
      } else if (key === 'ArrowLeft' && fakeView.state.selection.from > 1) {
        const nextPos = fakeView.state.selection.from - 1;
        fakeView.dispatch(
          fakeView.state.tr.setSelection(TextSelection.create(fakeView.state.doc, nextPos)),
        );
      } else if (key === 'ArrowRight') {
        const maxPos = fakeView.state.doc.content.size - 1;
        const nextPos = Math.min(maxPos, fakeView.state.selection.from + 1);
        fakeView.dispatch(
          fakeView.state.tr.setSelection(TextSelection.create(fakeView.state.doc, nextPos)),
        );
      }
    }
    return handled;
  };

  return {
    getText: () => fakeView.state.doc.textContent,
    getState: () => fakeView.state,
    getScript: () => STEALTH_TRANSLIT_PLUGIN_KEY.getState(fakeView.state)?.script,
    setCursor: (offsetInParagraph: number) => {
      const targetPos = 1 + offsetInParagraph;
      fakeView.dispatch(
        fakeView.state.tr.setSelection(TextSelection.create(fakeView.state.doc, targetPos)),
      );
    },
    getCursorOffsetInParagraph: () => fakeView.state.selection.from - 1,
    typeString,
    pressKey,
    onModeToggled,
    onTransliterated,
    onCandidatesChange,
  };
}

describe('Offline Kanglish-to-Kannada transliteration & candidates', () => {
  it('ships >= 35,000 compressed offline Kannada words in public/assets/dict/kn-freq.gz', () => {
    const gzPath = path.resolve(__dirname, '../public/assets/dict/kn-freq.gz');
    expect(fs.existsSync(gzPath)).toBe(true);
    const raw = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf-8');
    const lines = raw.split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(35_000);

    const words = new Set<string>();
    const map = new Map<string, string>();
    for (const line of lines) {
      const [kn, romans] = line.split('\t');
      expect(kn).toMatch(/^[\u0C80-\u0CFF]+$/);
      words.add(kn);
      if (romans) {
        for (const r of romans.split(',')) {
          if (!map.has(r)) map.set(r, kn);
        }
      }
    }
    expect(words.size).toBeGreaterThanOrEqual(35_000);
    expect(map.get('nanu')).toBe('ನಾನು');
    expect(map.get('uta')).toBe('ಊಟ');
    expect(map.get('madde')).toBe('ಮಾಡ್ದೆ');
  });

  it('converts spoken & written Kanglish words to Kannada Unicode cleanly', () => {
    expect(transliterateKanglishText('nanu uta madde')).toBe('ನಾನು ಊಟ ಮಾಡ್ದೆ');
    expect(transliterateKanglishWord('namaskara')).toBe('ನಮಸ್ಕಾರ');
    expect(transliterateKanglishWord('bengaluru')).toBe('ಬೆಂಗಳೂರು');
    expect(transliterateKanglishWord('kannada')).toBe('ಕನ್ನಡ');
    expect(transliterateKanglishWord('dhanyavada')).toBe('ಧನ್ಯವಾದ');
    expect(transliterateKanglishWord('bharata')).toBe('ಭಾರತ');
    expect(transliterateKanglishWord('kamala')).toBe('ಕಮಲ');
    expect(transliterateKanglishWord('nagara')).toBe('ನಗರ');
    expect(transliterateKanglishWord('pustaka')).toBe('ಪುಸ್ತಕ');
    expect(transliterateKanglishWord('katha')).toBe('ಕಥೆ');
  });

  it('leaves recognized English words untouched in Latin script', () => {
    for (const enWord of ['hello', 'meeting', 'office', 'today', 'document', 'world', 'work']) {
      const res = resolveKanglishFallback(enWord);
      expect(res.shouldConvert).toBe(false);
      expect(res.candidates[0]).toBe(enWord);
    }
  });

  it('returns up to 3 Kannada candidates for live picker strip', () => {
    const namaskaraCandidates = getKannadaCandidates('namaskara', 3);
    expect(namaskaraCandidates.length).toBeGreaterThan(0);
    expect(namaskaraCandidates.length).toBeLessThanOrEqual(3);
    expect(namaskaraCandidates[0]).toBe('ನಮಸ್ಕಾರ');

    const bengaluruCandidates = getKannadaCandidates('bengaluru', 3);
    expect(bengaluruCandidates.length).toBeGreaterThan(0);
    expect(bengaluruCandidates.length).toBeLessThanOrEqual(3);
    expect(bengaluruCandidates[0]).toBe('ಬೆಂಗಳೂರು');

    const utaCandidates = resolveKanglishFallback('uta');
    expect(utaCandidates.shouldConvert).toBe(true);
    expect(utaCandidates.candidates[0]).toBe('ಊಟ');
    expect(utaCandidates.candidates.length).toBe(3);
  });

  it('preserves whitespace and punctuation across sentences', () => {
    const out = transliterateKanglishText('namaskara bengaluru, hege?');
    expect(out).toBe('ನಮಸ್ಕಾರ ಬೆಂಗಳೂರು, ಹೇಗೆ?');
  });
});

describe('StealthTranslitPlugin triggers, conversion, revert, and grapheme safety', () => {
  it('toggles silently via //kn + Space and converts Kanglish while preserving English', () => {
    const view = createHeadlessEditorView('en');
    expect(view.getScript()).toBe('en');

    // Type //kn followed by Space -> deletes //kn, does not insert space, activates mode
    view.typeString('//kn ');
    expect(view.getText()).toBe('');
    expect(view.getScript()).toBe('kn');
    expect(view.onModeToggled).toHaveBeenCalledWith('kn');

    // Type sentence: "nanu uta madde "
    view.typeString('nanu uta madde ');
    expect(view.getText()).toBe('ನಾನು ಊಟ ಮಾಡ್ದೆ ');

    // Common English words remain in Latin script
    view.typeString('office ');
    expect(view.getText()).toBe('ನಾನು ಊಟ ಮಾಡ್ದೆ office ');

    // Toggle back off with //kn + Space
    view.typeString('//kn ');
    expect(view.getScript()).toBe('en');
    expect(view.onModeToggled).toHaveBeenLastCalledWith('en');
    view.typeString('nanu ');
    expect(view.getText()).toBe('ನಾನು ಊಟ ಮಾಡ್ದೆ office nanu ');
  });

  it('reverts last converted word to original Latin on immediate Backspace without looping', () => {
    const view = createHeadlessEditorView('kn');
    view.typeString('uta ');
    expect(view.getText()).toBe('ಊಟ ');

    // Immediate Backspace reverts "ಊಟ " back to "uta"
    view.pressKey('Backspace');
    expect(view.getText()).toBe('uta');

    // Pressing Space right after reverting keeps "uta " instead of re-converting
    view.typeString(' ');
    expect(view.getText()).toBe('uta ');
  });

  it('selects numbered alternatives via keys 1, 2, 3 while typing', () => {
    const view = createHeadlessEditorView('kn');
    view.typeString('uta');
    expect(view.getText()).toBe('uta');

    // Key '2' commits second candidate + space
    const handled = view.pressKey('2');
    expect(handled).toBe(true);
    expect(view.getText()).toBe('ಉಟ ');
  });

  it('navigates and deletes full Kannada grapheme clusters without splitting ottaksharas', () => {
    const word = 'ಮಾಡ್ದೆ'; // clusters: 'ಮಾ' (0..2), 'ಡ್' (2..4), 'ದೆ' (4..6)
    expect(containsKannada(word)).toBe(true);
    expect(prevGraphemeBoundary(word, word.length)).toBe(4);
    expect(prevGraphemeBoundary(word, 4)).toBe(2);
    expect(nextGraphemeBoundary(word, 0)).toBe(2);
    expect(nextGraphemeBoundary(word, 2)).toBe(4);

    const view = createHeadlessEditorView('kn');
    view.typeString('madde');
    view.setCursor(0);
    // ArrowRight moves over entire cluster 'ಮಾ' (length 2)
    view.pressKey('ArrowRight');
    expect(view.getCursorOffsetInParagraph()).toBe(1);

    // Replace paragraph with 'ಮಾಡ್ದೆ' directly and verify grapheme step
    view.typeString(' ');
    // State now has 'ಮಾಡ್ದೆ' from earlier conversion or let's use direct insertion in a fresh view
    const kView = createHeadlessEditorView('en');
    kView.typeString('//kn madde ');
    expect(kView.getText()).toBe('ಮಾಡ್ದೆ ');
    // Move left over space to end of 'ಮಾಡ್ದೆ' (offset 6)
    kView.pressKey('ArrowLeft');
    expect(kView.getCursorOffsetInParagraph()).toBe(6);
    // ArrowLeft jumps entire cluster 'ದೆ' (6 -> 4)
    kView.pressKey('ArrowLeft');
    expect(kView.getCursorOffsetInParagraph()).toBe(4);
    // Backspace deletes entire cluster 'ಡ್' (4 -> 2) -> text becomes 'ಮಾದೆ '
    kView.pressKey('Backspace');
    expect(kView.getText()).toBe('ಮಾದೆ ');
    // Delete forward removes entire cluster 'ದೆ' (length 2) -> text becomes 'ಮಾ '
    kView.pressKey('Delete');
    expect(kView.getText()).toBe('ಮಾ ');
  });

  it('keeps visible UI free of Kannada, Kanglish, EN / ಕ, and transliteration strings', () => {
    const uiFiles = [
      '../index.html',
      '../src/components/Toolbar.tsx',
      '../src/components/MobileBottomToolbar.tsx',
      '../src/components/MobileHeader.tsx',
      '../src/components/MenuBar.tsx',
      '../src/components/KeyboardShortcutsModal.tsx',
      '../src/components/WelcomeTipsOverlay.tsx',
      '../src/components/SecurityModelModal.tsx',
      '../src/editor/core/templates.ts',
    ];
    const forbidden = /\b(kannada|kanglish|transliteration|transliterate)\b|EN\s*\/\s*ಕ/i;
    for (const rel of uiFiles) {
      const raw = fs.readFileSync(path.resolve(__dirname, rel), 'utf-8');
      const cleaned = raw
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('import ') && !line.trimStart().startsWith('{/*') && !line.trimStart().startsWith('//'))
        .join('\n')
        .replace(/\bkannadaLive\b/g, 'stealthLive');
      expect(cleaned, `Unexpected visible hint in ${rel}`).not.toMatch(forbidden);
    }
  });
});

describe('Offline deterministic autocorrect engine (Zero AI)', () => {
  it('fixes common typos, leaves valid words intact, and respects personal dictionary', async () => {
    const engine = new OfflineAutocorrectEngine();
    await engine.initialize();
    expect(engine.isReady).toBe(true);

    const typo = engine.checkWord('teh');
    expect(typo.valid).toBe(false);
    expect(typo.replacement).toBe('the');

    const casedTypo = engine.checkWord('Teh');
    expect(casedTypo.replacement).toBe('The');

    const valid = engine.checkWord('privacy');
    expect(valid.valid).toBe(true);
    expect(valid.replacement).toBeNull();

    engine.addPersonalWord('NammaCafe');
    expect(engine.hasPersonalWord('nammacafe')).toBe(true);
    const personal = engine.checkWord('NammaCafe');
    expect(personal.valid).toBe(true);
    expect(personal.replacement).toBeNull();
  }, 15_000);
});
