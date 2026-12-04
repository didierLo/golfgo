'use client'

import { useEffect, useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useTranslations } from 'next-intl'
import { COUNTRY_FLAGS } from '@/lib/countries'
import { saveLastClubFilter, validLastClubFilter } from '@/lib/lastClubFilter'

const supabase = createClient()

type Club = { id: string; name: string; country: string; region: string | null; website: string | null }

const selectClass = "border border-gray-200 rounded-md px-3 py-2 text-[13px] bg-white focus:outline-none focus:border-blue-300"

export default function ClubsPage() {
  const router = useRouter()
  const t = useTranslations()

  const [search,   setSearch]   = useState('')
  const [country,  setCountry]  = useState('')
  const [region,   setRegion]   = useState('')
  const [results,  setResults]  = useState<Club[]>([])
  const [loading,  setLoading]  = useState(false)

  const [allCountries, setAllCountries] = useState<string[]>([])
  const [countryRegions, setCountryRegions] = useState<Record<string, string[]>>({})

  // Liste des pays/régions déjà présents en base, pour peupler les filtres —
  // pas de liste figée à maintenir à la main. Les régions restent groupées
  // par pays, pour ne jamais proposer les régions françaises quand on filtre
  // sur un autre pays.
  useEffect(() => {
    supabase.from('clubs').select('country, region').then(({ data }) => {
      const countries = new Set<string>()
      const byCountry: Record<string, Set<string>> = {}
      ;(data ?? []).forEach(c => {
        if (c.country) {
          countries.add(c.country)
          if (c.region) {
            if (!byCountry[c.country]) byCountry[c.country] = new Set()
            byCountry[c.country].add(c.region)
          }
        }
      })
      // Pays / région par défaut : ceux du dernier club consulté ou filtré.
      const last = validLastClubFilter(data ?? [])
      setCountry(last.country)
      setRegion(last.region)
      setAllCountries([...countries].sort())
      setCountryRegions(
        Object.fromEntries(Object.entries(byCountry).map(([k, v]) => [k, [...v].sort()]))
      )
    })
  }, [])

  // Les régions affichées dépendent du pays choisi — toutes les régions connues
  // si aucun pays n'est sélectionné, sinon seulement celles de ce pays.
  const visibleRegions = country
    ? (countryRegions[country] ?? [])
    : [...new Set(Object.values(countryRegions).flat())].sort()

  // Si on change de pays et que la région choisie n'existe plus dans ce pays,
  // on la réinitialise plutôt que de garder un filtre invalide/silencieux.
  useEffect(() => {
    if (region && country && !(countryRegions[country] ?? []).includes(region)) {
      setRegion('')
    }
  }, [country])

  const searchActive = search.trim().length >= 3 || !!country || !!region

  useEffect(() => {
    if (!searchActive) { setResults([]); return }
    const handle = setTimeout(runSearch, 250) // léger debounce le temps de taper
    return () => clearTimeout(handle)
  }, [search, country, region])

  async function runSearch() {
    setLoading(true)
    let query = supabase.from('clubs').select('id, name, country, region, website').order('name').limit(100)
    if (search.trim().length >= 3) query = query.ilike('name', `%${search.trim()}%`)
    if (country) query = query.eq('country', country)
    if (region)  query = query.eq('region', region)
    const { data } = await query
    setResults(data ?? [])
    setLoading(false)
  }

  return (
    <div className="p-6 max-w-4xl">
      <div className="mb-6 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-[18px] font-medium text-gray-900">{t('clubs.title')}</h1>
          <p className="text-[13px] text-gray-900 mt-0.5">{t('clubs.subtitle')}</p>
        </div>
        <button onClick={() => router.push('/admin/clubs/add')}
          className="flex items-center gap-2 bg-[#185FA5] text-white text-[13px] font-semibold px-5 py-2.5 rounded-xl hover:bg-[#0C447C] transition-colors">
          + {t('clubs.newClubTitle')}
        </button>
      </div>

      {/* ── Panneau recherche + filtres ── */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 mb-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <select value={country} onChange={e => { setCountry(e.target.value); setRegion(''); saveLastClubFilter(e.target.value, '') }} className={selectClass}>
            <option value="">{t('clubs.allCountries')}</option>
            {allCountries.map(c => <option key={c} value={c}>{COUNTRY_FLAGS[c] ?? ''} {c}</option>)}
          </select>
          <select value={region} onChange={e => { setRegion(e.target.value); saveLastClubFilter(country, e.target.value) }} className={selectClass}>
            <option value="">{t('clubs.allRegions')}</option>
            {visibleRegions.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('clubs.searchPlaceholder')}
            className={selectClass + ' flex-1'}
          />
        </div>
        {!searchActive && (
          <p className="text-[12px] text-gray-400 mt-3">{t('clubs.searchHint')}</p>
        )}
      </div>

      {/* ── Résultats ── */}
      {searchActive && (
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
          {loading ? (
            <p className="p-4 text-[13px] text-gray-400">…</p>
          ) : results.length === 0 ? (
            <div className="p-4">
              <p className="text-[13px] text-gray-700">{t('clubs.noResults')}</p>
              <p className="text-[13px] text-gray-700 mt-1">
                {t('clubs.noResultsTryApi')}{' '}
                <button onClick={() => router.push('/admin/clubs/add')} className="text-[#185FA5] font-semibold hover:underline">
                  {t('clubs.noResultsTryApiLink')}
                </button>
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {results.map(c => (
                <div key={c.id} className="flex items-center hover:bg-gray-50 transition-colors">
                  <button
                    onClick={() => router.push(`/admin/clubs/${c.id}`)}
                    className="flex-1 min-w-0 flex items-center justify-between gap-3 pl-4 pr-2 py-3 text-left"
                  >
                    <span className="text-[13px] font-medium text-gray-900 truncate">{c.name}</span>
                    <span className="text-[12px] text-gray-700 flex items-center gap-1.5 shrink-0">
                      {c.region && <span>{c.region}</span>}
                      <span>{COUNTRY_FLAGS[c.country] ?? ''} {c.country}</span>
                    </span>
                  </button>
                  {/* Bouton « Site du club » — seulement si une adresse http(s) est renseignée */}
                  {c.website && /^https?:\/\//i.test(c.website) && (
                    <a href={c.website} target="_blank" rel="noopener noreferrer"
                      className="mr-3 shrink-0 inline-flex items-center gap-1 border border-gray-200 rounded-md px-2 py-1 text-[11px] font-medium text-[#185FA5] bg-white hover:border-[#185FA5]/40 transition-colors whitespace-nowrap">
                      🌐 {t('clubs.openWebsite')}
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
