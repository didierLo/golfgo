'use client'

// « Compter pour mon Ringer Score » sur la carte d'un événement. Cochée par défaut :
// décocher inscrit l'événement dans ringers.excluded_cards (enregistré immédiatement).

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import toast from 'react-hot-toast'
import * as Sentry from '@sentry/nextjs'
import { createClient } from '@/lib/supabase/client'
import { eventDay } from '@/lib/golf/scoring/ringerRounds'

const supabase = createClient()

type Row = { id: string; start_date: string; end_date: string; excluded_cards: string[] | null }

const box = 'rounded-xl border border-white/60 shadow-sm p-3 mb-4'
const style = { background: 'rgba(255,255,255,0.75)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as const

export default function EventRingerCheckbox({ playerId, eventId, courseId, startsAt }: {
  playerId: string; eventId: string; courseId: string; startsAt: string
}) {
  const t = useTranslations('ringer')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    setRows(null)
    supabase.from('ringers').select('id, start_date, end_date, excluded_cards')
      .eq('player_id', playerId).eq('course_id', courseId)
      .then(({ data, error }) => {
        if (error) Sentry.captureException(error)
        else if (!cancelled) setRows(data ?? [])
      })
    return () => { cancelled = true }
  }, [playerId, courseId, eventId])

  if (!rows) return null

  if (rows.length === 0) return (
    <a href="/scorecard/ringer" className={`${box} block text-[14px] font-semibold text-[#185FA5]`} style={style}>
      {t('createForCourse')} →
    </a>
  )

  const day = eventDay(startsAt)
  const covering = rows.filter(r => day >= r.start_date && day <= r.end_date)
  if (covering.length === 0) return (
    <p className={`${box} text-[13px] font-semibold text-amber-700`} style={style}>{t('countEventOutside')}</p>
  )

  const checked = covering.some(r => !(r.excluded_cards ?? []).includes(eventId))

  async function toggle(next: boolean) {
    setSaving(true)
    const updated = covering.map(r => {
      const others = (r.excluded_cards ?? []).filter(id => id !== eventId)
      return { ...r, excluded_cards: next ? others : [...others, eventId] }
    })
    const results = await Promise.all(updated.map(r =>
      supabase.from('ringers').update({ excluded_cards: r.excluded_cards }).eq('id', r.id).select('id').single()))
    setSaving(false)
    const failed = results.find(r => r.error)
    if (failed) { Sentry.captureException(failed.error); toast.error(t('saveError')); return }
    setRows(list => (list ?? []).map(r => updated.find(u => u.id === r.id) ?? r))
    toast.success(t('saved'))
  }

  return (
    <label className={`${box} flex items-start gap-3 cursor-pointer`} style={style}>
      <input type="checkbox" checked={checked} disabled={saving} onChange={e => toggle(e.target.checked)}
        className="w-6 h-6 accent-[#185FA5] shrink-0" />
      <span>
        <span className="block text-[15px] font-bold text-slate-900">{t('count')}</span>
        <span className="block text-[12px] text-slate-600">{t('countEventHint')}</span>
      </span>
    </label>
  )
}
