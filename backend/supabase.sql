create table if not exists public.game_likes(game_id text not null,session_id uuid not null,created_at timestamptz not null default now(),primary key(game_id,session_id));
alter table public.game_likes enable row level security;
revoke all on public.game_likes from anon,authenticated;
create or replace function public.get_game_like_counts(p_game_ids text[])
returns table(game_id text,like_count bigint) language sql stable security definer set search_path=''
as $$ select ids.game_id,count(gl.session_id)::bigint from unnest(p_game_ids) as ids(game_id) left join public.game_likes gl on gl.game_id=ids.game_id group by ids.game_id; $$;
create or replace function public.add_game_like(p_game_id text,p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare inserted integer:=0; total bigint; begin insert into public.game_likes(game_id,session_id) values(p_game_id,p_session_id) on conflict(game_id,session_id) do nothing; get diagnostics inserted=row_count; select count(*) into total from public.game_likes where game_id=p_game_id; return jsonb_build_object('game_id',p_game_id,'like_count',total,'already_liked',inserted=0); end; $$;
revoke all on function public.get_game_like_counts(text[]) from public;
revoke all on function public.add_game_like(text,uuid) from public;
grant execute on function public.get_game_like_counts(text[]) to anon,authenticated;
grant execute on function public.add_game_like(text,uuid) to anon,authenticated;

-- 2026-12-10：いいねの取り消し（backend/likes_cancel.sql と同じ）
create or replace function public.remove_game_like(p_game_id text,p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare total bigint; begin delete from public.game_likes where game_id=p_game_id and session_id=p_session_id; select count(*) into total from public.game_likes where game_id=p_game_id; return jsonb_build_object('game_id',p_game_id,'like_count',total); end; $$;
revoke all on function public.remove_game_like(text,uuid) from public;
grant execute on function public.remove_game_like(text,uuid) to anon,authenticated;
