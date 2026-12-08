'use client'

// Mon Ringer Score (Eclectic) : une carte par parcours et par période, qui ne garde que le meilleur
// score de chaque trou et sa date. Visible par le joueur et les admins de ses groupes
// (table ringers, RLS : can_manage_ringer).

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import toast from 'react-hot-toast'
import * as Sentry from '@sentry/nextjs'
import { createClient } from '@/lib/supabase/client'
import { computePhcp, findDefaultTee, type TeeInfo } from '@/components/scorecards/scorecard-types'
import { getStablefordPoints, strokesReceived, type ScoringHole } from '@/lib/golf/scoring/stableford'
import {
  applyStep, canIncrease, combineHoles, effective, mergeDraft, scoreColor, type Draft, type RingerRound, type SavedHoles,
} from '@/lib/golf/scoring/ringerCard'
import { loadRingerRounds } from '@/lib/golf/scoring/ringerRounds'

const supabase = createClient()

type Person = { id: string; first_name: string; surname: string; whs: number | null; default_tee_color: string | null; gender: string | null }
type Club = { id: string; name: string; country: string | null }
type Course = { id: string; course_name: string | null; club_id: string }
type Ringer = {
  id: string; player_id: string; course_id: string; start_date: string; end_date: string
  holes: SavedHoles; tee_id: string | null; playing_handicap: number | null
  courses: { course_name: string | null; clubs: { name: string } | null } | null
}

