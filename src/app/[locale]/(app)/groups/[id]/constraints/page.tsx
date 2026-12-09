'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'

const supabase = createClient()

type Player = { id: string; first_name: string; surname: string }
type ConstraintType = 'forbidden' | 'preferred' | 'adjacent'
type PositionPref = 'first' | 'last'
// Toutes les options du menu « Type » : 3 paires (2 joueurs) + 2 souhaits de position (1 joueur)
type AnyType = ConstraintType | PositionPref
type PositionRow = {
  player_id: string
  preference: PositionPref
  players: any   // jointure joueur (objet, ou tableau selon la version de PostgREST)
}
type Pair = {
  id: string
  player_a: string
  player_b: string
  constraint_type: ConstraintType
  // PostgREST renvoie un objet (relation « plusieurs-à-un »), parfois un tableau selon la version : on gère les deux.
  players_a: any
  players_b: any
}

function embedded(v: any): { first_name?: string; surname?: string } | null {
  if (!v) return null
  return Array.isArray(v) ? (v[0] ?? null) : v
}

export default function ConstraintsPage() {
  const params  = useParams()
  const groupId = params.id as string
  const t = useTranslations()
  const router = useRouter()

  const [players, setPlayers] = useState<Player[]>([])
  const [pairs,   setPairs]   = useState<Pair[]>([])
  const [playerA, setPlayerA] = useState('')
  const [playerB, setPlayerB] = useState('')
  const [type,    setType]    = useState<AnyType>('forbidden')
  const [adding,  setAdding]  = useState(false)
  const [alsoAdjacent, setAlsoAdjacent] = useState(false)   // case « + flights successifs » (type Éviter)
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)

  // Souhaits « 1er / dernier flight »
  const [posRows,   setPosRows]   = useState<PositionRow[]>([])
  const [posError,  setPosError]  = useState(false)

  useEffect(() => { load() }, [])

