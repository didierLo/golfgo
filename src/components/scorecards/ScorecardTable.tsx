'use client'
import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { ScorecardCell } from './ScorecardCell'
import type { Hole, ScoreMap } from './scorecard-types'
import { strokesReceived, getStablefordPoints } from '@/lib/golf/scoring/stableford'

// ScorecardTable n'a besoin que de id + phcp — reste volontairement minimal pour accepter
// aussi bien un Player réel qu'une "carte d'équipe virtuelle" (team2/team3_4) ou un PrintPlayer.
export type ScoreEntrant = { id: string; phcp: number }

type Props = {
  holes: Hole[]
  // 1 joueur = saisie individuelle OU carte d'équipe partagée (team2/team3_4 : passer un "joueur virtuel"
  //   dont l'id = joueur ancre et le phcp = phcp d'équipe — cf. composeCards)
  // 2 joueurs = 4BBB : chacun sa balle, vue groupée avec meilleure balle surlignée
  players: ScoreEntrant[]
  scores: ScoreMap
  setScores: React.Dispatch<React.SetStateAction<ScoreMap>>
  eventFormat: 'stroke' | 'stableford'
  readOnly?: boolean
  // Joueurs dont la carte est déjà envoyée : leurs cases passent en lecture seule,
  // les autres joueurs de la même carte (4BBB) restent modifiables
  lockedIds?: string[]
}

function holeValues(player: ScoreEntrant, hole: Hole, scores: ScoreMap, card: Hole[]) {
  const brut = scores[player.id]?.[hole.hole_number] ?? null
  if (brut == null) return { brut: null as number | null, net: null as number | null, pts: null as number | null }
  const recv = strokesReceived(player.phcp, hole.stroke_index, card)
  const net  = brut - recv
  const pts  = getStablefordPoints(brut, hole.par, recv)
  return { brut, net, pts }
}

function subtotals(holesList: Hole[], player: ScoreEntrant, scores: ScoreMap, card: Hole[]) {
  let parSum = 0, brutSum = 0, netSum = 0, ptsSum = 0, count = 0
  holesList.forEach(h => {
    parSum += h.par
    const { brut, net, pts } = holeValues(player, h, scores, card)
    if (brut != null) { brutSum += brut; netSum += net!; ptsSum += pts!; count++ }
  })
  return { parSum, brutSum: count ? brutSum : null, netSum: count ? netSum : null, ptsSum: count ? ptsSum : null }
}

// Sous-total "meilleure balle" (4BBB) : le meilleur des 2 scores du trou
// (Stb le plus haut en stableford, Net le plus bas en stroke-play)
function bestBallSubtotal(holesList: Hole[], players: ScoreEntrant[], scores: ScoreMap, isStableford: boolean, card: Hole[]) {
  let parSum = 0, sum = 0, count = 0
  holesList.forEach(h => {
    parSum += h.par
    const vals = players.map(p => holeValues(p, h, scores, card)).filter(v => v.brut != null)
    if (!vals.length) return
    const best = isStableford ? Math.max(...vals.map(v => v.pts!)) : Math.min(...vals.map(v => v.net!))
    sum += best; count++
  })
  return { parSum, sum: count ? sum : null }
}

