# SILO-BOOK Security Model & Cryptographic Architecture

This document defines what `silo-book` protects against, how client-side cryptography works, and the exact technical boundaries of a browser web application.

---

## 1. Key Hierarchy

- **Primary Vault Data Encryption Key (DEK)**: 256-bit CSPRNG key imported as a non-extractable `CryptoKey` inside `crypto.worker.ts` for **AES-256-GCM**.
- **Passphrase KEK & Recovery KEK**: Derived client-side from the user's Encryption Passphrase via **Argon2id** (`hash-wasm`, 64 MiB / 3 iterations on desktop; 19 MiB / 2 iterations on constrained devices) with a fresh 16-byte salt, or **PBKDF2-HMAC-SHA256 (≥ 600,000 iterations)** fallback.
- **Isolated Private Vault Keys**: Private Vault notebooks derive an independent per-vault DEK stored in `FolderRecord.vaultHeader` and held in `namedVaultKeys` (`Map<vaultId, CryptoKey>`) inside `crypto.worker.ts`. Unlocking the main app vault never unlocks a Private Vault notebook; locking clears memory immediately and supports tab-hidden background auto-lock.

---

## 2. Encryption, AAD & Access Control

- **Authenticated Encryption**: AES-256-GCM via `SubtleCrypto` with a fresh random 96-bit IV on every write.
- **Domain-Separated AAD**:
  - Documents: `doc:<docId>:v<schemaVersion>` and `sync:doc:<docId>`
  - Folders / Tags / Journals / Capsules / Attachments: `sync:folder:<id>`, `sync:tag:<id>`, `sync:journal:<id>`, `capsule:<id>`, `attachment:<id>`
  - Backups (`.privdoc` v2): Wrapped archive format authenticated with AES-256-GCM.
- **QR Device Pairing**: QR payloads contain `{ v, sid, n }` only—zero passphrases, zero DEKs, zero auth tokens. Both devices verify a 6-digit HKDF SAS fingerprint (`derivePairingSharedAesKey`) derived over ECDH P-256 before session confirmation (`consumed = true`, 5-minute TTL).
- **Supabase RLS**: Tables in `001_silo_book_sync.sql` and `002_silo_book_ecosystem.sql` enforce `auth.uid() = user_id` on every table plus `delete_user_cloud_data('DELETE_MY_SILO_CLOUD_DATA')`.

---

## 3. Honest Threat Model & Platform Limitations

1. **SILO Time Capsules Lock Enforcement**: Time Capsules preserve sealed text against accidental edits locally and record a SHA-256 integrity digest (`sealedDigest`), with an explicit confirmation phrase (`OPEN EARLY`) if the user chooses to break the seal early. Because client browsers allow users to adjust system clocks or inspect local storage, client-side unlock dates are a **reflective time-discipline lock**, not an unbypassable server cryptographic escrow.
2. **OS Screenshots & Unlocked Browsers**: No browser app can block OS-level screen capture, physical cameras, or malicious browser extensions. Use **Hide Screen** (`Alt+P`) for casual shoulder-surfing protection and **Lock Notes** when stepping away.
3. **Passphrase & Recovery Key Loss**: Neither Supabase nor the app stores raw passphrases or plaintext recovery keys. Losing both renders encrypted records permanently unrecoverable.
4. **Metadata Visibility in Cloud Mode**: Supabase necessarily observes account `user_id`, updated timestamps, device registrations, and approximate ciphertext byte lengths for sync and RLS enforcement.
5. **Safari Browser Eviction**: Standard Safari tabs may evict browser storage after 7 inactive days. Installing SILO-BOOK to your Home Screen/Dock and exporting `.privdoc` Safe Backups prevents data loss.
