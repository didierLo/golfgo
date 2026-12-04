'use client'

// Ringer Score (Eclectic) personnel : sur un parcours et une période, GolfGo retient le meilleur
// score de chaque trou parmi les cartes du joueur (cartes hors événement + cartes d'événements).
// Visible uniquement par lui (table ringers, RLS : player_id = auth_player_id()).

import { Fragment, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import toast from 'react-hot-toast'
import * as Sentry from '@sentry/nextjs'
import { createClient } from '@/lib/supabase/client'
import { computePhcp, findDefaultTee, type TeeInfo } from '@/components/scorecards/scorecard-types'
import type { ScoringHole } from '@/lib/golf/scoring/stableford'
import { cardPoints, computeRinger, type RingerCard } from '@/lib/golf/scoring/ringer'

const supabase = createClient()

type Me = { id: string; whs: number | null; default_tee_color: string | null; gender: string | null }
type Club = { id: string; name: string; country: string | null }
type Course = { id: string; course_name: string | null; club_id: string }
type Ringer = {
  id: string; course_id: string; name: string | null; start_date: string; end_date: string; excluded_cards: string[]
  courses: { course_name: string | null; clubs: { name: string } | null } | null
}

const selectClass = 'w-full border border-slate-200 rounded-xl px-3 py-3 text-[15px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5] bg-white'
const cardStyle = { background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as const
const labelClass = 'block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-2'

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const todayIso = () => new Date().toLocaleDateString('en-CA')

// Période d'hiver proposée par défaut : 1er novembre → 31 mars
function defaultPeriod() {
  const now = new Date()
  const year = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1
  return { start: `${year}-11-01`, end: `${year + 1}-03-31` }
}

export default function RingerPage() {
  const t = useTranslations('ringer')
  const tc = useTranslations()
  const locale = useLocale()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [ringers, setRingers] = useState<Ringer[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  // Détail du Ringer affiché
  const [holes, setHoles] = useState<ScoringHole[]>([])
  const [cards, setCards] = useState<RingerCard[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [openHole, setOpenHole] = useState<number | null>(null)

  // Création
  const [creating, setCreating] = useState(false)
  const [clubs, setClubs] = useState<Club[]>([])
  const [playable, setPlayable] = useState<Course[]>([])
  const [clubQuery, setClubQuery] = useState('')
  const [club, setClub] = useState<Club | null>(null)
  const [courseId, setCourseId] = useState('')
  const [start, setStart] = useState(defaultPeriod().start)
  const [end, setEnd] = useState(defaultPeriod().end)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  const shortFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }), [locale])
  const longFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), [locale])
  const short = (iso: string) => shortFmt.format(new Date(`${iso}T12:00:00`))
  const long = (iso: string) => longFmt.format(new Date(`${iso}T12:00:00`))

  const selected = ringers.find(r => r.id === selectedId) ?? null

  async function loadRingers(playerId: string, preferred?: string | null) {
    const { data, error: e } = await supabase.from('ringers')
      .select('id, course_id, name, start_date, end_date, excluded_cards, courses(course_name, clubs(name))')
      .eq('player_id', playerId).order('start_date', { ascending: false })
    if (e) { Sentry.captureException(e); setError(t('loadError')); return }
    const list = (data ?? []) as unknown as Ringer[]
    setRingers(list)
    setSelectedId((list.find(r => r.id === preferred) ?? list[0])?.id ?? null)
    if (list.length === 0) openCreate()
  }

  useEffect(() => {
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.user) { setError(tc('scorecard.notConnected')); setLoading(false); return }
      const { data: p } = await supabase.from('players')
        .select('id, whs, default_tee_color, gender').eq('user_id', session.user.id).single()
      if (!p) { setError(tc('scorecard.noProfile')); setLoading(false); return }
      setMe(p as Me)
      await loadRingers(p.id, new URLSearchParams(window.location.search).get('id'))
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Cartes et trous du Ringer sélectionné ──
  useEffect(() => {
    if (!selected || !me) { setCards([]); setHoles([]); return }
    let cancelled = false
    setDetailLoading(true); setOpenHole(null)
    ;(async () => {
      try {
        const { courses } = selected
        const nextDay = new Date(`${selected.end_date}T12:00:00Z`)
        nextDay.setUTCDate(nextDay.getUTCDate() + 1)

        const [holesRes, teesRes, freeRes, eventsRes] = await Promise.all([
          supabase.from('course_holes').select('hole_number, par, stroke_index').eq('course_id', selected.course_id).order('hole_number'),
          supabase.from('course_tees').select('id, tee_name, par_total, course_rating, slope').eq('course_id', selected.course_id),
          supabase.from('personal_rounds')
            .select('id, played_on, playing_handicap, personal_round_scores(hole, strokes)')
            .eq('player_id', me.id).eq('course_id', selected.course_id)
            .gte('played_on', selected.start_date).lte('played_on', selected.end_date),
          supabase.from('events')
            .select('id, title, starts_at, competition_formats(team_format)')
            .eq('course_id', selected.course_id)
            .gte('starts_at', `${selected.start_date}T00:00:00`)
            .lt('starts_at', `${nextDay.toISOString().slice(0, 10)}T00:00:00`),
        ])
        const failed = holesRes.error ?? teesRes.error ?? freeRes.error ?? eventsRes.error
        if (failed) throw failed

        const tees = (teesRes.data ?? []) as TeeInfo[]
        const clubLabel = courses?.clubs?.name ?? ''
        const list: RingerCard[] = []

        for (const r of (freeRes.data ?? []) as any[]) {
          const strokes: Record<number, number> = {}
          for (const s of r.personal_round_scores) strokes[s.hole] = s.strokes
          list.push({ key: `p:${r.id}`, date: r.played_on, source: 'free', title: clubLabel, phcp: r.playing_handicap ?? 0, strokes })
        }

        // Les formules à une balle par équipe (foursome, greensome, scramble) ne sont pas des scores individuels
        const events = ((eventsRes.data ?? []) as any[]).filter(e => !['team2', 'team3_4'].includes(e.competition_formats?.team_format))
        if (events.length > 0) {
          const ids = events.map(e => e.id)
          const [scoresRes, partRes] = await Promise.all([
            supabase.from('scores').select('event_id, hole, strokes').eq('player_id', me.id).in('event_id', ids),
            supabase.from('event_participants').select('event_id, tee_id').eq('player_id', me.id).in('event_id', ids),
          ])
          const err = scoresRes.error ?? partRes.error
          if (err) throw err
          for (const ev of events) {
            const strokes: Record<number, number> = {}
            for (const s of (scoresRes.data ?? []) as any[]) if (s.event_id === ev.id && s.strokes > 0) strokes[s.hole] = s.strokes
            if (Object.keys(strokes).length === 0) continue
            const teeId = (partRes.data ?? []).find(x => x.event_id === ev.id)?.tee_id
            const tee = tees.find(x => x.id === teeId)
              ?? (me.default_tee_color ? findDefaultTee(tees, me.default_tee_color, me.gender ?? undefined) : undefined)
            list.push({
              key: `e:${ev.id}`, date: String(ev.starts_at).slice(0, 10), source: 'event', title: ev.title,
              phcp: computePhcp(me.whs ?? 0, tee), strokes,
            })
          }
        }

        if (cancelled) return
        setHoles((holesRes.data ?? []) as ScoringHole[])
        setCards(list.sort((a, b) => b.date.localeCompare(a.date)))
      } catch (e) {
        Sentry.captureException(e)
        if (!cancelled) toast.error(t('loadError'))
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, me])

  const excluded = useMemo(() => new Set(selected?.excluded_cards ?? []), [selected])
  const result = useMemo(() => computeRinger(holes, cards.filter(c => !excluded.has(c.key))), [holes, cards, excluded])

  async function toggleCard(key: string) {
    if (!selected) return
    const next = excluded.has(key) ? selected.excluded_cards.filter(k => k !== key) : [...selected.excluded_cards, key]
    const previous = selected.excluded_cards
    const apply = (value: string[]) => setRingers(list => list.map(r => r.id === selected.id ? { ...r, excluded_cards: value } : r))
    apply(next)
    const { error: e } = await supabase.from('ringers').update({ excluded_cards: next }).eq('id', selected.id)
    if (e) { apply(previous); toast.error(t('saveError')) }
  }

  // ── Création / suppression ──
  async function openCreate() {
    setCreating(true)
    const [{ data: clubData }, { data: courseRows }] = await Promise.all([
      supabase.from('clubs').select('id, name, country').order('name'),
      supabase.from('courses').select('id, course_name, club_id, course_holes(count)').order('course_name'),
    ])
    // Seuls les parcours dont les trous sont encodés (9 au moins) permettent de calculer un Ringer
    const ok = ((courseRows ?? []) as any[]).filter(c => (c.course_holes?.[0]?.count ?? 0) >= 9) as Course[]
    const okClubs = new Set(ok.map(c => c.club_id))
    const list = ((clubData ?? []) as Club[]).filter(c => okClubs.has(c.id))
    list.sort((a, b) => Number(b.country === 'BE') - Number(a.country === 'BE') || a.name.localeCompare(b.name, locale))
    setPlayable(ok); setClubs(list)
  }

  function pickClub(c: Club | null) {
    setClub(c); setClubQuery('')
    const list = c ? playable.filter(x => x.club_id === c.id) : []
    setCourseId(list.length === 1 ? list[0].id : '')
  }

  async function create() {
    if (!me || !courseId) return
    if (!start || !end || end < start) { toast.error(t('badDates')); return }
    setSaving(true)
    const { data, error: e } = await supabase.from('ringers')
      .insert({ player_id: me.id, course_id: courseId, start_date: start, end_date: end, name: name.trim() || null })
      .select('id').single()
    setSaving(false)
    if (e || !data) { Sentry.captureException(e); toast.error(t('saveError')); return }
    setCreating(false); setClub(null); setCourseId(''); setName('')
    await loadRingers(me.id, data.id)
  }

  async function remove() {
    if (!me || !selected || !window.confirm(t('deleteConfirm'))) return
    const { error: e } = await supabase.from('ringers').delete().eq('id', selected.id)
    if (e) { toast.error(t('saveError')); return }
    await loadRingers(me.id)
  }

  const label = (r: Ringer) => r.name || `${r.courses?.clubs?.name ?? ''} · ${long(r.start_date)}`

  if (loading) return (
    <div className="p-6 space-y-3 max-w-2xl">
      {[1, 2, 3].map(i => <div key={i} className="h-14 bg-white/40 rounded-xl animate-pulse" />)}
    </div>
  )

  if (error) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center">
      <p className="text-[15px] font-bold text-slate-700 mb-3">{error}</p>
      <a href="/scorecard" className="text-[13px] font-semibold text-[#185FA5]">{t('back')}</a>
    </div>
  )

  const matches = clubQuery.trim() ? clubs.filter(c => norm(c.name).includes(norm(clubQuery.trim()))).slice(0, 30) : []
  const clubCourses = club ? playable.filter(c => c.club_id === club.id) : []
  const addHref = selected
    ? `/scorecard/free?course=${selected.course_id}&ringer=${selected.id}&from=${selected.start_date}&to=${selected.end_date}`
    : ''

  return (
    <div className="p-5 sm:p-6 max-w-2xl pb-28 sm:pb-8">
      <a href="/scorecard" className="text-[13px] font-semibold text-[#185FA5] on-bg">← {t('back')}</a>
      <h1 className="text-[22px] font-black text-slate-900 tracking-tight mt-2 mb-1">{t('title')}</h1>
      <p className="text-[14px] text-slate-700 on-bg mb-5">{t('intro')}</p>

      {/* ── Création ── */}
      {creating ? (
        <div className="rounded-xl border border-white/60 shadow-sm p-4 mb-5 space-y-4" style={cardStyle}>
          <p className="text-[15px] font-extrabold text-slate-800">{t('newRinger')}</p>
          <div>
            <label className={labelClass}>{t('club')}</label>
            {club ? (
              <div className="flex items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-3 py-3">
                <span className="text-[15px] font-semibold text-slate-900">{club.name}</span>
                <button type="button" onClick={() => pickClub(null)} className="text-[13px] font-semibold text-[#185FA5] shrink-0">{t('change')}</button>
              </div>
            ) : (
              <>
                <input type="search" value={clubQuery} onChange={e => setClubQuery(e.target.value)}
                  placeholder={t('clubSearch')} className={selectClass} autoComplete="off" />
                {clubQuery.trim() && (
                  <div className="mt-2 bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                    {matches.length === 0
                      ? <p className="px-3 py-3 text-[14px] text-slate-500">{t('noClubs')}</p>
                      : matches.map(c => (
                        <button key={c.id} type="button" onClick={() => pickClub(c)}
                          className="w-full text-left px-3 py-3 text-[15px] text-slate-900 hover:bg-slate-50">{c.name}</button>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>
          {club && clubCourses.length > 1 && (
            <div>
              <label className={labelClass}>{t('course')}</label>
              <select value={courseId} onChange={e => setCourseId(e.target.value)} className={selectClass}>
                <option value="">—</option>
                {clubCourses.map(c => <option key={c.id} value={c.id}>{c.course_name}</option>)}
              </select>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>{t('start')}</label>
              <input type="date" value={start} onChange={e => setStart(e.target.value)} className={selectClass} />
            </div>
            <div>
              <label className={labelClass}>{t('end')}</label>
              <input type="date" value={end} min={start} onChange={e => setEnd(e.target.value)} className={selectClass} />
            </div>
          </div>
          <div>
            <label className={labelClass}>{t('name')}</label>
            <input value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder={t('namePlaceholder')} className={selectClass} />
          </div>
          <button type="button" onClick={create} disabled={saving || !courseId}
            className="w-full h-14 rounded-xl bg-[#185FA5] text-white text-[16px] font-bold disabled:opacity-40">
            {saving ? '…' : t('create')}
          </button>
          {ringers.length > 0 && (
            <button type="button" onClick={() => setCreating(false)}
              className="w-full h-11 rounded-xl bg-white border border-slate-200 text-[14px] font-semibold text-slate-700">{t('cancel')}</button>
          )}
        </div>
      ) : (
        <button type="button" onClick={openCreate} className="text-[14px] font-bold text-[#185FA5] on-bg mb-4">+ {t('newRinger')}</button>
      )}

      {!creating && selected && (
        <>
          {ringers.length > 1 && (
            <select value={selected.id} onChange={e => setSelectedId(e.target.value)} className={`${selectClass} mb-3`}>
              {ringers.map(r => <option key={r.id} value={r.id}>{label(r)}</option>)}
            </select>
          )}

          {/* ── Résumé ── */}
          <div className="rounded-xl border border-white/60 shadow-sm p-4 mb-3" style={cardStyle}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {selected.name && <p className="text-[16px] font-extrabold text-slate-900">{selected.name}</p>}
                <p className="text-[15px] font-bold text-slate-900">{selected.courses?.clubs?.name}</p>
                <p className="text-[13px] text-slate-600">{selected.courses?.course_name}</p>
                <p className="text-[13px] text-slate-600">{long(selected.start_date)} → {long(selected.end_date)}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[34px] font-black text-[#185FA5] leading-none">{result.totalPts}</p>
                <p className="text-[12px] font-bold text-slate-500">{t('points')}</p>
                <p className="text-[13px] text-slate-600 mt-1">{t('gross')} {result.holesPlayed ? result.totalGross : '–'}</p>
              </div>
            </div>
            {holes.length > 0 && result.holesPlayed < holes.length && (
              <p className="text-[13px] font-semibold text-amber-700 mt-2">{t('provisional', { played: result.holesPlayed, total: holes.length })}</p>
            )}
          </div>

          <a href={addHref} className="flex items-center justify-center h-14 rounded-xl bg-[#185FA5] text-white text-[16px] font-bold mb-4">
            + {t('addCard')}
          </a>

          {detailLoading ? <div className="h-40 bg-white/50 rounded-xl animate-pulse" /> : (
            <>
              {/* ── Meilleurs scores par trou ── */}
              <div className="rounded-xl border border-white/60 shadow-sm overflow-hidden mb-2" style={cardStyle}>
                <table className="w-full border-collapse text-[15px]">
                  <thead>
                    <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                      <th className="py-2.5 font-semibold">{tc('scoring.hole')}</th>
                      <th className="py-2.5 font-semibold">Par</th>
                      <th className="py-2.5 font-semibold">Stb</th>
                      <th className="py-2.5 font-semibold">{t('gross')}</th>
                      <th className="py-2.5 font-semibold">{t('date')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map(r => (
                      <Fragment key={r.hole}>
                        <tr onClick={() => setOpenHole(openHole === r.hole ? null : r.hole)}
                          className={`border-b border-slate-100 text-center cursor-pointer ${openHole === r.hole ? 'bg-[#EBF3FC]' : ''}`}>
                          <td className="py-3 font-black text-slate-800">{r.hole}</td>
                          <td className="py-3 text-slate-600">{r.par}</td>
                          <td className="py-3 font-black text-[#185FA5]">{r.bestPts?.pts ?? '–'}</td>
                          <td className="py-3 text-slate-900">{r.bestGross ?? '–'}</td>
                          <td className="py-3 text-[13px] text-slate-600">
                            {r.bestPts ? short(r.bestPts.date) : '–'}
                            {r.attempts.length > 0 && <span className="ml-1 text-slate-400" aria-hidden>{openHole === r.hole ? '▴' : '▾'}</span>}
                          </td>
                        </tr>
                        {openHole === r.hole && r.attempts.length > 0 && (
                          <tr className="bg-[#EBF3FC] border-b border-slate-200">
                            <td colSpan={5} className="px-4 pb-3 pt-1">
                              {r.attempts.map(a => (
                                <p key={a.key} className={`text-[13px] ${a.key === r.bestPts?.key ? 'font-bold text-slate-900' : 'text-slate-600'}`}>
                                  {long(a.date)} : {t('attempt', { strokes: a.strokes, pts: a.pts })}
                                </p>
                              ))}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                    <tr className="bg-slate-200 text-center font-black">
                      <td className="py-3">TOT</td>
                      <td className="py-3">{result.totalPar}</td>
                      <td className="py-3 text-[#185FA5]">{result.totalPts}</td>
                      <td className="py-3">{result.holesPlayed ? result.totalGross : '–'}</td>
                      <td className="py-3 text-[12px] text-slate-600">{result.holesPlayed}/{holes.length}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-[12px] text-slate-600 on-bg mb-6">{t('tapHint')}</p>

              {/* ── Cartes de la période ── */}
              <h2 className="text-[16px] font-extrabold text-slate-900 on-bg mb-1">{t('cards', { count: cards.length })}</h2>
              <p className="text-[13px] text-slate-700 on-bg mb-2">{cards.length ? t('cardsHint') : t('noCards')}</p>
              <div className="space-y-2 mb-6">
                {cards.map(c => (
                  <label key={c.key} className="flex items-center gap-3 rounded-xl border border-white/60 shadow-sm p-3 cursor-pointer" style={cardStyle}>
                    <input type="checkbox" checked={!excluded.has(c.key)} onChange={() => toggleCard(c.key)}
                      className="w-6 h-6 accent-[#185FA5] shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-[14px] font-bold text-slate-900">{long(c.date)}</span>
                      <span className="block text-[13px] text-slate-600 truncate">
                        {c.source === 'event' ? c.title : t('freeCard')} · {t('holesCount', { count: Object.keys(c.strokes).length })}
                      </span>
                    </span>
                    <span className="text-[16px] font-black text-slate-900 shrink-0">{cardPoints(c, holes)} <span className="text-[11px] font-bold text-slate-500">{t('points')}</span></span>
                  </label>
                ))}
              </div>

              <button type="button" onClick={remove} className="text-[13px] font-semibold text-red-600 on-bg">{t('delete')}</button>
            </>
          )}
        </>
      )}
    </div>
  )
}
