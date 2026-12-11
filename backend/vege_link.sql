-- =====================================================================
-- ベジリンク オンライン機能（Supabase / PostgreSQL）  2026-12-03（2026-12-09 受取箱・ランキング報酬・クイズ報酬を追加）
-- Supabase の SQL Editor に全部貼り付けて「Run」。何度実行しても大丈夫（作り直し可能）。
-- ・Veコイン／在庫／SL／ガチャ／直売所／フレンド／ランキング／引き継ぎ をサーバーで処理する
-- ・テーブルは直接読み書きできない（RLS＋権限なし）。すべて vl_ で始まる関数（RPC）経由
-- ・野菜データ（vl_regions / vl_veg）は最後の「野菜マスター」部分。vegetables.js から自動生成
-- =====================================================================

-- ---------- テーブル ----------
create table if not exists public.vl_regions(
  id text primary key, wave int not null, released boolean not null default false);

create table if not exists public.vl_veg(
  id text primary key, region text not null references public.vl_regions(id),
  rarity text not null check (rarity in ('N','R','SR','SSR','UR')),
  season text[] not null default '{}', green boolean not null default false,
  vc numeric not null default 0, car numeric not null default 0);

create table if not exists public.vl_players(
  id uuid primary key default gen_random_uuid(),
  auth_uid uuid unique,
  name text not null default 'ななし' check (char_length(name) between 1 and 10),
  friend_code text not null unique check (friend_code ~ '^[0-9]{8}$'),
  ve bigint not null default 2000 check (ve >= 0),
  level int not null default 1, exp int not null default 0,
  my text references public.vl_veg(id), best int not null default 0,
  transfer_hash text unique, transfer_at timestamptz,
  reward_day date, reward_today int not null default 0,
  created_at timestamptz not null default now());

create table if not exists public.vl_inventory(
  player uuid not null references public.vl_players(id) on delete cascade,
  veg text not null references public.vl_veg(id),
  sl int not null default 0 check (sl between 0 and 10),
  stock int not null default 0 check (stock between 0 and 9999),
  primary key (player, veg));

create table if not exists public.vl_listings(
  id bigserial primary key,
  seller uuid not null references public.vl_players(id) on delete cascade,
  items jsonb not null, price int not null check (price between 1 and 99999),
  status text not null default 'open' check (status in ('open','sold','cancelled')),
  buyer uuid references public.vl_players(id) on delete set null,
  created_at timestamptz not null default now(), closed_at timestamptz);
create index if not exists vl_listings_seller on public.vl_listings(seller, status);

create table if not exists public.vl_mailbox(
  id bigserial primary key,
  player uuid not null references public.vl_players(id) on delete cascade,
  ve int not null default 0, note text not null default '',
  claimed boolean not null default false, created_at timestamptz not null default now());
create index if not exists vl_mailbox_player on public.vl_mailbox(player, claimed);

create table if not exists public.vl_friends(
  id bigserial primary key,
  a uuid not null references public.vl_players(id) on delete cascade,   -- 申請した人
  b uuid not null references public.vl_players(id) on delete cascade,   -- 申請された人
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(), check (a <> b));
create unique index if not exists vl_friends_pair on public.vl_friends(least(a,b), greatest(a,b));

create table if not exists public.vl_scores(
  id bigserial primary key,
  player uuid not null references public.vl_players(id) on delete cascade,
  score int not null, my text, created_at timestamptz not null default now());
create index if not exists vl_scores_time on public.vl_scores(created_at);
create index if not exists vl_scores_player on public.vl_scores(player, created_at);

create table if not exists public.vl_plays(
  id uuid primary key default gen_random_uuid(),
  player uuid not null references public.vl_players(id) on delete cascade,
  items jsonb not null default '{}', started_at timestamptz not null default now(),
  finished boolean not null default false);

-- 直接の読み書きは禁止（関数だけが触れる）
do $$ declare t text; begin
  foreach t in array array['vl_regions','vl_veg','vl_players','vl_inventory','vl_listings','vl_mailbox','vl_friends','vl_scores','vl_plays'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop; end $$;

-- ---------- 受取箱（2026-12-09：直売所の受け取り箱を広げた。件名・種類・受け取り期限90日） ----------
alter table public.vl_mailbox add column if not exists title text not null default '直売所の売上';
alter table public.vl_mailbox add column if not exists kind text not null default 'shop';
alter table public.vl_mailbox add column if not exists expires_at timestamptz;
update public.vl_mailbox set expires_at = greatest(created_at, now()) + interval '90 days' where expires_at is null;
alter table public.vl_mailbox alter column expires_at set default now() + interval '90 days';
alter table public.vl_mailbox alter column expires_at set not null;

-- ランキング報酬を配った記録（1人・1期間に1回だけ）
create table if not exists public.vl_rank_settled(
  player uuid not null references public.vl_players(id) on delete cascade,
  period text not null check (period in ('week','month')),
  started timestamptz not null,
  rank int, plays int not null default 0, ve int not null default 0,
  created_at timestamptz not null default now(),
  primary key (player, period, started));
alter table public.vl_rank_settled enable row level security;
revoke all on public.vl_rank_settled from anon, authenticated;

-- ---------- 共通の部品（外からは呼べない） ----------
create or replace function public.vl__me() returns uuid language plpgsql stable security definer set search_path='' as $$
declare pid uuid; begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select id into pid from public.vl_players where auth_uid = auth.uid();
  if pid is null then raise exception 'no_player'; end if;
  return pid; end $$;

create or replace function public.vl__state(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'code', p.friend_code, 've', p.ve, 'level', p.level, 'exp', p.exp, 'my', p.my, 'best', p.best,
    'inv', coalesce((select jsonb_object_agg(i.veg, jsonb_build_object('sl', i.sl, 'stock', i.stock)) from public.vl_inventory i where i.player = p.id), '{}'::jsonb),
    'mail', (select count(*) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'mailVe', (select coalesce(sum(m.ve),0) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'friendReq', (select count(*) from public.vl_friends f where f.b = p.id and f.status = 'pending'),
    'listings', (select count(*) from public.vl_listings l where l.seller = p.id and l.status = 'open'))
  from public.vl_players p where p.id = pid $$;

-- 日本時間の期間の始まり（週間：日曜15:01／月間：8日15:01）。週間と月間は別々に計算する
create or replace function public.vl__period_start(period text, at_time timestamptz default now()) returns timestamptz
language plpgsql stable set search_path='' as $$
declare jst timestamp := at_time at time zone 'Asia/Tokyo'; d timestamp; begin
  if period = 'week' then
    d := date_trunc('day', jst) - make_interval(days => extract(dow from jst)::int) + interval '15 hours 1 minute';
    if d > jst then d := d - interval '7 days'; end if;
  elsif period = 'month' then
    d := date_trunc('month', jst) + interval '7 days 15 hours 1 minute';
    if d > jst then d := date_trunc('month', jst) - interval '1 month' + interval '7 days 15 hours 1 minute'; end if;
  else return null; end if;
  return d at time zone 'Asia/Tokyo'; end $$;

create or replace function public.vl__is_friend(x uuid, y uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.vl_friends f where f.status = 'accepted' and least(f.a,f.b) = least(x,y) and greatest(f.a,f.b) = greatest(x,y)) $$;

-- 野菜を1つ受け取る（初めてなら図鑑登録＝手元の1体、2つ目からは在庫）。戻り値：初めてなら true
create or replace function public.vl__give(pid uuid, v text, n int) returns boolean language plpgsql security definer set search_path='' as $$
declare existed boolean; begin
  select true into existed from public.vl_inventory where player = pid and veg = v for update;
  if existed then update public.vl_inventory set stock = least(9999, stock + n) where player = pid and veg = v; return false; end if;
  insert into public.vl_inventory(player, veg, stock) values (pid, v, greatest(0, n - 1)); return true; end $$;

-- ガチャの決まり（2026-12-05 決定）
-- ・各ガチャの N/R/SR/SSR/UR の確率。出る野菜がいないレア度は除いて割り直す
-- ・地域ピックは最新の地域の野菜だけ
-- ・毎日13:01（日本時間）に、各ガチャでSR以上から3つピックアップ。同じレア度の他の野菜の2倍出やすい
--   （ゲーム側の script.js と同じ計算：FNV-1a ハッシュ「日付番号:ガチャ:野菜id」の小さい順に3つ）
create or replace function public.vl__fnv(s text) returns bigint language plpgsql immutable set search_path='' as $$
declare h bigint := 2166136261; b bytea := convert_to(s, 'UTF8'); i int; begin
  for i in 0..length(b) - 1 loop h := ((h # get_byte(b, i)) * 16777619) % 4294967296; end loop;
  return h; end $$;

create or replace function public.vl__pool(gacha text) returns table(id text, w float8) language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare jst timestamp := now() at time zone 'Asia/Tokyo'; m int := extract(month from jst)::int; s text; theme int; latest text; rates float8[];
  d bigint := floor((extract(epoch from now()) + 32400 - 46860) / 86400)::bigint; begin
  s := case when m between 3 and 5 then 'spring' when m between 6 and 8 then 'summer' when m between 9 and 11 then 'autumn' else 'winter' end;
  theme := (floor((extract(epoch from now()) / 86400 + 3) / 7))::int % 3;
  rates := case gacha when 'normal' then array[.65,.34,.01,0,0]::float8[] when 'pickup' then array[.5,.4,.09,.01,0]::float8[]
    when 'premium' then array[0,0,.5,.49,.01]::float8[] when 'season' then array[.4,.3,.15,.1,.05]::float8[] when 'nutri' then array[.45,.4,.1,.047,.003]::float8[] end;
  if rates is null then return; end if;
  select r.id into latest from public.vl_regions r where r.released order by r.wave desc limit 1;
  return query
  with rr as (select t.rar, t.rate from unnest(array['N','R','SR','SSR','UR'], rates) as t(rar, rate)),
  rel as (select v.* from public.vl_veg v join public.vl_regions r on r.id = v.region where r.released),
  lst as (select v.id as vid, v.rarity as rar from rel v where
      gacha = 'normal' or (gacha = 'pickup' and v.region = latest) or (gacha = 'premium' and v.rarity in ('SR','SSR','UR'))
      or (gacha = 'season' and (s = any(v.season) or 'all' = any(v.season)))
      or (gacha = 'nutri' and ((theme = 0 and v.vc >= 30) or (theme = 1 and v.car >= 1500) or (theme = 2 and v.green)))),
  pu as (select l.vid from lst l join rr on rr.rar = l.rar where rr.rate > 0 and l.rar in ('SR','SSR','UR')
      order by public.vl__fnv(d::text || ':' || gacha || ':' || l.vid), l.vid collate "C" limit 3),
  lw as (select l.vid, l.rar, case when l.vid in (select pu.vid from pu) then 2.0::float8 else 1.0::float8 end as mul
      from lst l join rr on rr.rar = l.rar where rr.rate > 0),
  tw as (select sum(rr.rate) as t from rr where rr.rate > 0 and exists(select 1 from lw where lw.rar = rr.rar)),
  sm as (select lw.rar, sum(lw.mul) as su from lw group by lw.rar)
  select lw.vid, (rr.rate / tw.t * lw.mul / sm.su)::float8
  from lw join rr on rr.rar = lw.rar join sm on sm.rar = lw.rar cross join tw order by lw.vid; end $$;


-- ---------- ランキング報酬（2026-12-09） ----------
-- 順位ごとの報酬（月間・週間）
create or replace function public.vl__rank_reward(period text, r int) returns int language sql immutable set search_path='' as $$
  select case when period = 'month' then
           case when r = 1 then 100000 when r = 2 then 90000 when r = 3 then 80000 when r <= 10 then 65000 when r <= 30 then 50000 else 30000 end
         else
           case when r = 1 then 30000 when r = 2 then 20000 when r = 3 then 10000 when r <= 10 then 5000 when r <= 30 then 3000 else 2000 end
         end $$;

-- 期間 [st, en) の、その人のオンライン順位（記録がなければ null）。同じ点数は、あとからその点数を出した人が上
create or replace function public.vl__rank_in(pid uuid, st timestamptz, en timestamptz) returns int language sql stable security definer set search_path='' as $$
  with b as (select s.player, max(s.score) sc from public.vl_scores s where s.created_at >= st and s.created_at < en group by s.player),
  t as (select b.player, b.sc, (select max(s.created_at) from public.vl_scores s where s.player = b.player and s.score = b.sc and s.created_at >= st and s.created_at < en) at from b),
  r as (select t.player, row_number() over (order by t.sc desc, t.at desc) rn from t)
  select rn::int from r where r.player = pid $$;

create or replace function public.vl__plays_in(pid uuid, st timestamptz, en timestamptz) returns int language sql stable security definer set search_path='' as $$
  select count(*)::int from public.vl_scores s where s.player = pid and s.created_at >= st and s.created_at < en $$;

-- 終わった期間の報酬を確定して受取箱へ（アプリを開いたとき vl_login から呼ぶ）。
-- 期間中に5回以上プレイした人だけ。5回未満の人にはお知らせ（Ve 0）を届ける。さかのぼるのは週間8回・月間3回まで
create or replace function public.vl__settle(pid uuid) returns void language plpgsql security definer set search_path='' as $$
declare per text; k int; cur timestamptz; st timestamptz; en timestamptz; joined timestamptz; r int; n int; amt int; lbl text; begin
  select created_at into joined from public.vl_players where id = pid;
  foreach per in array array['week','month'] loop
    cur := public.vl__period_start(per);
    for k in 1 .. case per when 'week' then 8 else 3 end loop
      en := cur; st := public.vl__period_start(per, en - interval '1 second'); cur := st;
      exit when en <= joined;
      continue when exists (select 1 from public.vl_rank_settled x where x.player = pid and x.period = per and x.started = st);
      n := public.vl__plays_in(pid, st, en); r := public.vl__rank_in(pid, st, en);
      lbl := case per when 'week' then '週間' else '月間' end;
      if r is null then
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, null, 0, 0) on conflict do nothing;
      elsif n >= 5 then
        amt := public.vl__rank_reward(per, r);
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, r, n, amt) on conflict do nothing;
        if found then
          insert into public.vl_mailbox(player, ve, title, note, kind)
          values (pid, amt, lbl || 'ランキング ' || r || '位 の報酬',
                  to_char(st at time zone 'Asia/Tokyo', 'FMMM/FMDD') || '〜' || to_char((en - interval '1 minute') at time zone 'Asia/Tokyo', 'FMMM/FMDD') || ' の' || lbl || 'ランキングで ' || r || '位でした。おめでとう！', 'rank');
        end if;
      else
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, r, n, 0) on conflict do nothing;
        if found then
          insert into public.vl_mailbox(player, ve, title, note, kind)
          values (pid, 0, lbl || 'ランキングの お知らせ',
                  to_char(st at time zone 'Asia/Tokyo', 'FMMM/FMDD') || '〜' || to_char((en - interval '1 minute') at time zone 'Asia/Tokyo', 'FMMM/FMDD') || ' の' || lbl || 'ランキングは ' || r || '位でしたが、プレイ回数が ' || n || '回で 足りませんでした（期間中に5回以上 遊ぶと報酬がもらえます）。', 'notice');
        end if;
      end if;
    end loop;
  end loop; end $$;

-- ---------- ログイン・プロフィール ----------
create or replace function public.vl_login() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid; code text; begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select id into pid from public.vl_players where auth_uid = auth.uid();
  if pid is null then
    loop
      code := lpad((floor(random() * 100000000))::bigint::text, 8, '0');
      begin
        insert into public.vl_players(auth_uid, friend_code) values (auth.uid(), code) returning id into pid; exit;
      exception when unique_violation then
        select id into pid from public.vl_players where auth_uid = auth.uid(); if pid is not null then exit; end if;
      end;
    end loop;
  end if;
  perform public.vl__settle(pid);   -- 終わったランキング期間の報酬を受取箱へ（2026-12-09）
  return public.vl__state(pid); end $$;

create or replace function public.vl_pick_starter(p_veg text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cur text; begin
  select my into cur from public.vl_players where id = pid for update;
  if cur is not null then raise exception 'already_started'; end if;
  if p_veg not in ('radish','toumyou','komatsuna','spinach') then raise exception 'bad_starter'; end if;
  perform public.vl__give(pid, p_veg, 1);
  update public.vl_players set my = p_veg where id = pid;
  return public.vl__state(pid); end $$;

create or replace function public.vl_set_profile(p_name text default null, p_my text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); nm text := btrim(coalesce(p_name, '')); begin
  if p_name is not null then
    if char_length(nm) < 1 or char_length(nm) > 10 then raise exception 'bad_name'; end if;
    update public.vl_players set name = nm where id = pid; end if;
  if p_my is not null then
    if not exists(select 1 from public.vl_inventory where player = pid and veg = p_my) then raise exception 'not_owned'; end if;
    update public.vl_players set my = p_my where id = pid; end if;
  return public.vl__state(pid); end $$;

-- ---------- ガチャ・SL ----------
-- 値段：ノーマル100／地域ピック1,000／プレミアム10,000／旬の季節3,000／栄養素1,500。10連は10回分の1割引き・SR以上1つ確定
create or replace function public.vl_pull(p_gacha text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int; price int; bal bigint; ids text[]; ws float8[]; hi boolean[]; total float8; htotal float8; r float8; i int; k int; got text; gotHi boolean; anyHi boolean := false; isnew boolean; res jsonb := '[]'::jsonb; begin
  if p_n not in (1, 10) then raise exception 'bad_count'; end if;
  cost := case p_gacha when 'normal' then 100 when 'pickup' then 1000 when 'premium' then 10000 when 'season' then 3000 when 'nutri' then 1500 end;
  if cost is null then raise exception 'bad_gacha'; end if;
  price := case when p_n = 10 then cost * 9 else cost end;
  select ve into bal from public.vl_players where id = pid for update;
  if bal < price then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  select array_agg(q.id order by q.id), array_agg(q.w order by q.id), array_agg(v.rarity in ('SR','SSR','UR') order by q.id), sum(q.w),
         sum(case when v.rarity in ('SR','SSR','UR') then q.w else 0 end)
    into ids, ws, hi, total, htotal from public.vl__pool(p_gacha) q join public.vl_veg v on v.id = q.id;
  if ids is null then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  update public.vl_players set ve = ve - price where id = pid;
  for i in 1..p_n loop
    if i = 10 and not anyHi and htotal > 0 then   -- 10個目：まだSR以上がなければSR以上から
      r := random() * htotal; got := null;
      for k in 1..array_length(ids, 1) loop if hi[k] then got := ids[k]; r := r - ws[k]; if r <= 0 then exit; end if; end if; end loop;
    else
      r := random() * total; got := ids[array_length(ids, 1)];
      for k in 1..array_length(ids, 1) loop r := r - ws[k]; if r <= 0 then got := ids[k]; exit; end if; end loop;
    end if;
    select v.rarity in ('SR','SSR','UR') into gotHi from public.vl_veg v where v.id = got;
    anyHi := anyHi or gotHi;
    isnew := public.vl__give(pid, got, 1);
    res := res || jsonb_build_array(jsonb_build_object('id', got, 'new', isnew));
  end loop;
  return jsonb_build_object('ok', true, 'results', res, 'state', public.vl__state(pid)); end $$;

-- SLアップ：在庫を p_n 個まとめて使う（1〜。SL10とその野菜の在庫を超える分は使わない）。p_n を省くと1個（2026-12-05）
drop function if exists public.vl_level_up(text);
create or replace function public.vl_level_up(p_veg text, p_n int default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); s int; st int; k int; begin
  select sl, stock into s, st from public.vl_inventory where player = pid and veg = p_veg for update;
  if s is null then raise exception 'not_owned'; end if;
  if st < 1 then return jsonb_build_object('ok', false, 'reason', 'no_stock'); end if;   -- 手元の1体は使えない
  if s >= 10 then return jsonb_build_object('ok', false, 'reason', 'max'); end if;
  k := least(greatest(coalesce(p_n, 1), 1), st, 10 - s);
  update public.vl_inventory set sl = sl + k, stock = stock - k where player = pid and veg = p_veg;
  return jsonb_build_object('ok', true, 'used', k, 'state', public.vl__state(pid)); end $$;

-- ---------- プレイ ----------
create or replace function public.vl_start_play(p_items jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int := 0; bal bigint; mv text; play uuid; begin
  if coalesce((p_items->>'score')::boolean, false) then cost := cost + 200; end if;
  if coalesce((p_items->>'coin')::boolean, false) then cost := cost + 200; end if;
  if coalesce((p_items->>'time')::boolean, false) then cost := cost + 300; end if;
  if coalesce((p_items->>'bomb')::boolean, false) then cost := cost + 400; end if;
  if coalesce((p_items->>'five')::boolean, false) then cost := cost + 600; end if;
  select ve, my into bal, mv from public.vl_players where id = pid for update;
  if mv is null then raise exception 'no_my'; end if;
  if bal < cost then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  update public.vl_players set ve = ve - cost where id = pid;
  update public.vl_plays set finished = true where player = pid and not finished;   -- やめたプレイは無効
  insert into public.vl_plays(player, items) values (pid, p_items) returning id into play;
  return jsonb_build_object('ok', true, 'play', play, 'state', public.vl__state(pid)); end $$;

-- 獲得Veはサーバーで計算：(盤面のVe（上限300）＋スコア÷1000)×（収穫かごなら1.5）＋自己ベスト更新で300
create or replace function public.vl_finish_play(p_play uuid, p_score int, p_ve int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); pl record; p record; secs float8; earned int; gain int; lv int; ex int; lvup int := 0; isbest boolean; begin
  select * into pl from public.vl_plays where id = p_play and player = pid for update;
  if pl is null or pl.finished then return jsonb_build_object('ok', false, 'reason', 'bad_play'); end if;
  secs := extract(epoch from now() - pl.started_at);
  update public.vl_plays set finished = true where id = p_play;
  if secs < 50 or secs > 1800 or p_score < 0 or p_score > 3000000 then return jsonb_build_object('ok', false, 'reason', 'rejected'); end if;
  select * into p from public.vl_players where id = pid for update;
  earned := greatest(coalesce(p_ve, 0), 0) + p_score / 10000; -- 2026-12-09：プレイ中のVe（上限なし）＋スコア÷10,000
  if coalesce((pl.items->>'coin')::boolean, false) then earned := round(earned * 1.5); end if;
  isbest := p_score > p.best; if isbest then earned := earned + 300; end if;
  gain := 10 + p_score / 3000; lv := p.level; ex := p.exp + gain;
  while ex >= 40 + lv * 20 loop ex := ex - (40 + lv * 20); lv := lv + 1; lvup := lvup + 1; end loop;
  update public.vl_players set ve = ve + earned, level = lv, exp = ex, best = greatest(best, p_score) where id = pid;
  insert into public.vl_scores(player, score, my) values (pid, p_score, p.my);
  return jsonb_build_object('ok', true, 'earned', earned, 'gain', gain, 'lvUp', lvup, 'isBest', isbest, 'state', public.vl__state(pid)); end $$;

-- ミッション 200／カード完成 1,500／クイズ（5問中の正解数）0・50・100・200・500・1,500（2026-12-09 変更）。1日の上限はなし（2026-12-09 撤去）
create or replace function public.vl_reward(p_kind text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); amt int; n int := least(greatest(coalesce(p_n, 0), 0), 9); begin
  amt := case p_kind when 'mission' then 200 * n when 'card' then 1500 * least(n, 1)
                     when 'quiz' then (array[0, 50, 100, 200, 500, 1500])[least(n, 5) + 1] else 0 end;
  update public.vl_players set ve = ve + amt where id = pid;
  return jsonb_build_object('ok', true, 'amount', amt, 'state', public.vl__state(pid)); end $$;

-- ---------- 直売所 ----------
-- p_items: [{"veg":"carrot","n":2}, ...]（合計1〜5個）。出品した分は在庫から預かる
create or replace function public.vl_list_create(p_items jsonb, p_price int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); tot int; rec record; st int; norm jsonb; begin
  if p_price is null or p_price < 1 or p_price > 99999 then return jsonb_build_object('ok', false, 'reason', 'price'); end if;
  select jsonb_agg(jsonb_build_object('veg', x.veg, 'n', x.n) order by x.veg), sum(x.n) into norm, tot
    from (select e->>'veg' veg, sum((e->>'n')::int)::int n from jsonb_array_elements(p_items) e group by 1) x;
  if tot is null or tot < 1 or tot > 5 or exists(select 1 from jsonb_array_elements(norm) e where (e->>'n')::int < 1) then return jsonb_build_object('ok', false, 'reason', 'count'); end if;
  perform 1 from public.vl_players where id = pid for update;     -- 同じ人の出品を1つずつ処理
  if (select count(*) from public.vl_listings where seller = pid and status = 'open') >= 10 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  for rec in select e->>'veg' veg, (e->>'n')::int n from jsonb_array_elements(norm) e loop
    select stock into st from public.vl_inventory where player = pid and veg = rec.veg for update;
    if st is null or st < rec.n then raise exception 'no_stock:%', rec.veg; end if;    -- 最後の1体は在庫に入っていない
    update public.vl_inventory set stock = stock - rec.n where player = pid and veg = rec.veg;
  end loop;
  insert into public.vl_listings(seller, items, price) values (pid, norm, p_price);
  return jsonb_build_object('ok', true, 'state', public.vl__state(pid)); end $$;

create or replace function public.vl_list_cancel(p_id bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); l record; rec record; begin
  select * into l from public.vl_listings where id = p_id and seller = pid for update;
  if l is null or l.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'not_open'); end if;
  for rec in select e->>'veg' veg, (e->>'n')::int n from jsonb_array_elements(l.items) e loop
    update public.vl_inventory set stock = least(9999, stock + rec.n) where player = pid and veg = rec.veg;
  end loop;
  update public.vl_listings set status = 'cancelled', closed_at = now() where id = p_id;
  return jsonb_build_object('ok', true, 'state', public.vl__state(pid)); end $$;

create or replace function public.vl_list_mine() returns jsonb language sql security definer set search_path='' as $$
  select jsonb_build_object(
    'open', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'items', l.items, 'price', l.price, 'at', l.created_at) order by l.created_at) from public.vl_listings l where l.seller = public.vl__me() and l.status = 'open'), '[]'),
    'sold', coalesce((select jsonb_agg(x) from (select jsonb_build_object('id', l.id, 'items', l.items, 'price', l.price, 'at', l.closed_at, 'buyer', b.name) x from public.vl_listings l left join public.vl_players b on b.id = l.buyer where l.seller = public.vl__me() and l.status = 'sold' order by l.closed_at desc limit 20) s), '[]')) $$;

