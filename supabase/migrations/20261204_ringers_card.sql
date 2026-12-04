-- Mon Ringer Score : la carte (meilleur score + date par trou) est stockée dans le Ringer,
-- et les admins d'un groupe peuvent la tenir pour leurs membres. Peut être exécuté plusieurs fois.
alter table public.ringers
  add column if not exists holes jsonb not null default '{}'::jsonb,
  add column if not exists tee_id uuid references public.course_tees(id) on delete set null,
  add column if not exists playing_handicap integer;

-- Le joueur lui-même, ou un admin d'un des groupes dont il est membre
create or replace function public.can_manage_ringer(pid uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select pid = public.auth_player_id()
      or exists (select 1 from groups_players gp where gp.player_id = pid and public.is_group_owner(gp.group_id));
$$;
revoke all on function public.can_manage_ringer(uuid) from public, anon;
grant execute on function public.can_manage_ringer(uuid) to authenticated;

drop policy if exists ringers_select on public.ringers;
drop policy if exists ringers_insert on public.ringers;
drop policy if exists ringers_update on public.ringers;
drop policy if exists ringers_delete on public.ringers;

create policy ringers_select on public.ringers for select to authenticated using (public.can_manage_ringer(player_id));
create policy ringers_insert on public.ringers for insert to authenticated with check (public.can_manage_ringer(player_id));
create policy ringers_update on public.ringers for update to authenticated
  using (public.can_manage_ringer(player_id)) with check (public.can_manage_ringer(player_id));
create policy ringers_delete on public.ringers for delete to authenticated using (public.can_manage_ringer(player_id));