const PERSON_FIELDS = 'id, first_name, surname, whs, default_tee_color, gender'
const selectClass = 'w-full border border-slate-200 rounded-xl px-3 py-3 text-[15px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5] bg-white'
const cardStyle = { background: 'rgba(255,255,255,0.9)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as const
const labelClass = 'block text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-2'
const stepClass = 'w-9 h-9 rounded-lg bg-[#EBF3FC] text-[#185FA5] font-black text-xl leading-none flex items-center justify-center disabled:opacity-20'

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
  const [people, setPeople] = useState<Person[]>([])       // moi en premier, puis les membres (admin)
  const [playerId, setPlayerId] = useState('')
  const [ringers, setRingers] = useState<Ringer[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [listLoading, setListLoading] = useState(false)

  const [holes, setHoles] = useState<ScoringHole[]>([])
  const [tees, setTees] = useState<TeeInfo[]>([])
  const [draft, setDraft] = useState<Draft>({})
  const [rounds, setRounds] = useState<RingerRound[]>([])   // cartes cochées « Compter pour le Ringer »
  const [playDate, setPlayDate] = useState(todayIso())
  const [fix, setFix] = useState(false)
  const [saving, setSaving] = useState(false)

  // Réglages : création ou modification
  const [form, setForm] = useState<'new' | 'edit' | null>(null)
  const [clubs, setClubs] = useState<Club[]>([])
  const [playable, setPlayable] = useState<Course[]>([])
  const [clubQuery, setClubQuery] = useState('')
  const [club, setClub] = useState<Club | null>(null)
  const [courseId, setCourseId] = useState('')
  const [formTees, setFormTees] = useState<TeeInfo[]>([])
  const [teeId, setTeeId] = useState('')
  const [hcp, setHcp] = useState(0)
  const [start, setStart] = useState(defaultPeriod().start)
  const [end, setEnd] = useState(defaultPeriod().end)

  const shortFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }), [locale])
  const longFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }), [locale])
  const short = (iso: string) => shortFmt.format(new Date(`${iso}T12:00:00`))
  const long = (iso: string) => longFmt.format(new Date(`${iso}T12:00:00`))

  const person = people.find(p => p.id === playerId) ?? null
  const ringer = ringers.find(r => r.id === selectedId) ?? null
  const dirty = Object.keys(draft).length > 0
  const [justSaved, setJustSaved] = useState(false)
  useEffect(() => { if (dirty) setJustSaved(false) }, [dirty])

  const defaultTee = (list: TeeInfo[], p: Person | null) =>
    (p?.default_tee_color ? findDefaultTee(list, p.default_tee_color, p.gender ?? undefined) : undefined) ?? list[0]

  // ── Joueur connecté et, pour un admin, les membres de ses groupes ──
  useEffect(() => {
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.user) { setError(tc('scorecard.notConnected')); setLoading(false); return }
      const { data: me } = await supabase.from('players').select(PERSON_FIELDS).eq('user_id', session.user.id).single()
      if (!me) { setError(tc('scorecard.noProfile')); setLoading(false); return }

      const [{ data: myRoles }, { data: owned }] = await Promise.all([
        supabase.from('groups_players').select('group_id').eq('player_id', me.id).eq('role', 'owner'),
        supabase.from('groups').select('id').eq('owner_id', session.user.id),
      ])
      const groupIds = [...new Set([...(myRoles ?? []).map(r => r.group_id), ...(owned ?? []).map(g => g.id)])]
      const others = new Map<string, Person>()
      if (groupIds.length > 0) {
        const { data: members } = await supabase.from('groups_players')
          .select(`players(${PERSON_FIELDS})`).in('group_id', groupIds)
        for (const m of (members ?? []) as any[]) if (m.players && m.players.id !== me.id) others.set(m.players.id, m.players)
      }
      setPeople([me as Person, ...[...others.values()].sort((a, b) =>
        a.surname.localeCompare(b.surname, locale) || a.first_name.localeCompare(b.first_name, locale))])
      setPlayerId(me.id)
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function loadRingers(pid: string, preferred?: string) {
    setListLoading(true)
    const { data, error: e } = await supabase.from('ringers')
      .select('id, player_id, course_id, start_date, end_date, holes, tee_id, playing_handicap, courses(course_name, clubs(name))')
      .eq('player_id', pid).order('start_date', { ascending: false })
    setListLoading(false)
    if (e) { Sentry.captureException(e); setError(t('loadError')); return }
    const list = (data ?? []) as unknown as Ringer[]
    setRingers(list)
    setSelectedId((list.find(r => r.id === preferred) ?? list[0])?.id ?? '')
    setDraft({}); setFix(false)
    if (list.length === 0) openForm('new'); else setForm(null)
  }

  useEffect(() => {
    if (playerId) loadRingers(playerId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId])

  // ── Trous et départs du parcours affiché ──
  useEffect(() => {
    setHoles([]); setTees([])
    if (!ringer) return
    let cancelled = false
    ;(async () => {
      const [h, te] = await Promise.all([
        supabase.from('course_holes').select('hole_number, par, stroke_index').eq('course_id', ringer.course_id).order('hole_number'),
        supabase.from('course_tees').select('id, tee_name, par_total, course_rating, slope').eq('course_id', ringer.course_id).order('tee_name'),
      ])
      if (cancelled) return
      if (h.error || te.error) { toast.error(t('loadError')); return }
      setHoles((h.data ?? []) as ScoringHole[])
      setTees((te.data ?? []) as TeeInfo[])
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringer?.course_id])

  // ── Cartes comptées dans ce Ringer ──
  useEffect(() => {
    setRounds([])
    if (!ringer) return
    let cancelled = false
    loadRingerRounds(ringer, people[0]?.id ?? '')
      .then(list => { if (!cancelled) setRounds(list) })
      .catch(e => { Sentry.captureException(e); if (!cancelled) toast.error(t('loadError')) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ringer?.id, ringer?.start_date, ringer?.end_date])

  // Prévient si on quitte la page avec des scores non enregistrés
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const leaveOk = () => !dirty || window.confirm(t('discardConfirm'))

  const tee = tees.find(x => x.id === ringer?.tee_id) ?? defaultTee(tees, person)
  const phcp = ringer?.playing_handicap ?? (person?.whs != null ? computePhcp(person.whs, tee) : 0)

  // ── Réglages ──
  async function openForm(mode: 'new' | 'edit') {
    setForm(mode); setClub(null); setClubQuery(''); setCourseId(''); setFormTees([]); setTeeId(''); setHcp(0)
    if (mode === 'edit' && ringer) {
      setStart(ringer.start_date); setEnd(ringer.end_date)
      setFormTees(tees); setTeeId(tee?.id ?? ''); setHcp(phcp)
      return
    }
    const period = defaultPeriod()
    setStart(period.start); setEnd(period.end)
    if (clubs.length) return
    const [{ data: clubData }, { data: courseRows }] = await Promise.all([
      supabase.from('clubs').select('id, name, country').order('name'),
      supabase.from('courses').select('id, course_name, club_id, course_holes(count)').order('course_name'),
    ])
    const ok = ((courseRows ?? []) as any[]).filter(c => (c.course_holes?.[0]?.count ?? 0) >= 9) as Course[]
    const okClubs = new Set(ok.map(c => c.club_id))
    const list = ((clubData ?? []) as Club[]).filter(c => okClubs.has(c.id))
    list.sort((a, b) => Number(b.country === 'BE') - Number(a.country === 'BE') || a.name.localeCompare(b.name, locale))
    setPlayable(ok); setClubs(list)
  }

  function chooseTee(list: TeeInfo[], id: string) {
    setTeeId(id)
    setHcp(person?.whs != null ? computePhcp(person.whs, list.find(x => x.id === id)) : 0)
  }

  async function pickCourse(id: string) {
    setCourseId(id); setFormTees([]); setTeeId('')
    if (!id) return
    const { data } = await supabase.from('course_tees').select('id, tee_name, par_total, course_rating, slope').eq('course_id', id).order('tee_name')
    const list = (data ?? []) as TeeInfo[]
    setFormTees(list)
    chooseTee(list, defaultTee(list, person)?.id ?? '')
  }

  function pickClub(c: Club | null) {
    setClub(c); setClubQuery('')
    const list = c ? playable.filter(x => x.club_id === c.id) : []
    pickCourse(list.length === 1 ? list[0].id : '')
  }

  async function submitForm() {
    if (!person) return
    if (!start || !end || end < start) { toast.error(t('badDates')); return }
    setSaving(true)
    const base = { start_date: start, end_date: end, tee_id: teeId || null, playing_handicap: hcp }
    const res = form === 'edit' && ringer
      ? await supabase.from('ringers').update(base).eq('id', ringer.id).select('id').single()
      : await supabase.from('ringers').insert({ ...base, player_id: person.id, course_id: courseId }).select('id').single()
    setSaving(false)
    if (res.error || !res.data) { Sentry.captureException(res.error); toast.error(t('saveError')); return }
    await loadRingers(person.id, res.data.id)
  }

  async function remove() {
    if (!person || !ringer || !window.confirm(t('deleteConfirm'))) return
    const { error: e } = await supabase.from('ringers').delete().eq('id', ringer.id)
    if (e) { toast.error(t('saveError')); return }
    await loadRingers(person.id)
  }

  // ── Enregistrement de la carte ──
  const outOfPeriod = (iso: string) => !!ringer && (iso < ringer.start_date || iso > ringer.end_date || iso > todayIso())
  const badDate = Object.keys(draft).some(k => {
    const v = draft[Number(k)]
    return v != null && outOfPeriod(v.d ?? playDate)
  })

  async function save() {
    if (!ringer || !dirty) return
    if (badDate) { toast.error(t('outOfPeriod')); return }
    setSaving(true)
    try {
      // Relecture avant écriture : seuls les trous modifiés ici sont remplacés
      // (le joueur et un admin peuvent encoder chacun de leur côté)
      const { data: fresh, error: e1 } = await supabase.from('ringers').select('holes').eq('id', ringer.id).single()
      if (e1) throw e1
      const next = mergeDraft((fresh.holes ?? {}) as SavedHoles, draft, playDate)
      const { error: e2 } = await supabase.from('ringers').update({ holes: next }).eq('id', ringer.id).select('id').single()
      if (e2) throw e2
      setRingers(list => list.map(r => r.id === ringer.id ? { ...r, holes: next } : r))
      setDraft({}); setFix(false); setJustSaved(true)
      toast.success(t('saved'))
    } catch (e) {
      Sentry.captureException(e)
      toast.error(t('saveError'))
    } finally { setSaving(false) }
  }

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

  // La carte affiche le meilleur entre la saisie directe et les cartes comptées
  const { holes: saved, fromCard } = combineHoles(ringer?.holes ?? {}, rounds)
  const empty = Object.keys(saved).length === 0

  function totals(list: ScoringHole[]) {
    let par = 0, gross = 0, pts = 0, count = 0
    for (const h of list) {
      par += h.par
      const v = effective(saved, draft, h.hole_number, playDate)
      if (!v) continue
      gross += v.s; count++
      pts += getStablefordPoints(v.s, h.par, strokesReceived(phcp, h.stroke_index, holes))
    }
    return { par, gross: count ? gross : null, pts, count }
  }
  const total = totals(holes)
  const front = holes.filter(h => h.hole_number <= 9)
  const back = holes.filter(h => h.hole_number > 9)

  const subtotalRow = (label: string, list: ScoringHole[], strong = false) => {
    const s = totals(list)
    return (
      <tr className={`text-center font-black text-[14px] border-b border-slate-200 ${strong ? 'bg-slate-200' : 'bg-slate-100'}`}>
        <td className="py-2.5">{label}</td>
        <td>{s.par}</td>
        <td>{s.gross ?? '–'}</td>
        <td className="text-[#185FA5]">{s.pts}</td>
        <td className="text-[11px] font-semibold text-slate-500">{s.count}/{list.length}</td>
      </tr>
    )
  }

  const holeRow = (h: ScoringHole) => {
    const n = h.hole_number
    const v = effective(saved, draft, n, playDate)
    const changed = n in draft
    const card = fromCard.has(n) && !changed          // score venant d'une carte
    const locked = fix && fromCard.has(n)             // se corrige sur la carte elle-même
    return (
      <tr key={n} className={`border-b border-slate-100 text-center ${changed ? 'bg-amber-50' : ''}`}>
        <td className="py-1.5 font-black text-slate-800 text-[15px]">{n}</td>
        <td className="text-slate-600 text-[14px]">{h.par}</td>
        <td className="py-1.5">
          <div className="flex items-center justify-center gap-1">
            <button type="button" className={stepClass} aria-label={`− ${n}`} disabled={locked || (v ? v.s <= 1 : h.par <= 1)}
              onClick={() => setDraft(d => applyStep(saved, d, n, h.par, -1, fix))}>−</button>
            {v ? (
              <span className={`w-10 h-9 flex items-center justify-center rounded-lg font-black text-[16px] ${scoreColor(v.s, h.par)}`}>{v.s}</span>
            ) : (
              <button type="button" onClick={() => setDraft(d => applyStep(saved, d, n, h.par, 0, fix))}
                className="w-10 h-9 rounded-lg font-bold text-[15px] text-slate-400 bg-slate-50 border border-dashed border-slate-300">{h.par}</button>
            )}
            <button type="button" className={stepClass} aria-label={`+ ${n}`} disabled={locked || !canIncrease(saved, draft, n, fix)}
              onClick={() => setDraft(d => applyStep(saved, d, n, h.par, +1, fix))}>+</button>
          </div>
        </td>
        <td className="font-black text-[#185FA5] text-[15px]">{v ? getStablefordPoints(v.s, h.par, strokesReceived(phcp, h.stroke_index, holes)) : '–'}</td>
        <td className="text-[12px] text-slate-600">
          {!v ? '–' : fix && !locked ? (
            <span className="flex items-center justify-center gap-1">
              <input type="date" value={v.d} max={todayIso()} className="w-[7.2rem] border border-slate-200 rounded-md bg-white px-1 py-1"
                onChange={e => e.target.value && setDraft(d => ({ ...d, [n]: { ...d[n], s: v.s, d: e.target.value } }))} />
              <button type="button" aria-label={`${t('clearHole')} ${n}`} className="text-red-600 font-black px-1"
                onClick={() => setDraft(d => {
                  const next = { ...d }
                  if (saved[n]) next[n] = null; else delete next[n]
                  return next
                })}>✕</button>
            </span>
          ) : <>{short(v.d)}{card && <span className="ml-1" title={t('fromCard')} aria-label={t('fromCard')}>📋</span>}</>}
        </td>
      </tr>
    )
  }

  const matches = clubQuery.trim() ? clubs.filter(c => norm(c.name).includes(norm(clubQuery.trim()))).slice(0, 30) : []
  const clubCourses = club ? playable.filter(c => c.club_id === club.id) : []

  return (
    <div className="p-4 sm:p-6 max-w-2xl pb-40 sm:pb-24">
      <a href="/scorecard" onClick={e => { if (!leaveOk()) e.preventDefault() }}
        className="text-[13px] font-semibold text-[#185FA5] on-bg">← {t('back')}</a>
      <h1 className="text-[22px] font-black text-slate-900 tracking-tight mt-2 mb-1">{t('title')}</h1>
      <p className="text-[13px] text-slate-700 on-bg mb-3">{t('intro')}</p>

      {people.length > 1 && (
        <div className="mb-3">
          <label className={labelClass}>{t('forWhom')}</label>
          <select value={playerId} onChange={e => { if (leaveOk()) { setDraft({}); setRingers([]); setSelectedId(''); setForm(null); setPlayerId(e.target.value) } }} className={selectClass}>
            {people.map((p, i) => <option key={p.id} value={p.id}>{p.surname} {p.first_name}{i === 0 ? ` (${t('me')})` : ''}</option>)}
          </select>
        </div>
      )}

      {listLoading ? <div className="h-24 bg-white/50 rounded-xl animate-pulse" /> : form ? (
        <div className="rounded-xl border border-white/60 shadow-sm p-4 space-y-4" style={cardStyle}>
          <p className="text-[15px] font-extrabold text-slate-800">{form === 'new' ? t('newRinger') : t('settings')}</p>
          {form === 'new' && (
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
          )}
          {form === 'new' && club && clubCourses.length > 1 && (
            <div>
              <label className={labelClass}>{t('course')}</label>
              <select value={courseId} onChange={e => pickCourse(e.target.value)} className={selectClass}>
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
            {formTees.length > 0 && (
              <div>
                <label className={labelClass}>{t('tee')}</label>
                <select value={teeId} onChange={e => chooseTee(formTees, e.target.value)} className={selectClass}>
                  {formTees.map(x => <option key={x.id} value={x.id}>{x.tee_name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className={labelClass}>{t('handicap')}</label>
              <input type="number" inputMode="numeric" value={hcp} min={-10} max={60}
                onChange={e => setHcp(Math.round(Number(e.target.value) || 0))} className={selectClass} />
            </div>
          </div>
          <button type="button" onClick={submitForm} disabled={saving || (form === 'new' && !courseId)}
            className="w-full h-14 rounded-xl bg-[#185FA5] text-white text-[16px] font-bold disabled:opacity-40">
            {saving ? '…' : form === 'new' ? t('create') : t('saveSettings')}
          </button>
          {ringers.length > 0 && (
            <button type="button" onClick={() => setForm(null)}
              className="w-full h-11 rounded-xl bg-white border border-slate-200 text-[14px] font-semibold text-slate-700">{t('cancel')}</button>
          )}
          {form === 'edit' && (
            <button type="button" onClick={remove} className="text-[13px] font-semibold text-red-600">{t('delete')}</button>
          )}
        </div>
      ) : ringer && (
        <>
          {ringers.length > 1 && (
            <select value={ringer.id} onChange={e => { if (leaveOk()) { setDraft({}); setFix(false); setSelectedId(e.target.value) } }} className={`${selectClass} mb-3`}>
              {ringers.map(r => <option key={r.id} value={r.id}>{r.courses?.clubs?.name} · {long(r.start_date)}</option>)}
            </select>
          )}

          {/* ── Parcours et période ── */}
          <div className="rounded-xl border border-white/60 shadow-sm p-3 mb-3" style={cardStyle}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-slate-900">{ringer.courses?.clubs?.name}</p>
                <p className="text-[14px] font-bold text-[#185FA5]">{t('period', { start: long(ringer.start_date), end: long(ringer.end_date) })}</p>
                <p className="text-[12px] text-slate-600">{[ringer.courses?.course_name, tee?.tee_name, `${t('handicap')} ${phcp}`].filter(Boolean).join(' · ')}</p>
              </div>
              <button type="button" onClick={() => { if (leaveOk()) { setDraft({}); openForm('edit') } }}
                className="text-[13px] font-semibold text-[#185FA5] shrink-0">{t('edit')}</button>
            </div>
          </div>

          <div className="flex items-end gap-3 mb-1">
            <div className="flex-1">
              <label className={labelClass}>{t('playDate')}</label>
              <input type="date" value={playDate} max={todayIso()} onChange={e => e.target.value && setPlayDate(e.target.value)} className={selectClass} />
            </div>
          </div>
          {outOfPeriod(playDate) && <p className="text-[13px] font-semibold text-amber-700 mb-1">{t('outOfPeriod')}</p>}
          <p className="text-[13px] text-slate-700 on-bg mb-3">{fix ? t('fixHint') : empty ? t('firstHint') : t('nextHint')}</p>

          {/* ── La carte ── */}
          <div className="rounded-xl border border-white/60 shadow-sm overflow-x-auto mb-3" style={cardStyle}>
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                  <th className="py-2.5 w-9 font-semibold">{tc('scoring.hole')}</th>
                  <th className="w-8 font-semibold">Par</th>
                  <th className="font-semibold">Score</th>
                  <th className="w-9 font-semibold">Stb</th>
                  <th className="font-semibold">{t('date')}</th>
                </tr>
              </thead>
              <tbody>
                {front.map(holeRow)}
                {back.length > 0 && subtotalRow('OUT', front)}
                {back.map(holeRow)}
                {back.length > 0 && subtotalRow('IN', back)}
                {holes.length > 0 && subtotalRow('TOT', holes, true)}
              </tbody>
            </table>
          </div>

          <button type="button" onClick={save} disabled={saving || !dirty}
            className={`w-full h-14 rounded-xl text-white text-[17px] font-bold mb-3 ${justSaved && !dirty ? 'bg-green-600 disabled:bg-green-600 disabled:text-white' : 'bg-[#185FA5] disabled:bg-slate-300 disabled:text-slate-600'}`}>
            {saving ? '…' : justSaved && !dirty ? `✓ ${t('savedShort')}` : t('save')}
          </button>

          {fromCard.size > 0 && <p className="text-[12px] text-slate-700 on-bg mb-3">📋 {t('fromCard')}</p>}

          <a href={`/scorecard/history?ringer=${ringer.id}`} onClick={e => { if (!leaveOk()) e.preventDefault() }}
            className="flex items-center justify-center h-11 rounded-xl bg-white border border-[#185FA5] text-[14px] font-bold text-[#185FA5] mb-3">
            {t('history')}
          </a>

          {!empty && (
            <button type="button" onClick={() => setFix(v => !v)}
              className={`w-full h-11 rounded-xl border text-[14px] font-semibold ${fix ? 'bg-amber-100 border-amber-300 text-amber-900' : 'bg-white border-slate-200 text-slate-700'}`}>
              {fix ? t('fixDone') : t('fix')}
            </button>
          )}

          {/* ── Total et enregistrement, toujours visibles ── */}
          <div className="fixed bottom-[68px] sm:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-md rounded-xl border border-slate-200 bg-white/95 shadow-lg px-3 py-2 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-[20px] font-black text-slate-900 leading-tight">{total.pts} <span className="text-[12px] text-slate-500">{t('points')}</span></p>
              <p className="text-[12px] text-slate-600">{t('gross')} {total.gross ?? '–'} · {total.count}/{holes.length}</p>
            </div>
            {dirty && (
              <button type="button" onClick={() => { setDraft({}); setFix(false) }} className="text-[13px] font-semibold text-slate-600">{t('cancel')}</button>
            )}
            <button type="button" onClick={save} disabled={saving || !dirty}
              className={`h-12 px-5 rounded-xl text-white text-[15px] font-bold ${justSaved && !dirty ? 'bg-green-600 disabled:bg-green-600 disabled:text-white' : 'bg-[#185FA5] disabled:bg-slate-300 disabled:text-slate-600'}`}>
              {saving ? '…' : justSaved && !dirty ? `✓ ${t('savedShort')}` : t('save')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
