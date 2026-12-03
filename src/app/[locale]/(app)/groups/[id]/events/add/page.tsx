'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { resolveHcpRule, formatAllowances } from '@/lib/golf/scoring/handicapAllowance'
import { useTranslations, useLocale } from 'next-intl'
import { saveLastClubFilter, validLastClubFilter } from '@/lib/lastClubFilter'

const supabase = createClient()
const inputClass = "w-full border border-white/60 rounded-xl px-3 py-2.5 text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5] bg-white/70 backdrop-blur-sm"

export default function AddEventPage() {
  const params  = useParams()
  const groupId = params.id as string
  const t       = useTranslations()
  const [title, setTitle]               = useState('')
  const [location, setLocation]         = useState('')
  const [start, setStart]               = useState('')
  const [end, setEnd]                   = useState('')
  const [isGolf, setIsGolf]             = useState(true)
  const [eventKind, setEventKind]       = useState<'competition' | 'prize'>('competition')
  const [fee, setFee]                   = useState('')
  const [emailMessage, setEmailMessage] = useState('')
  const [scorecardNotes, setScorecardNotes] = useState('')
  const [extraActivityLabel, setExtraActivityLabel] = useState('')
  const [saving, setSaving]             = useState(false)
  const [error, setError]               = useState('')
  const [clubs, setClubs]               = useState<{ id: string; name: string; country: string; region: string | null }[]>([])
  const [selectedCountry, setSelectedCountry]         = useState('')
  const [selectedRegion, setSelectedRegion] = useState('')
  const [courses, setCourses]                         = useState<{ id: string; course_name: string }[]>([])
  const [formats, setFormats] = useState<{ id: string; name: string; team_format: string; hcp_percentage: number; hcp_allowances: number[] | null; match_play: boolean }[]>([])
  const [selectedClubId, setSelectedClubId]           = useState('')
  const [courseId, setCourseId]                       = useState('')
  const [competitionFormatId, setCompetitionFormatId] = useState('')
  const [maxParticipants, setMaxParticipants]         = useState('')
  const [hcpOverride, setHcpOverride] = useState('')

  useEffect(() => { loadRefs() }, [])
  useEffect(() => {
    if (selectedClubId) loadCourses(selectedClubId)
    else { setCourses([]); setCourseId('') }
  }, [selectedClubId])

  async function loadRefs() {
    const [{ data: clubsData }, { data: formatsData }] = await Promise.all([
      supabase.from('clubs').select('id, name, country, region').order('country, name'),
    supabase.from('competition_formats').select('id, name, team_format, hcp_percentage, hcp_allowances, match_play').order('name'),
      
    ])
    setClubs(clubsData || [])
    setFormats(formatsData || [])
    const last = validLastClubFilter(clubsData || [])
    setSelectedCountry(last.country)
    setSelectedRegion(last.region)
  }

  async function loadCourses(clubId: string) {
    const { data } = await supabase.from('courses').select('id, course_name').eq('club_id', clubId).order('course_name')
    setCourses(data || [])
    if (data?.length === 1) setCourseId(data[0].id)
    else setCourseId('')
  }

 async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    setError('')

    if (isGolf && (!selectedClubId || !courseId)) {
      setError(t('addEvent.clubCourseRequired'))
      return
    }

    setSaving(true)
    try {
      const { error: insertError } = await supabase.from('events').insert({
        group_id:              groupId,
        title:                 title.trim(),
        location:              location.trim() || null,
        starts_at:             start,
        ends_at:               end || null,
        is_golf:               isGolf,
        event_kind:            isGolf ? eventKind : 'competition',
        course_id:             courseId || null,
        competition_format_id: competitionFormatId || null,
        hcp_percentage_override: hcpOverride ? parseFloat(hcpOverride) : null,
        fee_per_person:        fee ? parseFloat(fee.replace(',', '.')) : null,
        email_message:         emailMessage || null,
        scorecard_notes:       scorecardNotes || null,
        extra_activity_label:  extraActivityLabel.trim() || null,
        max_participants:      maxParticipants ? parseInt(maxParticipants) : null,
      })
      if (insertError) { setError(insertError.message); setSaving(false); return }
      window.location.href = `/groups/${groupId}/events`
    } catch (e: any) {
      setError(e.message ?? t('addEvent.errorUnexpected'))
      setSaving(false)
    }
  }

  const regionsOfCountry = [...new Set(clubs.filter(c => (c.country || 'OTHER') === selectedCountry && c.region).map(c => c.region as string))].sort((a, b) => a.localeCompare(b, 'fr'))
  const clubsOfSelection = clubs.filter(c => (c.country || 'OTHER') === selectedCountry && (!selectedRegion || c.region === selectedRegion))

  return (
    <div className="p-5 sm:p-6 max-w-lg">
      <div className="mb-6">
        <h1 className="text-[22px] font-black text-slate-900 tracking-tight">{t('addEvent.title')}</h1>
        <p className="text-[13px] text-slate-900 mt-0.5">{t('addEvent.subtitle')}</p>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4 on-bg-card">

        <div>
          <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.titleLabel')}</label>
          <input value={title} onChange={e => setTitle(e.target.value)} required
            placeholder={t('addEvent.titlePlaceholder')} className={inputClass} />
        </div>

        <div>
          <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.location')}</label>
          <input value={location} onChange={e => setLocation(e.target.value)}
            placeholder={t('addEvent.locationPlaceholder')} className={inputClass} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.start')}</label>
            <input type="datetime-local" value={start} onChange={e => setStart(e.target.value)} required className={inputClass} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.end')}</label>
            <input type="datetime-local" value={end} onChange={e => setEnd(e.target.value)} className={inputClass} />
          </div>
        </div>

        <div className="h-px bg-white/40" />

        <div>
          <label className="block text-[12px] font-semibold text-slate-600 mb-2">{t('addEvent.eventType')}</label>
          <div className="flex gap-1 p-1 bg-white/40 rounded-xl w-fit">
            <button type="button" onClick={() => setIsGolf(true)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
                isGolf ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              {t('addEvent.golf')}
            </button>
            <button type="button" onClick={() => setIsGolf(false)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
                !isGolf ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
              {t('addEvent.other')}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5 on-bg">
            {isGolf ? t('addEvent.golfHint') : t('addEvent.otherHint')}
          </p>
        </div>

        {isGolf && (
          <>
            <div className="h-px bg-white/40" />

            <div>
              <label className="block text-[12px] font-semibold text-slate-600 mb-2">{t('addEvent.kindLabel')}</label>
              <div className="flex gap-1 p-1 bg-white/40 rounded-xl w-fit">
                <button type="button" onClick={() => setEventKind('competition')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
                    eventKind === 'competition' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                  {t('addEvent.kindCompetition')}
                </button>
                <button type="button" onClick={() => setEventKind('prize')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
                    eventKind === 'prize' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                  {t('addEvent.kindPrize')}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 on-bg">{t('addEvent.kindHint')}</p>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.club')}</label>
              <div className="flex gap-2">
                <select value={selectedCountry} onChange={e => { setSelectedCountry(e.target.value); setSelectedRegion(''); setSelectedClubId(''); saveLastClubFilter(e.target.value, '') }} className={inputClass.replace('w-full', 'w-[5.5rem] shrink-0')}>
                  <option value="">🌍 {t('clubs.country')}</option>
                  {[...new Set(clubs.map(c => c.country || 'OTHER'))].sort().map(country => (
                    <option key={country} value={country}>{country}</option>
                  ))}
                </select>
                <select value={selectedRegion} onChange={e => { setSelectedRegion(e.target.value); setSelectedClubId(''); saveLastClubFilter(selectedCountry, e.target.value) }} className={inputClass.replace('w-full', 'w-[8.5rem] shrink-0')}
                  disabled={!selectedCountry || regionsOfCountry.length === 0}>
                  <option value="">{t('clubs.allRegions')}</option>
                  {regionsOfCountry.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <select value={selectedClubId} onChange={e => setSelectedClubId(e.target.value)} className={inputClass.replace('w-full', 'flex-1 min-w-0')} disabled={!selectedCountry}>
                  <option value="">{t('addEvent.chooseClub')}</option>
                  {clubsOfSelection.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {selectedClubId && (
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.course')}</label>
                <select value={courseId} onChange={e => setCourseId(e.target.value)} className={inputClass}>
                  <option value="">{t('addEvent.chooseCourse')}</option>
                  {courses.map(c => <option key={c.id} value={c.id}>{c.course_name}</option>)}
                </select>
                {courses.length === 0 && (
                  <p className="text-[11px] text-amber-600 mt-1.5">
                    {t('addEvent.noCourse')}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addEvent.format')}</label>
              <select value={competitionFormatId} onChange={e => setCompetitionFormatId(e.target.value)} className={inputClass}>
                <option value="">{t('addEvent.chooseFormat')}</option>
                {formats.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
              {(() => {
                const selected = formats.find(f => f.id === competitionFormatId)
                if (!selected) return null
                const rule = resolveHcpRule(selected)
                return (
                  <div className="mt-3">
                    <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
                      {t('addEvent.hcpPercent')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.hcpDefault', { value: formatAllowances(rule.allowances) })}</span>
                    </label>
                    <input type="number" min={0} max={100} step={5}
                      value={hcpOverride} onChange={e => setHcpOverride(e.target.value)}
                      placeholder={String(rule.allowances[0])}
                      className={inputClass} />
                    <p className="text-[11px] text-slate-400 mt-1 on-bg">{t('addEvent.hcpOverrideHint')}</p>
                  </div>
                )
              })()}
            </div>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
              {t('addEvent.fee')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.feeOptional')}</span>
            </label>
            <input value={fee} onChange={e => setFee(e.target.value)} placeholder={t('addEvent.feePlaceholder')} className={inputClass} />
            {fee && <p className="text-[11px] text-slate-500 mt-1 on-bg">{t('addEvent.feeHint')}</p>}
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
              {t('addEvent.maxParticipants')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.maxOptional')}</span>
            </label>
            <input value={maxParticipants} onChange={e => setMaxParticipants(e.target.value)}
              placeholder={t('addEvent.maxPlaceholder')} type="number" min="1" className={inputClass} />
            {maxParticipants && <p className="text-[11px] text-slate-500 mt-1 on-bg">{t('addEvent.maxHint')}</p>}
          </div>
        </div>

        <div>
          <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
            {t('addEvent.emailMessage')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.emailOptional')}</span>
          </label>
          <textarea value={emailMessage} onChange={e => setEmailMessage(e.target.value)}
            placeholder={t('addEvent.emailPlaceholder')} rows={3}
            className={`${inputClass} resize-none`} />
          <p className="text-[11px] text-slate-500 mt-1 on-bg">{t('addEvent.emailHint')}</p>
        </div>

        <div>
          <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
            {t('addEvent.extraActivity')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.emailOptional')}</span>
          </label>
          <input value={extraActivityLabel} onChange={e => setExtraActivityLabel(e.target.value)}
            placeholder={t('addEvent.extraActivityPlaceholder')} className={inputClass} />
          <p className="text-[11px] text-slate-500 mt-1 on-bg">
            {t('addEvent.extraActivityHint')}
          </p>
        </div>

        <div>
        <label className="block text-[12px] font-semibold text-slate-600 mb-1.5 on-bg">
          {t('addEvent.scorecardNotes')} <span className="text-slate-400 font-normal on-bg">— {t('addEvent.emailOptional')}</span>
        </label>
        <textarea value={scorecardNotes} onChange={e => setScorecardNotes(e.target.value)}
          placeholder={t('addEvent.scorecardNotesPlaceholder')}
          rows={3} className={`${inputClass} resize-none placeholder-slate-300`} />
        <p className="text-[11px] text-slate-500 mt-1 on-bg">{t('addEvent.scorecardNotesHint')}</p>
      </div>

        {error && <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</div>}

        <div className="flex gap-2 pt-2">
          <button type="submit" disabled={saving}
            className="bg-[#185FA5] text-white text-[13px] font-semibold px-5 py-2.5 rounded-xl hover:bg-[#0C447C] disabled:opacity-50 transition-colors">
            {saving ? t('addEvent.saving') : t('addEvent.save')}
          </button>
          <button type="button" onClick={() => { window.location.href = `/groups/${groupId}/events` }}
            className="text-[13px] font-semibold px-5 py-2.5 rounded-xl border border-white/50 text-slate-600 hover:bg-white/30 transition-colors">
            {t('addEvent.cancel')}
          </button>
        </div>

      </form>
    </div>
  )
}