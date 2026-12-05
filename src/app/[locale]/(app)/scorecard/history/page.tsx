'use client'

// Mon historique par trou : une colonne par date, le meilleur score retenu mis en couleur.
// Avec un Ringer : cartes cochées de la période + scores encodés sur la carte Ringer.
// Sans Ringer : toutes les cartes hors événement du parcours.

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import * as Sentry from '@sentry/nextjs'
import { createClient } from '@/lib/supabase/client'
import { holeHistory, scoreColor, type RingerRound, type SavedHoles } from '@/lib/golf/scoring/ringerCard'
import { loadRingerRounds } from '@/lib/golf/scoring/ringerRounds'

const supabase = createClient()

type Hole = { hole_number: number; par: number }
type Source = {
  key: string; course_id: string; label: string
  ringer?: { id: string; player_id: string; course_id: string; start_date: string; end_date: string; holes: SavedHoles }
}

export default function HoleHistoryPage() {
  const t = useTranslations('history')
  const tc = useTranslations()
  const locale = useLocale()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [sources, setSources] = useState<Source[]>([])
  const [key, setKey] = useState('')
  const [myId, setMyId] = useState('')
  const [backHref, setBackHref] = useState('/scorecard/free')
  const [holes, setHoles] = useState<Hole[]>([])
  const [rounds, setRounds] = useState<RingerRound[]>([])
  const [manual, setManual] = useState<SavedHoles>({})
  const [detailLoading, setDetailLoading] = useState(false)

  const shortFmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit' }), [locale])
  const longFmt = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' }), [locale])
  const at = (iso: string) => new Date(`${iso}T12:00:00`)

  useEffect(() => {
    ;(async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.user) { setError(tc('scorecard.notConnected')); setLoading(false); return }
      const { data: me } = await supabase.from('players').select('id').eq('user_id', session.user.id).single()
      if (!me) { setError(tc('scorecard.noProfile')); setLoading(false); return }
      setMyId(me.id)

      const q = new URLSearchParams(window.location.search)
      const ringerId = q.get('ringer')
      if (ringerId) setBackHref('/scorecard/ringer')
      const fields = 'id, player_id, course_id, start_date, end_date, holes, courses(clubs(name))'
      const [ringersRes, roundsRes] = await Promise.all([
        ringerId
          ? supabase.from('ringers').select(fields).eq('id', ringerId)
          : supabase.from('ringers').select(fields).eq('player_id', me.id).order('start_date', { ascending: false }),
        ringerId
          ? Promise.resolve({ data: [], error: null })
          : supabase.from('personal_rounds').select('course_id, courses(clubs(name))').eq('player_id', me.id).order('played_on', { ascending: false }),
      ])
      if (ringersRes.error || roundsRes.error) { setError(t('loadError')); setLoading(false); return }

      const list: Source[] = ((ringersRes.data ?? []) as any[]).map(r => ({
        key: r.id, course_id: r.course_id, ringer: r,
        label: `Ringer · ${r.courses?.clubs?.name ?? ''} · ${longFmt.format(at(r.start_date))}`,
      }))
      const seen = new Set(list.map(s => s.course_id))
      for (const r of (roundsRes.data ?? []) as any[]) {
        if (seen.has(r.course_id)) continue
        seen.add(r.course_id)
        list.push({ key: r.course_id, course_id: r.course_id, label: r.courses?.clubs?.name ?? '—' })
      }
      setSources(list)
      const wanted = q.get('course')
      setKey((list.find(s => s.course_id === wanted) ?? list[0])?.key ?? '')
      setLoading(false)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const source = sources.find(s => s.key === key)

  useEffect(() => {
    if (!source || !myId) return
    let cancelled = false
    setDetailLoading(true)
    ;(async () => {
      try {
        const { data: h, error: e } = await supabase.from('course_holes').select('hole_number, par').eq('course_id', source.course_id).order('hole_number')
        if (e) throw e
        let list: RingerRound[]
        if (source.ringer) list = await loadRingerRounds(source.ringer, myId)
        else {
          const { data, error: e2 } = await supabase.from('personal_rounds')
            .select('played_on, personal_round_scores(hole, strokes)').eq('player_id', myId).eq('course_id', source.course_id)
          if (e2) throw e2
          list = ((data ?? []) as any[]).map(r => ({
            date: r.played_on, holes: Object.fromEntries(r.personal_round_scores.map((s: any) => [s.hole, s.strokes])),
          }))
        }
        if (cancelled) return
        setHoles((h ?? []) as Hole[]); setRounds(list); setManual(source.ringer?.holes ?? {})
      } catch (e) {
        Sentry.captureException(e)
        if (!cancelled) setError(t('loadError'))
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, myId])

  const history = useMemo(() => holeHistory(manual, rounds), [manual, rounds])

  if (loading) return <div className="p-6"><div className="h-40 bg-white/50 rounded-xl animate-pulse" /></div>

  const sticky = 'sticky bg-white z-10'

  return (
    <div className="p-4 sm:p-6 max-w-2xl pb-28 sm:pb-8">
      <a href={backHref} className="text-[13px] font-semibold text-[#185FA5] on-bg">← {t('back')}</a>
      <h1 className="text-[22px] font-black text-slate-900 tracking-tight mt-2 mb-3">{t('title')}</h1>

      {error && <p className="text-[15px] font-bold text-slate-700">{error}</p>}

      {sources.length > 1 && (
        <select value={key} onChange={e => setKey(e.target.value)}
          className="w-full border border-slate-200 rounded-xl px-3 py-3 text-[15px] bg-white mb-3">
          {sources.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      )}
      {sources.length === 1 && <p className="text-[14px] font-bold text-slate-900 on-bg mb-3">{sources[0].label}</p>}

      {!error && (detailLoading ? <div className="h-40 bg-white/50 rounded-xl animate-pulse" />
        : history.dates.length === 0 ? <p className="text-[14px] text-slate-700 on-bg">{t('empty')}</p>
        : (
          <>
            <p className="text-[13px] text-slate-700 on-bg mb-2">{t('hint')}</p>
            <div className="rounded-xl border border-white/60 shadow-sm overflow-x-auto bg-white">
              <table className="border-collapse text-[14px] text-center">
                <thead>
                  <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                    <th className={`${sticky} left-0 w-10 min-w-10 py-2.5`}>{tc('scoring.hole')}</th>
                    <th className={`${sticky} left-10 w-9 min-w-9`}>Par</th>
                    <th className={`${sticky} left-[4.75rem] w-14 min-w-14 border-r border-slate-200`}>{t('best')}</th>
                    {history.dates.map(d => <th key={d} className="w-14 min-w-14 font-semibold">{shortFmt.format(at(d))}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {holes.map(h => {
                    const row = history.rows[h.hole_number]
                    return (
                      <tr key={h.hole_number} className="border-b border-slate-100">
                        <td className={`${sticky} left-0 py-2 font-black`}>{h.hole_number}</td>
                        <td className={`${sticky} left-10 text-slate-600`}>{h.par}</td>
                        <td className={`${sticky} left-[4.75rem] border-r border-slate-200`}>
                          {row ? <span className={`inline-block w-9 rounded-md py-0.5 font-black ${scoreColor(row.best, h.par)}`}>{row.best}</span> : '–'}
                        </td>
                        {history.dates.map(d => (
                          <td key={d}>
                            {row?.byDate[d] != null && <span className={`inline-block w-9 rounded-md py-0.5 font-bold ${scoreColor(row.byDate[d], h.par)}`}>{row.byDate[d]}</span>}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        ))}
    </div>
  )
}