export default function ScorecardTable({ holes, players, scores, setScores, eventFormat, readOnly = false, lockedIds = [] }: Props) {
  const lockedKey = lockedIds.join('|')
  const locked = useMemo(() => new Set(lockedKey ? lockedKey.split('|') : []), [lockedKey])
  const t = useTranslations()
  const isStableford = eventFormat === 'stableford'
  const isPair        = players.length === 2 // 4BBB
  const front9 = holes.filter(h => h.hole_number <= 9)
  const back9  = holes.filter(h => h.hole_number > 9)

  function updateScore(pid: string, hole: number, delta: number, par: number) {
    if (readOnly || locked.has(pid)) return
    setScores((prev: ScoreMap) => {
      // Trou vide : on part du par (− = par-1, + = par+1, toucher le chiffre = par)
      const current = prev[pid]?.[hole] ?? par
      return { ...prev, [pid]: { ...prev[pid], [hole]: Math.max(1, current + delta) } }
    })
  }

  const subs = useMemo(() => players.map(p => ({
    out: subtotals(front9, p, scores, holes), in: subtotals(back9, p, scores, holes), tot: subtotals(holes, p, scores, holes),
  })), [front9, back9, holes, players, scores])

  const bestSubs = useMemo(() => isPair ? {
    out: bestBallSubtotal(front9, players, scores, isStableford, holes),
    in:  bestBallSubtotal(back9, players, scores, isStableford, holes),
    tot: bestBallSubtotal(holes, players, scores, isStableford, holes),
  } : null, [isPair, front9, back9, holes, players, scores, isStableford])

  return (
    <>
    <div className="overflow-x-auto -mx-4 px-4">
      {readOnly && <p className="text-[11px] text-slate-400 mb-2 italic">{t('scorecards.readOnly')}</p>}
      <table className="border-collapse text-[13px] w-full">
        <thead>
          <tr className="text-[11px] text-slate-500 border-b border-white/40">
            <th className="py-2.5 text-center font-semibold text-slate-700 w-10">{t('scoring.hole')}</th>
            <th className="py-2.5 text-center font-semibold w-10">Par</th>
            <th className="py-2.5 text-center font-semibold w-12">SI</th>
            <th className="py-2.5 text-center font-semibold w-4" />
            <th className="py-2.5 text-center font-semibold" colSpan={3}>Score</th>
            <th className="py-2.5 text-center font-semibold w-12">{t('scoring.gross')}</th>
            <th className="py-2.5 text-center font-semibold w-12">{t('scoring.net')}</th>
            <th className="py-2.5 text-center font-semibold w-12">Stb</th>
          </tr>
        </thead>
        <tbody>
          {front9.map(h => (
            <HoleBlock key={h.hole_number} h={h} card={holes} players={players} scores={scores}
              onUpdate={updateScore} isStableford={isStableford} readOnly={readOnly} locked={locked} />
          ))}
          <SubtotalBlock label="OUT" players={players} subs={subs.map(s => s.out)} bestSub={bestSubs?.out}
            isStableford={isStableford} count={front9.length} />
          {back9.map(h => (
            <HoleBlock key={h.hole_number} h={h} card={holes} players={players} scores={scores}
              onUpdate={updateScore} isStableford={isStableford} readOnly={readOnly} locked={locked} />
          ))}
          <SubtotalBlock label="IN" players={players} subs={subs.map(s => s.in)} bestSub={bestSubs?.in}
            isStableford={isStableford} count={back9.length} />
          <SubtotalBlock label="TOT" players={players} subs={subs.map(s => s.tot)} bestSub={bestSubs?.tot}
            isStableford={isStableford} count={holes.length} isTot />
        </tbody>
      </table>
    </div>
    <RunningTotals players={players} subs={subs.map(s => s.tot)} bestSub={bestSubs?.tot}
      isStableford={isStableford} holes={holes} scores={scores} />
    </>
  )
}

// ─── RunningTotals — totaux Brut / Net / Stb mis à jour au fil de la saisie ─────
// Barre fixe en bas de l'écran : reste visible pendant qu'on défile les 18 trous.

function RunningTotals({ players, subs, bestSub, isStableford, holes, scores }: {
  players: ScoreEntrant[]
  subs: { brutSum: number | null; netSum: number | null; ptsSum: number | null }[]
  bestSub?: { sum: number | null } | null
  isStableford: boolean
  holes: Hole[]
  scores: ScoreMap
}) {
  const t = useTranslations()
  const isPair = players.length === 2
  const played = (p: ScoreEntrant) => holes.filter(h => scores[p.id]?.[h.hole_number] != null).length
  const val = (v: number | null) => (v == null ? '–' : v)
  const Cell = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div className="flex flex-col items-center min-w-[3.5rem]">
      <span className="text-[10px] uppercase tracking-wide text-slate-500">{label}</span>
      <span className="text-[17px] font-black text-slate-900 leading-tight">{value}</span>
    </div>
  )
  return (
    <>
    <div className="h-20" aria-hidden />
    <div className="fixed bottom-[68px] sm:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md print:hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur px-3 py-2">
      {players.map((p, i) => (
        <div key={p.id} className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500 w-14 shrink-0">
            {isPair ? `J${i + 1} ` : ''}<span className="text-slate-400">{played(p)}/{holes.length}</span>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <Cell label={t('scoring.gross')} value={val(subs[i].brutSum)} />
            <Cell label={t('scoring.net')} value={val(subs[i].netSum)} />
            <Cell label="Stb" value={val(subs[i].ptsSum)} />
          </div>
        </div>
      ))}
      {isPair && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 mt-1 pt-1">
          <span className="text-[11px] text-slate-500">{t('scoring.bestBall')}</span>
          <Cell label={isStableford ? 'Stb' : t('scoring.net')} value={val(bestSub?.sum ?? null)} />
        </div>
      )}
    </div>
    </>
  )
}

// ─── HoleBlock — 1 ligne (individuel / carte d'équipe partagée) ou 2 lignes (4BBB) ──

type HoleBlockProps = {
  card: Hole[]          // tous les trous du parcours (répartition des coups reçus)
  h: Hole
  players: ScoreEntrant[]
  scores: ScoreMap
  onUpdate: (pid: string, hole: number, delta: number, par: number) => void
  isStableford: boolean
  readOnly: boolean
  locked: Set<string>
}