create or replace function public.vl_list_friend(p_friend uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  if not public.vl__is_friend(pid, p_friend) then return jsonb_build_object('ok', false, 'reason', 'not_friend'); end if;
  return jsonb_build_object('ok', true, 'open', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'items', l.items, 'price', l.price, 'at', l.created_at) order by l.created_at)
    from public.vl_listings l where l.seller = p_friend and l.status = 'open'), '[]')); end $$;

-- 購入：出品の行を占有ロック → 状態確認 → 買う人の行をロック → 残高確認 → 支払い → 受け渡し → 販売者の受け取り箱へ
create or replace function public.vl_buy(p_id bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); l record; bal bigint; rec record; got jsonb := '[]'; isnew boolean; buyer_name text; begin
  select * into l from public.vl_listings where id = p_id for update;
  if l is null or l.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'sold'); end if;
  if l.seller = pid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if not public.vl__is_friend(pid, l.seller) then return jsonb_build_object('ok', false, 'reason', 'not_friend'); end if;
  select ve, name into bal, buyer_name from public.vl_players where id = pid for update;
  if bal < l.price then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  update public.vl_players set ve = ve - l.price where id = pid;
  for rec in select e->>'veg' veg, (e->>'n')::int n from jsonb_array_elements(l.items) e loop
    isnew := public.vl__give(pid, rec.veg, rec.n);
    got := got || jsonb_build_array(jsonb_build_object('id', rec.veg, 'n', rec.n, 'new', isnew));
  end loop;
  update public.vl_listings set status = 'sold', buyer = pid, closed_at = now() where id = p_id;
  insert into public.vl_mailbox(player, ve, title, note, kind) values (l.seller, l.price, '直売所の売上', '「' || buyer_name || '」さんが 直売所で 買いました（' || l.price || 'Ve）', 'shop');
  return jsonb_build_object('ok', true, 'got', got, 'state', public.vl__state(pid)); end $$;

-- 受取箱（2026-12-09）：期限内でまだ受け取っていないものの一覧
create or replace function public.vl_mail_list() returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 've', m.ve, 'title', m.title, 'note', m.note, 'kind', m.kind, 'at', m.created_at, 'until', m.expires_at) order by m.created_at desc), '[]')
  from public.vl_mailbox m where m.player = public.vl__me() and not m.claimed and m.expires_at > now() $$;

-- 受け取る：p_id を指定すると1件、省くと一括受取（期限内のものだけ）
drop function if exists public.vl_mail_claim();
create or replace function public.vl_mail_claim(p_id bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); total bigint; cnt int; begin
  perform 1 from public.vl_players where id = pid for update;
  with c as (update public.vl_mailbox set claimed = true
             where player = pid and not claimed and expires_at > now() and (p_id is null or id = p_id) returning ve)
  select coalesce(sum(ve), 0), count(*) into total, cnt from c;
  update public.vl_players set ve = ve + total where id = pid;
  return jsonb_build_object('ok', true, 'amount', total, 'count', cnt, 'state', public.vl__state(pid)); end $$;

-- ---------- フレンド（上限30人） ----------
create or replace function public.vl__friend_count(x uuid) returns int language sql stable security definer set search_path='' as $$
  select count(*)::int from public.vl_friends where (a = x or b = x) and (status = 'accepted' or a = x) $$;   -- 成立済み＋自分が出した申請

create or replace function public.vl_friend_request(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); t uuid; f record; begin
  select id into t from public.vl_players where friend_code = regexp_replace(coalesce(p_code,''), '[^0-9]', '', 'g');
  if t is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if t = pid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  perform 1 from public.vl_players where id in (pid, t) order by id for update;    -- 2人分を同じ順でロック
  select * into f from public.vl_friends where least(a,b) = least(pid,t) and greatest(a,b) = greatest(pid,t);
  if f.id is not null then
    if f.status = 'accepted' then return jsonb_build_object('ok', false, 'reason', 'already'); end if;
    if f.b = pid then   -- 相手からも申請が来ていたら成立
      if public.vl__friend_count(pid) >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
      update public.vl_friends set status = 'accepted' where id = f.id; return jsonb_build_object('ok', true, 'accepted', true); end if;
    return jsonb_build_object('ok', false, 'reason', 'pending'); end if;
  if public.vl__friend_count(pid) >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  if (select count(*) from public.vl_friends where (a = t or b = t) and status = 'accepted') >= 30 then return jsonb_build_object('ok', false, 'reason', 'their_full'); end if;
  insert into public.vl_friends(a, b) values (pid, t);
  return jsonb_build_object('ok', true, 'accepted', false); end $$;

create or replace function public.vl_friend_respond(p_id bigint, p_accept boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); f record; begin
  select * into f from public.vl_friends where id = p_id and b = pid and status = 'pending';
  if f.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not p_accept then delete from public.vl_friends where id = p_id; return jsonb_build_object('ok', true); end if;
  perform 1 from public.vl_players where id in (f.a, f.b) order by id for update;
  if (select count(*) from public.vl_friends where (a = pid or b = pid) and status = 'accepted') >= 30
     or (select count(*) from public.vl_friends where (a = f.a or b = f.a) and status = 'accepted') >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  update public.vl_friends set status = 'accepted' where id = p_id;
  return jsonb_build_object('ok', true); end $$;

create or replace function public.vl_friend_remove(p_id bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  delete from public.vl_friends where id = p_id and (a = pid or b = pid);
  return jsonb_build_object('ok', true); end $$;

create or replace function public.vl_friend_list() returns jsonb language sql security definer set search_path='' as $$
  with me as (select public.vl__me() id),
  rel_rows as (select f.id rel, f.status, (f.a = me.id) mine, case when f.a = me.id then f.b else f.a end other from public.vl_friends f, me where f.a = me.id or f.b = me.id)
  select jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'id', p.id, 'name', p.name, 'code', p.friend_code, 'best', p.best, 'my', p.my,
        'open', (select count(*) from public.vl_listings l where l.seller = p.id and l.status = 'open')) order by p.name) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'accepted'), '[]'),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'name', p.name, 'code', p.friend_code)) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'pending' and not r.mine), '[]'),
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'name', p.name, 'code', p.friend_code)) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'pending' and r.mine), '[]')) $$;

