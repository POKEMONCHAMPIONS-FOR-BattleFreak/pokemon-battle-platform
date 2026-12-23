-- 0003: Restrict tournament editing and deletion to the tournament organizer.
begin;

grant delete on public.tournaments to authenticated;

drop policy if exists "organizers delete own tournaments" on public.tournaments;
create policy "organizers delete own tournaments"
on public.tournaments for delete
using (organizer_id = auth.uid());

-- The existing update policy already requires organizer_id = auth.uid()
-- for both the old and new row, so another account cannot edit or transfer ownership.

notify pgrst, 'reload schema';
commit;
