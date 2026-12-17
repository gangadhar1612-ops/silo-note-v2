# Supabase & Google OAuth Setup Guide (`silo-book`)

Follow these steps to enable optional cloud authentication and end-to-end encrypted multi-device synchronization.

> **Offline Guest Mode**: `silo-book` works 100% offline with zero Supabase configuration required.

---

## 1. Create a Supabase Project

1. Sign in at [supabase.com](https://supabase.com) and create a project.
2. Open **Project Settings → API** and copy:
   - **Project URL** (`https://<your-project-ref>.supabase.co`)
   - **anon / public key** (`eyJ...`)
   > Never expose `service_role` keys in client `.env` or frontend code.

---

## 2. Run Database Migrations (`001` & `002`)

Open **SQL Editor** in your Supabase Dashboard and execute both migration files **in order**:

1. [`supabase/migrations/001_silo_book_sync.sql`](../supabase/migrations/001_silo_book_sync.sql) — creates `user_encryption_keys`, `folders`, `documents`, `user_devices`, and core optimistic-concurrency RPCs.
2. [`supabase/migrations/002_silo_book_ecosystem.sql`](../supabase/migrations/002_silo_book_ecosystem.sql) — creates `tags`, `journal_entries`, `time_capsules`, `attachments`, `user_preferences`, `pairing_sessions`, ecosystem push RPCs (`push_encrypted_tag`, `push_encrypted_journal`, `push_encrypted_capsule`, `push_encrypted_attachment`), and `delete_user_cloud_data`.

All tables enforce Row Level Security (`auth.uid() = user_id`).

---

## 3. Configure Email Authentication & Recovery

1. Navigate to **Authentication → Providers → Email**.
2. Keep **Confirm email** enabled.
3. Under **Authentication → URL Configuration**, set **Site URL** and add all active origins under **Redirect URLs** (e.g., `http://localhost:3000/` and your HTTPS deployment URL).

---

## 4. Configure Google OAuth (Optional)

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID (Web application)** with Authorized Redirect URI:
   ```text
   https://<your-project-ref>.supabase.co/auth/v1/callback
   ```
2. Paste the Client ID and Client Secret into **Supabase → Authentication → Providers → Google**.

---

## 5. Set Environment Variables

Create `.env` from `.env.example`:

```bash
VITE_SUPABASE_URL="https://<your-project-ref>.supabase.co"
VITE_SUPABASE_ANON_KEY="your-public-anon-key"
```

(`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are also accepted via `vite.config.ts`). Restart the dev server or rebuild after changing `.env`.

---

## 6. First-Time User & Multi-Device Sync Flow

1. Set a local **App Vault Passphrase** (`Lock App` / Settings → Privacy) and save your **Recovery Key**.
2. Click **Sync** → sign in with Email or Google. Your local notes migrate as encrypted E2EE records.
3. On any second device, sign in with the same account and enter your **Encryption Passphrase** to unlock and pull synced data. Optionally verify pairing in **Settings → Sync & Devices → QR Device Pairing**.
