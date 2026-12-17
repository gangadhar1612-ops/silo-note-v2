# SILO-BOOK

**Your world, your words.**

SILO-BOOK is a privacy-first, offline-first personal digital sanctuary and writing ecosystem built with React 19, TypeScript, Tiptap v3, Dexie (IndexedDB), Web Workers, Web Crypto (Argon2id + AES-256-GCM), Vite PWA, and optional Supabase end-to-end encrypted cross-device synchronization.

---

## Core Capabilities

- **Zero-Internet Writing First**: Works 100% offline in Guest/Local Mode with crash-safe two-slot IndexedDB writes (`VeilDocOfflineDB` v5), version history snapshots, 7-day soft-delete Trash recovery, Archive, Favorites, and PWA installability.
- **Minimalist Sanctuary Experience**: Calm Home dashboard, 5 theme modes (`Light`, `Dark`, `System`, `Reading`, `Focus`), customizable accent colors, distraction-free Focus Mode with timed writing sessions, and a Privacy Screen Shield (`Hide Screen`) that scrambles nearby text visually with shuffled glyph fonts.
- **Rich Tiptap Editor**: Headings `H1`–`H6`, formatting, tables, checklists, code/quote blocks, images, custom templates, inline `#tags`, `[[Internal Wiki Links]]` with autocomplete, live backlinks & related notes, offline deterministic spelling auto-fix, and export to `.docx`, `.pdf`, `.md`, `.txt`, `.rtf`, `.html`.
- **Daily Journal & Timeline**: Mood tracking, daily highlights, gratitude, reflection prompts, monthly activity calendar, and chronological life timeline.
- **SILO Time Capsules**: Seal letters to your future self (`Draft → Sealed → Waiting → Ready → Opened`) with SHA-256 preservation digest verification and honest client-clock disclosure.
- **Private Knowledge Graph**: Interactive SVG graph of notes connected via `[[Wiki Links]]` and colored by notebook, with zoom/pan, search, filters, and scalable node clustering for large libraries.
- **Private Vault Notebooks**: Isolate sensitive notebooks behind independent Argon2id + AES-256-GCM keys, per-vault auto-lock, and background-tab auto-lock.
- **Offline Attachments & Voice Notes**: Encrypt and store images, PDFs, audio, and reference files offline, plus local `MediaRecorder` voice notes (zero cloud transcription).
- **Optional E2EE Cloud Sync & QR Device Pairing**: Sign in with Supabase Auth (Email/Password or Google OAuth) for zero-knowledge multi-device sync, conflict resolution (`Keep Local`, `Use Cloud`, `Keep Both`), selective folder sync, device revocation, and ECDH P-256 QR device pairing with 6-digit SAS verification.
- **Full Library Safe Backup**: Export and restore your entire library (notes, notebooks, snapshots, tags, journals, capsules, attachments, preferences) in encrypted `.privdoc` v2 or portable `.json` format with duplicate-resolution strategies (`merge`, `skip`, `overwrite`).

**Zero AI Philosophy**: SILO-BOOK intentionally contains no AI assistants, chatbots, cloud text generation, or third-party analytics.

---

## Quick Start

```bash
npm install
npm run dev
```

For optional cloud sync, configure `.env` from `.env.example` and apply both migrations in `supabase/migrations/`. See [`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md).

## Verification Commands

```bash
npm test
npm run lint
npm run build
```
