// Liste unique des pays gérés pour les clubs (code ISO 3166-1 alpha-2).
// 'OTHER' reste une exception : à n'utiliser que si aucun pays de la liste ne convient.
export const COUNTRIES = [
  { code: 'BE', flag: '🇧🇪' }, { code: 'FR', flag: '🇫🇷' }, { code: 'NL', flag: '🇳🇱' },
  { code: 'LU', flag: '🇱🇺' }, { code: 'DE', flag: '🇩🇪' }, { code: 'GB', flag: '🇬🇧' },
  { code: 'IE', flag: '🇮🇪' }, { code: 'ES', flag: '🇪🇸' }, { code: 'PT', flag: '🇵🇹' },
  { code: 'IT', flag: '🇮🇹' }, { code: 'CH', flag: '🇨🇭' }, { code: 'AT', flag: '🇦🇹' },
  { code: 'MA', flag: '🇲🇦' }, { code: 'TN', flag: '🇹🇳' }, { code: 'EG', flag: '🇪🇬' },
  { code: 'TR', flag: '🇹🇷' }, { code: 'AE', flag: '🇦🇪' }, { code: 'MU', flag: '🇲🇺' },
  { code: 'ZA', flag: '🇿🇦' }, { code: 'TH', flag: '🇹🇭' }, { code: 'ID', flag: '🇮🇩' }, { code: 'CD', flag: '🇨🇩' },
  { code: 'US', flag: '🇺🇸' }, { code: 'OTHER', flag: '🌍' },
] as const

export const COUNTRY_FLAGS: Record<string, string> = Object.fromEntries(
  COUNTRIES.map(c => [c.code, c.flag]),
)

// Nom de pays (minuscules, anglais + français) -> code
export const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  belgium: 'BE', belgique: 'BE', france: 'FR', netherlands: 'NL', 'pays-bas': 'NL',
  luxembourg: 'LU', germany: 'DE', allemagne: 'DE', 'united kingdom': 'GB', 'royaume-uni': 'GB',
  scotland: 'GB', england: 'GB', wales: 'GB', ireland: 'IE', irlande: 'IE',
  spain: 'ES', espagne: 'ES', portugal: 'PT', italy: 'IT', italie: 'IT',
  switzerland: 'CH', suisse: 'CH', austria: 'AT', autriche: 'AT',
  morocco: 'MA', maroc: 'MA', tunisia: 'TN', tunisie: 'TN', egypt: 'EG', 'égypte': 'EG',
  turkey: 'TR', turkiye: 'TR', 'türkiye': 'TR', turquie: 'TR',
  'united arab emirates': 'AE', uae: 'AE', mauritius: 'MU', maurice: 'MU',
  'south africa': 'ZA', 'afrique du sud': 'ZA', thailand: 'TH', 'thaïlande': 'TH',
  indonesia: 'ID', 'congo (rdc)': 'CD', 'rd congo': 'CD', 'dr congo': 'CD', 'république démocratique du congo': 'CD', 'indonésie': 'ID', 'united states': 'US', usa: 'US', 'états-unis': 'US',
}

// Best-effort : déduit un code pays à partir d'une adresse texte.
// Le pays reste de toute façon éditable ensuite sur la page du club.
export function guessCountryFromAddress(address: string | undefined, fallback = 'BE'): string {
  if (!address) return fallback
  const a = address.toLowerCase()
  if (a.includes('belgi') || a.includes('belgique')) return 'BE'
  if (a.includes('france')) return 'FR'
  if (a.includes('nederland') || a.includes('netherlands')) return 'NL'
  if (a.includes('luxembourg')) return 'LU'
  if (a.includes('deutschland') || a.includes('germany')) return 'DE'
  if (a.includes('united kingdom') || a.includes(', uk') || a.endsWith(' uk')) return 'GB'
  if (a.includes('ireland') || a.includes('irlande')) return 'IE'
  if (a.includes('españa') || a.includes('spain')) return 'ES'
  if (a.includes('portugal')) return 'PT'
  if (a.includes('italia') || a.includes('italy')) return 'IT'
  if (a.includes('switzerland') || a.includes('suisse') || a.includes('schweiz')) return 'CH'
  if (a.includes('österreich') || a.includes('austria') || a.includes('autriche')) return 'AT'
  if (a.includes('morocco') || a.includes('maroc') || a.includes('المغرب')) return 'MA'
  if (a.includes('tunisia') || a.includes('tunisie')) return 'TN'
  if (a.includes('egypt') || a.includes('égypte')) return 'EG'
  if (a.includes('turkey') || a.includes('türkiye') || a.includes('turquie')) return 'TR'
  if (a.includes('united arab emirates') || a.includes(', uae')) return 'AE'
  if (a.includes('mauritius') || a.includes('maurice')) return 'MU'
  if (a.includes('south africa') || a.includes('afrique du sud')) return 'ZA'
  if (a.includes('thailand') || a.includes('thaïlande')) return 'TH'
  if (a.includes('united states') || a.includes('usa') || a.includes(', us')) return 'US'
  if (a.includes('indonesia') || a.includes('bali')) return 'ID'
  return 'OTHER'
}
