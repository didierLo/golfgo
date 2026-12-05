// Cartes qui entrent dans un Ringer (même parcours, dans la période) :
//   - les cartes hors événement dont la case « Compter pour mon Ringer » est cochée ;
//   - les cartes d'événement du joueur, comptées par défaut (case décochée = événement noté dans ringers.excluded_cards).

import { createClient } from '@/lib/supabase/client'
import type { RingerRound } from './ringerCard'

type RingerRef = { id: string; player_id: string; course_id: string; start_date: string; end_date: string }

/** Date d'un événement telle qu'on la lit en Belgique (AAAA-MM-JJ). */
export const eventDay = (startsAt: string) => new Date(startsAt).toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' })

export async function loadRingerRounds(ringer: RingerRef, myPlayerId: string): Promise<RingerRound[]> {
  const [free, events] = await Promise.all([loadFreeRounds(ringer, myPlayerId), loadEventRounds(ringer)])
  return [...free, ...events]
}

async function loadFreeRounds(ringer: RingerRef, myPlayerId: string): Promise<RingerRound[]> {
  const supabase = createClient()

  // Ringer d'un autre joueur (admin) : ses cartes restent privées, on ne reçoit que le meilleur par trou
  if (ringer.player_id !== myPlayerId) {
    const { data, error } = await supabase.rpc('ringer_card_best', { p_ringer: ringer.id })
    if (error) throw error
    return ((data ?? []) as { hole: number; strokes: number; played_on: string }[])
      .map(r => ({ date: r.played_on, holes: { [r.hole]: r.strokes } }))
  }

  const { data, error } = await supabase.from('personal_rounds')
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

async function loadEventRounds(ringer: RingerRef): Promise<RingerRound[]> {
  const supabase = createClient()
  const [{ data: own, error: e1 }, { data: events, error: e2 }] = await Promise.all([
    supabase.from('ringers').select('excluded_cards').eq('id', ringer.id).single(),
    supabase.from('events').select('id, starts_at, competition_formats(team_format)').eq('course_id', ringer.course_id),
  ])
  if (e1) throw e1
  if (e2) throw e2

  const excluded = new Set<string>(own?.excluded_cards ?? [])
  const dates = new Map<string, string>()
  for (const ev of (events ?? []) as any[]) {
    // Balle d'équipe (foursome, scramble…) : le score n'est pas celui du joueur
    const format = ev.competition_formats?.team_format
    if (format === 'team2' || format === 'team3_4' || excluded.has(ev.id)) continue
    const day = eventDay(ev.starts_at)
    if (day >= ringer.start_date && day <= ringer.end_date) dates.set(ev.id, day)
  }
  if (dates.size === 0) return []

  const { data, error } = await supabase.from('scores').select('event_id, hole, strokes')
    .eq('player_id', ringer.player_id).in('event_id', [...dates.keys()])
  if (error) throw error
  const rounds = new Map<string, RingerRound>()
  for (const s of (data ?? []) as { event_id: string; hole: number; strokes: number | null }[]) {
    if (!s.strokes) continue
    const round = rounds.get(s.event_id) ?? { date: dates.get(s.event_id)!, holes: {} }
    round.holes[s.hole] = s.strokes
    rounds.set(s.event_id, round)
  }
  return [...rounds.values()]
}