-- ---------- ランキング ----------
-- p_scope: online / friends、p_period: week / month / best。上位100人＋自分。
-- 同じ点数は、あとからその点数を出した人が上（2026-12-09。順位は1人ずつ）。plays＝今の期間の自分のプレイ回数（報酬の条件の表示用）
create or replace function public.vl_ranking(p_scope text, p_period text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); st timestamptz := public.vl__period_start(p_period); nxt timestamptz; v_rows jsonb; mine jsonb; pl int := 0; begin
  nxt := case p_period when 'week' then st + interval '7 days'
                       when 'month' then ((st at time zone 'Asia/Tokyo') + interval '1 month') at time zone 'Asia/Tokyo' end;
  if p_period in ('week','month') then pl := public.vl__plays_in(pid, st, nxt); end if;
  with who as (
    select p.id from public.vl_players p where p_scope = 'online'
    union select pid where p_scope = 'friends'
    union select case when f.a = pid then f.b else f.a end from public.vl_friends f where p_scope = 'friends' and f.status = 'accepted' and (f.a = pid or f.b = pid)),
  sc as (
    select p.id, p.name, p.my, p.best score,
           (select max(s.created_at) from public.vl_scores s where s.player = p.id and s.score = p.best) at
      from public.vl_players p join who on who.id = p.id where p_period = 'best' and p.best > 0
    union all
    select p.id, p.name, (array_agg(s.my order by s.score desc, s.created_at desc))[1], max(s.score),
           (array_agg(s.created_at order by s.score desc, s.created_at desc))[1]
      from public.vl_scores s join who on who.id = s.player join public.vl_players p on p.id = s.player
      where p_period in ('week','month') and s.created_at >= st group by p.id, p.name),
  rk as (select sc.*, row_number() over (order by sc.score desc, sc.at desc nulls last) r from sc)
  select coalesce(jsonb_agg(jsonb_build_object('rank', r, 'name', name, 'my', my, 'score', score, 'me', id = pid) order by r) filter (where r <= 100), '[]'),
         (select jsonb_build_object('rank', r2.r, 'score', r2.score) from rk r2 where r2.id = pid)
    into v_rows, mine from rk;
  return jsonb_build_object('rows', v_rows, 'mine', mine, 'start', st, 'next', nxt, 'plays', pl, 'need', 5); end $$;

-- ---------- 引き継ぎ ----------
create or replace function public.vl_transfer_issue() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; code text := ''; i int; begin
  for i in 1..12 loop code := code || substr(abc, 1 + floor(random() * 32)::int, 1); end loop;
  update public.vl_players set transfer_hash = encode(sha256(convert_to(code, 'UTF8')), 'hex'), transfer_at = now() where id = pid;
  return jsonb_build_object('ok', true, 'code', substr(code,1,4) || '-' || substr(code,5,4) || '-' || substr(code,9,4)); end $$;

