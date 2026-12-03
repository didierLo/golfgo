// Mémorise, sur cet appareil, le dernier pays / la dernière région choisis
// pour la sélection d'un club, afin de les proposer par défaut la fois suivante.
const KEY = 'golfgo.lastClubFilter'

export type ClubFilter = { country: string; region: string }

export function loadLastClubFilter(): ClubFilter {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { country: '', region: '' }
    const v = JSON.parse(raw)
    return { country: typeof v.country === 'string' ? v.country : '', region: typeof v.region === 'string' ? v.region : '' }
  } catch {
    return { country: '', region: '' }
  }
}

export function saveLastClubFilter(country: string, region: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ country, region })) } catch { /* stockage indisponible : sans effet */ }
}

// Ne garde que des valeurs qui existent encore dans la liste des clubs.
export function validLastClubFilter(clubs: { country: string | null; region: string | null }[]): ClubFilter {
  const last = loadLastClubFilter()
  const country = clubs.some(c => (c.country || 'OTHER') === last.country) ? last.country : ''
  const region = country && clubs.some(c => (c.country || 'OTHER') === country && c.region === last.region) ? last.region : ''
  return { country, region }
}
