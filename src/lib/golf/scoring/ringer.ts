// Ringer Score (Eclectic) : meilleur score de chaque trou sur l'ensemble des cartes retenues.
// Le Stableford de chaque trou est celui obtenu ce jour-là (handicap de jeu de la carte).

import { getStablefordPoints, strokesReceived, type ScoringHole } from './stableford'

export type RingerCard = {
  key: string                       // « e:<event_id> » ou « p:<round_id> »
  date: string                      // AAAA-MM-JJ
  source: 'event' | 'free'
  title: string
  phcp: number
  strokes: Record<number, number>
}

export type HoleAttempt = { key: string; date: string; strokes: number; pts: number }

export type RingerHole = {
  hole: number
  par: number
  attempts: HoleAttempt[]           // ordre chronologique
  bestPts: HoleAttempt | null       // plus de points ; à égalité moins de coups, puis la plus ancienne
  bestGross: number | null
}

export function cardPoints(card: RingerCard, holes: ScoringHole[]): number {
  return holes.reduce((sum, h) => {
    const s = card.strokes[h.hole_number]
    return s == null ? sum : sum + getStablefordPoints(s, h.par, strokesReceived(card.phcp, h.stroke_index))
  }, 0)
}

export function computeRinger(holes: ScoringHole[], cards: RingerCard[]) {
  const sorted = [...cards].sort((a, b) => a.date.localeCompare(b.date))
  const rows: RingerHole[] = holes.map(h => {
    const attempts: HoleAttempt[] = sorted
      .filter(c => c.strokes[h.hole_number] != null)
      .map(c => {
        const strokes = c.strokes[h.hole_number]
        return {
          key: c.key, date: c.date, strokes,
          pts: getStablefordPoints(strokes, h.par, strokesReceived(c.phcp, h.stroke_index)),
        }
      })
    const bestPts = attempts.reduce<HoleAttempt | null>(
      (best, a) => (!best || a.pts > best.pts || (a.pts === best.pts && a.strokes < best.strokes) ? a : best), null)
    const bestGross = attempts.length ? Math.min(...attempts.map(a => a.strokes)) : null
    return { hole: h.hole_number, par: h.par, attempts, bestPts, bestGross }
  })
  const played = rows.filter(r => r.attempts.length > 0)
  return {
    rows,
    holesPlayed: played.length,
    totalPts: played.reduce((s, r) => s + (r.bestPts?.pts ?? 0), 0),
    totalGross: played.reduce((s, r) => s + (r.bestGross ?? 0), 0),
    totalPar: holes.reduce((s, h) => s + h.par, 0),
  }
}