create or replace function public.vl_transfer_redeem(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare h text := encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code,''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex'); t uuid; begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select id into t from public.vl_players where transfer_hash = h for update;
  if t is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  update public.vl_players set auth_uid = null where auth_uid = auth.uid() and id <> t;   -- この端末で仮に作られたデータは切り離す
  update public.vl_players set auth_uid = auth.uid(), transfer_hash = null, transfer_at = null where id = t;
  return jsonb_build_object('ok', true, 'state', public.vl__state(t)); end $$;

-- ---------- 権限：vl_ で始まる公開関数だけをログイン済みの人に許可 ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vl\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'vl\_\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;

-- ---------- データの初期化（2026-12-04 追加） ----------
-- 自分のサーバーの記録を最初の状態に戻す（Ve 2000・Lv1・野菜なし・ハイスコア0・ランキングの記録・出品・受け取り箱を消す）
-- ニックネーム・フレンドコード・フレンドはそのまま
create or replace function public.vl_reset_me() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  delete from public.vl_listings where seller = pid;
  delete from public.vl_mailbox where player = pid;
  delete from public.vl_inventory where player = pid;
  delete from public.vl_scores where player = pid;
  delete from public.vl_plays where player = pid;
  update public.vl_players set ve = 2000, level = 1, exp = 0, my = null, best = 0,
    transfer_hash = null, transfer_at = null, reward_day = null, reward_today = 0 where id = pid;
  return public.vl__state(pid); end $$;
revoke all on function public.vl_reset_me() from public, anon;
grant execute on function public.vl_reset_me() to authenticated;

-- ---------- 野菜マスター（vegetables.js から自動生成） ----------
insert into public.vl_regions(id, wave, released) values
  ('jp', 0, true),
  ('wa', 1, false),
  ('eu', 2, false),
  ('as', 3, false),
  ('am', 4, false),
  ('af', 5, false),
  ('nor', 6, false),
  ('fruit', 7, false),
  ('sansai', 8, false),
  ('kinoko', 9, false),
  ('herb', 10, false),
  ('mame', 11, false)
on conflict (id) do update set wave = excluded.wave, released = excluded.released;
insert into public.vl_veg(id, region, rarity, season, green, vc, car) values
  ('radish', 'jp', 'N', array['spring','autumn']::text[], false, 19, 0),
  ('toumyou', 'jp', 'N', array['all']::text[], true, 79, 4100),
  ('komatsuna', 'jp', 'N', array['winter']::text[], true, 39, 3100),
  ('spinach', 'jp', 'N', array['winter']::text[], true, 35, 4200),
  ('cucumber', 'jp', 'R', array['summer']::text[], false, 14, 330),
  ('daikon', 'jp', 'R', array['winter']::text[], false, 11, 0),
  ('potato', 'jp', 'R', array['spring','autumn']::text[], false, 28, 3),
  ('pumpkin', 'jp', 'R', array['summer']::text[], true, 43, 2600),
  ('carrot', 'jp', 'SR', array['autumn','winter']::text[], true, 6, 8600),
  ('tomato', 'jp', 'SR', array['summer']::text[], true, 15, 540),
  ('eggplant', 'jp', 'SR', array['summer']::text[], false, 4, 100),
  ('piman', 'jp', 'SR', array['summer']::text[], true, 76, 400),
  ('cabbage', 'jp', 'SR', array['spring','winter']::text[], false, 38, 24),
  ('onion', 'jp', 'SSR', array['spring']::text[], false, 7, 1),
  ('mizuna', 'wa', 'N', array['winter']::text[], true, 55, 1300),
  ('shungiku', 'wa', 'N', array['winter']::text[], true, 19, 4500),
  ('shiso', 'wa', 'R', array['summer']::text[], true, 26, 11000),
  ('edamame', 'wa', 'R', array['summer']::text[], false, 27, 260),
  ('gobo', 'wa', 'SR', array['autumn','winter']::text[], false, 3, 1),
  ('satoimo', 'wa', 'SSR', array['autumn']::text[], false, 6, 5),
  ('renkon', 'wa', 'SSR', array['autumn','winter']::text[], false, 48, 3),
  ('negi', 'wa', 'SSR', array['winter']::text[], false, 14, 83),
  ('myoga', 'wa', 'UR', array['summer']::text[], false, 2, 31),
  ('wasabi', 'wa', 'UR', array['all']::text[], false, 75, 7),
  ('rucola', 'eu', 'N', array['spring','autumn']::text[], true, 66, 3600),
  ('parsley', 'eu', 'R', array['spring','autumn']::text[], true, 120, 7400),
  ('beet', 'eu', 'R', array['summer','autumn']::text[], false, 5, 0),
  ('zucchini', 'eu', 'R', array['summer']::text[], false, 20, 320),
  ('kale', 'eu', 'R', array['winter']::text[], true, 81, 2900),
  ('fennel', 'eu', 'R', array['autumn']::text[], false, 12, 578),
  ('radicchio', 'eu', 'R', array['winter']::text[], false, 6, 14),
  ('broccoli', 'eu', 'SR', array['winter']::text[], true, 140, 900),
  ('cauliflower', 'eu', 'SR', array['winter']::text[], false, 81, 18),
  ('romanesco', 'eu', 'SR', array['winter']::text[], false, 88, 93),
  ('mekyabetsu', 'eu', 'SR', array['winter']::text[], true, 160, 710),
  ('celery', 'eu', 'SSR', array['winter','spring']::text[], false, 7, 44),
  ('leek', 'eu', 'SSR', array['winter']::text[], false, 11, 45),
  ('asparagus', 'eu', 'UR', array['spring']::text[], true, 15, 380),
  ('artichoke', 'eu', 'UR', array['summer']::text[], false, 15, 6),
  ('chingensai', 'as', 'N', array['autumn']::text[], true, 24, 2000),
  ('kushinsai', 'as', 'N', array['summer']::text[], true, 19, 4300),
  ('hakusai', 'as', 'R', array['winter']::text[], false, 19, 99),
  ('goya', 'as', 'R', array['summer']::text[], false, 76, 210),
  ('tougan', 'as', 'SR', array['summer']::text[], false, 39, 0),
  ('hechima', 'as', 'SR', array['summer']::text[], false, 5, 44),
  ('ginger', 'as', 'SSR', array['autumn']::text[], false, 2, 5),
  ('garlic', 'as', 'SSR', array['summer']::text[], false, 12, 2),
  ('drumstick', 'as', 'SSR', array['summer']::text[], false, 141, 48),
  ('nira', 'as', 'UR', array['spring']::text[], true, 19, 3500),
  ('ingen', 'am', 'R', array['summer']::text[], true, 8, 590),
  ('corn', 'am', 'R', array['summer']::text[], false, 8, 53),
  ('paprika', 'am', 'SR', array['summer']::text[], true, 170, 1100),
  ('jalapeno', 'am', 'SR', array['summer']::text[], true, 119, 647),
  ('tomatillo', 'am', 'SR', array['summer']::text[], false, 12, 68),
  ('sweetpotato', 'am', 'SR', array['autumn']::text[], false, 29, 28),
  ('hayatouri', 'am', 'SR', array['autumn']::text[], false, 11, 0),
  ('yacon', 'am', 'SSR', array['autumn','winter']::text[], false, 3, 22),
  ('cassava', 'am', 'SSR', array['autumn']::text[], false, 21, 8),
  ('moroheiya', 'af', 'R', array['summer']::text[], true, 65, 10000),
  ('okra', 'af', 'R', array['summer']::text[], true, 11, 520),
  ('sasage', 'af', 'R', array['summer']::text[], true, 25, 1200),
  ('soramame', 'af', 'SSR', array['spring','summer']::text[], false, 23, 240),
  ('endou', 'af', 'SSR', array['spring']::text[], true, 60, 560),
  ('yam', 'af', 'SSR', array['autumn','winter']::text[], false, 17, 3),
  ('tsuruna', 'nor', 'R', array['summer']::text[], true, 22, 2700),
  ('kohlrabi', 'nor', 'R', array['spring','autumn']::text[], false, 45, 12),
  ('rutabaga', 'nor', 'R', array['winter']::text[], false, 25, 2),
  ('kumara', 'nor', 'SR', array['autumn']::text[], false, 25, 40),
  ('parsnip', 'nor', 'SR', array['winter']::text[], false, 17, 0),
  ('rhubarb', 'nor', 'UR', array['summer']::text[], false, 5, 40),
  ('kabu', 'wa', 'N', array['autumn','winter']::text[], false, 19, 0),
  ('mitsuba', 'wa', 'N', array['spring']::text[], true, 8, 730),
  ('yamaimo', 'wa', 'SSR', array['autumn','winter']::text[], false, 6, 0),
  ('jinenjo', 'wa', 'UR', array['autumn','winter']::text[], false, 15, 5),
  ('rakkyo', 'wa', 'SSR', array['summer']::text[], false, 23, 0),
  ('wakegi', 'wa', 'R', array['spring']::text[], true, 37, 2700),
  ('asatsuki', 'wa', 'SSR', array['spring']::text[], true, 26, 750),
  ('nanohana', 'wa', 'SR', array['spring']::text[], true, 130, 2200),
  ('kuwai', 'wa', 'SSR', array['winter']::text[], false, 2, 0),
  ('yurine', 'wa', 'UR', array['winter']::text[], false, 9, 0),
  ('nozawana', 'wa', 'N', array['winter']::text[], true, 41, 1200),
  ('shokuyogiku', 'wa', 'SR', array['autumn']::text[], false, 11, 67),
  ('kintoki', 'wa', 'R', array['summer']::text[], true, 17, 4300),
  ('okahijiki', 'wa', 'N', array['spring']::text[], true, 21, 3300),
  ('kaiware', 'wa', 'N', array['all']::text[], true, 47, 1900),
  ('tonburi', 'wa', 'SSR', array['autumn']::text[], true, 1, 800),
  ('mukago', 'wa', 'SSR', array['autumn']::text[], false, 9, 24),
  ('metade', 'wa', 'N', array['all']::text[], true, 67, 4900),
  ('yamagobo', 'wa', 'SR', array['autumn']::text[], false, 0, 0),
  ('lettuce', 'eu', 'R', array['spring','summer']::text[], false, 5, 240),
  ('cresson', 'eu', 'N', array['spring']::text[], true, 26, 2700),
  ('chicory', 'eu', 'SSR', array['winter']::text[], false, 2, 11),
  ('endive', 'eu', 'R', array['winter']::text[], true, 7, 1700),
  ('chard', 'eu', 'R', array['summer']::text[], true, 19, 3700),
  ('mache', 'eu', 'R', array['winter']::text[], false, 0, 0),
  ('sorrel', 'eu', 'R', array['spring']::text[], true, 48, 2400),
  ('celeriac', 'eu', 'SSR', array['winter']::text[], false, 8, 0),
  ('salsify', 'eu', 'SR', array['winter']::text[], false, 8, 0),
  ('cardoon', 'eu', 'SR', array['winter']::text[], false, 2, 0),
  ('shallot', 'eu', 'SSR', array['summer']::text[], false, 8, 3),
  ('tatsoi', 'as', 'N', array['winter']::text[], true, 31, 2200),
  ('moyashi', 'as', 'N', array['all']::text[], false, 7, 3),
  ('takana', 'as', 'SR', array['spring']::text[], true, 69, 2300),
  ('karashina', 'as', 'N', array['spring']::text[], true, 64, 2800),
  ('zasai', 'as', 'SR', array['spring']::text[], false, 0, 11),
  ('shikakumame', 'as', 'R', array['summer']::text[], false, 16, 440),
  ('kinshinsai', 'as', 'UR', array['summer']::text[], false, 0, 0),
  ('yugao', 'as', 'R', array['summer']::text[], false, 0, 0),
  ('tsurumurasaki', 'as', 'R', array['summer']::text[], true, 41, 3000),
  ('kinsai', 'as', 'R', array['autumn']::text[], true, 15, 1800),
  ('makomotake', 'as', 'SR', array['autumn']::text[], false, 6, 15),
  ('shishito', 'am', 'SR', array['summer']::text[], true, 57, 530),
  ('togarashi', 'am', 'SR', array['summer']::text[], true, 120, 7700),
  ('nopal', 'am', 'UR', array['spring']::text[], false, 9, 274),
  ('jicama', 'am', 'SR', array['winter']::text[], false, 20, 13),
  ('oca', 'am', 'SSR', array['winter']::text[], false, 0, 0),
  ('horseradish', 'nor', 'SSR', array['winter']::text[], false, 0, 0),
  ('strawberry', 'fruit', 'SSR', array['spring']::text[], false, 62, 18),
  ('melon', 'fruit', 'SR', array['summer']::text[], false, 25, 140),
  ('watermelon', 'fruit', 'SR', array['summer']::text[], false, 10, 830),
  ('makuwa', 'fruit', 'R', array['summer']::text[], false, 30, 180),
  ('shirouri', 'fruit', 'R', array['summer']::text[], false, 8, 70),
  ('hozuki', 'fruit', 'SR', array['summer']::text[], false, 0, 0),
  ('takenoko', 'sansai', 'UR', array['spring']::text[], false, 10, 11),
  ('warabi', 'sansai', 'UR', array['spring']::text[], false, 11, 220),
  ('zenmai', 'sansai', 'UR', array['spring']::text[], false, 24, 530),
  ('kogomi', 'sansai', 'UR', array['spring']::text[], true, 27, 1200),
  ('taranome', 'sansai', 'UR', array['spring']::text[], true, 7, 570),
  ('fukinotou', 'sansai', 'UR', array['spring']::text[], false, 14, 390),
  ('udo', 'sansai', 'UR', array['spring']::text[], false, 4, 0),
  ('tsukushi', 'sansai', 'UR', array['spring']::text[], true, 33, 1100),
  ('yomogi', 'sansai', 'UR', array['spring']::text[], true, 35, 5300),
  ('seri', 'sansai', 'R', array['winter']::text[], true, 20, 1900),
  ('gyoja', 'sansai', 'UR', array['spring']::text[], true, 59, 2000),
  ('ashitaba', 'sansai', 'R', array['spring']::text[], true, 41, 5300),
  ('koshiabura', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('nobiru', 'sansai', 'UR', array['spring']::text[], true, 60, 810),
  ('mizuna_sansai', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('junsai', 'sansai', 'UR', array['summer']::text[], false, 0, 29),
  ('nazuna', 'sansai', 'R', array['spring']::text[], true, 110, 5200),
  ('tsuwabuki', 'sansai', 'UR', array['spring']::text[], false, 4, 60),
  ('yomena', 'sansai', 'UR', array['spring']::text[], true, 42, 6700),
  ('shiitake', 'kinoko', 'SR', array['spring','autumn']::text[], false, 0, 0),
  ('enoki', 'kinoko', 'R', array['winter']::text[], false, 0, 0),
  ('shimeji', 'kinoko', 'R', array['autumn']::text[], false, 0, 0),
  ('maitake', 'kinoko', 'R', array['autumn']::text[], false, 0, 0),
  ('eringi', 'kinoko', 'R', array['all']::text[], false, 0, 0),
  ('nameko', 'kinoko', 'R', array['autumn']::text[], false, 0, 0),
  ('matsutake', 'kinoko', 'UR', array['autumn']::text[], false, 0, 0),
  ('kikurage', 'kinoko', 'R', array['summer']::text[], false, 0, 0),
  ('mushroom', 'kinoko', 'R', array['all']::text[], false, 0, 0),
  ('hiratake', 'kinoko', 'R', array['autumn']::text[], false, 0, 0),
  ('truffle', 'kinoko', 'UR', array['winter']::text[], false, 0, 0),
  ('porcini', 'kinoko', 'UR', array['autumn']::text[], false, 0, 0),
  ('girolle', 'kinoko', 'UR', array['summer','autumn']::text[], false, 0, 0),
  ('basil', 'herb', 'R', array['summer']::text[], true, 16, 6300),
  ('mint', 'herb', 'N', array['summer']::text[], true, 13, 2436),
  ('pakuchi', 'herb', 'N', array['spring']::text[], true, 40, 1700),
  ('rosemary', 'herb', 'UR', array['all']::text[], true, 22, 1752),
  ('thyme', 'herb', 'R', array['spring','summer']::text[], true, 160, 2851),
  ('dill', 'herb', 'R', array['summer']::text[], true, 85, 4632),
  ('oregano', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('sage', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('lemongrass', 'herb', 'SR', array['summer']::text[], false, 0, 0),
  ('chive', 'herb', 'R', array['spring']::text[], true, 58, 2612),
  ('chervil', 'herb', 'N', array['spring']::text[], false, 0, 0),
  ('tarragon', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('laurel', 'herb', 'UR', array['all']::text[], false, 0, 0),
  ('daizu', 'mame', 'SR', array['autumn']::text[], false, 0, 3),
  ('azuki', 'mame', 'SR', array['autumn']::text[], false, 0, 4),
  ('hiyokomame', 'mame', 'SR', array['summer']::text[], false, 0, 17),
  ('lentil', 'mame', 'SR', array['summer']::text[], false, 0, 15),
  ('peanut', 'mame', 'SR', array['autumn']::text[], false, 0, 6),
  ('ryokuto', 'mame', 'R', array['summer']::text[], false, 0, 85),
  ('hanamame', 'mame', 'SR', array['autumn']::text[], false, 0, 1)
on conflict (id) do update set region = excluded.region, rarity = excluded.rarity, season = excluded.season, green = excluded.green, vc = excluded.vc, car = excluded.car;

-- アップデートで地域を公開するとき（例：和の野菜）：
-- update public.vl_regions set released = true where id = 'wa';

-- =====================================================================
-- 2026-12-09 夕：プレイヤーコード・プロフ・倉庫（アイテム）・ギフトコード・ガチャのアイテム・アイテム5つのルーレット
--               アイテムの値段の変更・データ初期化の修正
-- =====================================================================

-- ---------- プレイヤーコード（英大文字＋数字の8けた・重複なし）・プロフ（ひとこと・称号） ----------
-- 読みまちがえやすい I・O・0・1 は使わない
alter table public.vl_players add column if not exists pcode text;
create unique index if not exists vl_players_pcode on public.vl_players(pcode);
alter table public.vl_players add column if not exists comment text not null default '';
alter table public.vl_players add column if not exists title text;

create or replace function public.vl__new_pcode() returns text language plpgsql volatile security definer set search_path='' as $$
declare abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int; begin
  loop
    c := ''; for i in 1..8 loop c := c || substr(abc, 1 + floor(random() * 32)::int, 1); end loop;
    exit when not exists(select 1 from public.vl_players where pcode = c);
  end loop;
  return c; end $$;
-- いまいる人にも配る
do $$ declare r record; begin
  for r in select id from public.vl_players where pcode is null loop
    update public.vl_players set pcode = public.vl__new_pcode() where id = r.id;
  end loop; end $$;

-- 称号（獲得の条件はあとで追加する。いまは表だけ）
create table if not exists public.vl_titles(
  id text primary key, name text not null, sort int not null default 0);
create table if not exists public.vl_player_titles(
  player uuid not null references public.vl_players(id) on delete cascade,
  title text not null references public.vl_titles(id) on delete cascade,
  created_at timestamptz not null default now(), primary key (player, title));

-- ---------- 倉庫（アイテムの在庫） ----------
create table if not exists public.vl_items(
  player uuid not null references public.vl_players(id) on delete cascade,
  item text not null check (item in ('score','coin','time','bomb','five')),
  n int not null default 0 check (n between 0 and 9999),
  primary key (player, item));

create or replace function public.vl__give_item(pid uuid, it text, k int) returns void language plpgsql security definer set search_path='' as $$
begin
  if it not in ('score','coin','time','bomb','five') or coalesce(k, 0) <= 0 then return; end if;
  insert into public.vl_items(player, item, n) values (pid, it, least(9999, k))
    on conflict (player, item) do update set n = least(9999, public.vl_items.n + excluded.n); end $$;

-- アイテムの値段（Ve）。倉庫にあるときはVeを使わずに倉庫から1つ使う
create or replace function public.vl__item_price(it text) returns int language sql immutable set search_path='' as $$
  select case it when 'score' then 200 when 'coin' then 200 when 'time' then 300 when 'bomb' then 500 when 'five' then 800 end $$;

-- ---------- 受取箱で野菜・アイテムも送れるように ----------
alter table public.vl_mailbox add column if not exists vegs jsonb not null default '{}'::jsonb;   -- {"carrot":3}
alter table public.vl_mailbox add column if not exists items jsonb not null default '{}'::jsonb;  -- {"coin":2}

-- ---------- ギフトコード（くろさんが作る。1人1回・期限つき） ----------
create table if not exists public.vl_gift_codes(
  code text primary key check (code ~ '^[A-Z0-9]{4,20}$'),
  title text not null,                       -- 受け取ったときに出る名前（例：オープン記念）
  note text not null default '',
  ve int not null default 0 check (ve >= 0),
  vegs jsonb not null default '{}'::jsonb,   -- {"carrot":1}
  items jsonb not null default '{}'::jsonb,  -- {"coin":2,"time":1}
  starts_at timestamptz not null default now(),
  expires_at timestamptz,                    -- null なら期限なし
  max_uses int,                              -- null なら人数の制限なし
  uses int not null default 0,
  created_at timestamptz not null default now());
create table if not exists public.vl_gift_redeemed(
  code text not null references public.vl_gift_codes(code) on delete cascade,
  player uuid not null references public.vl_players(id) on delete cascade,
  created_at timestamptz not null default now(), primary key (code, player));

do $$ declare t text; begin
  foreach t in array array['vl_titles','vl_player_titles','vl_items','vl_gift_codes','vl_gift_redeemed'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop; end $$;

drop table if exists public.vl_gacha_items;   -- 仮の確率の表は使わない（アイテムはレア度で出る）

-- ---------- 状態（プレイヤーコード・ひとこと・称号・倉庫を足した） ----------
create or replace function public.vl__state(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'code', p.friend_code, 'pcode', p.pcode, 'comment', p.comment, 'title', p.title,
    'titles', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.sort, t.id) from public.vl_player_titles pt join public.vl_titles t on t.id = pt.title where pt.player = p.id), '[]'::jsonb),
    've', p.ve, 'level', p.level, 'exp', p.exp, 'my', p.my, 'best', p.best,
    'inv', coalesce((select jsonb_object_agg(i.veg, jsonb_build_object('sl', i.sl, 'stock', i.stock)) from public.vl_inventory i where i.player = p.id), '{}'::jsonb),
    'items', coalesce((select jsonb_object_agg(it.item, it.n) from public.vl_items it where it.player = p.id and it.n > 0), '{}'::jsonb),
    'mail', (select count(*) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'mailVe', (select coalesce(sum(m.ve),0) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'friendReq', (select count(*) from public.vl_friends f where f.b = p.id and f.status = 'pending'),
    'listings', (select count(*) from public.vl_listings l where l.seller = p.id and l.status = 'open'))
  from public.vl_players p where p.id = pid $$;

-- ---------- ログイン（新しい人にプレイヤーコード） ----------
create or replace function public.vl_login() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid; code text; begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select id into pid from public.vl_players where auth_uid = auth.uid();
  if pid is null then
    loop
      code := lpad((floor(random() * 100000000))::bigint::text, 8, '0');
      begin
        insert into public.vl_players(auth_uid, friend_code, pcode) values (auth.uid(), code, public.vl__new_pcode()) returning id into pid; exit;
      exception when unique_violation then
        select id into pid from public.vl_players where auth_uid = auth.uid(); if pid is not null then exit; end if;
      end;
    end loop;
  end if;
  update public.vl_players set pcode = public.vl__new_pcode() where id = pid and pcode is null;
  perform public.vl__settle(pid);   -- 終わったランキング期間の報酬を受取箱へ
  return public.vl__state(pid); end $$;

-- ---------- プロフ：ひとこと（30文字まで）と称号（持っているものだけ。null で外す） ----------
create or replace function public.vl_set_bio(p_comment text default null, p_title text default null, p_clear_title boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); c text := btrim(coalesce(p_comment, '')); begin
  if p_comment is not null then
    if char_length(c) > 30 then raise exception 'bad_comment'; end if;
    update public.vl_players set comment = c where id = pid; end if;
  if p_clear_title then update public.vl_players set title = null where id = pid;
  elsif p_title is not null then
    if not exists(select 1 from public.vl_player_titles where player = pid and title = p_title) then raise exception 'not_owned'; end if;
    update public.vl_players set title = p_title where id = pid; end if;
  return public.vl__state(pid); end $$;

-- ---------- 受取箱：野菜・アイテムも受け取れる ----------
create or replace function public.vl_mail_list() returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 've', m.ve, 'vegs', m.vegs, 'items', m.items, 'title', m.title, 'note', m.note, 'kind', m.kind, 'at', m.created_at, 'until', m.expires_at) order by m.created_at desc), '[]')
  from public.vl_mailbox m where m.player = public.vl__me() and not m.claimed and m.expires_at > now() $$;

create or replace function public.vl_mail_claim(p_id bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); total bigint := 0; cnt int := 0; m record; e record; gotV jsonb := '{}'::jsonb; gotI jsonb := '{}'::jsonb; begin
  perform 1 from public.vl_players where id = pid for update;
  for m in update public.vl_mailbox set claimed = true
           where player = pid and not claimed and expires_at > now() and (p_id is null or id = p_id) returning ve, vegs, items loop
    total := total + m.ve; cnt := cnt + 1;
    for e in select key, value::int n from jsonb_each_text(m.vegs) loop
      if exists(select 1 from public.vl_veg where id = e.key) and e.n > 0 then
        perform public.vl__give(pid, e.key, e.n); gotV := jsonb_set(gotV, array[e.key], to_jsonb(coalesce((gotV->>e.key)::int, 0) + e.n)); end if; end loop;
    for e in select key, value::int n from jsonb_each_text(m.items) loop
      perform public.vl__give_item(pid, e.key, e.n); gotI := jsonb_set(gotI, array[e.key], to_jsonb(coalesce((gotI->>e.key)::int, 0) + e.n)); end loop;
  end loop;
  update public.vl_players set ve = ve + total where id = pid;
  return jsonb_build_object('ok', true, 'amount', total, 'count', cnt, 'vegs', gotV, 'items', gotI, 'state', public.vl__state(pid)); end $$;

-- ---------- ギフトコードを入れる ----------
create or replace function public.vl_gift_redeem(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); g record; e record; begin
  select * into g from public.vl_gift_codes where code = c for update;
  if g is null or g.starts_at > now() then return jsonb_build_object('ok', false, 'reason', 'gift_not_found'); end if;
  if g.expires_at is not null and g.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'gift_expired'); end if;
  if exists(select 1 from public.vl_gift_redeemed where code = c and player = pid) then return jsonb_build_object('ok', false, 'reason', 'gift_used'); end if;
  if g.max_uses is not null and g.uses >= g.max_uses then return jsonb_build_object('ok', false, 'reason', 'gift_sold_out'); end if;
  perform 1 from public.vl_players where id = pid for update;
  insert into public.vl_gift_redeemed(code, player) values (c, pid);
  update public.vl_gift_codes set uses = uses + 1 where code = c;
  update public.vl_players set ve = ve + g.ve where id = pid;
  for e in select key, value::int n from jsonb_each_text(g.vegs) loop
    if exists(select 1 from public.vl_veg where id = e.key) and e.n > 0 then perform public.vl__give(pid, e.key, e.n); end if; end loop;
  for e in select key, value::int n from jsonb_each_text(g.items) loop perform public.vl__give_item(pid, e.key, e.n); end loop;
  return jsonb_build_object('ok', true, 'title', g.title, 'note', g.note, 've', g.ve, 'vegs', g.vegs, 'items', g.items, 'state', public.vl__state(pid)); end $$;

-- ---------- ガチャの中身：アイテムにもレア度があり、全部のガチャで野菜と同じ「レア度ごとの確率」から出る（同じレア度の中で等分）。ピックアップには選ばれない ----------
-- アイテムの id は 'item:score' のように書く。レア度：めぐみのじょうろ N／ほくほく収穫かご N／ひなたの日時計 N／ポンポン肥料 R／間引きばさみ SR
create or replace function public.vl__item_rar(it text) returns text language sql immutable set search_path='' as $$
  select case it when 'score' then 'N' when 'coin' then 'N' when 'time' then 'N' when 'bomb' then 'R' when 'five' then 'SR' end $$;

create or replace function public.vl__pool(gacha text) returns table(id text, w float8) language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare jst timestamp := now() at time zone 'Asia/Tokyo'; m int := extract(month from jst)::int; s text; theme int; latest text; rates float8[];
  d bigint := floor((extract(epoch from now()) + 32400 - 46860) / 86400)::bigint; begin
  s := case when m between 3 and 5 then 'spring' when m between 6 and 8 then 'summer' when m between 9 and 11 then 'autumn' else 'winter' end;
  theme := (floor((extract(epoch from now()) / 86400 + 3) / 7))::int % 3;
  rates := case gacha when 'normal' then array[.65,.34,.01,0,0]::float8[] when 'pickup' then array[.5,.4,.09,.01,0]::float8[]
    when 'premium' then array[0,0,.5,.49,.01]::float8[] when 'season' then array[.4,.3,.15,.1,.05]::float8[] when 'nutri' then array[.45,.4,.1,.047,.003]::float8[] end;
  if rates is null then return; end if;
  select r.id into latest from public.vl_regions r where r.released order by r.wave desc limit 1;
  return query
  with rr as (select t.rar, t.rate from unnest(array['N','R','SR','SSR','UR'], rates) as t(rar, rate)),
  rel as (select v.* from public.vl_veg v join public.vl_regions r on r.id = v.region where r.released),
  lst as (select v.id as vid, v.rarity as rar from rel v where
      gacha = 'normal' or (gacha = 'pickup' and v.region = latest) or (gacha = 'premium' and v.rarity in ('SR','SSR','UR'))
      or (gacha = 'season' and (s = any(v.season) or 'all' = any(v.season)))
      or (gacha = 'nutri' and ((theme = 0 and v.vc >= 30) or (theme = 1 and v.car >= 1500) or (theme = 2 and v.green)))
    union all select 'item:' || it, public.vl__item_rar(it) from unnest(array['score','coin','time','bomb','five']) it),   -- アイテム（全部のガチャ）
  pu as (select l.vid from lst l join rr on rr.rar = l.rar where rr.rate > 0 and l.rar in ('SR','SSR','UR') and l.vid not like 'item:%'
      order by public.vl__fnv(d::text || ':' || gacha || ':' || l.vid), l.vid collate "C" limit 3),
  lw as (select l.vid, l.rar, case when l.vid in (select pu.vid from pu) then 2.0::float8 else 1.0::float8 end as mul
      from lst l join rr on rr.rar = l.rar where rr.rate > 0),
  tw as (select sum(rr.rate) as t from rr where rr.rate > 0 and exists(select 1 from lw where lw.rar = rr.rar)),
  sm as (select lw.rar, sum(lw.mul) as su from lw group by lw.rar)
  select lw.vid, (rr.rate / tw.t * lw.mul / sm.su)::float8
  from lw join rr on rr.rar = lw.rar join sm on sm.rar = lw.rar cross join tw order by lw.vid; end $$;

-- ---------- ガチャ：アイテムも出る（10個目のSR以上確定には、SRの間引きばさみも入る） ----------
create or replace function public.vl_pull(p_gacha text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int; price int; bal bigint; ids text[]; ws float8[]; hi boolean[]; total float8; htotal float8; r float8; i int; k int;
  got text; gotHi boolean; anyHi boolean := false; isnew boolean; res jsonb := '[]'::jsonb; begin
  if p_n not in (1, 10) then raise exception 'bad_count'; end if;
  cost := case p_gacha when 'normal' then 100 when 'pickup' then 1000 when 'premium' then 10000 when 'season' then 3000 when 'nutri' then 1500 end;
  if cost is null then raise exception 'bad_gacha'; end if;
  price := case when p_n = 10 then cost * 9 else cost end;
  select ve into bal from public.vl_players where id = pid for update;
  if bal < price then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  select array_agg(q.id order by q.id), array_agg(q.w order by q.id), array_agg(x.rar in ('SR','SSR','UR') order by q.id), sum(q.w),
         sum(case when x.rar in ('SR','SSR','UR') then q.w else 0 end)
    into ids, ws, hi, total, htotal
    from public.vl__pool(p_gacha) q
    cross join lateral (select case when q.id like 'item:%' then public.vl__item_rar(substr(q.id, 6)) else (select v.rarity from public.vl_veg v where v.id = q.id) end as rar) x;
  if ids is null then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  update public.vl_players set ve = ve - price where id = pid;
  for i in 1..p_n loop
    if i = 10 and not anyHi and htotal > 0 then   -- 10個目：まだSR以上がなければSR以上から
      r := random() * htotal; got := null;
      for k in 1..array_length(ids, 1) loop if hi[k] then got := ids[k]; r := r - ws[k]; if r <= 0 then exit; end if; end if; end loop;
    else
      r := random() * total; got := ids[array_length(ids, 1)];
      for k in 1..array_length(ids, 1) loop r := r - ws[k]; if r <= 0 then got := ids[k]; exit; end if; end loop;
    end if;
    gotHi := hi[array_position(ids, got)]; anyHi := anyHi or gotHi;
    if got like 'item:%' then
      perform public.vl__give_item(pid, substr(got, 6), 1);
      res := res || jsonb_build_array(jsonb_build_object('item', substr(got, 6)));
    else
      isnew := public.vl__give(pid, got, 1);
      res := res || jsonb_build_array(jsonb_build_object('id', got, 'new', isnew));
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'results', res, 'state', public.vl__state(pid)); end $$;

-- ---------- プレイ開始：倉庫にあるアイテムはVeを使わず倉庫から1つ（同じアイテムは1回に1つだけ） ----------
create or replace function public.vl_start_play(p_items jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int := 0; bal bigint; mv text; play uuid; it text; have int; used jsonb := '[]'::jsonb; norm jsonb := '{}'::jsonb; begin
  select ve, my into bal, mv from public.vl_players where id = pid for update;
  if mv is null then raise exception 'no_my'; end if;
  foreach it in array array['score','coin','time','bomb','five'] loop
    if coalesce((p_items->>it)::boolean, false) then
      norm := norm || jsonb_build_object(it, true);
      select n into have from public.vl_items where player = pid and item = it for update;
      if coalesce(have, 0) > 0 then used := used || to_jsonb(it); else cost := cost + public.vl__item_price(it); end if;
    end if;
  end loop;
  if bal < cost then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  update public.vl_items set n = n - 1 where player = pid and item in (select jsonb_array_elements_text(used));
  update public.vl_players set ve = ve - cost where id = pid;
  update public.vl_plays set finished = true where player = pid and not finished;   -- やめたプレイは無効
  insert into public.vl_plays(player, items) values (pid, norm) returning id into play;
  return jsonb_build_object('ok', true, 'play', play, 'cost', cost, 'fromStock', used, 'state', public.vl__state(pid)); end $$;

-- ---------- プレイ終了：アイテム5つ全部のときはルーレット（結果はサーバーで決める） ----------
-- ルーレットの区切り（順番どおり）：ハズレ32％／かご15倍 2％／ハズレ31％／かご15倍 2％／ハズレ32％／マイ野菜3個 1％
create or replace function public.vl__roulette() returns int language plpgsql volatile set search_path='' as $$
declare r float8 := random() * 100; edges float8[] := array[32, 34, 65, 67, 99, 100]; k int; begin
  for k in 1..6 loop if r < edges[k] then return k - 1; end if; end loop; return 5; end $$;

create or replace function public.vl_finish_play(p_play uuid, p_score int, p_ve int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); pl record; p record; secs float8; earned bigint; gain int; lv int; ex int; lvup int := 0; isbest boolean;
  allFive boolean; seg int := null; prize text := null; mul float8 := 1; segs int[] := '{}'; tr int; begin
  select * into pl from public.vl_plays where id = p_play and player = pid for update;
  if pl is null or pl.finished then return jsonb_build_object('ok', false, 'reason', 'bad_play'); end if;
  secs := extract(epoch from now() - pl.started_at);
  update public.vl_plays set finished = true where id = p_play;
  if secs < 50 or secs > 1800 or p_score < 0 or p_score > 3000000 then return jsonb_build_object('ok', false, 'reason', 'rejected'); end if;
  select * into p from public.vl_players where id = pid for update;
  allFive := (select count(*) from jsonb_object_keys(pl.items) k where coalesce((pl.items->>k)::boolean, false)) = 5;
  if allFive then
    -- 2026-12-09：矢は3回まで。はずれなら投げ直し、当たったらそこで終わり
    for tr in 1..3 loop
      seg := public.vl__roulette(); segs := segs || seg; prize := case seg when 1 then 'coin15' when 3 then 'coin15' when 5 then 'veg3' else 'miss' end;
      exit when prize <> 'miss';
    end loop;
  end if;
  if coalesce((pl.items->>'coin')::boolean, false) then mul := case when prize = 'coin15' then 15 else 1.5 end; end if;
  earned := round((greatest(coalesce(p_ve, 0), 0) + p_score / 10000) * mul);   -- プレイ中のVe（上限なし）＋スコア÷10,000
  isbest := p_score > p.best; if isbest then earned := earned + 300; end if;
  if prize = 'veg3' and p.my is not null then
    insert into public.vl_mailbox(player, ve, vegs, title, note, kind)
      values (pid, 0, jsonb_build_object(p.my, 3), 'ルーレットの当たり', 'マイ野菜が3個とどきました', 'event');
  end if;
  gain := 10 + p_score / 3000; lv := p.level; ex := p.exp + gain;
  while ex >= 40 + lv * 20 loop ex := ex - (40 + lv * 20); lv := lv + 1; lvup := lvup + 1; end loop;
  update public.vl_players set ve = ve + earned, level = lv, exp = ex, best = greatest(best, p_score) where id = pid;
  insert into public.vl_scores(player, score, my) values (pid, p_score, p.my);
  return jsonb_build_object('ok', true, 'earned', earned, 'gain', gain, 'lvUp', lvup, 'isBest', isbest,
    'roulette', case when seg is null then null else jsonb_build_object('seg', seg, 'prize', prize, 'segs', to_jsonb(segs)) end, 'state', public.vl__state(pid)); end $$;

-- ---------- ランキング：プレイヤーコードと称号も返す（同じニックネームでも見分けられる） ----------
create or replace function public.vl_ranking(p_scope text, p_period text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); st timestamptz := public.vl__period_start(p_period); nxt timestamptz; v_rows jsonb; mine jsonb; pl int := 0; begin
  nxt := case p_period when 'week' then st + interval '7 days'
                       when 'month' then ((st at time zone 'Asia/Tokyo') + interval '1 month') at time zone 'Asia/Tokyo' end;
  if p_period in ('week','month') then pl := public.vl__plays_in(pid, st, nxt); end if;
  with who as (
    select p.id from public.vl_players p where p_scope = 'online'
    union select pid where p_scope = 'friends'
    union select case when f.a = pid then f.b else f.a end from public.vl_friends f where p_scope = 'friends' and f.status = 'accepted' and (f.a = pid or f.b = pid)),
  sc as (
    select p.id, p.my, p.best score,
           (select max(s.created_at) from public.vl_scores s where s.player = p.id and s.score = p.best) at
      from public.vl_players p join who on who.id = p.id where p_period = 'best' and p.best > 0
    union all
    select s.player, (array_agg(s.my order by s.score desc, s.created_at desc))[1], max(s.score),
           (array_agg(s.created_at order by s.score desc, s.created_at desc))[1]
      from public.vl_scores s join who on who.id = s.player
      where p_period in ('week','month') and s.created_at >= st group by s.player),
  rk as (select sc.*, p.name, p.pcode, t.name tname, row_number() over (order by sc.score desc, sc.at desc nulls last) r
           from sc join public.vl_players p on p.id = sc.id left join public.vl_titles t on t.id = p.title)
  select coalesce(jsonb_agg(jsonb_build_object('rank', r, 'name', name, 'pcode', pcode, 'title', tname, 'my', my, 'score', score, 'me', id = pid) order by r) filter (where r <= 100), '[]'),
         (select jsonb_build_object('rank', r2.r, 'score', r2.score) from rk r2 where r2.id = pid)
    into v_rows, mine from rk;
  return jsonb_build_object('rows', v_rows, 'mine', mine, 'start', st, 'next', nxt, 'plays', pl, 'need', 5); end $$;

-- ---------- データの初期化（倉庫・ひとこと・称号も最初に戻す。ニックネーム・各コード・フレンド・使ったギフトコードはそのまま） ----------
create or replace function public.vl_reset_me() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  delete from public.vl_listings where seller = pid;
  delete from public.vl_mailbox where player = pid;
  delete from public.vl_inventory where player = pid;
  delete from public.vl_items where player = pid;
  delete from public.vl_player_titles where player = pid;
  delete from public.vl_scores where player = pid;
  delete from public.vl_plays where player = pid;
  update public.vl_players set ve = 2000, level = 1, exp = 0, my = null, best = 0, comment = '', title = null,
    transfer_hash = null, transfer_at = null, reward_day = null, reward_today = 0 where id = pid;
  return public.vl__state(pid); end $$;

-- ---------- 所持Veの上限：999,999,999,999,999（999.99T。これより大きいとWeb版で数字がずれる）。どこで増えても、ここで止める ----------
create or replace function public.vl__ve_cap() returns trigger language plpgsql set search_path='' as $$
begin new.ve := least(new.ve, 999999999999999); return new; end $$;
drop trigger if exists vl_players_ve_cap on public.vl_players;
create trigger vl_players_ve_cap before insert or update of ve on public.vl_players for each row execute function public.vl__ve_cap();
update public.vl_players set ve = 999999999999999 where ve > 999999999999999;

-- ---------- 権限：vl_ で始まる公開関数だけをログイン済みの人に許可 ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vl\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'vl\_\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;


-- ===== 2026-12-10：ランキングのプロフ・ひとこと20文字（vege_link_ランキングのプロフ.sql と同じ） =====
-- ベジリンク：ランキングで人を選ぶとプロフ／名前の下は「ひとこと」／ひとことは20文字まで（2026-12-10）
-- Supabase の SQL Editor に全部貼って Run。何回実行しても大丈夫。いちばん下の表が全部「OK」ならOK

-- ---------- ひとこと：30文字 → 20文字まで。すでに21文字以上のひとことは20文字に切りつめる ----------
update public.vl_players set comment = left(comment, 20) where char_length(comment) > 20;

create or replace function public.vl_set_bio(p_comment text default null, p_title text default null, p_clear_title boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); c text := btrim(coalesce(p_comment, '')); begin
  if p_comment is not null then
    if char_length(c) > 20 then raise exception 'bad_comment'; end if;
    update public.vl_players set comment = c where id = pid; end if;
  if p_clear_title then update public.vl_players set title = null where id = pid;
  elsif p_title is not null then
    if not exists(select 1 from public.vl_player_titles where player = pid and title = p_title) then raise exception 'not_owned'; end if;
    update public.vl_players set title = p_title where id = pid; end if;
  return public.vl__state(pid); end $$;

-- ---------- ランキング：行に「ひとこと」を足す（プレイヤーコードはプロフを開くために残す） ----------
create or replace function public.vl_ranking(p_scope text, p_period text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); st timestamptz := public.vl__period_start(p_period); nxt timestamptz; v_rows jsonb; mine jsonb; pl int := 0; begin
  nxt := case p_period when 'week' then st + interval '7 days'
                       when 'month' then ((st at time zone 'Asia/Tokyo') + interval '1 month') at time zone 'Asia/Tokyo' end;
  if p_period in ('week','month') then pl := public.vl__plays_in(pid, st, nxt); end if;
  with who as (
    select p.id from public.vl_players p where p_scope = 'online'
    union select pid where p_scope = 'friends'
    union select case when f.a = pid then f.b else f.a end from public.vl_friends f where p_scope = 'friends' and f.status = 'accepted' and (f.a = pid or f.b = pid)),
  sc as (
    select p.id, p.my, p.best score,
           (select max(s.created_at) from public.vl_scores s where s.player = p.id and s.score = p.best) at
      from public.vl_players p join who on who.id = p.id where p_period = 'best' and p.best > 0
    union all
    select s.player, (array_agg(s.my order by s.score desc, s.created_at desc))[1], max(s.score),
           (array_agg(s.created_at order by s.score desc, s.created_at desc))[1]
      from public.vl_scores s join who on who.id = s.player
      where p_period in ('week','month') and s.created_at >= st group by s.player),
  rk as (select sc.*, p.name, p.pcode, p.comment, t.name tname, row_number() over (order by sc.score desc, sc.at desc nulls last) r
           from sc join public.vl_players p on p.id = sc.id left join public.vl_titles t on t.id = p.title)
  select coalesce(jsonb_agg(jsonb_build_object('rank', r, 'name', name, 'pcode', pcode, 'comment', comment, 'title', tname, 'my', my, 'score', score, 'me', id = pid) order by r) filter (where r <= 100), '[]'),
         (select jsonb_build_object('rank', r2.r, 'score', r2.score) from rk r2 where r2.id = pid)
    into v_rows, mine from rk;
  return jsonb_build_object('rows', v_rows, 'mine', mine, 'start', st, 'next', nxt, 'plays', pl, 'need', 5); end $$;

-- ---------- ほかの人のプロフ（プレイヤーコードで探す）：名前・称号・ひとこと・マイ野菜・レベル・ハイスコア・図鑑の数 ----------
create or replace function public.vl_profile(p_pcode text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); r jsonb; begin
  select jsonb_build_object('name', p.name, 'pcode', p.pcode, 'title', t.name, 'comment', p.comment, 'my', p.my, 'level', p.level, 'best', p.best,
           'zukan', (select count(*) from public.vl_inventory i where i.player = p.id), 'me', p.id = pid)
    into r from public.vl_players p left join public.vl_titles t on t.id = p.title where p.pcode = upper(btrim(coalesce(p_pcode, '')));
  return r; end $$;

-- ---------- 権限：vl_ で始まる公開関数だけをログイン済みの人に許可 ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vl\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'vl\_\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;



-- ===== 2026-12-10：ルーレットをタイミングで当てる（vege_link_ルーレットのタイミング.sql と同じ） =====
-- ベジリンク：ボーナスルーレットを「タイミングで当てる」方式に（2026-12-10）
-- ・回る速さは一定。速さと最初の向きはプレイごとにサーバーがランダムに決める（1回のルーレットの3投のあいだは同じ）
-- ・アプリは「矢を投げた時刻（ルーレットが回り始めてからの秒）」だけを送り、どこに刺さったかはサーバーが計算する
-- Supabase の SQL Editor に全部貼って Run。何回実行しても大丈夫。いちばん下の表が全部「OK」ならOK

alter table public.vl_plays add column if not exists rl_p0 float8;          -- 回り始めの位置（度）
alter table public.vl_plays add column if not exists rl_spd float8;         -- 回る速さ（度／秒）
alter table public.vl_plays add column if not exists rl_at timestamptz;     -- 回り始めた時刻

-- 区切り（順番どおり）：ハズレ32％／かご15倍 2％／ハズレ31％／かご15倍 2％／ハズレ32％／マイ野菜3個 1％（1％＝3.6度）
create or replace function public.vl__rl_seg(pos float8) returns int language plpgsql immutable set search_path='' as $$
declare x float8 := (pos - 360 * floor(pos / 360)) / 3.6; edges float8[] := array[32, 34, 65, 67, 99, 100]; k int; begin
  for k in 1..6 loop if x < edges[k] then return k - 1; end if; end loop; return 5; end $$;

-- ルーレットを始める：速さ（110〜250度／秒）と最初の向きを決めて返す。2回呼んでも同じ値（選び直しはできない）
create or replace function public.vl_roulette_begin(p_play uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); pl record; begin
  select * into pl from public.vl_plays where id = p_play and player = pid for update;
  if pl is null or pl.finished then return jsonb_build_object('ok', false, 'reason', 'bad_play'); end if;
  if (select count(*) from jsonb_object_keys(pl.items) k where coalesce((pl.items->>k)::boolean, false)) <> 5 then return jsonb_build_object('ok', false, 'reason', 'not_five'); end if;
  if pl.rl_spd is null then
    update public.vl_plays set rl_p0 = random() * 360, rl_spd = 110 + random() * 140, rl_at = now() where id = p_play;
    select * into pl from public.vl_plays where id = p_play;
  end if;
  return jsonb_build_object('ok', true, 'p0', pl.rl_p0, 'spd', pl.rl_spd); end $$;

-- プレイ終了：p_throws（投げた時刻の配列）を足した。前の形（引数3つ）は消して置きかえる
drop function if exists public.vl_finish_play(uuid, int, int);
create or replace function public.vl_finish_play(p_play uuid, p_score int, p_ve int, p_throws float8[] default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); pl record; p record; secs float8; earned bigint; gain int; lv int; ex int; lvup int := 0; isbest boolean;
  allFive boolean; seg int := null; prize text := null; mul float8 := 1; segs int[] := '{}'; tr int; th float8; prev float8 := -1; spun float8; begin
  select * into pl from public.vl_plays where id = p_play and player = pid for update;
  if pl is null or pl.finished then return jsonb_build_object('ok', false, 'reason', 'bad_play'); end if;
  secs := extract(epoch from now() - pl.started_at);
  update public.vl_plays set finished = true where id = p_play;
  if secs < 50 or secs > 1800 or p_score < 0 or p_score > 3000000 then return jsonb_build_object('ok', false, 'reason', 'rejected'); end if;
  select * into p from public.vl_players where id = pid for update;
  allFive := (select count(*) from jsonb_object_keys(pl.items) k where coalesce((pl.items->>k)::boolean, false)) = 5;
  if allFive then
    if pl.rl_spd is not null then
      -- 2026-12-10：タイミング方式。矢は1秒で刺さる。投げた時刻＋1秒の位置が、真上の目じるしに来た区切り
      spun := extract(epoch from now() - pl.rl_at);
      for tr in 1..least(3, coalesce(array_length(p_throws, 1), 0)) loop
        th := p_throws[tr];
        if th is null or th < 0 or th < prev + 1.0 or th > spun + 2 then exit; end if;   -- ありえない時刻はそこで終わり
        prev := th;
        seg := public.vl__rl_seg(pl.rl_p0 + pl.rl_spd * (th + 1.0)); segs := segs || seg;
        prize := case seg when 1 then 'coin15' when 3 then 'coin15' when 5 then 'veg3' else 'miss' end;
        exit when prize <> 'miss';
      end loop;
      if seg is null then seg := 0; prize := 'miss'; segs := array[0]; end if;
    else
      -- ルーレットを始めていない（古いアプリなど）：前のとおりサーバーで抽選。矢は3回まで
      for tr in 1..3 loop
        seg := public.vl__roulette(); segs := segs || seg; prize := case seg when 1 then 'coin15' when 3 then 'coin15' when 5 then 'veg3' else 'miss' end;
        exit when prize <> 'miss';
      end loop;
    end if;
  end if;
  if coalesce((pl.items->>'coin')::boolean, false) then mul := case when prize = 'coin15' then 15 else 1.5 end; end if;
  earned := round((greatest(coalesce(p_ve, 0), 0) + p_score / 10000) * mul);   -- プレイ中のVe（上限なし）＋スコア÷10,000
  isbest := p_score > p.best; if isbest then earned := earned + 300; end if;
  if prize = 'veg3' and p.my is not null then
    insert into public.vl_mailbox(player, ve, vegs, title, note, kind)
      values (pid, 0, jsonb_build_object(p.my, 3), 'ルーレットの当たり', 'マイ野菜が3個とどきました', 'event');
  end if;
  gain := 10 + p_score / 3000; lv := p.level; ex := p.exp + gain;
  while ex >= 40 + lv * 20 loop ex := ex - (40 + lv * 20); lv := lv + 1; lvup := lvup + 1; end loop;
  update public.vl_players set ve = ve + earned, level = lv, exp = ex, best = greatest(best, p_score) where id = pid;
  insert into public.vl_scores(player, score, my) values (pid, p_score, p.my);
  return jsonb_build_object('ok', true, 'earned', earned, 'gain', gain, 'lvUp', lvup, 'isBest', isbest,
    'roulette', case when seg is null then null else jsonb_build_object('seg', seg, 'prize', prize, 'segs', to_jsonb(segs)) end, 'state', public.vl__state(pid)); end $$;

-- ---------- 権限：vl_ で始まる公開関数だけをログイン済みの人に許可 ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vl\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'vl\_\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;



-- ===== 2026-12-11：点数の上限の撤去・デイリーミッション・称号（vege_link_2026-12-11_更新.sql と同じ） =====
-- =====================================================================
-- ベジリンク：2026-12-11 の更新（アプリ版の改修に合わせたサーバーの更新）
--   1. 点数の上限をなくす（300万点をこえた記録もランキングに載る。点数は bigint）
--   2. デイリーミッション（毎日同じ5つ＋全達成ボーナス。13:01 入れかえ。報酬は1日1回ずつ）
--   3. 称号 27個（判定・受取箱で届くランキングの称号・つける関数・ランキング／プロフ／フレンドで見える）
--   ※ 1回のプレイでもらえるVeの上限は 2026-12-09 にすでに撤廃ずみ（このSQLでも上限は入れていない）
-- Supabase の SQL Editor に全部貼って「Run」。何回実行しても大丈夫。いちばん下の表が全部「OK」ならOK
-- © 2026 ibuki_Sunsea
-- =====================================================================

-- ---------- 1. 点数を bigint に（約21億点でもあふれない） ----------
alter table public.vl_scores alter column score type bigint;
alter table public.vl_players alter column best type bigint;

-- ---------- 称号・デイリーで使う記録の列 ----------
alter table public.vl_players add column if not exists title_per text not null default '';      -- つけている称号の期間（ランキングの称号のとき）
alter table public.vl_players add column if not exists max_combo int not null default 0;         -- 1プレイの最大コンボ（いちばん大きい値）
alter table public.vl_players add column if not exists bombs_total bigint not null default 0;    -- ボムの累計
alter table public.vl_players add column if not exists fevers_total bigint not null default 0;   -- フィーバーの累計
alter table public.vl_players add column if not exists quiz_perfect int not null default 0;      -- 栄養クイズ全問正解の回数

-- 称号の表（2026-12-09 に表だけ作ってあった）：グループと条件の文を足す
alter table public.vl_titles add column if not exists grp text not null default 'A';
alter table public.vl_titles add column if not exists cond text not null default '';
-- 持っている称号：ランキングの称号は期間ごとに1枚ずつ持てるように、期間（per）を足して主キーを（人・称号・期間）に
alter table public.vl_player_titles add column if not exists per text not null default '';
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'vl_player_titles_pkey' and array_length(conkey, 1) = 2) then
    alter table public.vl_player_titles drop constraint vl_player_titles_pkey;
    alter table public.vl_player_titles add constraint vl_player_titles_pkey primary key (player, title, per);
  end if; end $$;
-- 受取箱で称号も届けられるように（[{"id":"C1","per":"2026/12/13〜12/20"}]）
alter table public.vl_mailbox add column if not exists titles jsonb not null default '[]'::jsonb;

-- 27個（2026-12-10 確定）。あとから行を足せば増やせる
insert into public.vl_titles(id, name, sort, grp, cond) values
  ('A1','はじめの一粒',101,'A','はじめて1回プレイ'), ('A2','見習い農家',102,'A','10回プレイ'), ('A3','畑の常連',103,'A','100回プレイ'),
  ('A4','伝説の農王',104,'A','1,000回プレイ'), ('A5','鍬さばき百連',105,'A','1プレイで100コンボ'), ('A6','ミリオン収穫',106,'A','1プレイで100万点'),
  ('A7','ボム職人',107,'A','ボムを累計100回'), ('A8','フィーバー祭りの主役',108,'A','フィーバーを累計100回'), ('A9','栄養博士',109,'A','栄養クイズ全問正解を10回'),
  ('A10','皆勤の朝露',110,'A','30日プレイ（連続でなくてよい）'), ('A11','フレンドの輪',111,'A','フレンド10人'),
  ('B1','種まきビギナー',201,'B','図鑑10種'), ('B2','八百屋の看板',202,'B','図鑑50種'), ('B3','歩く野菜図鑑',203,'B','図鑑100種'),
  ('B4','世界の畑を制す者',204,'B','図鑑175種（全部）'), ('B5','金色の大輪',205,'B','SSRをはじめて入手'), ('B6','宇宙に届いた豆の木',206,'B','URをはじめて入手'),
  ('B7','鍛えぬかれた一株',207,'B','どれか1体をSL10'), ('B8','直売所の目利き',208,'B','直売所で10回買う'), ('B9','直売所の人気店',209,'B','直売所で10回売れる'),
  ('C1','週間王者',301,'C','オンライン週間1位'), ('C2','週間表彰台',302,'C','オンライン週間2〜3位'), ('C3','週間トップ10',303,'C','オンライン週間4〜10位'),
  ('C4','月間王者',304,'C','オンライン月間1位'), ('C5','月間表彰台',305,'C','オンライン月間2〜3位'), ('C6','月間トップ10',306,'C','オンライン月間4〜10位'),
  ('D1','開拓者の鍬',401,'D','オンライン開始記念の配布')
on conflict (id) do update set name = excluded.name, sort = excluded.sort, grp = excluded.grp, cond = excluded.cond;

-- ---------- 2. デイリーミッションの記録（1人・1日1行。日は13:01区切り） ----------
create table if not exists public.vl_daily(
  player uuid not null references public.vl_players(id) on delete cascade,
  day date not null,
  opened boolean not null default false, plays int not null default 0, quiz int not null default 0,
  pulls int not null default 0, cleared int not null default 0,
  claimed int not null default 0,          -- 受け取ったもの（ビット：1〜5＝ミッション、6＝全達成ボーナス）
  primary key (player, day));
alter table public.vl_daily enable row level security;
revoke all on public.vl_daily from anon, authenticated;

-- 13:01（日本時間）区切りの「今日」
create or replace function public.vl__dday() returns date language sql stable set search_path='' as $$
  select ((now() at time zone 'Asia/Tokyo') - interval '13 hours 1 minute')::date $$;

create or replace function public.vl__daily_bump(pid uuid, a_open boolean, a_plays int, a_quiz int, a_pulls int, a_cleared int) returns void language plpgsql security definer set search_path='' as $$
begin
  insert into public.vl_daily(player, day, opened, plays, quiz, pulls, cleared)
  values (pid, public.vl__dday(), coalesce(a_open, false), greatest(coalesce(a_plays, 0), 0), greatest(coalesce(a_quiz, 0), 0), greatest(coalesce(a_pulls, 0), 0), least(greatest(coalesce(a_cleared, 0), 0), 100000))
  on conflict (player, day) do update set
    opened = public.vl_daily.opened or excluded.opened,
    plays = least(public.vl_daily.plays + excluded.plays, 100000), quiz = least(public.vl_daily.quiz + excluded.quiz, 100000),
    pulls = least(public.vl_daily.pulls + excluded.pulls, 100000), cleared = least(public.vl_daily.cleared + excluded.cleared, 100000000); end $$;

create or replace function public.vl__daily_json(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('day', public.vl__dday(),
    'opened', coalesce(d.opened, false), 'plays', coalesce(d.plays, 0), 'quiz', coalesce(d.quiz, 0), 'pulls', coalesce(d.pulls, 0), 'cleared', coalesce(d.cleared, 0), 'claimed', coalesce(d.claimed, 0),
    'need', jsonb_build_array(1, 1, 1, 1, 100), 'pay', jsonb_build_array(100, 200, 200, 300, 200), 'bonus', 1000,
    'now', now(), 'next', ((public.vl__dday() + 1)::timestamp + interval '13 hours 1 minute') at time zone 'Asia/Tokyo')
  from (select 1) one left join public.vl_daily d on d.player = pid and d.day = public.vl__dday() $$;

-- デイリーの進み具合（アプリを開いたとき・ミッション画面）。呼ぶと「アプリを開く」が達成になる
create or replace function public.vl_daily() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  perform public.vl__daily_bump(pid, true, 0, 0, 0, 0);
  return jsonb_build_object('ok', true, 'daily', public.vl__daily_json(pid)); end $$;

-- クイズを最後まで解いたとき（正解数は問わない）
create or replace function public.vl_daily_mark(p_what text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  if p_what = 'quiz' then perform public.vl__daily_bump(pid, true, 0, 1, 0, 0); end if;
  return jsonb_build_object('ok', true, 'daily', public.vl__daily_json(pid)); end $$;

-- ---------- 3. 称号 ----------
-- 1枚あげる（もう持っていれば何もしない）。戻り値：新しく手に入れたら 1
create or replace function public.vl__title_give(pid uuid, tid text, tper text) returns int language plpgsql security definer set search_path='' as $$
declare n int; begin
  if not exists(select 1 from public.vl_titles where id = tid) then return 0; end if;
  insert into public.vl_player_titles(player, title, per) values (pid, tid, coalesce(tper, '')) on conflict do nothing;
  get diagnostics n = row_count; return n; end $$;

-- 遊びの記録・図鑑の称号をまとめて判定（ランキングと配布の称号は受取箱で届く）。戻り値：新しく手に入れた数
create or replace function public.vl__titles_check(pid uuid) returns int language plpgsql security definer set search_path='' as $$
declare p record; c int := 0; np int; days int; fr int; zk int; bought int; sold int; begin
  select * into p from public.vl_players where id = pid; if p is null then return 0; end if;
  select count(*) into np from public.vl_scores where player = pid;
  if np >= 1 then c := c + public.vl__title_give(pid, 'A1', ''); end if;
  if np >= 10 then c := c + public.vl__title_give(pid, 'A2', ''); end if;
  if np >= 100 then c := c + public.vl__title_give(pid, 'A3', ''); end if;
  if np >= 1000 then c := c + public.vl__title_give(pid, 'A4', ''); end if;
  if p.max_combo >= 100 then c := c + public.vl__title_give(pid, 'A5', ''); end if;
  if p.best >= 1000000 then c := c + public.vl__title_give(pid, 'A6', ''); end if;
  if p.bombs_total >= 100 then c := c + public.vl__title_give(pid, 'A7', ''); end if;
  if p.fevers_total >= 100 then c := c + public.vl__title_give(pid, 'A8', ''); end if;
  if p.quiz_perfect >= 10 then c := c + public.vl__title_give(pid, 'A9', ''); end if;
  select count(distinct (s.created_at at time zone 'Asia/Tokyo')::date) into days from public.vl_scores s where s.player = pid;
  if days >= 30 then c := c + public.vl__title_give(pid, 'A10', ''); end if;
  select count(*) into fr from public.vl_friends f where (f.a = pid or f.b = pid) and f.status = 'accepted';
  if fr >= 10 then c := c + public.vl__title_give(pid, 'A11', ''); end if;
  select count(*) into zk from public.vl_inventory i where i.player = pid;
  if zk >= 10 then c := c + public.vl__title_give(pid, 'B1', ''); end if;
  if zk >= 50 then c := c + public.vl__title_give(pid, 'B2', ''); end if;
  if zk >= 100 then c := c + public.vl__title_give(pid, 'B3', ''); end if;
  if zk >= 175 then c := c + public.vl__title_give(pid, 'B4', ''); end if;
  if exists(select 1 from public.vl_inventory i join public.vl_veg v on v.id = i.veg where i.player = pid and v.rarity = 'SSR') then c := c + public.vl__title_give(pid, 'B5', ''); end if;
  if exists(select 1 from public.vl_inventory i join public.vl_veg v on v.id = i.veg where i.player = pid and v.rarity = 'UR') then c := c + public.vl__title_give(pid, 'B6', ''); end if;
  if exists(select 1 from public.vl_inventory i where i.player = pid and i.sl >= 10) then c := c + public.vl__title_give(pid, 'B7', ''); end if;
  select count(*) into bought from public.vl_listings l where l.buyer = pid and l.status = 'sold';
  if bought >= 10 then c := c + public.vl__title_give(pid, 'B8', ''); end if;
  select count(*) into sold from public.vl_listings l where l.seller = pid and l.status = 'sold';
  if sold >= 10 then c := c + public.vl__title_give(pid, 'B9', ''); end if;
  return c; end $$;

-- ---------- 状態：称号に期間を足す（titles：id・名前・期間。title・titlePer：つけている称号） ----------
create or replace function public.vl__state(pid uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.name, 'code', p.friend_code, 'pcode', p.pcode, 'comment', p.comment, 'title', p.title, 'titlePer', p.title_per,
    'titles', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'per', pt.per) order by t.sort, t.id, pt.per) from public.vl_player_titles pt join public.vl_titles t on t.id = pt.title where pt.player = p.id), '[]'::jsonb),
    've', p.ve, 'level', p.level, 'exp', p.exp, 'my', p.my, 'best', p.best,
    'inv', coalesce((select jsonb_object_agg(i.veg, jsonb_build_object('sl', i.sl, 'stock', i.stock)) from public.vl_inventory i where i.player = p.id), '{}'::jsonb),
    'items', coalesce((select jsonb_object_agg(it.item, it.n) from public.vl_items it where it.player = p.id and it.n > 0), '{}'::jsonb),
    'mail', (select count(*) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'mailVe', (select coalesce(sum(m.ve),0) from public.vl_mailbox m where m.player = p.id and not m.claimed and m.expires_at > now()),
    'friendReq', (select count(*) from public.vl_friends f where f.b = p.id and f.status = 'pending'),
    'listings', (select count(*) from public.vl_listings l where l.seller = p.id and l.status = 'open'))
  from public.vl_players p where p.id = pid $$;

-- ---------- ランキング報酬の確定：ランキングの称号も受取箱へ（期間中に5回以上プレイした人だけ。1つの期間で一番よい1枚だけ） ----------
create or replace function public.vl__settle(pid uuid) returns void language plpgsql security definer set search_path='' as $$
declare per text; k int; cur timestamptz; st timestamptz; en timestamptz; joined timestamptz; r int; n int; amt int; lbl text; tid text; tper text; begin
  select created_at into joined from public.vl_players where id = pid;
  foreach per in array array['week','month'] loop
    cur := public.vl__period_start(per);
    for k in 1 .. case per when 'week' then 8 else 3 end loop
      en := cur; st := public.vl__period_start(per, en - interval '1 second'); cur := st;
      exit when en <= joined;
      continue when exists (select 1 from public.vl_rank_settled x where x.player = pid and x.period = per and x.started = st);
      n := public.vl__plays_in(pid, st, en); r := public.vl__rank_in(pid, st, en);
      lbl := case per when 'week' then '週間' else '月間' end;
      if r is null then
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, null, 0, 0) on conflict do nothing;
      elsif n >= 5 then
        amt := public.vl__rank_reward(per, r);
        tid := case when r = 1 then (case per when 'week' then 'C1' else 'C4' end)
                    when r <= 3 then (case per when 'week' then 'C2' else 'C5' end)
                    when r <= 10 then (case per when 'week' then 'C3' else 'C6' end) end;
        tper := to_char(st at time zone 'Asia/Tokyo', 'YYYY/FMMM/FMDD') || '〜' || to_char((en - interval '1 minute') at time zone 'Asia/Tokyo', 'FMMM/FMDD');
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, r, n, amt) on conflict do nothing;
        if found then
          insert into public.vl_mailbox(player, ve, title, note, kind, titles)
          values (pid, amt, lbl || 'ランキング ' || r || '位 の報酬',
                  to_char(st at time zone 'Asia/Tokyo', 'FMMM/FMDD') || '〜' || to_char((en - interval '1 minute') at time zone 'Asia/Tokyo', 'FMMM/FMDD') || ' の' || lbl || 'ランキングで ' || r || '位でした。おめでとう！'
                    || case when tid is not null then '（称号「' || (select t.name from public.vl_titles t where t.id = tid) || '」つき）' else '' end, 'rank',
                  case when tid is not null then jsonb_build_array(jsonb_build_object('id', tid, 'per', tper)) else '[]'::jsonb end);
        end if;
      else
        insert into public.vl_rank_settled(player, period, started, rank, plays, ve) values (pid, per, st, r, n, 0) on conflict do nothing;
        if found then
          insert into public.vl_mailbox(player, ve, title, note, kind)
          values (pid, 0, lbl || 'ランキングの お知らせ',
                  to_char(st at time zone 'Asia/Tokyo', 'FMMM/FMDD') || '〜' || to_char((en - interval '1 minute') at time zone 'Asia/Tokyo', 'FMMM/FMDD') || ' の' || lbl || 'ランキングは ' || r || '位でしたが、プレイ回数が ' || n || '回で 足りませんでした（期間中に5回以上 遊ぶと報酬がもらえます）。', 'notice');
        end if;
      end if;
    end loop;
  end loop; end $$;

