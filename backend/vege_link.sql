-- =====================================================================
-- ベジリンク オンライン機能（Supabase / PostgreSQL）  2026-12-03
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
    'mail', (select count(*) from public.vl_mailbox m where m.player = p.id and not m.claimed),
    'mailVe', (select coalesce(sum(m.ve),0) from public.vl_mailbox m where m.player = p.id and not m.claimed),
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

-- ガチャの出る野菜と重み（レア度の重みを、出る野菜のあるレア度だけで割り振る）
create or replace function public.vl__pool(gacha text) returns table(id text, w float8) language plpgsql stable security definer set search_path='' as $$
declare jst timestamp := now() at time zone 'Asia/Tokyo'; m int := extract(month from jst)::int; s text; theme int; latest text; begin
  s := case when m between 3 and 5 then 'spring' when m between 6 and 8 then 'summer' when m between 9 and 11 then 'autumn' else 'winter' end;
  theme := (floor((extract(epoch from now()) / 86400 + 3) / 7))::int % 3;
  select r.id into latest from public.vl_regions r where r.released order by r.wave desc limit 1;
  return query
  with rw(r, w) as (values ('N',50.0),('R',30.0),('SR',15.0),('SSR',4.0),('UR',1.0)),
  rel as (select v.* from public.vl_veg v join public.vl_regions r on r.id = v.region where r.released),
  pick as (
    select x.id, x.rarity, x.grp, x.scale from (
      select v.id, v.rarity, 1 as grp, 1.0 as scale from rel v where gacha = 'normal'
      union all select v.id, v.rarity, 1, 0.7 from rel v where gacha = 'pickup' and v.region = latest
      union all select v.id, v.rarity, 2, 0.3 from rel v where gacha = 'pickup'
      union all select v.id, v.rarity, 1, 1.0 from rel v where gacha = 'premium' and v.rarity in ('SR','SSR','UR')
      union all select v.id, v.rarity, 1, 1.0 from rel v where gacha = 'season' and (s = any(v.season) or 'all' = any(v.season))
      union all select v.id, v.rarity, 1, 1.0 from rel v where gacha = 'nutri' and ((theme = 0 and v.vc >= 30) or (theme = 1 and v.car >= 1500) or (theme = 2 and v.green))
    ) x),
  cnt as (select p.grp, p.rarity, count(*)::float8 c from pick p group by p.grp, p.rarity),
  tw as (select c.grp, sum(rw.w) t from (select distinct grp, rarity from pick) c join rw on rw.r = c.rarity group by c.grp)
  select p.id, sum(rw.w / tw.t / cnt.c * p.scale)::float8
  from pick p join rw on rw.r = p.rarity join tw on tw.grp = p.grp join cnt on cnt.grp = p.grp and cnt.rarity = p.rarity
  group by p.id order by p.id; end $$;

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
create or replace function public.vl_pull(p_gacha text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); cost int; bal bigint; ids text[]; ws float8[]; total float8; r float8; i int; k int; got text; isnew boolean; res jsonb := '[]'::jsonb; begin
  if p_n not in (1, 10) then raise exception 'bad_count'; end if;
  cost := case p_gacha when 'normal' then 1000 when 'pickup' then 1500 when 'premium' then 5000 when 'season' then 1500 when 'nutri' then 1500 end;
  if cost is null then raise exception 'bad_gacha'; end if;
  select ve into bal from public.vl_players where id = pid for update;
  if bal < cost * p_n then return jsonb_build_object('ok', false, 'reason', 've'); end if;
  select array_agg(q.id order by q.id), array_agg(q.w order by q.id), sum(q.w) into ids, ws, total from public.vl__pool(p_gacha) q;
  if ids is null then return jsonb_build_object('ok', false, 'reason', 'empty'); end if;
  update public.vl_players set ve = ve - cost * p_n where id = pid;
  for i in 1..p_n loop
    r := random() * total; got := ids[array_length(ids, 1)];
    for k in 1..array_length(ids, 1) loop r := r - ws[k]; if r <= 0 then got := ids[k]; exit; end if; end loop;
    isnew := public.vl__give(pid, got, 1);
    res := res || jsonb_build_array(jsonb_build_object('id', got, 'new', isnew));
  end loop;
  return jsonb_build_object('ok', true, 'results', res, 'state', public.vl__state(pid)); end $$;