function HoleBlock({ h, card, players, scores, onUpdate, isStableford, readOnly, locked }: HoleBlockProps) {
  const rows = players.map(p => ({ player: p, ...holeValues(p, h, scores, card) }))
  const isPair = players.length === 2
  const bothEntered = isPair && rows[0].brut != null && rows[1].brut != null
  const bestIdx = isPair
    ? (isStableford
        ? (rows[0].pts ?? -Infinity) >= (rows[1].pts ?? -Infinity) ? 0 : 1
        : (rows[0].net ?? Infinity) <= (rows[1].net ?? Infinity) ? 0 : 1)
    : 0

  return (
    <>
      {rows.map((row, i) => {
        const recv = strokesReceived(row.player.phcp, h.stroke_index, card)
        const isWinner = isPair && bothEntered && i === bestIdx
        return (
          <tr key={row.player.id}
            className={`border-b ${i === rows.length - 1 ? 'border-white/30' : 'border-white/10'} hover:bg-white/30 transition-colors ${isWinner ? 'bg-[#EAF3DE]/60' : ''}`}>
            {i === 0 && (
              <>
                <td rowSpan={rows.length} className="py-2 text-center font-black text-slate-800 text-[13px] pl-3 align-middle">{h.hole_number}</td>
                <td rowSpan={rows.length} className="py-2 text-center text-slate-600 text-[13px] align-middle">{h.par}</td>
                <td rowSpan={rows.length} className="py-2 text-center text-slate-500 text-[12px] align-middle">{h.stroke_index}</td>
              </>
            )}
            <td className="py-1 text-center text-[13px] font-black text-black w-4">{'*'.repeat(recv)}</td>
            <td className="py-1" colSpan={3}>
              <ScorecardCell
                value={row.brut}
                defaultValue={h.par}
                onDecrement={() => onUpdate(row.player.id, h.hole_number, -1, h.par)}
                onIncrement={() => onUpdate(row.player.id, h.hole_number, +1, h.par)}
                onSetDefault={() => onUpdate(row.player.id, h.hole_number, 0, h.par)}
                readOnly={readOnly || locked.has(row.player.id)}
              />
            </td>
            <td className="py-2 text-center text-slate-600 text-[13px]">{row.brut ?? 0}</td>
            <td className={`py-2 text-center text-[13px] ${isWinner ? 'font-black text-[#3B6D11]' : 'text-slate-600'}`}>{row.net ?? 0}</td>
            <td className={`py-2 text-center text-[13px] ${isWinner ? 'font-black text-[#3B6D11]' : 'text-slate-600'}`}>{row.pts ?? 0}</td>
          </tr>
        )
      })}
    </>
  )
}

// ─── SubtotalBlock ──────────────────────────────────────────────────────────

function SubtotalBlock({ label, players, subs, bestSub, isStableford, count, isTot = false }: {
  label: string
  players: ScoreEntrant[]
  subs: { parSum: number; brutSum: number | null; netSum: number | null; ptsSum: number | null }[]
  bestSub?: { parSum: number; sum: number | null } | null
  isStableford: boolean
  count: number
  isTot?: boolean
}) {
  const t = useTranslations()
  const isPair = players.length === 2
  const bg = isTot ? 'bg-slate-200' : 'bg-slate-100'

  if (!isPair) {
    const s = subs[0]
    return (
      <tr className={`border-b text-[13px] font-bold ${bg}`}>
        <td className="py-2 text-slate-800 text-center pl-3">{label}</td>
        <td className="py-2 text-center">{s.parSum}</td>
        <td className="py-2 text-center text-slate-400 font-normal">{count}</td>
        <td /><td colSpan={3} />
        <td className="py-2 text-center">{s.brutSum ?? ''}</td>
        <td className="py-2 text-center">{s.netSum ?? ''}</td>
        <td className="py-2 text-center">{s.ptsSum ?? ''}</td>
      </tr>
    )
  }

  return (
    <>
      {subs.map((s, i) => (
        <tr key={players[i].id} className={`border-b text-[13px] font-semibold ${bg}`}>
          {i === 0 && <td rowSpan={3} className="py-2 text-slate-800 text-center pl-3 align-middle">{label}</td>}
          {i === 0 && <td rowSpan={3} className="py-2 text-center align-middle">{s.parSum}</td>}
          {i === 0 && <td rowSpan={3} className="py-2 text-center text-slate-400 font-normal align-middle">{count}</td>}
          <td /><td colSpan={3} />
          <td className="py-2 text-center">{s.brutSum ?? ''}</td>
          <td className="py-2 text-center">{s.netSum ?? ''}</td>
          <td className="py-2 text-center">{s.ptsSum ?? ''}</td>
        </tr>
      ))}
      <tr className={`border-b text-[13px] font-black ${isTot ? 'bg-[#DBEAFE]' : 'bg-[#EAF3DE]'}`}>
        <td className="py-2 text-right pr-2 text-[11px] uppercase tracking-wide text-slate-600" colSpan={isStableford ? 9 : 8}>
          {t('scoring.bestBall')}
        </td>
        <td className="py-2 text-center">{bestSub?.sum ?? ''}</td>
        {!isStableford && <td />}
      </tr>
    </>
  )
}