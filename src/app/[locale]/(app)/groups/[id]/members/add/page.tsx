'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import BulkAddPlayersModal from '@/components/players/BulkAddPlayersModal'
import ImportPlayers from '@/components/players/ImportPlayers'
import { useTranslations } from 'next-intl'

const supabase = createClient()
const inputClass = "w-full border border-white/60 rounded-xl px-3 py-2.5 text-[13px] text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5] bg-white/70 backdrop-blur-sm"

const TEE_OPTIONS = [
  { value: 'yellow', label: 'Yellow', color: '#EF9F27' },
  { value: 'red',    label: 'Red',    color: '#E24B4A' },
  { value: 'white',  label: 'White',  color: '#B4B2A9' },
  { value: 'blue',   label: 'Blue',   color: '#378ADD' },
]

type Player   = { id: string; first_name: string; surname: string; federal_no: string | null; whs: number | null }
type Gender   = 'M' | 'F'
type TeeColor = 'yellow' | 'red' | 'white' | 'blue'
type Role     = 'member' | 'guest'

export default function AddMemberPage() {
  const params  = useParams()
  const groupId = params.id as string
  const t       = useTranslations()

  const [search, setSearch]                   = useState('')
  const [results, setResults]                 = useState<Player[]>([])
  const [loadingKey, setLoadingKey]           = useState<string | null>(null)
  const [added, setAdded]                     = useState<Record<string, Role>>({})
  const [isListModalOpen, setIsListModalOpen] = useState(false)
  const [showImport, setShowImport]           = useState(false)
  const [showCreate, setShowCreate]           = useState(false)
  const [form, setForm] = useState({
    first_name: '', surname: '', federal_no: '', whs: '', email: '', phone: '',
    gender: 'M' as Gender, default_tee_color: 'yellow' as TeeColor,
  })
  const [saving, setSaving]       = useState(false)
  const [error, setError]         = useState('')
  const [guestMode, setGuestMode] = useState(false)

  useEffect(() => {
    if (search.length < 2) { setResults([]); return }
    searchPlayers()
  }, [search])

  async function searchPlayers() {
    // Fonction contrôlée (réservée aux organisateurs de ce groupe) : identité minimale, 50 résultats maximum (liste défilante).
    const { data } = await supabase.rpc('catalog_search', { p_group_id: groupId, p_term: search })
    setResults(data || [])
  }

  async function addExisting(playerId: string, role: Role) {
    const key = `${playerId}-${role}`
    setLoadingKey(key)
    const { data: existing } = await supabase.from('groups_players')
      .select('id, role').eq('group_id', groupId).eq('player_id', playerId).maybeSingle()

    let err: any = null
    if (existing) {
      // ── PROTECTION : ne jamais écraser un owner ──────────────────────────
      if (existing.role === 'owner') {
        alert(t('addMember.alreadyMember', { role: t('members.admin') }))
        setLoadingKey(null); return
      }
      if (existing.role === role) {
        alert(t('addMember.alreadyMember', { role: role === 'guest' ? t('addMember.visitor') : t('addMember.member') }))
        setLoadingKey(null); return
      }
      const { error } = await supabase.from('groups_players').update({ role }).eq('id', existing.id)
      err = error
    } else {
      const { error } = await supabase.from('groups_players').insert({ group_id: groupId, player_id: playerId, role })
      err = error
    }

    if (err) { alert(err.message); setLoadingKey(null); return }
    setAdded(prev => ({ ...prev, [playerId]: role }))
    setSearch(''); setResults([]); setLoadingKey(null)
  }

  function setGender(gender: Gender) {
    setForm(f => ({ ...f, gender, default_tee_color: gender === 'M' ? 'yellow' : 'red' }))
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!form.surname.trim() || !form.first_name.trim()) { setError(t('addMember.nameRequired')); return }
    if (!guestMode && !form.federal_no.trim()) { setError(t('addMember.federalRequired')); return }
    setSaving(true); setError(''); setSearch(''); setResults([])

    if (!guestMode && form.federal_no.trim()) {
      const federal = form.federal_no.trim().toUpperCase()
      const { data: found } = await supabase.rpc('catalog_lookup', { p_group_id: groupId, p_federals: [federal] })
      const existing = found?.[0]
      if (existing) { await addExisting(existing.id, 'member'); setShowCreate(false); setSaving(false); return }
    }

    const federal = form.federal_no.trim() ? form.federal_no.trim().toUpperCase() : null
    const newPlayerId = crypto.randomUUID()
    const { error: playerError } = await supabase.from('players').insert({
      id: newPlayerId,
      first_name: form.first_name.trim(), surname: form.surname.trim(),
      federal_no: federal,
      whs: form.whs ? parseFloat(form.whs.replace(',', '.')) : null,
      email: form.email.trim() || null, phone: form.phone.trim() || null,
      gender: form.gender, default_tee_color: form.default_tee_color,
    })

    if (playerError) { setError(playerError.message ?? t('addMember.errorPlayer')); setSaving(false); return }

    const role: Role = guestMode ? 'guest' : 'member'
    const { error: gpError } = await supabase.from('groups_players').insert({ group_id: groupId, player_id: newPlayerId, role })
    if (gpError) { setError(gpError.message); setSaving(false); return }

    setAdded(prev => ({ ...prev, [newPlayerId]: role }))
    setShowCreate(false)
    setForm({ first_name: '', surname: '', federal_no: '', whs: '', email: '', phone: '', gender: 'M', default_tee_color: 'yellow' })
    setSaving(false)
  }

  const addedCount = Object.keys(added).length

  return (
    <div className="p-5 sm:p-6 max-w-xl">
      <div className="mb-6">
        <div className="flex items-start justify-between mb-1">
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">{t('addMember.title')}</h1>
          <a href={`/groups/${groupId}/members`}
            className="text-[12px] font-semibold text-slate-900 hover:text-slate-700 transition-colors mt-1">
            {t('addMember.back')}
          </a>
        </div>
        <p className="text-[13px] text-slate-600">{t('addMember.subtitle')}</p>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-6">
        <button onClick={() => setIsListModalOpen(true)}
          className="flex flex-col items-center gap-2 px-2 py-3 rounded-2xl border transition-all hover:scale-[1.02] active:scale-[0.98]"
          style={{ background: 'rgba(255,255,255,0.85)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderColor: 'rgba(255,255,255,0.9)', boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(24,95,165,0.10)' }}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M4 5h12M4 10h12M4 15h7" stroke="#185FA5" strokeWidth="1.7" strokeLinecap="round"/></svg>
          </div>
          <span className="text-[11px] font-bold text-slate-700 text-center leading-tight">{t('addMember.fromList')}</span>
        </button>

        <button onClick={() => setShowImport(true)}
          className="flex flex-col items-center gap-2 px-3 py-4 rounded-2xl border transition-all hover:scale-[1.02] active:scale-[0.98]"
          style={{ background: 'rgba(235,243,252,0.70)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderColor: 'rgba(24,95,165,0.18)', boxShadow: '0 2px 16px rgba(24,95,165,0.08)' }}>
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(24,95,165,0.13)' }}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 3v9M7 9l3 3 3-3" stroke="#185FA5" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M4 14v1a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-1" stroke="#185FA5" strokeWidth="1.7" strokeLinecap="round"/></svg>
          </div>
          <span className="text-[11px] font-bold text-[#185FA5] text-center leading-tight">{t('addMember.importXlsx')}</span>
        </button>

        <button onClick={() => {
            import('@/components/players/ImportPlayers').then(() => {
              const XLSX = require('xlsx')
              const ws = XLSX.utils.aoa_to_sheet([
                ['federal_no','first_name','surname','whs','email','phone','home_club'],
                ['BEL123456','Jean','DUPONT',12.4,'jean.dupont@email.com','+32470123456','Royal Golf Club'],
              ])
              ws['!cols'] = [{wch:14},{wch:15},{wch:15},{wch:8},{wch:28},{wch:16},{wch:25}]
              const wb = XLSX.utils.book_new()
              XLSX.utils.book_append_sheet(wb, ws, 'Joueurs')
              XLSX.writeFile(wb, 'template_joueurs_golfgo.xlsx')
            })
          }}
          className="flex flex-col items-center gap-2 px-3 py-4 rounded-2xl border transition-all hover:scale-[1.02] active:scale-[0.98]"
          style={{ background: 'rgba(59,130,246,0.08)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderColor: 'rgba(255,255,255,0.9)', boxShadow: '0 2px 16px rgba(0,0,0,0.06)' }}>
          <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(59,130,246,0.15)' }}>
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M6 2h5l3 3v11a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z" stroke="#3B82F6" strokeWidth="1.5"/></svg>
          </div>
          <span className="text-[11px] font-bold text-slate-700 text-center leading-tight">{t('addMember.templateXlsx')}</span>
        </button>
      </div>

      {addedCount > 0 && (
        <div className="mb-4 px-4 py-3 bg-[#EAF3DE] border border-[#C0DD97] rounded-xl text-[12px] font-semibold text-[#3B6D11]">
          {t('addMember.added', { count: addedCount })}
        </div>
      )}

      {!showCreate && (
        <div className="flex flex-col gap-2">
          <div className="rounded-2xl border p-4"
            style={{ background: 'rgba(255,255,255,0.82)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)', borderColor: 'rgba(255,255,255,0.9)', boxShadow: '0 1px 8px rgba(0,0,0,0.06)' }}>
            <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.searchLabel')}</label>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('addMember.searchPlaceholder')} className={inputClass} autoFocus />
            {results.length > 0 && (
              <div className="rounded-xl border border-white/60 shadow-sm overflow-y-auto overscroll-contain max-h-[60vh] mt-3"
                style={{ background: "#ffffff", border: '1px solid #E2E8F0' }}>
                {results.map((p, i) => {
                  const addedRole = added[p.id]
                  return (
                    <div key={p.id} className={`flex items-center gap-3 px-4 py-3 ${i < results.length - 1 ? 'border-b border-white/30' : ''}`}>
                      <div className="w-8 h-8 rounded-full bg-[#EBF3FC] flex items-center justify-center text-[11px] font-bold text-[#0C447C] shrink-0">
                        {p.first_name[0]}{p.surname[0]}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-semibold text-slate-900">{p.first_name} {p.surname}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.federal_no && t('addMember.federalLabel', { no: p.federal_no })}{p.whs != null && ` · WHS ${p.whs}`}
                        </div>
                      </div>
                      {addedRole ? (
                        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full"
                          style={addedRole === 'guest' ? { background: '#FEF3C7', color: '#92400E' } : { background: '#EAF3DE', color: '#3B6D11' }}>
                          ✓ {addedRole === 'guest' ? t('addMember.visitor') : t('addMember.member')}
                        </span>
                      ) : (
                        <div className="flex gap-1.5 shrink-0">
                          <button onClick={() => addExisting(p.id, 'member')} disabled={loadingKey === `${p.id}-member`}
                            className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-[#185FA5] text-[#185FA5] bg-white hover:bg-[#EBF3FC] disabled:opacity-50 transition-colors whitespace-nowrap">
                            {loadingKey === `${p.id}-member` ? '…' : t('addMember.member')}
                          </button>
                          <button onClick={() => addExisting(p.id, 'guest')} disabled={loadingKey === `${p.id}-guest`}
                            className="text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border border-amber-400 text-amber-700 bg-white hover:bg-amber-50 disabled:opacity-50 transition-colors whitespace-nowrap">
                            {loadingKey === `${p.id}-guest` ? '…' : t('addMember.visitor')}
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {search.length >= 2 && results.length === 0 && (
              <div className="text-center py-4 text-[13px] text-slate-500 mt-2">
                {t('addMember.noResults', { query: search })}
              </div>
            )}
          </div>

          <button onClick={() => {
              setShowCreate(true); setGuestMode(false)
              const parts = search.trim().split(' ')
              if (parts.length >= 2) setForm(f => ({ ...f, first_name: parts[0], surname: parts.slice(1).join(' ') }))
            }}
            className="w-full text-left flex items-center gap-3 px-4 py-3.5 rounded-2xl border transition-all hover:scale-[1.01] active:scale-[0.99]"
            style={{ background: 'rgba(235,243,252,0.60)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderColor: 'rgba(24,95,165,0.18)', boxShadow: '0 1px 8px rgba(24,95,165,0.07)' }}>
            <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'rgba(24,95,165,0.12)' }}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none"><path d="M10 4v12M4 10h12" stroke="#185FA5" strokeWidth="2" strokeLinecap="round"/></svg>
            </div>
            <span className="text-[13px] font-semibold text-[#185FA5]">{t('addMember.createPlayer')}</span>
          </button>

          <button onClick={() => {
              setShowCreate(true); setGuestMode(true)
              const parts = search.trim().split(' ')
              if (parts.length >= 2) setForm(f => ({ ...f, first_name: parts[0], surname: parts.slice(1).join(' ') }))
            }}
            className="w-full text-left flex items-center gap-3 px-4 py-3.5 rounded-2xl border transition-all hover:scale-[1.01] active:scale-[0.99]"
            style={{ background: 'rgba(254,243,199,0.55)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', borderColor: 'rgba(217,119,6,0.20)', boxShadow: '0 1px 8px rgba(217,119,6,0.07)' }}>
            <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{ background: 'rgba(217,119,6,0.12)' }}>
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none">
                <circle cx="10" cy="7" r="3.5" stroke="#B45309" strokeWidth="1.7"/>
                <path d="M3 17c0-3.314 3.134-6 7-6s7 2.686 7 6" stroke="#B45309" strokeWidth="1.7" strokeLinecap="round"/>
              </svg>
            </div>
            <span className="text-[13px] font-semibold text-amber-700">{t('addMember.createVisitor')}</span>
          </button>
        </div>
      )}

      {showCreate && (
        <div className="border border-white/50 rounded-xl p-5 mt-2 bg-white">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <p className="text-[14px] font-black text-slate-900">{guestMode ? t('addMember.newVisitor') : t('addMember.newPlayer')}</p>
              {guestMode && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: '#FEF3C7', color: '#92400E' }}>
                  {t('addMember.visitor')}
                </span>
              )}
            </div>
            <button onClick={() => { setShowCreate(false); setError('') }} className="text-[12px] font-semibold text-slate-400 hover:text-slate-600">{t('addMember.cancel')}</button>
          </div>
          <form onSubmit={handleCreate} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.firstName')}</label>
                <input value={form.first_name} onChange={e => setForm(f => ({ ...f, first_name: e.target.value }))} required placeholder="Jean" className={inputClass} />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.lastName')}</label>
                <input value={form.surname} onChange={e => setForm(f => ({ ...f, surname: e.target.value }))} required placeholder="Dupont" className={inputClass} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">
                  {guestMode ? <>{t('addMember.federalNo')} <span className="text-slate-400 font-normal">— {t('addMember.federalNoOptional')}</span></> : t('addMember.federalNoRequired')}
                </label>
                <input value={form.federal_no} onChange={e => setForm(f => ({ ...f, federal_no: e.target.value }))}
                  required={!guestMode} placeholder={guestMode ? t('addMember.federalNoOptional') : '123456'} className={inputClass} />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.whs')}</label>
                <input value={form.whs} onChange={e => setForm(f => ({ ...f, whs: e.target.value }))} placeholder="18.4" className={inputClass} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.email')}</label>
                <input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="jean@example.com" className={inputClass} />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.phone')}</label>
                <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="+32 ..." className={inputClass} />
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{t('addMember.genderTee')}</label>
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex gap-1 p-1 bg-slate-100 rounded-xl">
                  {(['M', 'F'] as const).map(g => (
                    <button key={g} type="button" onClick={() => setGender(g)}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${form.gender === g ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}>
                      {g === 'M' ? t('addMember.male') : t('addMember.female')}
                    </button>
                  ))}
                </div>
                <span className="text-slate-300 text-[12px]">→</span>
                <div className="flex gap-1.5">
                  {TEE_OPTIONS.map(tee => (
                    <button key={tee.value} type="button" onClick={() => setForm(f => ({ ...f, default_tee_color: tee.value as TeeColor }))}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[12px] font-semibold transition-colors ${
                        form.default_tee_color === tee.value ? 'border-slate-400 bg-white shadow-sm text-slate-700' : 'border-slate-200 text-slate-400 hover:border-slate-300'
                      }`}>
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: tee.color }} />
                      {tee.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">{t('addMember.teeNote')}</p>
            </div>
            {error && <div className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</div>}
            <button type="submit" disabled={saving}
              className="bg-[#185FA5] text-white text-[13px] font-semibold px-5 py-2.5 rounded-xl hover:bg-[#0C447C] disabled:opacity-50 transition-colors">
              {saving ? t('addMember.saving') : guestMode ? t('addMember.saveGuest') : t('addMember.saveMember')}
            </button>
          </form>
        </div>
      )}

      <div className="flex items-center justify-between mt-6">
        <a href={`/groups/${groupId}/members`} className="text-[13px] font-medium text-slate-500 hover:text-black transition-colors on-bg">{t('addMember.backToMembers')}</a>
        {addedCount > 0 && <a href={`/groups/${groupId}/events`} className="text-[13px] font-semibold text-[#185FA5] hover:underline">{t('addMember.continueToEvents')}</a>}
      </div>

      <BulkAddPlayersModal isOpen={isListModalOpen} onClose={() => setIsListModalOpen(false)} groupId={groupId} />

      {showImport && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl p-6 w-[500px] space-y-4 border border-white/50">
           <div className="flex justify-between items-center">
              <h2 className="text-[15px] font-black text-slate-900">{t('addMember.importTitle')}</h2>
              <button onClick={() => setShowImport(false)} className="text-slate-400 hover:text-slate-600">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              </button>
            </div>
            <div className="flex items-start gap-2 rounded-xl bg-[#EBF3FC] border border-[#185FA5]/20 px-3 py-2.5">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" className="shrink-0 mt-0.5">
                <circle cx="8" cy="8" r="7" stroke="#185FA5" strokeWidth="1.3"/>
                <path d="M8 7.2v4M8 5.3v.1" stroke="#185FA5" strokeWidth="1.3" strokeLinecap="round"/>
              </svg>
              <p className="text-[11.5px] text-[#0C447C] leading-snug">{t('addMember.importHint')}</p>
            </div>
            <ImportPlayers currentGroupId={groupId} />
          </div>
        </div>
      )}
    </div>
  )
}