-- ---------- ログイン：称号の判定と、オンライン開始記念の称号（D1）を受取箱へ ----------
create or replace function public.vl_login() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid; code text; begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  select id into pid from public.vl_players where auth_uid = auth.uid();
  if pid is null then
    loop
      code := lpad((floor(random() * 100000000))::bigint::text, 8, '0');
      begin
        insert into public.vl_players(auth_uid, friend_code, pcode) values (auth.uid(), code, public.vl__new_pcode()) returning id into pid; exit;
      exception when unique_violation then
        select id into pid from public.vl_players where auth_uid = auth.uid(); if pid is not null then exit; end if;
      end;
    end loop;
  end if;
  update public.vl_players set pcode = public.vl__new_pcode() where id = pid and pcode is null;
  perform public.vl__settle(pid);   -- 終わったランキング期間の報酬（と称号）を受取箱へ
  if not exists(select 1 from public.vl_mailbox where player = pid and kind = 'title_d1')
     and not exists(select 1 from public.vl_player_titles where player = pid and title = 'D1') then
    insert into public.vl_mailbox(player, ve, title, note, kind, titles)
    values (pid, 0, 'オンライン開始記念', '記念の称号「開拓者の鍬」を おくります。受け取って プロフで つけてみてね', 'title_d1', '[{"id":"D1","per":""}]'::jsonb);
  end if;
  perform public.vl__titles_check(pid);
  return public.vl__state(pid); end $$;

