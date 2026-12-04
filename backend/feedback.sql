-- PLAYROOM 意見箱（feedback）
-- Supabase の SQL Editor でこのファイルを丸ごと1回実行する。何度実行しても壊れない。
-- 届いた意見：Table Editor → feedback ／ 添付画像：Storage → feedback（意見IDのフォルダごと）
-- Gmail通知：_docs/gas_意見箱メール通知.gs（Google Apps Script）が notified_at の空いた意見を1日1回（21時台）まとめて送る

-- 1) 意見の表
create table if not exists public.feedback(
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  game_id text not null check (char_length(game_id) between 1 and 60),
  game_title text not null check (char_length(game_title) between 1 and 80),
  kind text not null check (kind in ('不具合','要望・アイデア','感想','その他')),
  message text not null check (char_length(message) between 1 and 200),
  image_count smallint not null default 0 check (image_count between 0 and 5),
  image_paths text[] not null default '{}',
  status text not null default '未読' check (status in ('未読','対応中','対応済み')),
  client_id uuid not null,
  ip_hash text
);
alter table public.feedback enable row level security;
revoke all on public.feedback from anon, authenticated;   -- 訪問者は読めない・直接書けない
-- 管理画面で読みやすいように、受付日時を日本時間で表示する列（created_at は世界標準時で表示されるため）
alter table public.feedback add column if not exists received_jst timestamp(0)
  generated always as (date_trunc('second', created_at at time zone 'Asia/Tokyo')) stored;
-- Gmail通知用（Google Apps Script が送ったら日時を入れる）
alter table public.feedback add column if not exists notified_at timestamptz;
create index if not exists feedback_notify_idx on public.feedback(created_at) where notified_at is null;
-- Gmail通知（Google Apps Script・Secret key＝service_role）だけが、意見を読み、送信済みの印（notified_at）を付けられる
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on public.feedback to service_role;
    grant update (notified_at) on public.feedback to service_role;
  end if;
end $$;
create index if not exists feedback_created_idx on public.feedback(created_at desc);
create index if not exists feedback_client_idx on public.feedback(client_id, created_at);
create index if not exists feedback_ip_idx on public.feedback(ip_hash, created_at);

-- 2) 意見を送る（同じ人から 1日5件まで。日付の区切りは日本時間 0:00）
create or replace function public.submit_feedback(
  p_client_id uuid, p_game_id text, p_game_title text, p_kind text, p_message text, p_image_count int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_ip text; v_hash text; v_day_start timestamptz; v_count int; v_id uuid; v_paths text[]; v_msg text;
begin
  v_ip := btrim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for',''), ',', 1));
  v_hash := case when v_ip <> '' then md5('playroom-feedback:' || v_ip) end;   -- IPそのものは保存しない
  v_day_start := date_trunc('day', now() at time zone 'Asia/Tokyo') at time zone 'Asia/Tokyo';
  select count(*) into v_count from public.feedback f
   where f.created_at >= v_day_start
     and (f.client_id = p_client_id or (v_hash is not null and f.ip_hash = v_hash));
  if v_count >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  v_msg := btrim(coalesce(p_message, ''));
  if char_length(v_msg) = 0 or char_length(v_msg) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'message');
  end if;
  if p_image_count is null or p_image_count < 0 or p_image_count > 5 then
    return jsonb_build_object('ok', false, 'reason', 'images');
  end if;
  if p_kind not in ('不具合','要望・アイデア','感想','その他') then
    return jsonb_build_object('ok', false, 'reason', 'kind');
  end if;
  v_id := gen_random_uuid();
  select coalesce(array_agg(v_id::text || '/' || g || '.jpg' order by g), '{}')
    into v_paths from generate_series(1, p_image_count) g;
  insert into public.feedback(id, game_id, game_title, kind, message, image_count, image_paths, client_id, ip_hash)
  values (v_id, left(btrim(p_game_id), 60), left(btrim(p_game_title), 80), p_kind, v_msg, p_image_count, v_paths, p_client_id, v_hash);
  return jsonb_build_object('ok', true, 'id', v_id, 'paths', to_jsonb(v_paths), 'remaining', 4 - v_count);
end $$;
revoke all on function public.submit_feedback(uuid,text,text,text,text,int) from public;
grant execute on function public.submit_feedback(uuid,text,text,text,text,int) to anon, authenticated;

-- 3) 画像の保存場所（非公開。JPEGのみ・1枚3MBまで。ブラウザ側で縮小してから送る）
-- （ここで失敗しても、上の意見の表と送信の仕組みは取り消されないようにしてある）
do $$ begin
  insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('feedback', 'feedback', false, 3145728, array['image/jpeg'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
exception when others then
  raise warning '画像の保存場所（バケット）を作れませんでした: %。手順書の「うまくいかないとき」を見てください', sqlerrm;
end $$;

-- 送信して15分以内の意見に、予定した枚数までしか画像を置けないようにする
create or replace function public.feedback_upload_allowed(p_name text)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_id uuid; v_created timestamptz; v_paths text[];
begin
  if p_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[1-5]\.jpg$' then return false; end if;
  v_id := split_part(p_name, '/', 1)::uuid;
  select f.created_at, f.image_paths into v_created, v_paths from public.feedback f where f.id = v_id;
  if not found or v_created < now() - interval '15 minutes' then return false; end if;
  return p_name = any(v_paths);
end $$;
revoke all on function public.feedback_upload_allowed(text) from public;
grant execute on function public.feedback_upload_allowed(text) to anon, authenticated;

do $$ begin
  drop policy if exists "playroom feedback upload" on storage.objects;
  create policy "playroom feedback upload" on storage.objects
    for insert to anon, authenticated
    with check (bucket_id = 'feedback' and public.feedback_upload_allowed(name));
exception when others then
  raise warning '画像アップロードの許可（ポリシー）を作れませんでした: %。手順書の「うまくいかないとき」を見てください', sqlerrm;
end $$;
-- 読み取り・上書き・削除のポリシーは作らない（訪問者は画像を見られない）

-- 4) 設定がすんだかの確認（Run のあと、下の Results に表示される。すべて「OK」なら完了）
notify pgrst, 'reload schema';
select '意見の表' as 項目, case when to_regclass('public.feedback') is not null then 'OK' else 'NG' end as 結果
union all select '送信の受け取り口', case when to_regprocedure('public.submit_feedback(uuid,text,text,text,text,int)') is not null then 'OK' else 'NG' end
union all select '画像の保存場所', case when exists(select 1 from storage.buckets where id = 'feedback') then 'OK' else 'NG' end
union all select '画像アップロードの許可', case when exists(select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'playroom feedback upload') then 'OK' else 'NG' end
union all select '日本時間の列', case when exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'feedback' and column_name = 'received_jst') then 'OK' else 'NG' end
union all select 'Gmail通知の読み取り権限', case when not exists(select 1 from pg_roles where rolname = 'service_role') then 'NG' when has_table_privilege('service_role', 'public.feedback', 'SELECT') and has_column_privilege('service_role', 'public.feedback', 'notified_at', 'UPDATE') then 'OK' else 'NG' end
union all select 'Gmail通知用の列', case when exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'feedback' and column_name = 'notified_at') then 'OK' else 'NG' end;
