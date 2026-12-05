// Cartes hors événement (case « Compter pour mon Ringer » cochée) qui entrent dans un Ringer.

import { createClient } from '@/lib/supabase/client'
import type { RingerRound } from './ringerCard'

export async function loadRingerRounds(
  ringer: { player_id: string; course_id: string; start_date: string; end_date: string },
): Promise<RingerRound[]> {
  const { data, error } = await createClient().from('personal_rounds')
    .select('id, played_on, personal_round_scores(hole, strokes)')
    .eq('player_id', ringer.player_id).eq('course_id', ringer.course_id).eq('count_ringer', true)
    .gte('played_on', ringer.start_date).lte('played_on', ringer.end_date)
    .order('played_on')
  if (error) throw error
  return ((data ?? []) as any[]).map(r => ({
    date: r.played_on,
    holes: Object.fromEntries(r.personal_round_scores.map((s: any) => [s.hole, s.strokes])),
  }))
}