-- ---------- プロフ：称号をつける（ランキングの称号は期間も選ぶ。p_title_per を省くと一番新しい期間） ----------
drop function if exists public.vl_set_bio(text, text, boolean);
create or replace function public.vl_set_bio(p_comment text default null, p_title text default null, p_clear_title boolean default false, p_title_per text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); c text := btrim(coalesce(p_comment, '')); tp text; begin
  if p_comment is not null then
    if char_length(c) > 20 then raise exception 'bad_comment'; end if;
    update public.vl_players set comment = c where id = pid; end if;
  if p_clear_title then update public.vl_players set title = null, title_per = '' where id = pid;
  elsif p_title is not null then
    if p_title_per is null then select max(per) into tp from public.vl_player_titles where player = pid and title = p_title;
    else tp := p_title_per; end if;
    if not exists(select 1 from public.vl_player_titles where player = pid and title = p_title and per = coalesce(tp, '')) then raise exception 'not_owned'; end if;
    update public.vl_players set title = p_title, title_per = coalesce(tp, '') where id = pid; end if;
  return public.vl__state(pid); end $$;

-- ---------- 受取箱：称号も届く ----------
create or replace function public.vl_mail_list() returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 've', m.ve, 'vegs', m.vegs, 'items', m.items, 'titles', m.titles, 'title', m.title, 'note', m.note, 'kind', m.kind, 'at', m.created_at, 'until', m.expires_at) order by m.created_at desc), '[]')
  from public.vl_mailbox m where m.player = public.vl__me() and not m.claimed and m.expires_at > now() $$;