async function load() {
  // 1) Qui suis-je dans ce groupe ? Seuls les admins reçoivent des données.
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) { setLoading(false); return }

  const { data: me } = await supabase.from('players')
    .select('id').eq('user_id', user.id).maybeSingle()

  let admin = false
  if (me) {
    const { data: row } = await supabase.from('groups_players')
      .select('role').eq('group_id', groupId).eq('player_id', me.id).maybeSingle()
    admin = row?.role === 'owner'
  }
  if (!admin) {
    const { data: grp } = await supabase.from('groups')
      .select('owner_id').eq('id', groupId).maybeSingle()
    admin = grp?.owner_id === user.id
  }

  if (!admin) { setIsAdmin(false); setLoading(false); return }
  setIsAdmin(true)

  // 2) Admin : membres du groupe + contraintes
  const [{ data: members }, { data: constraints }] = await Promise.all([
    supabase.from('groups_players')
      .select(`player:players(id, first_name, surname)`)
      .eq('group_id', groupId),
    supabase.from('player_pair_constraints')
      .select(`
        id, player_a, player_b, constraint_type,
        players_a:players!player_pair_constraints_player_a_fkey(first_name, surname),
        players_b:players!player_pair_constraints_player_b_fkey(first_name, surname)
      `)
      .eq('group_id', groupId)
  ])

  setPlayers((members || []).map((m: any) => m.player).filter(Boolean))
  setPairs((constraints || []) as any)

  const { data: prefs } = await supabase.from('player_flight_preferences')
    .select('player_id, preference, players(first_name, surname)')
    .eq('group_id', groupId)
  setPosRows((prefs || []) as any)
  setLoading(false)
}

  // Nom affiché : d'abord la liste des membres du groupe, sinon la jointure.
  function nameOf(id: string, joined: any) {
    const p = players.find(x => x.id === id) ?? embedded(joined)
    return p ? `${p.first_name ?? ''} ${p.surname ?? ''}`.trim() : '—'
  }

  const isPositionType = type === 'first' || type === 'last'

  // Un seul bouton « Ajouter » pour tous les types : deux joueurs (paire) ou un seul (1er / dernier flight).
  async function addConstraint() {
    if (!playerA) return
    setPosError(false)

    if (isPositionType) {
      // Un joueur n'a qu'un seul souhait : le changer (1er → dernier) remplace l'ancien.
      setAdding(true)
      const { error } = await supabase.from('player_flight_preferences').upsert(
        { group_id: groupId, player_id: playerA, preference: type as PositionPref },
        { onConflict: 'group_id,player_id' },
      )
      setAdding(false)
      if (error) { setPosError(true); return }
      setPlayerA('')
      load()
      return
    }

    if (!playerB) return
    if (playerA === playerB) { alert(t('constraints.add.samePlayer')); return }

    // Une même paire peut cumuler « Éviter » et « Flights successifs » (ex. des époux), mais pas « Éviter » et « Préférer ».
    const samePair = pairs.filter(p =>
      (p.player_a === playerA && p.player_b === playerB) ||
      (p.player_a === playerB && p.player_b === playerA)
    )
    const has = (c: ConstraintType) => samePair.some(p => p.constraint_type === c)
    const wanted: ConstraintType[] = [type as ConstraintType]
    if (type === 'forbidden' && alsoAdjacent) wanted.push('adjacent')

    const toInsert = wanted.filter(c => {
      if (has(c)) return false
      if (c === 'forbidden' && has('preferred')) return false
      if (c === 'preferred' && has('forbidden')) return false
      if (c === 'adjacent' && has('preferred')) return false
      return true
    })
    if (toInsert.length === 0) { alert(t('constraints.add.alreadyExists')); return }

    setAdding(true)
    await supabase.from('player_pair_constraints').insert(
      toInsert.map(c => ({ group_id: groupId, player_a: playerA, player_b: playerB, constraint_type: c })),
    )
    setPlayerA(''); setPlayerB(''); setAlsoAdjacent(false)
    setAdding(false)
    load()
  }

  // Bouton « Successifs » d'une paire de la liste Éviter : ajoute ou retire d'un clic la contrainte « flights successifs ».
  async function toggleAdjacent(p: Pair) {
    const existing = adjacentOf(p)
    if (existing) {
      await supabase.from('player_pair_constraints').delete().eq('id', existing.id)
    } else {
      await supabase.from('player_pair_constraints').insert({
        group_id: groupId, player_a: p.player_a, player_b: p.player_b, constraint_type: 'adjacent',
      })
    }
    load()
  }

  function adjacentOf(p: Pair) {
    return pairs.find(x => x.constraint_type === 'adjacent' &&
      ((x.player_a === p.player_a && x.player_b === p.player_b) || (x.player_a === p.player_b && x.player_b === p.player_a)))
  }

  async function removeConstraint(id: string) {
    await supabase.from('player_pair_constraints').delete().eq('id', id)
    load()
  }

  async function removePositionPref(playerId: string) {
    await supabase.from('player_flight_preferences').delete().eq('group_id', groupId).eq('player_id', playerId)
    load()
  }

  const forbidden = pairs.filter(p => p.constraint_type === 'forbidden')
  const preferred = pairs.filter(p => p.constraint_type === 'preferred')
  const adjacent  = pairs.filter(p => p.constraint_type === 'adjacent')
  // Les paires « Éviter » qui sont aussi « successifs » sont déjà marquées dans la liste Éviter : on ne les répète pas.
  const adjacentOnly = adjacent.filter(a => !forbidden.some(f =>
    (f.player_a === a.player_a && f.player_b === a.player_b) || (f.player_a === a.player_b && f.player_b === a.player_a)))
  const posFirst  = posRows.filter(r => r.preference === 'first')
  const posLast   = posRows.filter(r => r.preference === 'last')

  // Une seule liste, regroupée par type ; les types sans contrainte ne sont pas affichés.
  const groups: ListGroup[] = [
    { key: 'forbidden', title: t('constraints.forbidden.title'), description: t('constraints.forbidden.desc'),
      color: { bg: '#FCEBEB', text: '#A32D2D', border: '#F7C1C1' },
      items: forbidden.map(p => ({
        id: p.id, label: pairLabel(p, '×'), onRemove: () => removeConstraint(p.id),
        toggle: { label: t('constraints.adjacent.toggle'), title: t('constraints.adjacent.title'), on: !!adjacentOf(p), onClick: () => toggleAdjacent(p) },
      })) },
    { key: 'preferred', title: t('constraints.preferred.title'), description: t('constraints.preferred.desc'),
      color: { bg: '#EAF3DE', text: '#3B6D11', border: '#C0DD97' },
      items: preferred.map(p => ({ id: p.id, label: pairLabel(p, '×'), onRemove: () => removeConstraint(p.id) })) },
    { key: 'adjacent', title: t('constraints.adjacent.title'), description: t('constraints.adjacent.desc'),
      color: { bg: '#F3EEFB', text: '#5B3A9B', border: '#D9C9F2' },
      items: adjacentOnly.map(p => ({ id: p.id, label: pairLabel(p, '↔'), onRemove: () => removeConstraint(p.id) })) },
    { key: 'first', title: t('flightPositionPref.settings.firstTitle'), description: t('flightPositionPref.settings.firstDesc'),
      color: { bg: '#EBF3FC', text: '#185FA5', border: '#B5D4F4' },
      items: posFirst.map(r => ({ id: r.player_id, label: nameOf(r.player_id, r.players), onRemove: () => removePositionPref(r.player_id) })) },
    { key: 'last', title: t('flightPositionPref.settings.lastTitle'), description: t('flightPositionPref.settings.lastDesc'),
      color: { bg: '#FEF3C7', text: '#92400E', border: '#FCD34D' },
      items: posLast.map(r => ({ id: r.player_id, label: nameOf(r.player_id, r.players), onRemove: () => removePositionPref(r.player_id) })) },
  ].filter(g => g.items.length > 0)

  function pairLabel(p: Pair, sep: string) {
    return `${nameOf(p.player_a, p.players_a)} ${sep} ${nameOf(p.player_b, p.players_b)}`
  }

  if (loading) return (
    <div className="p-6 space-y-2 max-w-2xl">
      {[1,2,3].map(i => <div key={i} className="h-11 bg-white/40 rounded-xl animate-pulse" />)}
    </div>
  )

  // Non-admin : aucune donnée affichée (ni paires, ni compteurs).
  if (!isAdmin) return (
    <div className="p-5 sm:p-6 max-w-2xl">
      <button onClick={() => router.back()}
        className="inline-flex items-center gap-1.5 text-[12px] text-slate-400 hover:text-slate-600 transition-colors mb-4 on-bg">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        {t('common.back')}
      </button>
      <div className="text-center py-16 text-[13px] text-slate-500 border border-dashed border-slate-200 rounded-xl on-bg-card">
        {t('members.adminOnly')}
      </div>
    </div>
  )

  return (
    <div className="p-5 sm:p-6 max-w-2xl">
      <div className="mb-6">
        
      
        <h1 className="text-[22px] font-black text-slate-900 tracking-tight">{t('constraints.title')}</h1>
        <p className="text-[13px] text-slate-900 mt-0.5">{t('constraints.subtitle')}</p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-6">
        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-4">
          {t('constraints.add.title')}
        </p>
        <div className="flex flex-wrap gap-3 items-end">
          {/* Type en premier : il décide s'il faut un ou deux joueurs */}
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-semibold text-slate-600">{t('constraints.add.type')}</label>
            <select value={type} onChange={e => { setType(e.target.value as AnyType); setPlayerB(''); setAlsoAdjacent(false) }}
              className="border border-slate-200 rounded-lg px-3 py-2 text-[13px] bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5]">
              <optgroup label={t('constraints.add.groupPairs')}>
                <option value="forbidden">{t('constraints.forbidden.title')}</option>
                <option value="preferred">{t('constraints.preferred.title')}</option>
                <option value="adjacent">{t('constraints.adjacent.title')}</option>
              </optgroup>
              <optgroup label={t('constraints.add.groupPosition')}>
                <option value="first">{t('flightPositionPref.settings.firstTitle')}</option>
                <option value="last">{t('flightPositionPref.settings.lastTitle')}</option>
              </optgroup>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] font-semibold text-slate-600">
              {isPositionType ? t('flightPositionPref.settings.player') : t('constraints.add.player1')}
            </label>
            <select value={playerA} onChange={e => setPlayerA(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-[13px] bg-white text-slate-900 min-w-[160px] focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5]">
              <option value="">{t('constraints.add.choose')}</option>
              {players.map(p => <option key={p.id} value={p.id} disabled={!isPositionType && p.id === playerB}>{p.first_name} {p.surname}</option>)}
            </select>
          </div>

          {!isPositionType && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[12px] font-semibold text-slate-600">{t('constraints.add.player2')}</label>
              <select value={playerB} onChange={e => setPlayerB(e.target.value)}
                className="border border-slate-200 rounded-lg px-3 py-2 text-[13px] bg-white text-slate-900 min-w-[160px] focus:outline-none focus:ring-2 focus:ring-[#185FA5]/30 focus:border-[#185FA5]">
                <option value="">{t('constraints.add.choose')}</option>
                {players.map(p => <option key={p.id} value={p.id} disabled={p.id === playerA}>{p.first_name} {p.surname}</option>)}
              </select>
            </div>
          )}

          {type === 'forbidden' && (
            <label className="flex items-center gap-2 text-[12px] font-semibold text-slate-600 pb-2.5 cursor-pointer select-none">
              <input type="checkbox" checked={alsoAdjacent} onChange={e => setAlsoAdjacent(e.target.checked)}
                className="w-4 h-4 accent-[#5B3A9B]" />
              {t('constraints.add.alsoAdjacent')}
            </label>
          )}

          <button onClick={addConstraint} disabled={adding || !playerA || (!isPositionType && !playerB)}
            className="bg-[#185FA5] text-white text-[13px] font-semibold px-5 py-2 rounded-lg hover:bg-[#0C447C] disabled:opacity-40 transition-colors">
            {adding ? t('constraints.add.adding') : t('constraints.add.add')}
          </button>
        </div>
        {posError && <p className="text-[12px] text-red-600 mt-3">{t('flightPositionPref.settings.error')}</p>}
      </div>

      {/* ── Liste unique, regroupée par type ── */}
      {groups.length === 0 ? (
        <div className="text-[12px] text-slate-500 border border-dashed border-slate-200 rounded-xl px-4 py-6 text-center">
          {t('constraints.empty')}
        </div>
      ) : (
        groups.map(g => (
          <ConstraintGroup key={g.key} group={g} removeLabel={t('constraints.remove')} />
        ))
      )}
    </div>
  )
}

