// « Mon Ringer Score » : une seule carte, toujours à jour. Pour chaque trou on garde le meilleur
// score et la date à laquelle il a été réalisé. Règles de saisie :
//   - trou vide : − et + sont libres, la date est celle de la partie ;
//   - trou déjà noté : seul − est actif (amélioration, nouvelle date) ; + ne sert qu'à revenir en arrière ;
//   - mode correction : tout est modifiable et la date d'origine est conservée.

// h = anciens meilleurs scores remplacés (historique par trou)
export type SavedHole = { s: number; d: string; h?: { s: number; d: string }[] }
export type RingerRound = { date: string; holes: Record<number, number> }
export type SavedHoles = Record<string, SavedHole>
// d absent = « date de la partie » ; null = trou effacé (mode correction)
// fresh = trou effacé puis réencodé : l'ancien score et son ancienne date ne comptent plus
export type Draft = Record<number, { s: number; d?: string; fresh?: boolean } | null>

const MAX_STROKES = 20

const isErased = (draft: Draft, hole: number) => hole in draft && (draft[hole] === null || !!draft[hole]?.fresh)

export function effective(saved: SavedHoles, draft: Draft, hole: number, playDate: string): SavedHole | null {
  if (!(hole in draft)) return saved[hole] ?? null
  const d = draft[hole]
  return d ? { s: d.s, d: d.d ?? playDate } : null
}

export function canIncrease(saved: SavedHoles, draft: Draft, hole: number, fix: boolean): boolean {
  const before = isErased(draft, hole) ? undefined : saved[hole]
  const cur = hole in draft ? draft[hole] : before
  if (cur && cur.s >= MAX_STROKES) return false
  if (!before || fix) return true
  return !!cur && cur.s < before.s
}

/** delta = -1, +1, ou 0 (toucher le par grisé d'un trou vide). */
export function applyStep(saved: SavedHoles, draft: Draft, hole: number, par: number, delta: number, fix: boolean): Draft {
  if (delta > 0 && !canIncrease(saved, draft, hole, fix)) return draft
  const fresh = isErased(draft, hole)
  const before = fresh ? undefined : saved[hole]
  const cur = hole in draft ? draft[hole] : before
  const s = Math.min(MAX_STROKES, Math.max(1, (cur?.s ?? par) + delta))
  if (cur && s === cur.s) return draft
  const next = { ...draft }
  const keptDate = fix ? (draft[hole]?.d ?? before?.d) : undefined
  // revenu au score enregistré (ou au-dessus, hors correction) : plus de changement sur ce trou
  if (before && (fix ? s === before.s && keptDate === before.d : s >= before.s)) delete next[hole]
  else next[hole] = { s, ...(keptDate ? { d: keptDate } : {}), ...(fresh ? { fresh } : {}) }
  return next
}

export function mergeDraft(saved: SavedHoles, draft: Draft, playDate: string): SavedHoles {
  const out: SavedHoles = { ...saved }
  for (const key of Object.keys(draft)) {
    const value = draft[Number(key)]
    if (!value) { delete out[key]; continue }
    const old = value.fresh ? undefined : saved[key]
    // amélioration (date non reprise) : l'ancien score entre dans l'historique ; correction : il est remplacé
    const improved = !!old && value.d === undefined && value.s < old.s
    const h = improved ? [...(old.h ?? []), { s: old.s, d: old.d }] : old?.h
    out[key] = { s: value.s, d: value.d ?? playDate, ...(h?.length ? { h } : {}) }
  }
  return out
}

/** Ce qu'affiche la carte : le meilleur entre la saisie directe et les cartes comptées (à égalité, la plus ancienne). */
export function combineHoles(manual: SavedHoles, rounds: RingerRound[]) {
  const holes: SavedHoles = { ...manual }
  const fromCard = new Set<number>()
  for (const r of rounds) {
    for (const [key, s] of Object.entries(r.holes)) {
      const cur = holes[key]
      if (!cur || s < cur.s || (s === cur.s && r.date < cur.d)) {
        holes[key] = { s, d: r.date }
        fromCard.add(Number(key))
      }
    }
  }
  return { holes, fromCard }
}

/** Historique par trou : un score par date (le meilleur du jour), dates les plus récentes d'abord. */
export function holeHistory(manual: SavedHoles, rounds: RingerRound[]) {
  const rows: Record<number, { best: number; byDate: Record<string, number> }> = {}
  const dates = new Set<string>()
  const add = (hole: number, date: string, s: number) => {
    const row = (rows[hole] ??= { best: s, byDate: {} })
    row.best = Math.min(row.best, s)
    row.byDate[date] = Math.min(row.byDate[date] ?? s, s)
    dates.add(date)
  }
  for (const [key, v] of Object.entries(manual)) for (const x of [...(v.h ?? []), v]) add(Number(key), x.d, x.s)
  for (const r of rounds) for (const [key, s] of Object.entries(r.holes)) add(Number(key), r.date, s)
  return { dates: [...dates].sort().reverse(), rows }
}

export function scoreColor(strokes: number, par: number): string {
  const diff = strokes - par
  if (diff <= -3) return 'bg-[#E6B325] text-black'        // albatros
  if (diff === -2) return 'bg-[#0C447C] text-white'       // eagle
  if (diff === -1) return 'bg-sky-200 text-slate-900'     // birdie
  if (diff === 0) return 'bg-green-300 text-slate-900'    // par
  if (diff === 1) return 'bg-yellow-200 text-slate-900'   // bogey
  if (diff === 2) return 'bg-orange-400 text-black'       // double bogey
  return 'bg-red-600 text-white'
}
