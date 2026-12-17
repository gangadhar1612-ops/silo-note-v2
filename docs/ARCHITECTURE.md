# SILO-BOOK System Architecture

`silo-book` separates low-latency local editing, off-thread Web Crypto + font shuffling, durable IndexedDB v5 persistence, and optional zero-knowledge multi-device synchronization.

---

## High-Level Data Flow

```text
+-----------------------------------------------------------------------+
| Main Thread (React 19 + Tiptap v3 / ProseMirror + Sanctuary Views)    |
| - Views: Home, Notebooks/Editor, Daily Journal, Time Capsules,        |
|   Knowledge Graph, Writing Stats, Devices & QR Pairing, Settings      |
| - Internal [[Wiki Links]] + Backlinks + Screen Shield + Autocorrect   |
| - Debounced Crash-Safe Autosave (1.2s idle / 5s max-wait)             |
+-----------------------------------+-----------------------------------+
                                    | postMessage
                                    v
+-----------------------------------------------------------------------+
| Dedicated Web Worker (src/workers/crypto.worker.ts)                   |
| - Primary Vault AES-256-GCM Master Key (non-extractable in RAM)       |
| - Isolated namedVaultKeys Map<vaultId, CryptoKey> for Private Vaults  |
| - Argon2id (hash-wasm) / PBKDF2-SHA256 fallback (600k+ iterations)    |
| - Encrypts/decrypts docs, envelopes, binary attachments, & backups    |
+-----------------------------------+-----------------------------------+
                                    |
                                    v
+-----------------------------------------------------------------------+
| Local Storage Layer (Dexie.js v4 — VeilDocOfflineDB v5 + Workbox PWA) |
| - documents, folders (nested + isVault), snapshots, tags              |
| - journalEntries, timeCapsules, attachments, templates                |
| - writingActivity, tombstones, preferences, conflicts                 |
| - syncQueue (coalesced per entity), deviceMeta, syncState, vaultMeta  |
+-----------------------------------+-----------------------------------+
                                    | HTTPS (Bearer JWT) via syncService.ts
                                    | (Key-gated: encrypted envelopes only)
                                    v
+-----------------------------------------------------------------------+
| Supabase PostgreSQL + Auth (Optional — 001 & 002 migrations)          |
| - Auth: Google OAuth + Email/Password + Recovery                      |
| - user_encryption_keys, folders, documents, tags, journal_entries,    |
|   time_capsules, attachments, user_preferences, user_devices          |
| - pairing_sessions (ECDH P-256 public key exchange, 5-min expiry)     |
| - push_encrypted_* optimistic-concurrency RPCs & delete_user_cloud_data|
+-----------------------------------------------------------------------+
```

---

## IndexedDB v5 Schema & Crash Safety

Defined in `src/storage/db.ts`:

- **Backward-Compatible Migrations (v1 → v5)**: Non-destructive Dexie `.upgrade()` hooks populate default fields (`archivedAt`, `docType`, `tags`, `internalLinks`, `vaultId`, `parentId`, `pinned`, `isVault`) without losing existing user data.
- **Two-Slot Crash Safety**: `saveDocumentCrashSafe` keeps `prevIv`/`prevCiphertext` (or `prevPlainContent`) alongside the active write slot in a single IndexedDB read-write transaction.
- **Soft-Delete Tombstones**: Deleted documents, folders, tags, journals, capsules, and attachments write into `tombstones` (`<entityType>:<id>`) to prevent cloud resurrection during incremental pulls. Trash retains soft-deleted notes for 7 days before `purgeExpiredTrash(7)` removes them locally.

---

## Sync Engine, Conflict Resolution & Device Pairing

1. **Key Gate**: Sync never transmits plaintext payloads. If signed in without an unlocked encryption key, sync pauses with `key-locked`.
2. **Device Revocation**: `ensureDeviceRegistered` checks `user_devices.revoked_at`; revoked devices halt sync cleanly without wiping local notes.
3. **Selective Notebook Sync & Private Vault Exclusion**: Folders excluded by `preferences.selectiveSyncFolderIds` and documents belonging to separate `Private Vault` notebooks (`vaultId != null`) are kept strictly local-only unless explicitly stored locally.
4. **Optimistic Concurrency & Conflicts**: Server RPCs (`push_encrypted_*`) enforce `expected_version`. Divergent document writes save unresolved entries in `db.conflicts` for explicit side-by-side resolution (`Keep Local`, `Use Cloud`, or `Keep Both`).
5. **ECDH P-256 QR Device Pairing (`src/services/pairingService.ts`)**: Pairing sessions exchange ephemeral P-256 public keys through authenticated `pairing_sessions` rows, derive a shared 6-digit SAS verification fingerprint via HKDF-SHA256, expire in 5 minutes, and reject replay (`consumed = true`). No keys or passphrases appear in the QR payload.
