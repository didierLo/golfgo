'use client'

// Barre d'actions habituelle (imprimer, aperçu, WhatsApp, envoyer) pour une carte hors événement.

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import toast from 'react-hot-toast'
import { buildFreeCardHtml, type FreeCard } from '@/lib/golf/scorecards/freeCardHtml'
import { getStablefordPoints, strokesReceived } from '@/lib/golf/scoring/stableford'
import { DATE_LOCALE, normalizeLocale, type EmailT } from '@/lib/i18n/types'

type Props = { card: Omit<FreeCard, 'dateLabel'>; courseId: string; teeId: string | null; playedOn: string; disabled?: boolean }

const base = 'w-11 h-11 flex items-center justify-center rounded-xl border text-[18px] transition-colors shrink-0'
const normal = `${base} border-slate-200 text-slate-600 bg-white hover:bg-slate-50 disabled:text-slate-300 disabled:bg-slate-50 disabled:opacity-50`
const blue = `${base} border-[#185FA5] bg-[#185FA5] text-white hover:bg-[#0C447C] disabled:opacity-50`

export default function FreeCardBar({ card, courseId, teeId, playedOn, disabled = false }: Props) {
  const tAll = useTranslations()
  const t = useTranslations('freeRound')
  const locale = normalizeLocale(useLocale())
  const [sending, setSending] = useState(false)

  const dateLabel = new Date(`${playedOn}T12:00:00`).toLocaleDateString(DATE_LOCALE[locale], { day: 'numeric', month: 'long', year: 'numeric' })
  const played = [...card.holes].sort((a, b) => a.hole_number - b.hole_number).filter(h => card.scores[h.hole_number])

  function openCard(autoPrint: boolean) {
    const html = buildFreeCardHtml({ t: tAll as unknown as EmailT, lang: locale }, { ...card, dateLabel }, autoPrint)
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const win = window.open(url, '_blank')
    if (!win) {
      toast.error(tAll('common.popupBlocked'))
      URL.revokeObjectURL(url)
    } else {
      setTimeout(() => URL.revokeObjectURL(url), 300000)
    }
  }

  function whatsApp() {
    let gross = 0, net = 0, pts = 0
    for (const h of played) {
      const s = card.scores[h.hole_number], r = strokesReceived(card.phcp, h.stroke_index, card.holes)
      gross += s; net += s - r; pts += getStablefordPoints(s, h.par, r)
    }
    const lines = [
      `⛳ *${[card.clubName, card.courseName].filter(Boolean).join(' · ')}*`,
      [dateLabel, card.teeName, `HCP ${card.phcp}`].filter(Boolean).join(' · '),
      `${card.firstName} ${card.surname}`,
      '',
      `*${pts} ${t('points')}* · ${t('gross')} ${gross} · ${tAll('scoring.net')} ${net} (${t('holesCount', { count: played.length })})`,
      '',
      ...played.map(h => `${tAll('scoring.hole')} ${h.hole_number} (par ${h.par}) : ${card.scores[h.hole_number]}`),
    ]
    window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer')
  }

  async function email() {
    setSending(true)
    try {
      const res = await fetch('/api/send-free-card', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId, teeId, playedOn, phcp: card.phcp, scores: card.scores, locale }),
      })
      const json = await res.json()
      if (!json.success) toast.error(t('emailError'))
      else if (json.queued) toast.success(t('emailQueued'), { duration: 6000 })
      else toast.success(t('emailSent', { email: json.to }), { duration: 6000 })
    } catch {
      toast.error(t('emailError'))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex items-center justify-end gap-1.5 ml-auto">
      <button type="button" onClick={() => openCard(true)} disabled={disabled} title={tAll('scoring.print')} aria-label={tAll('scoring.print')} className={normal}>🖨</button>
      <button type="button" onClick={() => openCard(false)} disabled={disabled} title={tAll('scoring.preview')} aria-label={tAll('scoring.preview')} className={normal}>👁</button>
      <button type="button" onClick={whatsApp} disabled={disabled || played.length === 0} title="WhatsApp" aria-label="WhatsApp" className={normal}>💬</button>
      <button type="button" onClick={email} disabled={disabled || sending} title={t('emailMe')} aria-label={t('emailMe')} className={blue}>{sending ? '⏳' : '📤'}</button>
    </div>
  )
}
