'use client'

import { useEffect, useState, useRef } from 'react'
import toast from 'react-hot-toast'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import ScorecardTable from '@/components/scorecards/ScorecardTable'
import type { ScoreEntrant } from '@/components/scorecards/ScorecardTable'
import Leaderboard, { type RankingLine } from '@/components/scorecards/Leaderboard'
import { useGroupRole } from '@/lib/hooks/useGroupRole'
import { useEventScoring } from '@/lib/hooks/useEventScoring'
import { getTeamGroups, cardEntrants } from '@/lib/golf/scorecards/composeCards'
import { computePhcp, findDefaultTee } from '@/components/scorecards/scorecard-types'
import type { Hole, TeeInfo, Player, ScoreMap } from '@/components/scorecards/scorecard-types'
import { useTranslations, useLocale } from 'next-intl'
import * as Sentry from '@sentry/nextjs'

const supabase = createClient()

type EventOption = { id: string; title: string; starts_at: string }
type Tab = 'scorecards' | 'leaderboard'

// ── Bouton icône compact ──────────────────────────────────────────────────────
function IconBtn({ onClick, href, title, disabled, color, children }: {
  onClick?: () => void; href?: string; title: string
  disabled?: boolean; color?: 'blue'; children: React.ReactNode
}) {
  const base = `w-9 h-9 flex items-center justify-center rounded-xl border text-[16px] transition-colors shrink-0`
  const cls = disabled
    ? `${base} border-slate-200 text-slate-300 bg-slate-50 cursor-not-allowed`
    : color === 'blue'
      ? `${base} border-[#185FA5] bg-[#185FA5] text-white hover:bg-[#0C447C]`
      : `${base} border-slate-200 text-slate-600 hover:bg-slate-50`
  if (href) return (
    <a href={disabled ? undefined : href} target="_blank" rel="noopener noreferrer"
      title={title} className={cls} style={disabled ? { pointerEvents: 'none' } : {}}>
      {children}
    </a>
  )
  return <button type="button" onClick={onClick} disabled={disabled} title={title} className={cls}>{children}</button>
}