type ListItem  = {
  id: string; label: string; onRemove: () => void
  /** Bouton à bascule optionnel (ex. « Successifs » sur une paire Éviter). */
  toggle?: { label: string; title: string; on: boolean; onClick: () => void }
}
type ListGroup = {
  key: string
  title: string
  description: string
  color: { bg: string; text: string; border: string }
  items: ListItem[]
}

function ConstraintGroup({ group, removeLabel }: { group: ListGroup; removeLabel: string }) {
  const { color } = group
  return (
    <div className="mb-4 rounded-xl border overflow-hidden" style={{ borderColor: color.border }}>
      <div className="flex items-center justify-between px-5 py-3"
        style={{ background: color.bg, borderBottom: `1px solid ${color.border}` }}>
        <div>
          <p className="text-[14px] font-bold" style={{ color: color.text }}>{group.title}</p>
          <p className="text-[12px] mt-0.5" style={{ color: color.text, opacity: 0.75 }}>{group.description}</p>
        </div>
        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0"
          style={{ background: 'white', color: color.text, border: `1px solid ${color.border}` }}>
          {group.items.length}
        </span>
      </div>
      <div className="bg-white p-3 flex flex-col gap-2">
        {group.items.map(it => (
          <div key={it.id} className="flex items-center gap-3 border border-slate-100 rounded-lg px-4 py-2.5">
            <span className="text-[13px] font-medium text-slate-800 flex-1">{it.label}</span>
            {it.toggle && (
              <button onClick={it.toggle.onClick} title={it.toggle.title} aria-pressed={it.toggle.on}
                className={`text-[11px] font-semibold px-3 py-1.5 rounded-lg border transition-colors shrink-0 ${
                  it.toggle.on
                    ? 'bg-[#F3EEFB] text-[#5B3A9B] border-[#D9C9F2]'
                    : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'}`}>
                {it.toggle.on ? '✓ ' : ''}{it.toggle.label}
              </button>
            )}
            <button onClick={it.onRemove}
              className="text-[11px] font-semibold text-red-500 border border-red-200 px-3 py-1.5 rounded-lg hover:bg-red-50 transition-colors shrink-0">
              {removeLabel}
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
