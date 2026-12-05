-- Confidentialité : les admins ne lisent plus les cartes hors événement.
-- Pour le Ringer d'un membre, ils ne reçoivent que le meilleur score retenu par trou et sa date.
drop policy if exists personal_round_scores_select_ringer on public.personal_round_scores;
drop policy if exists personal_rounds_select_ringer on public.personal_rounds;

create or replace function public.ringer_card_best(p_ringer uuid)
returns table (hole int, strokes int, played_on date)
language sql stable security definer set search_path to 'public' as $$
  select distinct on (s.hole) s.hole::int, s.strokes::int, p.played_on
  from ringers r
  join personal_rounds p
    on p.player_id = r.player_id and p.course_id = r.course_id
   and p.count_ringer and p.played_on between r.start_date and r.end_date
  join personal_round_scores s on s.round_id = p.id
  where r.id = p_ringer and public.can_manage_ringer(r.player_id)
  order by s.hole, s.strokes, p.played_on;
$$;
revoke all on function public.ringer_card_best(uuid) from public, anon;
grant execute on function public.ringer_card_best(uuid) to authenticated;