create or replace function public.vl_mail_claim(p_id bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); total bigint := 0; cnt int := 0; m record; e record; t jsonb; gotV jsonb := '{}'::jsonb; gotI jsonb := '{}'::jsonb; gotT jsonb := '[]'::jsonb; begin
  perform 1 from public.vl_players where id = pid for update;
  for m in update public.vl_mailbox set claimed = true
           where player = pid and not claimed and expires_at > now() and (p_id is null or id = p_id) returning ve, vegs, items, titles loop
    total := total + m.ve; cnt := cnt + 1;
    for e in select key, value::int n from jsonb_each_text(m.vegs) loop
      if exists(select 1 from public.vl_veg where id = e.key) and e.n > 0 then
        perform public.vl__give(pid, e.key, e.n); gotV := jsonb_set(gotV, array[e.key], to_jsonb(coalesce((gotV->>e.key)::int, 0) + e.n)); end if; end loop;
    for e in select key, value::int n from jsonb_each_text(m.items) loop
      perform public.vl__give_item(pid, e.key, e.n); gotI := jsonb_set(gotI, array[e.key], to_jsonb(coalesce((gotI->>e.key)::int, 0) + e.n)); end loop;
    for t in select value from jsonb_array_elements(coalesce(m.titles, '[]'::jsonb)) loop
      perform public.vl__title_give(pid, t->>'id', coalesce(t->>'per', '')); gotT := gotT || jsonb_build_array(t); end loop;
  end loop;
  update public.vl_players set ve = ve + total where id = pid;
  perform public.vl__titles_check(pid);
  return jsonb_build_object('ok', true, 'amount', total, 'count', cnt, 'vegs', gotV, 'items', gotI, 'titles', gotT, 'state', public.vl__state(pid)); end $$;

-- ---------- ガチャ：デイリー（ガチャを1回まく）と称号（図鑑・SSR・UR） ----------
create or replace function public.vl_pull(p_gacha text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int; price int; bal bigint; ids text[]; ws float8[]; hi boolean[]; total float8; htotal float8; r float8; i int; k int;
  got text; gotHi boolean; anyHi boolean := false; isnew boolean; res jsonb := '[]'::jsonb; begin
  if p_n not in (1, 10) then raise exception 'bad_count'; end if;
  cost := case p_gacha when 'normal' then 100 when 'pickup' then 1000 when 'premium' then 10000 when 'season' then 3000 when 'nutri' then 1500 end;
  if cost is null then raise exception 'bad_gacha'; end if;
  price := case when p_n = 10 then cost * 9 else cost end;
  select ve into bal from public.vl_players where id = pid for update;
  if bal < price then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  select array_agg(q.id order by q.id), array_agg(q.w order by q.id), array_agg(x.rar in ('SR','SSR','UR') order by q.id), sum(q.w),
         sum(case when x.rar in ('SR','SSR','UR') then q.w else 0 end)
    into ids, ws, hi, total, htotal
    from public.vl__pool(p_gacha) q
    cross join lateral (select case when q.id like 'item:%' then public.vl__item_rar(substr(q.id, 6)) else (select v.rarity from public.vl_veg v where v.id = q.id) end as rar) x;
  if ids is null then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  update public.vl_players set ve = ve - price where id = pid;
  for i in 1..p_n loop
    if i = 10 and not anyHi and htotal > 0 then   -- 10個目：まだSR以上がなければSR以上から（SRの間引きばさみも入る。ピックアップには入らない）
      r := random() * htotal; got := null;
      for k in 1..array_length(ids, 1) loop if hi[k] then got := ids[k]; r := r - ws[k]; if r <= 0 then exit; end if; end if; end loop;
    else
      r := random() * total; got := ids[array_length(ids, 1)];
      for k in 1..array_length(ids, 1) loop r := r - ws[k]; if r <= 0 then got := ids[k]; exit; end if; end loop;
    end if;
    gotHi := hi[array_position(ids, got)]; anyHi := anyHi or gotHi;
    if got like 'item:%' then
      perform public.vl__give_item(pid, substr(got, 6), 1);
      res := res || jsonb_build_array(jsonb_build_object('item', substr(got, 6)));
    else
      isnew := public.vl__give(pid, got, 1);
      res := res || jsonb_build_array(jsonb_build_object('id', got, 'new', isnew));
    end if;
  end loop;
  perform public.vl__daily_bump(pid, true, 0, 0, 1, 0);
  perform public.vl__titles_check(pid);
  return jsonb_build_object('ok', true, 'results', res, 'state', public.vl__state(pid)); end $$;

-- ---------- SLアップ：称号（SL10） ----------
create or replace function public.vl_level_up(p_veg text, p_n int default 1) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); s int; st int; k int; begin
  select sl, stock into s, st from public.vl_inventory where player = pid and veg = p_veg for update;
  if s is null then raise exception 'not_owned'; end if;
  if st < 1 then return jsonb_build_object('ok', false, 'reason', 'no_stock'); end if;   -- 手元の1体は使えない
  if s >= 10 then return jsonb_build_object('ok', false, 'reason', 'max'); end if;
  k := least(greatest(coalesce(p_n, 1), 1), st, 10 - s);
  update public.vl_inventory set sl = sl + k, stock = stock - k where player = pid and veg = p_veg;
  perform public.vl__titles_check(pid);
  return jsonb_build_object('ok', true, 'used', k, 'state', public.vl__state(pid)); end $$;

-- ---------- 直売所で買う：称号（買った人・売れた人） ----------
create or replace function public.vl_buy(p_id bigint) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); l record; bal bigint; rec record; got jsonb := '[]'; isnew boolean; buyer_name text; begin
  select * into l from public.vl_listings where id = p_id for update;
  if l is null or l.status <> 'open' then return jsonb_build_object('ok', false, 'reason', 'sold'); end if;
  if l.seller = pid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if not public.vl__is_friend(pid, l.seller) then return jsonb_build_object('ok', false, 'reason', 'not_friend'); end if;
  select ve, name into bal, buyer_name from public.vl_players where id = pid for update;
  if bal < l.price then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  update public.vl_players set ve = ve - l.price where id = pid;
  for rec in select e->>'veg' veg, (e->>'n')::int n from jsonb_array_elements(l.items) e loop
    isnew := public.vl__give(pid, rec.veg, rec.n);
    got := got || jsonb_build_array(jsonb_build_object('id', rec.veg, 'n', rec.n, 'new', isnew));
  end loop;
  update public.vl_listings set status = 'sold', buyer = pid, closed_at = now() where id = p_id;
  insert into public.vl_mailbox(player, ve, title, note, kind) values (l.seller, l.price, '直売所の売上', '「' || buyer_name || '」さんが 直売所で 買いました（' || l.price || 'Ve）', 'shop');
  perform public.vl__titles_check(pid); perform public.vl__titles_check(l.seller);
  return jsonb_build_object('ok', true, 'got', got, 'state', public.vl__state(pid)); end $$;