create or replace function public.vl_level_up(p_veg text) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); s int; st int; begin
  select sl, stock into s, st from public.vl_inventory where player = pid and veg = p_veg for update;
  if s is null then raise exception 'not_owned'; end if;
  if st < 1 then return jsonb_build_object('ok', false, 'reason', 'no_stock'); end if;   -- 手元の1体は使えない
  if s >= 10 then return jsonb_build_object('ok', false, 'reason', 'max'); end if;
  update public.vl_inventory set sl = sl + 1, stock = stock - 1 where player = pid and veg = p_veg;
  return jsonb_build_object('ok', true, 'state', public.vl__state(pid)); end $$;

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
  earned := least(greatest(coalesce(p_ve, 0), 0), 300) + p_score / 1000;
  if coalesce((pl.items->>'coin')::boolean, false) then earned := round(earned * 1.5); end if;
  isbest := p_score > p.best; if isbest then earned := earned + 300; end if;
  gain := 10 + p_score / 3000; lv := p.level; ex := p.exp + gain;
  while ex >= 40 + lv * 20 loop ex := ex - (40 + lv * 20); lv := lv + 1; lvup := lvup + 1; end loop;
  update public.vl_players set ve = ve + earned, level = lv, exp = ex, best = greatest(best, p_score) where id = pid;
  insert into public.vl_scores(player, score, my) values (pid, p_score, p.my);
  return jsonb_build_object('ok', true, 'earned', earned, 'gain', gain, 'lvUp', lvup, 'isBest', isbest, 'state', public.vl__state(pid)); end $$;

-- ミッション 200／カード完成 1,500／クイズ 正解20・全問100。1日（日本時間）20,000Veまで
create or replace function public.vl_reward(p_kind text, p_n int) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); amt int; today date := (now() at time zone 'Asia/Tokyo')::date; p record; begin
  amt := case p_kind when 'mission' then 200 * least(greatest(p_n,0), 9) when 'card' then 1500 * least(greatest(p_n,0), 1)
                     when 'quiz' then 20 * least(greatest(p_n,0), 5) + case when p_n >= 5 then 100 else 0 end else 0 end;
  select * into p from public.vl_players where id = pid for update;
  if p.reward_day is distinct from today then p.reward_today := 0; end if;
  amt := least(amt, greatest(0, 20000 - p.reward_today));
  update public.vl_players set ve = ve + amt, reward_day = today, reward_today = p.reward_today + amt where id = pid;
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
  insert into public.vl_mailbox(player, ve, note) values (l.seller, l.price, '「' || buyer_name || '」が直売所で買いました');
  return jsonb_build_object('ok', true, 'got', got, 'state', public.vl__state(pid)); end $$;

create or replace function public.vl_mail_list() returns jsonb language sql security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 've', m.ve, 'note', m.note, 'at', m.created_at) order by m.created_at desc), '[]')
  from public.vl_mailbox m where m.player = public.vl__me() and not m.claimed $$;

