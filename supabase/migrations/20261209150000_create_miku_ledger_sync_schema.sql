-- MikuLedger Cloud Sync Schema (RLS-enforced, Realtime-enabled, Atomic LWW RPC)
-- Applied to Supabase project rtkglvaelcambuacexny via migration create_miku_ledger_sync_schema

create table if not exists public.ledger_user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_seq bigint not null default 0 check (last_seq >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.ledger_entities (
  user_id uuid not null references auth.users (id) on delete cascade,
  store_name text not null check (store_name in ('orderTypes', 'orders', 'templates', 'settings')),
  entity_id text not null check (char_length(entity_id) between 1 and 128),
  payload jsonb not null,
  entity_updated_at text not null check (char_length(entity_updated_at) between 10 and 64),
  entity_deleted_at text null check (entity_deleted_at is null or char_length(entity_deleted_at) between 10 and 64),
  server_seq bigint not null check (server_seq > 0),
  synced_at timestamptz not null default now(),
  primary key (user_id, store_name, entity_id)
);

create index if not exists idx_ledger_entities_user_seq
  on public.ledger_entities (user_id, server_seq);

alter table public.ledger_user_state enable row level security;
alter table public.ledger_entities enable row level security;

revoke all on table public.ledger_user_state from public, anon;
grant select, insert, update on table public.ledger_user_state to authenticated;

revoke all on table public.ledger_entities from public, anon;
grant select, insert, update on table public.ledger_entities to authenticated;

create policy ledger_user_state_select_own
  on public.ledger_user_state
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy ledger_user_state_insert_own
  on public.ledger_user_state
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy ledger_user_state_update_own
  on public.ledger_user_state
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy ledger_entities_select_own
  on public.ledger_entities
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy ledger_entities_insert_own
  on public.ledger_entities
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy ledger_entities_update_own
  on public.ledger_entities
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'ledger_entities'
  ) then
    alter publication supabase_realtime add table public.ledger_entities;
  end if;
end
$$;

