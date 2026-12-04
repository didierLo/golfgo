-- Ringer Score (Eclectic) personnel : seule la définition du Ringer est stockée.
-- Les meilleurs scores sont recalculés à partir des cartes (personal_rounds + scores d'événements).
create table if not exists public.ringers (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players(id) on delete cascade,
  course_id uuid not null references public.courses(id),
  name text,
  start_date date not null,
  end_date date not null,
  excluded_cards text[] not null default '{}',   -- cartes décochées par le joueur
  created_at timestamptz not null default now(),
  constraint ringers_dates check (end_date >= start_date)
);
create index if not exists ringers_player_idx on public.ringers(player_id);

alter table public.ringers enable row level security;
revoke all on public.ringers from anon;
grant select, insert, update, delete on public.ringers to authenticated;

create policy ringers_select on public.ringers for select to authenticated
  using (player_id = (select auth_player_id()));
create policy ringers_insert on public.ringers for insert to authenticated
  with check (player_id = (select auth_player_id()));
create policy ringers_update on public.ringers for update to authenticated
  using (player_id = (select auth_player_id())) with check (player_id = (select auth_player_id()));
create policy ringers_delete on public.ringers for delete to authenticated
  using (player_id = (select auth_player_id()));