create or replace function public.vl_mail_claim() returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid := public.vl__me(); total bigint; begin
  perform 1 from public.vl_players where id = pid for update;
  with c as (update public.vl_mailbox set claimed = true where player = pid and not claimed returning ve) select coalesce(sum(ve), 0) into total from c;
  update public.vl_players set ve = ve + total where id = pid;
  return jsonb_build_object('ok', true, 'amount', total, 'state', public.vl__state(pid)); end $$;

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
-- p_scope: online / friends、p_period: week / month / best。上位100人＋自分
create or replace function public.vl_ranking(p_scope text, p_period text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid := public.vl__me(); st timestamptz := public.vl__period_start(p_period); nxt timestamptz; v_rows jsonb; mine jsonb; begin
  nxt := case p_period when 'week' then st + interval '7 days'
                       when 'month' then ((st at time zone 'Asia/Tokyo') + interval '1 month') at time zone 'Asia/Tokyo' end;
  with who as (
    select p.id from public.vl_players p where p_scope = 'online'
    union select pid where p_scope = 'friends'
    union select case when f.a = pid then f.b else f.a end from public.vl_friends f where p_scope = 'friends' and f.status = 'accepted' and (f.a = pid or f.b = pid)),
  sc as (
    select p.id, p.name, p.my, p.best score from public.vl_players p join who on who.id = p.id where p_period = 'best' and p.best > 0
    union all
    select p.id, p.name, (array_agg(s.my order by s.score desc))[1], max(s.score) from public.vl_scores s join who on who.id = s.player join public.vl_players p on p.id = s.player
      where p_period in ('week','month') and s.created_at >= st group by p.id, p.name),
  rk as (select sc.*, rank() over (order by sc.score desc) r from sc)
  select coalesce(jsonb_agg(jsonb_build_object('rank', r, 'name', name, 'my', my, 'score', score, 'me', id = pid) order by r, name) filter (where r <= 100), '[]'),
         (select jsonb_build_object('rank', r2.r, 'score', r2.score) from rk r2 where r2.id = pid)
    into v_rows, mine from rk;
  return jsonb_build_object('rows', v_rows, 'mine', mine, 'start', st, 'next', nxt); end $$;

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
  ('toumyou', 'jp', 'N', array['all']::text[], true, 43, 3100),
  ('komatsuna', 'jp', 'N', array['winter']::text[], true, 39, 3100),
  ('spinach', 'jp', 'N', array['winter']::text[], true, 35, 4200),
  ('cucumber', 'jp', 'R', array['summer']::text[], false, 14, 330),
  ('daikon', 'jp', 'R', array['winter']::text[], false, 12, 0),
  ('potato', 'jp', 'R', array['spring','autumn']::text[], false, 28, 0),
  ('pumpkin', 'jp', 'R', array['summer']::text[], true, 43, 4000),
  ('carrot', 'jp', 'SR', array['autumn','winter']::text[], true, 6, 8600),
  ('tomato', 'jp', 'SR', array['summer']::text[], true, 15, 540),
  ('eggplant', 'jp', 'SR', array['summer']::text[], false, 4, 100),
  ('piman', 'jp', 'SR', array['summer']::text[], true, 76, 400),
  ('cabbage', 'jp', 'SR', array['spring','winter']::text[], false, 41, 50),
  ('onion', 'jp', 'SSR', array['spring']::text[], false, 7, 1),
  ('mizuna', 'wa', 'N', array['winter']::text[], true, 0, 0),
  ('shungiku', 'wa', 'N', array['winter']::text[], true, 0, 0),
  ('shiso', 'wa', 'R', array['summer']::text[], true, 0, 0),
  ('edamame', 'wa', 'R', array['summer']::text[], true, 0, 0),
  ('gobo', 'wa', 'SR', array['autumn','winter']::text[], false, 0, 0),
  ('satoimo', 'wa', 'SSR', array['autumn']::text[], false, 0, 0),
  ('renkon', 'wa', 'SSR', array['autumn','winter']::text[], false, 0, 0),
  ('negi', 'wa', 'SSR', array['winter']::text[], false, 0, 0),
  ('myoga', 'wa', 'UR', array['summer']::text[], false, 0, 0),
  ('wasabi', 'wa', 'UR', array['all']::text[], false, 0, 0),
  ('rucola', 'eu', 'N', array['spring','autumn']::text[], true, 0, 0),
  ('parsley', 'eu', 'R', array['spring','autumn']::text[], true, 0, 0),
  ('beet', 'eu', 'R', array['summer','autumn']::text[], false, 0, 0),
  ('zucchini', 'eu', 'R', array['summer']::text[], false, 0, 0),
  ('kale', 'eu', 'R', array['winter']::text[], true, 0, 0),
  ('fennel', 'eu', 'R', array['autumn']::text[], false, 0, 0),
  ('radicchio', 'eu', 'R', array['winter']::text[], false, 0, 0),
  ('broccoli', 'eu', 'SR', array['winter']::text[], true, 0, 0),
  ('cauliflower', 'eu', 'SR', array['winter']::text[], false, 0, 0),
  ('romanesco', 'eu', 'SR', array['winter']::text[], false, 0, 0),
  ('mekyabetsu', 'eu', 'SR', array['winter']::text[], true, 0, 0),
  ('celery', 'eu', 'SSR', array['winter','spring']::text[], false, 0, 0),
  ('leek', 'eu', 'SSR', array['winter']::text[], false, 0, 0),
  ('asparagus', 'eu', 'UR', array['spring']::text[], true, 0, 0),
  ('artichoke', 'eu', 'UR', array['summer']::text[], false, 0, 0),
  ('chingensai', 'as', 'N', array['autumn']::text[], true, 0, 0),
  ('kushinsai', 'as', 'N', array['summer']::text[], true, 0, 0),
  ('hakusai', 'as', 'R', array['winter']::text[], false, 0, 0),
  ('goya', 'as', 'R', array['summer']::text[], true, 0, 0),
  ('tougan', 'as', 'SR', array['summer']::text[], false, 0, 0),
  ('hechima', 'as', 'SR', array['summer']::text[], false, 0, 0),
  ('ginger', 'as', 'SSR', array['autumn']::text[], false, 0, 0),
  ('garlic', 'as', 'SSR', array['summer']::text[], false, 0, 0),
  ('drumstick', 'as', 'SSR', array['summer']::text[], false, 0, 0),
  ('nira', 'as', 'UR', array['spring']::text[], true, 0, 0),
  ('ingen', 'am', 'R', array['summer']::text[], true, 0, 0),
  ('corn', 'am', 'R', array['summer']::text[], false, 0, 0),
  ('paprika', 'am', 'SR', array['summer']::text[], true, 0, 0),
  ('jalapeno', 'am', 'SR', array['summer']::text[], true, 0, 0),
  ('tomatillo', 'am', 'SR', array['summer']::text[], false, 0, 0),
  ('sweetpotato', 'am', 'SR', array['autumn']::text[], false, 0, 0),
  ('hayatouri', 'am', 'SR', array['autumn']::text[], false, 0, 0),
  ('yacon', 'am', 'SSR', array['autumn','winter']::text[], false, 0, 0),
  ('cassava', 'am', 'SSR', array['autumn']::text[], false, 0, 0),
  ('moroheiya', 'af', 'R', array['summer']::text[], true, 0, 0),
  ('okra', 'af', 'R', array['summer']::text[], true, 0, 0),
  ('sasage', 'af', 'R', array['summer']::text[], false, 0, 0),
  ('soramame', 'af', 'SSR', array['spring','summer']::text[], false, 0, 0),
  ('endou', 'af', 'SSR', array['spring']::text[], false, 0, 0),
  ('yam', 'af', 'SSR', array['autumn','winter']::text[], false, 0, 0),
  ('tsuruna', 'nor', 'R', array['summer']::text[], true, 0, 0),
  ('kohlrabi', 'nor', 'R', array['spring','autumn']::text[], false, 0, 0),
  ('rutabaga', 'nor', 'R', array['winter']::text[], false, 0, 0),
  ('kumara', 'nor', 'SR', array['autumn']::text[], false, 0, 0),
  ('parsnip', 'nor', 'SR', array['winter']::text[], false, 0, 0),
  ('rhubarb', 'nor', 'UR', array['summer']::text[], false, 0, 0),
  ('kabu', 'wa', 'N', array['autumn','winter']::text[], false, 0, 0),
  ('mitsuba', 'wa', 'N', array['spring']::text[], true, 0, 0),
  ('yamaimo', 'wa', 'SSR', array['autumn','winter']::text[], false, 0, 0),
  ('jinenjo', 'wa', 'UR', array['autumn','winter']::text[], false, 0, 0),
  ('rakkyo', 'wa', 'SSR', array['summer']::text[], false, 0, 0),
  ('wakegi', 'wa', 'R', array['spring']::text[], true, 0, 0),
  ('asatsuki', 'wa', 'SSR', array['spring']::text[], true, 0, 0),
  ('nanohana', 'wa', 'SR', array['spring']::text[], true, 0, 0),
  ('kuwai', 'wa', 'SSR', array['winter']::text[], false, 0, 0),
  ('yurine', 'wa', 'UR', array['winter']::text[], false, 0, 0),
  ('nozawana', 'wa', 'N', array['winter']::text[], true, 0, 0),
  ('shokuyogiku', 'wa', 'SR', array['autumn']::text[], false, 0, 0),
  ('kintoki', 'wa', 'R', array['summer']::text[], true, 0, 0),
  ('okahijiki', 'wa', 'N', array['spring']::text[], true, 0, 0),
  ('kaiware', 'wa', 'N', array['all']::text[], true, 0, 0),
  ('tonburi', 'wa', 'SSR', array['autumn']::text[], false, 0, 0),
  ('mukago', 'wa', 'SSR', array['autumn']::text[], false, 0, 0),
  ('metade', 'wa', 'N', array['all']::text[], false, 0, 0),
  ('yamagobo', 'wa', 'SR', array['autumn']::text[], false, 0, 0),
  ('lettuce', 'eu', 'R', array['spring','summer']::text[], false, 0, 0),
  ('cresson', 'eu', 'N', array['spring']::text[], true, 0, 0),
  ('chicory', 'eu', 'SSR', array['winter']::text[], false, 0, 0),
  ('endive', 'eu', 'R', array['winter']::text[], true, 0, 0),
  ('chard', 'eu', 'R', array['summer']::text[], true, 0, 0),
  ('mache', 'eu', 'R', array['winter']::text[], true, 0, 0),
  ('sorrel', 'eu', 'R', array['spring']::text[], false, 0, 0),
  ('celeriac', 'eu', 'SSR', array['winter']::text[], false, 0, 0),
  ('salsify', 'eu', 'SR', array['winter']::text[], false, 0, 0),
  ('cardoon', 'eu', 'SR', array['winter']::text[], false, 0, 0),
  ('shallot', 'eu', 'SSR', array['summer']::text[], false, 0, 0),
  ('tatsoi', 'as', 'N', array['winter']::text[], true, 0, 0),
  ('moyashi', 'as', 'N', array['all']::text[], false, 0, 0),
  ('takana', 'as', 'SR', array['spring']::text[], true, 0, 0),
  ('karashina', 'as', 'N', array['spring']::text[], true, 0, 0),
  ('zasai', 'as', 'SR', array['spring']::text[], false, 0, 0),
  ('shikakumame', 'as', 'R', array['summer']::text[], false, 0, 0),
  ('kinshinsai', 'as', 'UR', array['summer']::text[], false, 0, 0),
  ('yugao', 'as', 'R', array['summer']::text[], false, 0, 0),
  ('tsurumurasaki', 'as', 'R', array['summer']::text[], true, 0, 0),
  ('kinsai', 'as', 'R', array['autumn']::text[], true, 0, 0),
  ('makomotake', 'as', 'SR', array['autumn']::text[], false, 0, 0),
  ('shishito', 'am', 'SR', array['summer']::text[], true, 0, 0),
  ('togarashi', 'am', 'SR', array['summer']::text[], true, 0, 0),
  ('nopal', 'am', 'UR', array['spring']::text[], false, 0, 0),
  ('jicama', 'am', 'SR', array['winter']::text[], false, 0, 0),
  ('oca', 'am', 'SSR', array['winter']::text[], false, 0, 0),
  ('horseradish', 'nor', 'SSR', array['winter']::text[], false, 0, 0),
  ('strawberry', 'fruit', 'SSR', array['spring']::text[], false, 0, 0),
  ('melon', 'fruit', 'SR', array['summer']::text[], false, 0, 0),
  ('watermelon', 'fruit', 'SR', array['summer']::text[], false, 0, 0),
  ('makuwa', 'fruit', 'R', array['summer']::text[], false, 0, 0),
  ('shirouri', 'fruit', 'R', array['summer']::text[], false, 0, 0),
  ('hozuki', 'fruit', 'SR', array['summer']::text[], false, 0, 0),
  ('takenoko', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('warabi', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('zenmai', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('kogomi', 'sansai', 'UR', array['spring']::text[], true, 0, 0),
  ('taranome', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('fukinotou', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('udo', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('tsukushi', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('yomogi', 'sansai', 'UR', array['spring']::text[], true, 0, 0),
  ('seri', 'sansai', 'R', array['winter']::text[], true, 0, 0),
  ('gyoja', 'sansai', 'UR', array['spring']::text[], true, 0, 0),
  ('ashitaba', 'sansai', 'R', array['spring']::text[], true, 0, 0),
  ('koshiabura', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('nobiru', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('mizuna_sansai', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('junsai', 'sansai', 'UR', array['summer']::text[], false, 0, 0),
  ('nazuna', 'sansai', 'R', array['spring']::text[], true, 0, 0),
  ('tsuwabuki', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
  ('yomena', 'sansai', 'UR', array['spring']::text[], false, 0, 0),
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
  ('basil', 'herb', 'R', array['summer']::text[], true, 0, 0),
  ('mint', 'herb', 'N', array['summer']::text[], false, 0, 0),
  ('pakuchi', 'herb', 'N', array['spring']::text[], true, 0, 0),
  ('rosemary', 'herb', 'UR', array['all']::text[], false, 0, 0),
  ('thyme', 'herb', 'R', array['spring','summer']::text[], false, 0, 0),
  ('dill', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('oregano', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('sage', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('lemongrass', 'herb', 'SR', array['summer']::text[], false, 0, 0),
  ('chive', 'herb', 'R', array['spring']::text[], false, 0, 0),
  ('chervil', 'herb', 'N', array['spring']::text[], false, 0, 0),
  ('tarragon', 'herb', 'R', array['summer']::text[], false, 0, 0),
  ('laurel', 'herb', 'UR', array['all']::text[], false, 0, 0),
  ('daizu', 'mame', 'SR', array['autumn']::text[], false, 0, 0),
  ('azuki', 'mame', 'SR', array['autumn']::text[], false, 0, 0),
  ('hiyokomame', 'mame', 'SR', array['summer']::text[], false, 0, 0),
  ('lentil', 'mame', 'SR', array['summer']::text[], false, 0, 0),
  ('peanut', 'mame', 'SR', array['autumn']::text[], false, 0, 0),
  ('ryokuto', 'mame', 'R', array['summer']::text[], false, 0, 0),
  ('hanamame', 'mame', 'SR', array['autumn']::text[], false, 0, 0)
on conflict (id) do update set region = excluded.region, rarity = excluded.rarity, season = excluded.season, green = excluded.green, vc = excluded.vc, car = excluded.car;

-- アップデートで地域を公開するとき（例：和の野菜）：
-- update public.vl_regions set released = true where id = 'wa';
