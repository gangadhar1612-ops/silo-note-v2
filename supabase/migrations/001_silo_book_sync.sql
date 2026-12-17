-- ============================================================================
-- SILO-BOOK Zero-Knowledge Encrypted Multi-Device Sync Schema
-- Migration: 001_silo_book_sync.sql
--
-- Security Design:
-- 1. Zero-Knowledge Cloud: The database never receives plaintext document
--    titles, bodies, folder names, passphrases, or unencrypted master keys.
-- 2. Strict Row Level Security (RLS): Every table uses auth.uid() = user_id.
-- 3. Optimistic Concurrency / Conflict Detection: Atomic push RPCs compare
--    expected_version against the server version so stale offline devices
--    never silently overwrite newer cloud revisions.
-- ============================================================================

create table if not exists public.user_encryption_keys (
  user_id uuid primary key references auth.users (id) on delete cascade,
  wrapped_master_key jsonb not null,
  key_derivation_metadata jsonb not null,
  key_version integer not null default 1 check (key_version >= 1),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.folders (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  encrypted_name text not null check (char_length(encrypted_name) between 1 and 65536),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_folders_user_updated
  on public.folders (user_id, updated_at asc);

create table if not exists public.documents (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  encrypted_content text not null check (char_length(encrypted_content) between 1 and 20971520),
  encrypted_metadata jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  deleted_at timestamptz null,
  last_device_id text null,
  primary key (user_id, id)
);

create index if not exists idx_documents_user_updated
  on public.documents (user_id, updated_at asc);

create table if not exists public.user_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 128),
  device_name text not null check (char_length(device_name) between 1 and 120),
  platform text not null default 'web',
  app_version text not null default '1.0.0',
  last_seen_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz null,
  primary key (user_id, device_id)
);

create index if not exists idx_user_devices_last_seen
  on public.user_devices (user_id, last_seen_at desc);

-- ============================================================================
-- Row Level Security (RLS)
-- ============================================================================

alter table public.user_encryption_keys enable row level security;
alter table public.folders enable row level security;
alter table public.documents enable row level security;
alter table public.user_devices enable row level security;

drop policy if exists "user_encryption_keys_owner_select" on public.user_encryption_keys;
create policy "user_encryption_keys_owner_select"
  on public.user_encryption_keys for select
  using (auth.uid() = user_id);

drop policy if exists "user_encryption_keys_owner_insert" on public.user_encryption_keys;
create policy "user_encryption_keys_owner_insert"
  on public.user_encryption_keys for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_encryption_keys_owner_update" on public.user_encryption_keys;
create policy "user_encryption_keys_owner_update"
  on public.user_encryption_keys for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_encryption_keys_owner_delete" on public.user_encryption_keys;
create policy "user_encryption_keys_owner_delete"
  on public.user_encryption_keys for delete
  using (auth.uid() = user_id);

drop policy if exists "folders_owner_select" on public.folders;
create policy "folders_owner_select"
  on public.folders for select
  using (auth.uid() = user_id);

drop policy if exists "folders_owner_insert" on public.folders;
create policy "folders_owner_insert"
  on public.folders for insert
  with check (auth.uid() = user_id);

drop policy if exists "folders_owner_update" on public.folders;
create policy "folders_owner_update"
  on public.folders for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "folders_owner_delete" on public.folders;
create policy "folders_owner_delete"
  on public.folders for delete
  using (auth.uid() = user_id);

drop policy if exists "documents_owner_select" on public.documents;
create policy "documents_owner_select"
  on public.documents for select
  using (auth.uid() = user_id);

drop policy if exists "documents_owner_insert" on public.documents;
create policy "documents_owner_insert"
  on public.documents for insert
  with check (auth.uid() = user_id);

drop policy if exists "documents_owner_update" on public.documents;
create policy "documents_owner_update"
  on public.documents for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "documents_owner_delete" on public.documents;
create policy "documents_owner_delete"
  on public.documents for delete
  using (auth.uid() = user_id);

drop policy if exists "user_devices_owner_select" on public.user_devices;
create policy "user_devices_owner_select"
  on public.user_devices for select
  using (auth.uid() = user_id);

drop policy if exists "user_devices_owner_insert" on public.user_devices;
create policy "user_devices_owner_insert"
  on public.user_devices for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_devices_owner_update" on public.user_devices;
create policy "user_devices_owner_update"
  on public.user_devices for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "user_devices_owner_delete" on public.user_devices;
create policy "user_devices_owner_delete"
  on public.user_devices for delete
  using (auth.uid() = user_id);

-- ============================================================================
-- Atomic Optimistic-Concurrency Push RPCs
-- Prevents blind last-write-wins overwrites when multiple devices edit offline.
-- Runs as SECURITY INVOKER so RLS + auth.uid() are always enforced.
-- ============================================================================

create or replace function public.push_encrypted_document(
  p_id text,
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
  v_existing public.documents%rowtype;
  v_saved public.documents%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Check if this device was explicitly revoked
  if p_device_id is not null and exists (
    select 1 from public.user_devices d
    where d.user_id = v_uid and d.device_id = p_device_id and d.revoked_at is not null
  ) then
    raise exception 'Device access has been revoked';
  end if;

  select * into v_existing
  from public.documents
  where user_id = v_uid and id = p_id
  for update;

  if not found then
    if coalesce(p_expected_version, 0) > 0 then
      -- Client expected a version that was deleted/missing
      return jsonb_build_object(
        'status', 'conflict',
        'reason', 'missing_on_server',
        'server_row', null
      );
    end if;

    insert into public.documents (
      id, user_id, encrypted_content, encrypted_metadata,
      version, updated_at, deleted_at, last_device_id
    )
    values (
      p_id, v_uid, p_encrypted_content, coalesce(p_encrypted_metadata, '{}'::jsonb),
      1, v_now, p_deleted_at, p_device_id
    )
    returning * into v_saved;

    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object(
      'status', 'conflict',
      'reason', 'version_mismatch',
      'server_row', to_jsonb(v_existing)
    );
  end if;

  update public.documents
  set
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

create or replace function public.push_encrypted_folder(
  p_id text,
  p_encrypted_name text,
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
  v_existing public.folders%rowtype;
  v_saved public.folders%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_existing
  from public.folders
  where user_id = v_uid and id = p_id
  for update;

  if not found then
    insert into public.folders (
      id, user_id, encrypted_name, encrypted_metadata,
      version, updated_at, deleted_at, last_device_id
    )
    values (
      p_id, v_uid, p_encrypted_name, coalesce(p_encrypted_metadata, '{}'::jsonb),
      1, v_now, p_deleted_at, p_device_id
    )
    returning * into v_saved;

    return jsonb_build_object('status', 'ok', 'row', to_jsonb(v_saved));
  end if;

  if v_existing.version <> coalesce(p_expected_version, 0) then
    return jsonb_build_object(
      'status', 'conflict',
      'reason', 'version_mismatch',
      'server_row', to_jsonb(v_existing)
    );
  end if;

  update public.folders
  set
    encrypted_name = p_encrypted_name,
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
