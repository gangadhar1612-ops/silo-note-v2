-- ============================================================================
-- SILO-BOOK Ecosystem Sync Schema (Non-destructive Incremental Migration)
-- Migration: 002_silo_book_ecosystem.sql
--
-- Extends 001_silo_book_sync.sql with encrypted sync tables for:
-- - tags
-- - journal_entries
-- - time_capsules
-- - attachments (AES-256-GCM encrypted binary payloads)
-- - user_preferences
-- - pairing_sessions (ephemeral QR device pairing with replay protection)
-- - delete_user_cloud_data() RPC for explicit account data deletion
-- ============================================================================

create table if not exists public.tags (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  encrypted_payload text not null check (char_length(encrypted_payload) between 1 and 65536),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_tags_user_updated on public.tags (user_id, updated_at asc);

create table if not exists public.journal_entries (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date text not null check (char_length(entry_date) = 10),
  encrypted_content text not null check (char_length(encrypted_content) between 1 and 5242880),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_journal_user_updated on public.journal_entries (user_id, updated_at asc);

create table if not exists public.time_capsules (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  open_at timestamptz not null,
  capsule_state text not null check (capsule_state in ('draft', 'sealed', 'waiting', 'ready', 'opened')),
  encrypted_content text not null check (char_length(encrypted_content) between 1 and 10485760),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_capsules_user_updated on public.time_capsules (user_id, updated_at asc);

create table if not exists public.attachments (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  doc_id text null,
  encrypted_blob text not null check (char_length(encrypted_blob) between 1 and 20971520),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  size_bytes integer not null check (size_bytes >= 0 and size_bytes <= 15728640),
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_attachments_user_updated on public.attachments (user_id, updated_at asc);

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.pairing_sessions (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  initiator_device_id text not null,
  initiator_public_key text not null,
  responder_device_id text null,
  responder_public_key text null,
  challenge_nonce text not null,
  confirmed_by_initiator boolean not null default false,
  confirmed_by_responder boolean not null default false,
  consumed boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_pairing_user_expires on public.pairing_sessions (user_id, expires_at desc);

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================

alter table public.tags enable row level security;
alter table public.journal_entries enable row level security;
alter table public.time_capsules enable row level security;
alter table public.attachments enable row level security;
alter table public.user_preferences enable row level security;
alter table public.pairing_sessions enable row level security;

create policy "tags_owner_all" on public.tags
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "journal_entries_owner_all" on public.journal_entries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "time_capsules_owner_all" on public.time_capsules
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "attachments_owner_all" on public.attachments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "user_preferences_owner_all" on public.user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "pairing_sessions_owner_all" on public.pairing_sessions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- Atomic Optimistic-Concurrency Push RPCs for Ecosystem Entities
-- ============================================================================

create or replace function public.push_encrypted_tag(
  p_id text,
  p_encrypted_payload text,
  p_encrypted_metadata jsonb,
  p_expected_version integer,
  p_deleted_at timestamptz default null,
  p_device_id text default null
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.tags%rowtype;
  v_saved public.tags%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_existing from public.tags where user_id = v_uid and id = p_id for update;
  if not found then
    insert into public.tags (id, user_id, encrypted_payload, encrypted_metadata, version, updated_at, deleted_at, last_device_id)
    values (p_id, v_uid, p_encrypted_payload, coalesce(p_encrypted_metadata, '{}'::jsonb), 1, v_now, p_deleted_at, p_device_id)
    returning * into v_saved;
    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object('status', 'conflict', 'reason', 'version_mismatch', 'server_row', to_jsonb(v_existing));
  end if;

  update public.tags
  set encrypted_payload = p_encrypted_payload,
      encrypted_metadata = coalesce(p_encrypted_metadata, '{}'::jsonb),
      version = v_existing.version + 1,
      updated_at = v_now,
      deleted_at = p_deleted_at,
      last_device_id = p_device_id
  where user_id = v_uid and id = p_id
  returning * into v_saved;
  return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
end;
$$;

create or replace function public.push_encrypted_journal(
  p_id text,
  p_entry_date text,
  p_encrypted_content text,
  p_encrypted_metadata jsonb,
  p_expected_version integer,
  p_deleted_at timestamptz default null,
  p_device_id text default null
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.journal_entries%rowtype;
  v_saved public.journal_entries%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_existing from public.journal_entries where user_id = v_uid and id = p_id for update;
  if not found then
    insert into public.journal_entries (id, user_id, entry_date, encrypted_content, encrypted_metadata, version, updated_at, deleted_at, last_device_id)
    values (p_id, v_uid, p_entry_date, p_encrypted_content, coalesce(p_encrypted_metadata, '{}'::jsonb), 1, v_now, p_deleted_at, p_device_id)
    returning * into v_saved;
    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object('status', 'conflict', 'reason', 'version_mismatch', 'server_row', to_jsonb(v_existing));
  end if;

  update public.journal_entries
  set entry_date = p_entry_date,
      encrypted_content = p_encrypted_content,
      encrypted_metadata = coalesce(p_encrypted_metadata, '{}'::jsonb),
      version = v_existing.version + 1,
      updated_at = v_now,
      deleted_at = p_deleted_at,
      last_device_id = p_device_id
  where user_id = v_uid and id = p_id
  returning * into v_saved;
  return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
end;
$$;

create or replace function public.push_encrypted_capsule(
  p_id text,
  p_open_at timestamptz,
  p_capsule_state text,
  p_encrypted_content text,
  p_encrypted_metadata jsonb,
  p_expected_version integer,
  p_deleted_at timestamptz default null,
  p_device_id text default null
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.time_capsules%rowtype;
  v_saved public.time_capsules%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_existing from public.time_capsules where user_id = v_uid and id = p_id for update;
  if not found then
    insert into public.time_capsules (id, user_id, open_at, capsule_state, encrypted_content, encrypted_metadata, version, updated_at, deleted_at, last_device_id)
    values (p_id, v_uid, p_open_at, p_capsule_state, p_encrypted_content, coalesce(p_encrypted_metadata, '{}'::jsonb), 1, v_now, p_deleted_at, p_device_id)
    returning * into v_saved;
    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object('status', 'conflict', 'reason', 'version_mismatch', 'server_row', to_jsonb(v_existing));
  end if;

  update public.time_capsules
  set open_at = p_open_at,
      capsule_state = p_capsule_state,
      encrypted_content = p_encrypted_content,
      encrypted_metadata = coalesce(p_encrypted_metadata, '{}'::jsonb),
      version = v_existing.version + 1,
      updated_at = v_now,
      deleted_at = p_deleted_at,
      last_device_id = p_device_id
  where user_id = v_uid and id = p_id
  returning * into v_saved;
  return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
end;
$$;

create or replace function public.push_encrypted_attachment(
  p_id text,
  p_doc_id text,
  p_encrypted_blob text,
  p_encrypted_metadata jsonb,
  p_size_bytes integer,
  p_expected_version integer,
  p_deleted_at timestamptz default null,
  p_device_id text default null
)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.attachments%rowtype;
  v_saved public.attachments%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then raise exception 'Authentication required'; end if;

  select * into v_existing from public.attachments where user_id = v_uid and id = p_id for update;
  if not found then
    insert into public.attachments (id, user_id, doc_id, encrypted_blob, encrypted_metadata, size_bytes, version, updated_at, deleted_at, last_device_id)
    values (p_id, v_uid, p_doc_id, p_encrypted_blob, coalesce(p_encrypted_metadata, '{}'::jsonb), p_size_bytes, 1, v_now, p_deleted_at, p_device_id)
    returning * into v_saved;
    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object('status', 'conflict', 'reason', 'version_mismatch', 'server_row', to_jsonb(v_existing));
  end if;

  update public.attachments
  set doc_id = p_doc_id,
      encrypted_blob = p_encrypted_blob,
      encrypted_metadata = coalesce(p_encrypted_metadata, '{}'::jsonb),
      size_bytes = p_size_bytes,
      version = v_existing.version + 1,
      updated_at = v_now,
      deleted_at = p_deleted_at,
      last_device_id = p_device_id
  where user_id = v_uid and id = p_id
  returning * into v_saved;
  return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
end;
$$;

create or replace function public.delete_user_cloud_data(p_confirm text)
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if p_confirm <> 'DELETE_MY_SILO_CLOUD_DATA' then
    raise exception 'Explicit confirmation phrase required';
  end if;

  delete from public.attachments where user_id = v_uid;
  delete from public.time_capsules where user_id = v_uid;
  delete from public.journal_entries where user_id = v_uid;
  delete from public.tags where user_id = v_uid;
  delete from public.documents where user_id = v_uid;
  delete from public.folders where user_id = v_uid;
  delete from public.pairing_sessions where user_id = v_uid;
  delete from public.user_devices where user_id = v_uid;
  delete from public.user_preferences where user_id = v_uid;
  delete from public.user_encryption_keys where user_id = v_uid;

  return jsonb_build_object('status', 'deleted', 'user_id', v_uid);
end;
$$;