create or replace function public.sync_ledger(
  p_since_seq bigint default 0,
  p_changes jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_seq bigint := 0;
  v_since bigint := greatest(coalesce(p_since_seq, 0), 0);
  v_effective_since bigint;
  v_accepted integer := 0;
  v_store text;
  v_stores text[] := array['orderTypes', 'orders', 'templates', 'settings'];
  v_items jsonb;
  v_item jsonb;
  v_id text;
  v_updated_at text;
  v_deleted_at text;
  v_existing jsonb;
  v_existing_updated text;
  v_existing_deleted text;
  v_wins boolean;
  v_out jsonb;
begin
  if v_uid is null then
    raise exception '未登录，请先登录后同步' using errcode = '42501';
  end if;

  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception '同步数据格式无效' using errcode = '22023';
  end if;

  insert into public.ledger_user_state (user_id, last_seq, updated_at)
  values (v_uid, 0, now())
  on conflict (user_id) do nothing;

  select last_seq
    into v_seq
    from public.ledger_user_state
   where user_id = v_uid
   for update;

  foreach v_store in array v_stores loop
    v_items := p_changes -> v_store;
    if v_items is null then
      continue;
    end if;
    if jsonb_typeof(v_items) <> 'array' then
      raise exception '同步列表格式无效: %', v_store using errcode = '22023';
    end if;

    for v_item in select value from jsonb_array_elements(v_items) loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception '同步实体格式无效' using errcode = '22023';
      end if;

      v_id := v_item ->> 'id';
      v_updated_at := v_item ->> 'updatedAt';
      v_deleted_at := v_item ->> 'deletedAt';

      if v_id is null or char_length(v_id) < 1 or char_length(v_id) > 128 then
        raise exception '实体 ID 无效' using errcode = '22023';
      end if;
      if v_updated_at is null or char_length(v_updated_at) < 10 or char_length(v_updated_at) > 64 then
        raise exception '实体更新时间无效' using errcode = '22023';
      end if;
      if v_store = 'settings' and v_id <> 'preferences' then
        raise exception '设置记录 ID 无效' using errcode = '22023';
      end if;

      select payload, entity_updated_at, entity_deleted_at
        into v_existing, v_existing_updated, v_existing_deleted
        from public.ledger_entities
       where user_id = v_uid
         and store_name = v_store
         and entity_id = v_id;

      if v_store = 'orders' and not (v_item ? 'expectedPayDate') then
        v_item := v_item || jsonb_build_object(
          'expectedPayDate',
          case when v_existing is not null and (v_existing ? 'expectedPayDate') then v_existing -> 'expectedPayDate' else 'null'::jsonb end
        );
      elsif v_store = 'settings' then
        if not (v_item ? 'goalCents') then
          v_item := v_item || jsonb_build_object(
            'goalCents',
            case when v_existing is not null and (v_existing ? 'goalCents') then v_existing -> 'goalCents' else to_jsonb(0) end
          );
        end if;
        if not (v_item ? 'goalScope') then
          v_item := v_item || jsonb_build_object(
            'goalScope',
            case when v_existing is not null and (v_existing ? 'goalScope') then v_existing -> 'goalScope' else to_jsonb('recent'::text) end
          );
        end if;
      end if;

      if v_existing is null then
        v_wins := true;
      elsif v_item = v_existing then
        v_wins := false;
      elsif v_updated_at <> v_existing_updated then
        v_wins := v_updated_at > v_existing_updated;
      elsif (v_deleted_at is not null) <> (v_existing_deleted is not null) then
        v_wins := v_deleted_at is not null;
      else
        v_wins := v_item::text > v_existing::text;
      end if;

      if v_wins then
        v_seq := v_seq + 1;
        insert into public.ledger_entities (
          user_id, store_name, entity_id, payload, entity_updated_at, entity_deleted_at, server_seq, synced_at
        )
        values (
          v_uid, v_store, v_id, v_item, v_updated_at, v_deleted_at, v_seq, now()
        )
        on conflict (user_id, store_name, entity_id)
        do update set
          payload = excluded.payload,
          entity_updated_at = excluded.entity_updated_at,
          entity_deleted_at = excluded.entity_deleted_at,
          server_seq = excluded.server_seq,
          synced_at = excluded.synced_at;
        v_accepted := v_accepted + 1;
      end if;
    end loop;
  end loop;

  if v_accepted > 0 then
    update public.ledger_user_state
       set last_seq = v_seq,
           updated_at = now()
     where user_id = v_uid;
  end if;

  v_effective_since := case when v_since > v_seq then 0 else v_since end;

  select jsonb_build_object(
    'orderTypes', coalesce((
      select jsonb_agg(payload order by server_seq)
        from public.ledger_entities
       where user_id = v_uid and store_name = 'orderTypes' and server_seq > v_effective_since
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(payload order by server_seq)
        from public.ledger_entities
       where user_id = v_uid and store_name = 'orders' and server_seq > v_effective_since
    ), '[]'::jsonb),
    'templates', coalesce((
      select jsonb_agg(payload order by server_seq)
        from public.ledger_entities
       where user_id = v_uid and store_name = 'templates' and server_seq > v_effective_since
    ), '[]'::jsonb),
    'settings', coalesce((
      select jsonb_agg(payload order by server_seq)
        from public.ledger_entities
       where user_id = v_uid and store_name = 'settings' and server_seq > v_effective_since
    ), '[]'::jsonb)
  ) into v_out;

  return jsonb_build_object(
    'serverSeq', v_seq,
    'changes', v_out,
    'acceptedCount', v_accepted,
    'serverTime', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
end;
$$;

revoke execute on function public.sync_ledger(bigint, jsonb) from public, anon;
grant execute on function public.sync_ledger(bigint, jsonb) to authenticated;
