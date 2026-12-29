-- 0018: resolve tournament labels from Auth metadata when profile names are missing or UUID-like.
begin;

create or replace function public.get_tournament_player_names(p_user_ids uuid[])
returns table(id uuid, username text, display_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select
    u.id,
    coalesce(
      nullif(trim(p.username), ''),
      nullif(trim(u.raw_user_meta_data->>'username'), ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), '')
    ) as username,
    coalesce(
      case
        when nullif(trim(p.display_name), '') is not null
         and trim(p.display_name) !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         and trim(p.display_name) !~* '^[0-9a-f]{8}$'
        then trim(p.display_name)
      end,
      case
        when nullif(trim(u.raw_user_meta_data->>'display_name'), '') is not null
         and trim(u.raw_user_meta_data->>'display_name') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         and trim(u.raw_user_meta_data->>'display_name') !~* '^[0-9a-f]{8}$'
        then trim(u.raw_user_meta_data->>'display_name')
      end,
      nullif(trim(p.username), ''),
      nullif(trim(u.raw_user_meta_data->>'username'), ''),
      nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
      '選手'
    ) as display_name
  from auth.users u
  left join public.profiles p on p.id = u.id
  where u.id = any(coalesce(p_user_ids, array[]::uuid[]));
$$;

revoke all on function public.get_tournament_player_names(uuid[]) from public, anon;
grant execute on function public.get_tournament_player_names(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
