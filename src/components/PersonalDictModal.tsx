import React, { useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import {
  addWordToPersonalDictionary,
  removeWordFromPersonalDictionary,
} from '../storage/personalDictionary';
import { usePrivacyStore, useVaultStore } from '../state/useStores';

interface PersonalDictModalProps {
  open: boolean;
  onClose: () => void;
}

export const PersonalDictModal: React.FC<PersonalDictModalProps> = ({ open, onClose }) => {
  const { personalWords, setPersonalWords } = usePrivacyStore();
  const { vaultEnabled, unlocked } = useVaultStore();
  const [newWord, setNewWord] = useState('');

  if (!open) return null;

  const lockedOut = vaultEnabled && !unlocked;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newWord.trim();
    if (!clean || lockedOut) return;
    const updated = await addWordToPersonalDictionary(clean, vaultEnabled, unlocked);
    setPersonalWords(updated);
    setNewWord('');
  };

  const handleRemove = async (word: string) => {
    if (lockedOut) return;
    const updated = await removeWordFromPersonalDictionary(word, vaultEnabled, unlocked);
    setPersonalWords(updated);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/65 p-4">
      <div className="w-full max-w-md border border-neutral-900 dark:border-neutral-700 bg-white dark:bg-[#111111] p-6">
        <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-700 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-neutral-950 dark:text-white">
              Personal Dictionary ({personalWords.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
            aria-label="Close personal dictionary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Add names, regional words, or technical terms so Auto-Fix Spelling leaves them untouched.
          Undoing an auto-fix twice with Backspace also saves a word here automatically.
        </p>

        <form onSubmit={(e) => void handleAdd(e)} className="mt-3 flex gap-2">
          <input
            type="text"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            placeholder="Add word or name..."
            disabled={lockedOut}
            className="flex-1 border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 px-3 py-2 text-xs text-neutral-950 dark:text-white focus:border-indigo-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={lockedOut}
            className="bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-40 cursor-pointer"
          >
            Add
          </button>
        </form>

        <div className="mt-4 max-h-56 overflow-y-auto divide-y divide-neutral-200 dark:divide-neutral-800 border-t border-neutral-200 dark:border-neutral-800">
          {personalWords.length === 0 ? (
            <p className="py-6 text-center text-xs text-neutral-500">No saved words yet.</p>
          ) : (
            personalWords.map((word) => (
              <div key={word} className="flex items-center justify-between py-2 text-xs">
                <span className="font-medium text-neutral-900 dark:text-neutral-100">{word}</span>
                <button
                  type="button"
                  onClick={() => void handleRemove(word)}
                  className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                  aria-label={`Remove ${word}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
