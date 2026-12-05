// ===================== TYPES =====================

export type ScoringHole = {
  hole_number: number
  par: number
  stroke_index: number
}

export type ScoringScore = {
  player_id: string
  hole: number
  strokes: number
}

// ===================== HELPERS =====================

/**
 * Strokes received by a player on a specific hole.
 * `card` = tous les trous du parcours (jamais seulement l'aller ou le retour).
 *
 * Parcours 18 trous : phcp=18 → 1 coup par trou ; phcp=20 → +1 sur les SI 1 et 2.
 * Parcours 9 trous  : les coups se répartissent sur 9 trous, dans l'ordre des index
 * du parcours (qu'ils soient notés 1–9 ou 1, 3, 5… 17).
 */
export function strokesReceived(
  phcp: number,
  strokeIndex: number,
  card: ReadonlyArray<{ stroke_index: number }>
): number {
  if (phcp <= 0) return 0
  const nine = card.length === 9
  const size = nine ? 9 : 18
  const rank = nine ? 1 + card.filter(h => h.stroke_index < strokeIndex).length : strokeIndex
  const full = Math.floor(phcp / size)
  const remainder = phcp % size
  return full + (rank <= remainder ? 1 : 0)
}

/**
 * Stableford points for one hole with handicap.
 * net = brut - strokesReceived
 * points: net ≤ par-2 → 4, par-1 → 3, par → 2, par+1 → 1, else → 0
 */
export function getStablefordPoints(
  strokes: number,
  par: number,
  recv: number = 0
): number {
  const net = strokes - recv
  return Math.max(0, par - net + 2)
}

/**
 * Total Stableford points for a player over a set of holes.
 */
export function getStablefordTotal(
  playerId: string,
  phcp: number,
  scores: ScoringScore[],
  holes: ScoringHole[]
): number {
  return holes.reduce((total, h) => {
    const score = scores.find(s => s.player_id === playerId && s.hole === h.hole_number)
    if (!score) return total
    const recv = strokesReceived(phcp, h.stroke_index, holes)
    return total + getStablefordPoints(score.strokes, h.par, recv)
  }, 0)
}

/**
 * Total brut (gross strokes) for a player over a set of holes.
 */
export function getBrutTotal(
  playerId: string,
  scores: ScoringScore[],
  holes: ScoringHole[]
): number {
  return holes.reduce((total, h) => {
    const score = scores.find(s => s.player_id === playerId && s.hole === h.hole_number)
    return score ? total + score.strokes : total
  }, 0)
}

/**
 * Total net strokes for a player over a set of holes.
 */
export function getNetTotal(
  playerId: string,
  phcp: number,
  scores: ScoringScore[],
  holes: ScoringHole[]
): number {
  return holes.reduce((total, h) => {
    const score = scores.find(s => s.player_id === playerId && s.hole === h.hole_number)
    if (!score) return total
    const recv = strokesReceived(phcp, h.stroke_index, holes)
    return total + (score.strokes - recv)
  }, 0)
}

/**
 * Handicap de parcours NON arrondi (WHS 6.1).
 *
 * Départ 9 trous (par < 45) : moitié de l'index (arrondie au dixième), slope,
 * puis SSS 9 trous − par 9 trous. Certaines fiches donnent la SSS sur 18 trous
 * pour un par de 9 trous (ex. 57,9 pour un par 27) : elle est alors divisée par 2.
 */
export function rawCourseHandicap(
  whs: number,
  slope: number,
  courseRating: number,
  parTotal: number
): number {
  const nine = parTotal > 0 && parTotal < 45
  if (!nine) return whs * (slope / 113) + courseRating - parTotal
  const halfIndex = Math.round(whs * 5) / 10
  const rating = courseRating >= 45 ? courseRating / 2 : courseRating
  return halfIndex * (slope / 113) + rating - parTotal
}

/**
 * Computing Playing Handicap from WHS index + tee info.
 */
export function computePhcp(
  whs: number,
  slope: number,
  courseRating: number,
  parTotal: number
): number {
  return Math.round(rawCourseHandicap(whs, slope, courseRating, parTotal))
}