function EventPill({ events, selectedId, onSelect }: {
  events: EventOption[]; selectedId: string; onSelect: (id: string) => void
}) {
  const t      = useTranslations()
  const locale = useLocale()
  const selected = events.find(e => e.id === selectedId)
  const [open, setOpen] = useState(false)
  if (events.length === 0) return null
  return (
    <div className="relative">
      <button onClick={() => setOpen(v => !v)}
        className="flex items-center gap-2 bg-white/80 border border-white/60 rounded-full pl-3 pr-2.5 py-1.5 shadow-sm hover:bg-white transition-all"
        style={{ backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
        <span className="text-[12px] font-semibold text-slate-800 leading-none truncate max-w-[200px]">
          {selected?.title ?? '—'}
        </span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}>
          <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute top-full left-0 mt-2 w-64 bg-white border border-slate-200/80 rounded-2xl shadow-xl py-2 z-50 overflow-hidden">
            <div className="px-4 pt-2 pb-2 border-b border-slate-100">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('results.changeEvent')}</span>
            </div>
            <div className="max-h-60 overflow-y-auto py-1">
              {events.map(e => {
                const isSelected = e.id === selectedId
                const past = new Date(e.starts_at) < new Date()
                return (
                  <button key={e.id} onClick={() => { onSelect(e.id); setOpen(false) }}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50 transition-colors ${isSelected ? 'bg-blue-50/60' : ''}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-slate-900 truncate">{e.title}</p>
                      <p className="text-[11px] text-slate-400">
                        {new Date(e.starts_at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}
                        {past && <span className="ml-1 text-slate-300">· {t('results.past')}</span>}
                      </p>
                    </div>
                    {isSelected && (
                      <svg width="13" height="13" viewBox="0 0 12 12" fill="none" className="text-[#185FA5] shrink-0">
                        <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function fallbackHoles(): Hole[] {
  return Array.from({ length: 18 }, (_, i) => ({
    hole_number: i + 1, par: [4,4,3,5,4,4,3,4,5][i % 9], stroke_index: i + 1,
  }))
}

const POLL_INTERVAL_MS = 30_000

export default function ResultsPage() {
  const params  = useParams()
  const groupId = params.id      as string
  const eventId = params.eventId as string
  const router  = useRouter()
  const t       = useTranslations()
  const locale  = useLocale()

  const { role, loading: roleLoading } = useGroupRole(groupId)
  const isOwner = role === 'owner'

  const [tab,            setTab]            = useState<Tab>('leaderboard')
  const [events,         setEvents]         = useState<EventOption[]>([])
  const [selectedId,     setSelectedId]     = useState(eventId)
  const [loading,        setLoading]        = useState(true)
  const [holes,          setHoles]          = useState<Hole[]>([])
  const [players,        setPlayers]        = useState<Player[]>([])
  const [flights,        setFlights]        = useState<Player[][]>([])
  const [scores,         setScores]         = useState<ScoreMap>({})
  const [scorecardId,    setScorecardId]    = useState<string | null>(null)
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null)
  const [savingSc,       setSavingSc]       = useState(false)
  const [saveMsgSc,      setSaveMsgSc]      = useState('')
  const [lastRefresh,    setLastRefresh]    = useState<Date | null>(null)
  const [ranking,        setRanking]        = useState<RankingLine[]>([])

  // Formule/équipe/%HCP centralisés — se rafraîchit automatiquement au retour de focus sur l'onglet
  const eventScoring = useEventScoring(selectedId)
  const { eventFormat, teamFormat, hcpRule } = eventScoring

  const scIdRef     = useRef<string | null>(null)
  const playersRef  = useRef<Player[]>([])
  const selectedRef = useRef(selectedId)
  const scoresRef   = useRef<ScoreMap>({})
  const pollTimer   = useRef<ReturnType<typeof setInterval> | null>(null)
  const saveTimer   = useRef<ReturnType<typeof setTimeout> | null>(null)
  // true tant que des modifications de l'organisateur ne sont pas encore enregistrées :
  // empêche le rafraîchissement automatique (30 s) d'écraser la saisie en cours
  const dirtyRef    = useRef(false)
  // cases modifiées par l'organisateur, seules envoyées (n'écrase pas les saisies des joueurs sur le terrain)
  const pendingRef  = useRef<Map<string, { pid: string; hole: number; strokes: number }>>(new Map())

  useEffect(() => { selectedRef.current = selectedId; setRanking([]) }, [selectedId])

  useEffect(() => {
    supabase.from('events').select('id, title, starts_at')
      .eq('group_id', groupId).order('starts_at', { ascending: false })
      .then(({ data }) => setEvents(data ?? []))
  }, [groupId])

  // Le polling des scores (30s) ne dépend que de l'événement sélectionné
  useEffect(() => {
    if (!selectedId) return
    if (pollTimer.current) clearInterval(pollTimer.current)
    pollTimer.current = setInterval(() => refreshScores(), POLL_INTERVAL_MS)
    return () => { if (pollTimer.current) clearInterval(pollTimer.current) }
  }, [selectedId])

  // Le chargement des données attend que useEventScoring ait résolu le course_id
  useEffect(() => {
    if (!selectedId || eventScoring.loading) return
    loadScorecard(selectedId, eventScoring.courseId)
  }, [selectedId, eventScoring.loading, eventScoring.courseId])

  async function refreshScores() {
    const scId    = scIdRef.current
    const players = playersRef.current
    if (!scId || players.length === 0) return
    if (dirtyRef.current) return
    const evId = selectedRef.current
    const { data: scoresData } = await supabase.from('scores')
      .select('player_id, hole, strokes')
      .eq('scorecard_id', scId).eq('event_id', evId)
      .in('player_id', players.map(p => p.id))
    const map: ScoreMap = {}
    players.forEach(p => { map[p.id] = {} })
    scoresData?.forEach(s => { if (map[s.player_id]) map[s.player_id][s.hole] = s.strokes })
    if (dirtyRef.current) return   // une saisie a commencé pendant la requête : on ne l'écrase pas
    setScores(map); scoresRef.current = map; setLastRefresh(new Date())
  }

  async function loadScorecard(evtId: string, courseId: string | null) {
    setLoading(true)
    pendingRef.current = new Map(); dirtyRef.current = false
    try {
      let holesData: Hole[] = fallbackHoles()
      let teesData: TeeInfo[] = []

      if (courseId) {
        const [{ data: h }, { data: tData }] = await Promise.all([
          supabase.from('course_holes')
            .select('hole_number, par, stroke_index').eq('course_id', courseId).order('hole_number'),
          supabase.from('course_tees')
            .select('id, tee_name, par_total, course_rating, slope').eq('course_id', courseId).order('tee_name'),
        ])
        if (h?.length) holesData = h
        teesData = tData ?? []
      }
      setHoles(holesData)

      const { data: existing } = await supabase.from('scorecards').select('id').eq('event_id', evtId).maybeSingle()
      const scId = existing?.id ?? null
      setScorecardId(scId); scIdRef.current = scId

      const [{ data: participants }, { data: flightsData }] = await Promise.all([
        supabase.from('event_participants')
          .select('player_id, tee_id, players(id, first_name, surname, whs, default_tee_color, gender)')
          .eq('event_id', evtId).order('created_at'),
        supabase.from('flights')
          .select('flight_number, flight_players(position, player_id)')
          .eq('event_id', evtId).order('flight_number'),
      ])

      const built: Player[] = (participants || []).map((ep: any) => {
        const p = ep.players
        let teeId = ep.tee_id ?? null
        let tee: TeeInfo | undefined = teesData.find(t => t.id === teeId)
        if (!teeId && p.default_tee_color) {
          const def = findDefaultTee(teesData, p.default_tee_color, p.gender)
          if (def) { teeId = def.id; tee = def }
        }
        return { id: p.id, first_name: p.first_name, surname: p.surname, whs: p.whs ?? 0, tee_id: teeId, tee, phcp: computePhcp(p.whs ?? 0, tee) }
      })
      setPlayers(built); playersRef.current = built
      if (built.length > 0) setActivePlayerId(built[0].id)

      // Flights position-ordonnés — nécessaire pour le regroupement par équipe, cohérent avec l'impression
      const byId = new Map(built.map(p => [p.id, p]))
      const flightGroups: Player[][] = (flightsData || [])
        .slice()
        .sort((a: any, b: any) => a.flight_number - b.flight_number)
        .map((f: any) => (f.flight_players || [])
          .slice()
          .sort((a: any, b: any) => a.position - b.position)
          .map((fp: any) => byId.get(fp.player_id))
          .filter(Boolean) as Player[])
      setFlights(flightGroups)

      if (scId && built.length > 0) {
        const { data: scoresData } = await supabase.from('scores').select('player_id, hole, strokes')
          .eq('scorecard_id', scId).eq('event_id', evtId).in('player_id', built.map(p => p.id))
        const map: ScoreMap = {}
        built.forEach(p => { map[p.id] = {} })
        scoresData?.forEach(s => { if (map[s.player_id]) map[s.player_id][s.hole] = s.strokes })
        setScores(map); scoresRef.current = map
      } else { setScores({}); scoresRef.current = {} }
      setLastRefresh(new Date())
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  // Enregistre dans `scores` — la table lue par le classement et par les autres pages
  // (avant : écrivait dans saved_scorecards, que le classement ne lit pas, et la saisie
  //  était ensuite écrasée par le rafraîchissement automatique)
  async function saveScores(): Promise<boolean> {
    const scId = scIdRef.current
    const evId = selectedRef.current
    if (!scId || !evId) return false
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    const batch = Array.from(pendingRef.current.entries())
    pendingRef.current = new Map()
    const rows = batch.map(([, c]) => ({
      scorecard_id: scId, event_id: evId, player_id: c.pid, hole: c.hole, strokes: c.strokes,
    }))
    try {
      if (rows.length > 0) {
        const { error } = await supabase.from('scores').upsert(rows, { onConflict: 'scorecard_id,player_id,hole' })
        if (error) throw error
      }
      if (pendingRef.current.size === 0) dirtyRef.current = false
      return true
    } catch (e) {
      batch.forEach(([k, c]) => { if (!pendingRef.current.has(k)) pendingRef.current.set(k, c) })
      console.error('results save error', e)
      Sentry.captureException(e)
      return false
    }
  }

  function handleOwnerEdit(newScores: ScoreMap | ((prev: ScoreMap) => ScoreMap)) {
    const prev = scoresRef.current
    const updated = typeof newScores === 'function' ? newScores(prev) : newScores
    Object.entries(updated).forEach(([pid, holeMap]) => {
      Object.entries(holeMap ?? {}).forEach(([hole, strokes]) => {
        if (strokes == null || prev[pid]?.[Number(hole)] === strokes) return
        pendingRef.current.set(`${pid}|${hole}`, { pid, hole: Number(hole), strokes: strokes as number })
      })
    })
    scoresRef.current = updated
    setScores(updated)
    dirtyRef.current = true
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      const ok = await saveScores()
      if (!ok) { setSaveMsgSc(t('scorecards.error')); setTimeout(() => setSaveMsgSc(''), 3000) }
    }, 800)
  }

  async function handleSaveScorecard() {
    if (!scorecardId) return
    setSavingSc(true); setSaveMsgSc('')
    const ok = await saveScores()
    setSaveMsgSc(ok ? t('scorecards.saved') : t('scorecards.error'))
    setSavingSc(false); setTimeout(() => setSaveMsgSc(''), 3000)
  }

  function buildWhatsAppLeaderboard(): string {
    const ev = events.find(e => e.id === selectedId)
    const lines = [`🏆 *${ev?.title ?? t('leaderboard.title')}*`, '']
    ranking.forEach((r, i) => {
      const result = eventFormat === 'stableford' ? `${r.pts} pts` : `${t('scoring.net')} ${r.net} · ${r.pts} pts`
      lines.push(`${i + 1}. ${r.name} — ${result} (${t('scoring.gross')} ${r.brut})`)
    })
    return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`
  }

  const [deletingCard, setDeletingCard] = useState(false)

  // Supprime la carte affichée (ses scores et son état « envoyée ») après confirmation.
  // Réservé à l'organisateur ; n'affecte que les joueurs de cette carte.
  async function handleDeleteCard(targetIds: string[], label: string) {
    const scId = scIdRef.current; const evId = selectedRef.current
    if (!isOwner || !scId || !evId || targetIds.length === 0) return
    if (!window.confirm(t('results.deleteCardConfirm', { name: label }))) return
    setDeletingCard(true)
    try {
      // abandonne les saisies en attente pour ces joueurs, enregistre celles des autres
      pendingRef.current.forEach((c, k) => { if (targetIds.includes(c.pid)) pendingRef.current.delete(k) })
      await saveScores()

      const { error: e1 } = await supabase.from('saved_scorecards').delete()
        .eq('scorecard_id', scId).eq('event_id', evId).in('player_id', targetIds)
      if (e1) throw e1
      const { error: e2 } = await supabase.from('scores').delete()
        .eq('scorecard_id', scId).eq('event_id', evId).in('player_id', targetIds)
      if (e2) throw e2

      const map: ScoreMap = { ...scoresRef.current }
      targetIds.forEach(id => { map[id] = {} })
      scoresRef.current = map; setScores(map)
      toast.success(t('results.deleteCardDone'))
    } catch (e) {
      console.error('delete card error', e)
      Sentry.captureException(e)
      toast.error(t('results.deleteCardError'))
    } finally { setDeletingCard(false) }
  }

  const activePlayer  = players.find(p => p.id === activePlayerId) ?? null
  const selectedEvent = events.find(e => e.id === selectedId)

  // ── Regroupement équipe/flight, même logique que ScorecardsPage/MyScorecardPage ──
  const assignedIds = new Set(flights.flat().map(p => p.id))
  const unassigned  = players.filter(p => !assignedIds.has(p.id))
  // Seules les cartes qui existent (au moins un score) sont listées : une carte supprimée disparaît,
  // et réapparaît dès qu'un score est saisi. Pour une carte d'équipe, les scores sont sous le joueur « ancre ».
  const hasScores = (id: string) => Object.values(scores[id] ?? {}).some(v => v != null)
  const flightSections: { label: string; groups: Player[][] }[] = [
    ...flights.map((fl, i) => ({
      label: flights.length > 1 ? `Flight ${i + 1}` : '',
      groups: getTeamGroups(fl, teamFormat),
    })),
    ...(unassigned.length ? [{ label: flights.length > 0 ? t('scoring.unassigned') : '', groups: unassigned.map(p => [p]) }] : []),
  ].map(sec => ({ ...sec, groups: sec.groups.filter(g => g.some(p => hasScores(p.id))) }))
   .filter(sec => sec.groups.length > 0)
  const visibleIds = flightSections.flatMap(sec => sec.groups.flat().map(p => p.id))
  const visibleKey = visibleIds.join('|')
  useEffect(() => {
    if (activePlayerId && visibleIds.includes(activePlayerId)) return
    const next = visibleIds[0] ?? null
    if (next !== activePlayerId) setActivePlayerId(next)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey, activePlayerId])

  const activeFlight = flights.find(fl => fl.some(p => p.id === activePlayerId))
    ?? (activePlayer ? [activePlayer] : [])
  const activeTeamGroups = getTeamGroups(activeFlight, teamFormat)
  const activeGroup = activeTeamGroups.find(g => g.some(p => p.id === activePlayerId)) ?? []

  function buildCardPlayers(group: Player[]): ScoreEntrant[] {
    return cardEntrants(group, teamFormat, hcpRule, activePlayerId, activeFlight)
  }


  if (roleLoading) return (
    <div className="p-6 space-y-3 max-w-2xl">
      {[1,2,3].map(i => <div key={i} className="h-12 bg-slate-100 rounded-xl animate-pulse" />)}
    </div>
  )

  return (
    <div className="p-5 sm:p-6 max-w-2xl">

     {/* ── Header ── */}
<div className="mb-5">
  <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
    <div>
      <h1 className="text-[22px] font-black text-slate-900 tracking-tight">{t('results.title')}</h1>
      <p className="text-[13px] text-slate-900 mt-0.5">{t('results.subtitle', { count: players.length, format: t(`scoring.format.${eventFormat}`) })}</p>
    </div>
    <div className="flex items-center gap-1.5">
      {isOwner && (
        <IconBtn onClick={handleSaveScorecard} disabled={savingSc} title={t('results.saveScorecard')} color="blue">
          {savingSc ? '⏳' : '💾'}
        </IconBtn>
      )}
      <IconBtn onClick={() => window.print()} title={t('results.print')}>🖨</IconBtn>
      <IconBtn onClick={() => {}} disabled={players.length === 0} title={t('scoring.preview')}>👁</IconBtn>
      <IconBtn onClick={() => {}} disabled={players.length === 0} title={t('scoring.email')}>📤</IconBtn>
      <IconBtn href={ranking.length > 0 ? buildWhatsAppLeaderboard() : undefined}
        disabled={ranking.length === 0} title="WhatsApp">💬</IconBtn>
    </div>
  </div>
  <EventPill events={events} selectedId={selectedId}
    onSelect={async id => {
      if (dirtyRef.current) await saveScores()   // enregistre la saisie en cours avant de changer d'événement
      setSelectedId(id); router.replace(`/groups/${groupId}/events/${id}/results`)
    }} />
</div>


      {saveMsgSc && (
        <p className="text-[12px] font-semibold text-[#3B6D11] mb-3">{saveMsgSc}</p>
      )}

      {/* ── Onglets ── */}
      <div className="flex gap-1 p-1 bg-slate-100 rounded-xl mb-6 w-fit">
        {([['leaderboard', t('results.leaderboard')], ['scorecards', t('results.scorecards')]] as [Tab, string][]).map(([tabKey, label]) => (
          <button key={tabKey} onClick={async () => { if (dirtyRef.current) await saveScores(); setTab(tabKey) }}
            className={`px-4 py-1.5 rounded-lg text-[12px] font-semibold transition-all ${tab === tabKey ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1,2,3].map(i => <div key={i} className="h-16 bg-slate-100 rounded-xl animate-pulse" />)}
        </div>
      ) : (
        <>
          {tab === 'leaderboard' && (
            scorecardId && players.length > 0 ? (
              <Leaderboard
                eventId={selectedId}
                scorecardId={scorecardId}
                players={players}
                holes={holes}
                eventFormat={eventFormat}
                isOwner={isOwner}
                onRanking={setRanking}
                eventTitle={selectedEvent?.title}
                eventDate={selectedEvent?.starts_at
                  ? new Date(selectedEvent.starts_at).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })
                  : undefined}
              />
            ) : (
              <div className="text-center py-16 text-slate-500 border border-dashed border-slate-200 rounded-xl on-bg-card">
                <div className="text-3xl mb-3">🏌️</div>
                <p className="text-[14px] font-semibold">{t('results.noScores')}</p>
                <p className="text-[12px] mt-1 text-slate-400 on-bg">{t('results.noScoresHint')}</p>
              </div>
            )
          )}

          {tab === 'scorecards' && (
            players.length === 0 ? (
              <div className="text-center py-16 text-slate-500 border border-dashed border-slate-200 rounded-xl on-bg-card">
                <div className="text-3xl mb-3">📋</div>
                <p className="text-[14px] font-semibold">{t('results.noParticipants')}</p>
              </div>
            ) : visibleIds.length === 0 ? (
              <div className="text-center py-16 text-slate-500 border border-dashed border-slate-200 rounded-xl on-bg-card">
                <div className="text-3xl mb-3">📋</div>
                <p className="text-[14px] font-semibold">{t('results.noScores')}</p>
                <p className="text-[12px] mt-1">{t('results.noScoresHint')}</p>
              </div>
            ) : (
              <>
                {lastRefresh && (
                  <p className="text-[11px] text-slate-400 mb-4 on-bg">
                    {t('results.updatedAt', { time: lastRefresh.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) })}
                    <span className="text-slate-300 on-bg"> · {t('results.pollInterval')}</span>
                  </p>
                )}

                {/* ── Avatars, regroupés par flight puis par équipe ── */}
                <div className="flex flex-col gap-3 mb-5">
                  {flightSections.map((section, si) => (
                    <div key={si}>
                      {section.label && (
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5 on-bg">{section.label}</p>
                      )}
                      <div className="flex gap-3 flex-wrap items-center">
                        {section.groups.map((group, gi) => {
                          const isTeamCard = teamFormat === 'team2' || teamFormat === 'team3_4'
                          const isTeamGroup = isTeamCard || teamFormat === '4bbb'
                          const groupIsActive = group.some(p => p.id === activePlayerId)
                          return (
                            <div key={gi} className={`flex gap-1.5 ${isTeamGroup ? 'p-1.5 rounded-2xl' : ''} ${
                              isTeamGroup && groupIsActive ? 'bg-[#185FA5]/10 border border-[#185FA5]/30' : isTeamGroup ? 'border border-transparent' : ''
                            }`}>
                              {group.map(p => {
                                const initials = `${p.first_name?.[0] ?? ''}${p.surname?.[0] ?? ''}`.toUpperCase()
                                const isActive = isTeamCard ? groupIsActive : p.id === activePlayerId
                                return (
                                  <button key={p.id} onClick={() => setActivePlayerId(p.id)}
                                    title={`${p.first_name} ${p.surname}`}
                                    className={`w-11 h-11 rounded-full text-[12px] font-bold border-2 transition-all shrink-0 ${
                                      isActive ? 'bg-[#185FA5] text-white border-[#185FA5] shadow-sm' : 'bg-white text-slate-600 border-slate-300 hover:border-[#185FA5]'
                                    }`}>
                                    {initials}
                                  </button>
                                )
                              })}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {activePlayer && (
                  <div className="rounded-xl border border-white/60 shadow-sm p-4 mb-5"
                    style={{ background: 'rgba(255,255,255,0.75)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}>
                    <div className="flex items-start justify-between gap-2">
                    <p className="text-[14px] font-black text-slate-900">{activePlayer.first_name} {activePlayer.surname}</p>
                    {isOwner && (
                      <button type="button" disabled={deletingCard}
                        onClick={() => {
                          const card = buildCardPlayers(activeGroup.length ? activeGroup : [activePlayer])
                          const names = (activeGroup.length ? activeGroup : [activePlayer]).map(p => `${p.first_name} ${p.surname}`).join(' / ')
                          handleDeleteCard(card.map(e => e.id), names)
                        }}
                        className="text-[12px] font-semibold text-red-600 border border-red-200 rounded-lg px-2.5 py-1 hover:bg-red-50 disabled:opacity-50 shrink-0">
                        🗑 {t('results.deleteCard')}
                      </button>
                    )}
                    </div>
                    <div className="flex gap-3 mt-0.5">
                      <span className="text-[12px] text-slate-500">Hcp <span className="font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded-lg text-[11px] ml-0.5">{activePlayer.whs}</span></span>
                      <span className="text-[12px] text-slate-500">Phcp <span className="font-bold text-slate-800 ml-0.5">{(() => { const c = buildCardPlayers(activeGroup.length ? activeGroup : [activePlayer]); return (c.find(e => e.id === activePlayer.id) ?? c[0])?.phcp ?? activePlayer.phcp })()}</span></span>
                      {activePlayer.tee && <span className="text-[12px] text-slate-500">{t('clubs.colTee')} <span className="font-bold text-slate-800 ml-0.5">{activePlayer.tee.tee_name}</span></span>}
                    </div>
                  </div>
                )}

                {activePlayer && (
                  <div className="rounded-xl border border-white/60 shadow-sm overflow-hidden"
                    style={{ background: 'rgba(255,255,255,0.75)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' }}>
                <ScorecardTable
                  holes={holes}
                  players={buildCardPlayers(activeGroup.length ? activeGroup : [activePlayer])}
                  scores={scores}
                  setScores={isOwner ? handleOwnerEdit : () => {}}
                  eventFormat={eventFormat}
                  readOnly={!isOwner}
                />
                  </div>
                )}
              </>
            )
          )}
        </>
      )}

      <style jsx global>{`
        @media print {
          nav, header, aside { display: none !important; }
          body { background: white; margin: 0; }
          .p-5 { padding: 24px 32px; }
        }
      `}</style>
    </div>
    
  )
}
