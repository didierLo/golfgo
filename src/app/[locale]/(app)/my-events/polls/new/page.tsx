'use client'

// Création d'un sondage de dates par un membre (ex. un hors club) : on choisit le groupe si on en a plusieurs.
import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useTranslations } from 'next-intl'
import PollForm from '@/components/polls/PollForm'

const supabase = createClient()
type G = { id: string; name: string }

export default function MemberNewPollPage() {
  const t = useTranslations()
  const [groups,  setGroups]  = useState<G[]>([])
  const [groupId, setGroupId] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { setLoading(false); return }
      const { data: player } = await supabase.from('players').select('id').eq('user_id', user.id).maybeSingle()
      if (!player) { setLoading(false); return }
      const { data } = await supabase.from('groups_players').select('role, groups(id, name)').eq('player_id', player.id).neq('role', 'guest')
      const list = (data ?? []).map((r: any) => (Array.isArray(r.groups) ? r.groups[0] : r.groups)).filter(Boolean) as G[]
      list.sort((a, b) => a.name.localeCompare(b.name))
      setGroups(list)
      if (list[0]) setGroupId(list[0].id)
      setLoading(false)
    })()
  }, [])

  if (loading) return <div className="p-6"><div className="h-40 bg-white/40 rounded-xl animate-pulse" /></div>
  if (groups.length === 0) return <div className="p-6 max-w-lg"><p className="text-[14px] text-slate-700">{t('polls.noGroup')}</p></div>

  return (
    <div>
      {groups.length > 1 && (
        <div className="px-5 sm:px-6 pt-5 sm:pt-6 max-w-lg">
          <label className="block text-[12px] font-semibold text-slate-700 mb-1.5">{t('polls.fieldGroup')}</label>
          <select value={groupId} onChange={e => setGroupId(e.target.value)}
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-[13px] text-slate-900 bg-white">
            {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
      )}
      <PollForm key={groupId} groupId={groupId} />
    </div>
  )
}
