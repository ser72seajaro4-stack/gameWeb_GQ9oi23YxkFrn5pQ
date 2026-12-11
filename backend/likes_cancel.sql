-- PLAYROOM：いいねをもう一度押すと取り消せるようにする（2026-12-10）
-- Supabase の SQL Editor に全部貼って Run。何回実行しても大丈夫。いちばん下が「OK」ならOK
create or replace function public.remove_game_like(p_game_id text,p_session_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$ declare total bigint; begin delete from public.game_likes where game_id=p_game_id and session_id=p_session_id; select count(*) into total from public.game_likes where game_id=p_game_id; return jsonb_build_object('game_id',p_game_id,'like_count',total); end; $$;
revoke all on function public.remove_game_like(text,uuid) from public;
grant execute on function public.remove_game_like(text,uuid) to anon,authenticated;
select case when has_function_privilege('anon','public.remove_game_like(text,uuid)','execute') then 'OK' else 'NG' end as 結果;
