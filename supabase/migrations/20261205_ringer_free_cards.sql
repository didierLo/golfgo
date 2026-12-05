-- Cartes hors événement comptées dans le Ringer (case à cocher). Peut être exécuté plusieurs fois.
alter table public.personal_rounds add column if not exists count_ringer boolean not null default false;

-- Les admins ne voient QUE les cartes cochées qui entrent dans un Ringer (même parcours, dans la période)
drop policy if exists personal_rounds_select_ringer on public.personal_rounds;
create policy personal_rounds_select_ringer on public.personal_rounds for select to authenticated
using (
  count_ringer
  and public.can_manage_ringer(player_id)
  and exists (
    select 1 from public.ringers r
    where r.player_id = personal_rounds.player_id
      and r.course_id = personal_rounds.course_id
      and personal_rounds.played_on between r.start_date and r.end_date
  )
);

drop policy if exists personal_round_scores_select_ringer on public.personal_round_scores;
create policy personal_round_scores_select_ringer on public.personal_round_scores for select to authenticated
using (exists (select 1 from public.personal_rounds p where p.id = personal_round_scores.round_id));