-- ---------- フレンド：称号（フレンド10人）。成立したら2人とも判定 ----------
create or replace function public.vl_friend_request(p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); t uuid; f record; begin
  select id into t from public.vl_players where friend_code = regexp_replace(coalesce(p_code,''), '[^0-9]', '', 'g');
  if t is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if t = pid then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  perform 1 from public.vl_players where id in (pid, t) order by id for update;    -- 2人分を同じ順でロック
  select * into f from public.vl_friends where least(a,b) = least(pid,t) and greatest(a,b) = greatest(pid,t);
  if f.id is not null then
    if f.status = 'accepted' then return jsonb_build_object('ok', false, 'reason', 'already'); end if;
    if f.b = pid then   -- 相手からも申請が来ていたら成立
      if public.vl__friend_count(pid) >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
      update public.vl_friends set status = 'accepted' where id = f.id;
      perform public.vl__titles_check(pid); perform public.vl__titles_check(t);
      return jsonb_build_object('ok', true, 'accepted', true); end if;
    return jsonb_build_object('ok', false, 'reason', 'pending'); end if;
  if public.vl__friend_count(pid) >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  if (select count(*) from public.vl_friends where (a = t or b = t) and status = 'accepted') >= 30 then return jsonb_build_object('ok', false, 'reason', 'their_full'); end if;
  insert into public.vl_friends(a, b) values (pid, t);
  return jsonb_build_object('ok', true, 'accepted', false); end $$;

create or replace function public.vl_friend_respond(p_id bigint, p_accept boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); f record; begin
  select * into f from public.vl_friends where id = p_id and b = pid and status = 'pending';
  if f.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not p_accept then delete from public.vl_friends where id = p_id; return jsonb_build_object('ok', true); end if;
  perform 1 from public.vl_players where id in (f.a, f.b) order by id for update;
  if (select count(*) from public.vl_friends where (a = pid or b = pid) and status = 'accepted') >= 30
     or (select count(*) from public.vl_friends where (a = f.a or b = f.a) and status = 'accepted') >= 30 then return jsonb_build_object('ok', false, 'reason', 'full'); end if;
  update public.vl_friends set status = 'accepted' where id = p_id;
  perform public.vl__titles_check(f.a); perform public.vl__titles_check(f.b);
  return jsonb_build_object('ok', true); end $$;

-- フレンド一覧：つけている称号（tid・tper）も返す
create or replace function public.vl_friend_list() returns jsonb language sql security definer set search_path='' as $$
  with me as (select public.vl__me() id),
  rel_rows as (select f.id rel, f.status, (f.a = me.id) mine, case when f.a = me.id then f.b else f.a end other from public.vl_friends f, me where f.a = me.id or f.b = me.id)
  select jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'id', p.id, 'name', p.name, 'code', p.friend_code, 'best', p.best, 'my', p.my, 'tid', p.title, 'tper', p.title_per,
        'open', (select count(*) from public.vl_listings l where l.seller = p.id and l.status = 'open')) order by p.name) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'accepted'), '[]'),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'name', p.name, 'code', p.friend_code)) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'pending' and not r.mine), '[]'),
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object('rel', r.rel, 'name', p.name, 'code', p.friend_code)) from rel_rows r join public.vl_players p on p.id = r.other where r.status = 'pending' and r.mine), '[]')) $$;

-- ---------- ランキング：つけている称号（tid・tper）も返す ----------
create or replace function public.vl_ranking(p_scope text, p_period text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); st timestamptz := public.vl__period_start(p_period); nxt timestamptz; v_rows jsonb; mine jsonb; pl int := 0; begin
  nxt := case p_period when 'week' then st + interval '7 days'
                       when 'month' then ((st at time zone 'Asia/Tokyo') + interval '1 month') at time zone 'Asia/Tokyo' end;
  if p_period in ('week','month') then pl := public.vl__plays_in(pid, st, nxt); end if;
  with who as (
    select p.id from public.vl_players p where p_scope = 'online'
    union select pid where p_scope = 'friends'
    union select case when f.a = pid then f.b else f.a end from public.vl_friends f where p_scope = 'friends' and f.status = 'accepted' and (f.a = pid or f.b = pid)),
  sc as (
    select p.id, p.my, p.best score,
           (select max(s.created_at) from public.vl_scores s where s.player = p.id and s.score = p.best) at
      from public.vl_players p join who on who.id = p.id where p_period = 'best' and p.best > 0
    union all
    select s.player, (array_agg(s.my order by s.score desc, s.created_at desc))[1], max(s.score),
           (array_agg(s.created_at order by s.score desc, s.created_at desc))[1]
      from public.vl_scores s join who on who.id = s.player
      where p_period in ('week','month') and s.created_at >= st group by s.player),
  rk as (select sc.*, p.name, p.pcode, p.comment, p.title tid, p.title_per tper, t.name tname, row_number() over (order by sc.score desc, sc.at desc nulls last) r
           from sc join public.vl_players p on p.id = sc.id left join public.vl_titles t on t.id = p.title)
  select coalesce(jsonb_agg(jsonb_build_object('rank', r, 'name', name, 'pcode', pcode, 'comment', comment, 'title', tname, 'tid', tid, 'tper', tper, 'my', my, 'score', score, 'me', id = pid) order by r) filter (where r <= 100), '[]'),
         (select jsonb_build_object('rank', r2.r, 'score', r2.score) from rk r2 where r2.id = pid)
    into v_rows, mine from rk;
  return jsonb_build_object('rows', v_rows, 'mine', mine, 'start', st, 'next', nxt, 'plays', pl, 'need', 5); end $$;

create or replace function public.vl_profile(p_pcode text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); r jsonb; begin
  select jsonb_build_object('name', p.name, 'pcode', p.pcode, 'title', t.name, 'tid', p.title, 'tper', p.title_per, 'comment', p.comment, 'my', p.my, 'level', p.level, 'best', p.best,
           'zukan', (select count(*) from public.vl_inventory i where i.player = p.id), 'me', p.id = pid)
    into r from public.vl_players p left join public.vl_titles t on t.id = p.title where p.pcode = upper(btrim(coalesce(p_pcode, '')));
  return r; end $$;

-- ---------- 報酬：デイリーミッション（p_kind='daily'、p_n＝1〜5・6＝全達成ボーナス・0＝まとめて）と、クイズ全問正解の回数 ----------
-- ミッション 200／カード完成 1,500／クイズ（5問中の正解数）0・50・100・200・500・1,500／デイリー 100・200・200・300・200＋全達成 1,000
create or replace function public.vl_reward(p_kind text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); amt int := 0; n int := least(greatest(coalesce(p_n, 0), 0), 9); d record; prog int[]; mask int; k int;
  pay int[] := array[100, 200, 200, 300, 200]; need int[] := array[1, 1, 1, 1, 100]; begin
  if p_kind = 'daily' then
    if coalesce(p_n, -1) not between 0 and 6 then return jsonb_build_object('ok', false, 'reason', 'bad_daily'); end if;
    perform 1 from public.vl_players where id = pid for update;
    insert into public.vl_daily(player, day) values (pid, public.vl__dday()) on conflict do nothing;
    select * into d from public.vl_daily where player = pid and day = public.vl__dday() for update;
    prog := array[case when d.opened then 1 else 0 end, d.plays, d.quiz, d.pulls, d.cleared]; mask := d.claimed;
    for k in 1..6 loop
      if p_n = 0 or p_n = k then
        if k <= 5 then
          if prog[k] >= need[k] and (mask & (1 << k)) = 0 then mask := mask | (1 << k); amt := amt + pay[k]; end if;
        elsif (mask & 62) = 62 and (mask & 64) = 0 then mask := mask | 64; amt := amt + 1000; end if;   -- 5つ全部を受け取ったら全達成ボーナス
      end if;
    end loop;
    update public.vl_daily set claimed = mask where player = pid and day = d.day;
    update public.vl_players set ve = ve + amt where id = pid;
    return jsonb_build_object('ok', true, 'amount', amt, 'daily', public.vl__daily_json(pid), 'state', public.vl__state(pid));
  end if;
  amt := case p_kind when 'mission' then 200 * n when 'card' then 1500 * least(n, 1)
                     when 'quiz' then (array[0, 50, 100, 200, 500, 1500])[least(n, 5) + 1] else 0 end;
  if p_kind = 'quiz' and n >= 5 then update public.vl_players set quiz_perfect = quiz_perfect + 1 where id = pid; end if;
  update public.vl_players set ve = ve + amt where id = pid;
  if p_kind = 'quiz' then perform public.vl__titles_check(pid); end if;
  return jsonb_build_object('ok', true, 'amount', amt, 'state', public.vl__state(pid)); end $$;

-- ---------- プレイ終了：点数の上限なし（0未満だけ弾く）・点数は bigint・p_stats（コンボ・ボム・フィーバー・消した数） ----------
-- 時間のチェック（開始から50秒未満・30分超は弾く）はそのまま（ポーズや時間停止があると、実際の時刻はゲーム時間より長くなるため）
drop function if exists public.vl_finish_play(uuid, int, int, float8[]);
drop function if exists public.vl_finish_play(uuid, int, int);
create or replace function public.vl_finish_play(p_play uuid, p_score bigint, p_ve bigint, p_throws float8[] default null, p_stats jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); pl record; p record; secs float8; earned bigint; gain int; lv int; ex int; lvup int := 0; isbest boolean;
  allFive boolean; seg int := null; prize text := null; mul float8 := 1; segs int[] := '{}'; tr int; th float8; prev float8 := -1; spun float8;
  st_combo int := 0; st_bombs int := 0; st_fevers int := 0; st_cleared int := 0; begin
  select * into pl from public.vl_plays where id = p_play and player = pid for update;
  if pl is null or pl.finished then return jsonb_build_object('ok', false, 'reason', 'bad_play'); end if;
  secs := extract(epoch from now() - pl.started_at);
  update public.vl_plays set finished = true where id = p_play;
  if secs < 50 or secs > 1800 or p_score is null or p_score < 0 then return jsonb_build_object('ok', false, 'reason', 'rejected'); end if;
  begin
    st_combo := least(greatest(coalesce((p_stats->>'combo')::int, 0), 0), 100000); st_bombs := least(greatest(coalesce((p_stats->>'bombs')::int, 0), 0), 100000);
    st_fevers := least(greatest(coalesce((p_stats->>'fevers')::int, 0), 0), 100000); st_cleared := least(greatest(coalesce((p_stats->>'cleared')::int, 0), 0), 1000000);
  exception when others then st_combo := 0; st_bombs := 0; st_fevers := 0; st_cleared := 0; end;
  select * into p from public.vl_players where id = pid for update;
  allFive := (select count(*) from jsonb_object_keys(pl.items) k where coalesce((pl.items->>k)::boolean, false)) = 5;
  if allFive then
    if pl.rl_spd is not null then
      -- タイミング方式（2026-12-10）。矢は1秒で刺さる。投げた時刻＋1秒の位置が、真上の目じるしに来た区切り
      spun := extract(epoch from now() - pl.rl_at);
      for tr in 1..least(3, coalesce(array_length(p_throws, 1), 0)) loop
        th := p_throws[tr];
        if th is null or th < 0 or th < prev + 1.0 or th > spun + 2 then exit; end if;
        prev := th;
        seg := public.vl__rl_seg(pl.rl_p0 + pl.rl_spd * (th + 1.0)); segs := segs || seg;
        prize := case seg when 1 then 'coin15' when 3 then 'coin15' when 5 then 'veg3' else 'miss' end;
        exit when prize <> 'miss';
      end loop;
      if seg is null then seg := 0; prize := 'miss'; segs := array[0]; end if;
    else
      for tr in 1..3 loop
        seg := public.vl__roulette(); segs := segs || seg; prize := case seg when 1 then 'coin15' when 3 then 'coin15' when 5 then 'veg3' else 'miss' end;
        exit when prize <> 'miss';
      end loop;
    end if;
  end if;
  if coalesce((pl.items->>'coin')::boolean, false) then mul := case when prize = 'coin15' then 15 else 1.5 end; end if;
  earned := round((greatest(coalesce(p_ve, 0), 0) + p_score / 10000) * mul);   -- プレイ中のVe（上限なし）＋スコア÷10,000
  isbest := p_score > p.best; if isbest then earned := earned + 300; end if;
  if prize = 'veg3' and p.my is not null then
    insert into public.vl_mailbox(player, ve, vegs, title, note, kind)
      values (pid, 0, jsonb_build_object(p.my, 3), 'ルーレットの当たり', 'マイ野菜が3個とどきました', 'event');
  end if;
  gain := least(10 + p_score / 3000, 1000000000)::int; lv := p.level; ex := least(p.exp::bigint + gain, 2000000000)::int;
  while ex >= 40 + lv * 20 loop ex := ex - (40 + lv * 20); lv := lv + 1; lvup := lvup + 1; end loop;
  update public.vl_players set ve = ve + earned, level = lv, exp = ex, best = greatest(best, p_score),
    max_combo = greatest(max_combo, st_combo), bombs_total = bombs_total + st_bombs, fevers_total = fevers_total + st_fevers where id = pid;
  insert into public.vl_scores(player, score, my) values (pid, p_score, p.my);
  perform public.vl__daily_bump(pid, true, 1, 0, 0, st_cleared);   -- デイリー：1回プレイ・消した野菜の数
  perform public.vl__titles_check(pid);
  return jsonb_build_object('ok', true, 'earned', earned, 'gain', gain, 'lvUp', lvup, 'isBest', isbest,
    'roulette', case when seg is null then null else jsonb_build_object('seg', seg, 'prize', prize, 'segs', to_jsonb(segs)) end, 'state', public.vl__state(pid)); end $$;

-- ---------- データの初期化：称号の記録・遊びの累計も最初に戻す（デイリーの受け取り記録は残す＝同じ日に2回受け取れないように） ----------
create or replace function public.vl_reset_me() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); begin
  delete from public.vl_listings where seller = pid;
  delete from public.vl_mailbox where player = pid;
  delete from public.vl_inventory where player = pid;
  delete from public.vl_items where player = pid;
  delete from public.vl_player_titles where player = pid;
  delete from public.vl_scores where player = pid;
  delete from public.vl_plays where player = pid;
  update public.vl_players set ve = 2000, level = 1, exp = 0, my = null, best = 0, comment = '', title = null, title_per = '',
    max_combo = 0, bombs_total = 0, fevers_total = 0, quiz_perfect = 0,
    transfer_hash = null, transfer_at = null, reward_day = null, reward_today = 0 where id = pid;
  return public.vl__state(pid); end $$;

-- ---------- いまの人の称号をまとめて判定（これまでの記録で条件を満たしている人に配る） ----------
do $$ declare r record; begin
  for r in select id from public.vl_players loop perform public.vl__titles_check(r.id); end loop; end $$;

-- ---------- 権限：vl_ で始まる公開関数だけをログイン済みの人に許可 ----------
do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'vl\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not like 'vl\_\_%' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop; end $$;

-- ---------- 確認（全部「OK」ならOK） ----------
select '点数が bigint' as 確認, case when (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'vl_scores' and column_name = 'score') = 'bigint' then 'OK' else 'NG' end as 結果
union all select 'ハイスコアが bigint', case when (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'vl_players' and column_name = 'best') = 'bigint' then 'OK' else 'NG' end
union all select 'プレイ終了の関数（点数の上限なし）', case when exists(select 1 from pg_proc where proname = 'vl_finish_play' and pg_get_function_identity_arguments(oid) like '%p_score bigint%p_stats jsonb%') and not exists(select 1 from pg_proc where proname = 'vl_finish_play' and prosrc like '%3000000%') then 'OK' else 'NG' end
union all select 'デイリーの表', case when to_regclass('public.vl_daily') is not null then 'OK' else 'NG' end
union all select 'デイリーの関数', case when exists(select 1 from pg_proc where proname = 'vl_daily') and exists(select 1 from pg_proc where proname = 'vl_daily_mark') then 'OK' else 'NG' end
union all select '称号 27個', case when (select count(*) from public.vl_titles where id ~ '^[ABCD][0-9]+$') = 27 then 'OK' else 'NG' end
union all select '持っている称号に期間', case when exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vl_player_titles' and column_name = 'per') then 'OK' else 'NG' end
union all select '受取箱で称号', case when exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'vl_mailbox' and column_name = 'titles') then 'OK' else 'NG' end
union all select '称号をつける関数', case when exists(select 1 from pg_proc where proname = 'vl_set_bio' and pg_get_function_identity_arguments(oid) like '%p_title_per%') then 'OK' else 'NG' end;
