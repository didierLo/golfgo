/**
 * Souhaits « premier flight » / « dernier flight » (table player_flight_preferences).
 *
 * Ce module sert aux trois endroits qui en ont besoin :
 *  - la génération des flights (le moteur reçoit la Map et la prend en compte) ;
 *  - la page Flights (signalement quand un déplacement manuel casse un souhait) ;
 *  - la page Liste des départs (signalement quand on réordonne les flights).
 *
 * Seuls les administrateurs du groupe peuvent lire cette table (droits RLS) :
 * pour les autres, la Map est simplement vide et rien n'est affiché.
 */

export type FlightPositionPref = 'first' | 'last'

/** Clé = id du joueur. */
export type PositionPrefs = Map<string, FlightPositionPref>

export type PositionCheck = {
  playerId: string
  name: string
  pref: FlightPositionPref
  /** Numéro (affiché) du flight où se trouve le joueur. */
  flightNumber: number
  /** true si le souhait est respecté. */
  ok: boolean
}

type CheckPlayer = { id: string; first_name?: string | null; surname?: string | null }
export type OrderedFlight = { number: number; players: CheckPlayer[] }

/** Lit les souhaits d'un groupe. En cas d'erreur ou sans droits : Map vide (jamais d'exception). */
export async function fetchPositionPrefs(supabase: any, groupId: string): Promise<PositionPrefs> {
  const prefs: PositionPrefs = new Map()
  try {
    const { data } = await supabase
      .from('player_flight_preferences')
      .select('player_id, preference')
      .eq('group_id', groupId)
    for (const row of data ?? []) {
      if (row.preference === 'first' || row.preference === 'last') prefs.set(row.player_id, row.preference)
    }
  } catch { /* on continue sans souhaits */ }
  return prefs
}

/**
 * Vérifie, pour chaque joueur qui a un souhait ET qui est placé dans un flight, si ce souhait est respecté.
 *
 * `flights` doit être dans l'ordre de départ. Les flights vides sont ignorés : un flight vide ajouté
 * à la main en fin de liste ne doit pas rendre « dernier flight » impossible à satisfaire.
 */
export function checkPositionPrefs(flights: OrderedFlight[], prefs: PositionPrefs): Map<string, PositionCheck> {
  const result = new Map<string, PositionCheck>()
  if (prefs.size === 0) return result

  const filled = flights.filter(f => f.players.length > 0)
  const lastIdx = filled.length - 1

  filled.forEach((flight, idx) => {
    for (const p of flight.players) {
      const pref = prefs.get(p.id)
      if (!pref) continue
      result.set(p.id, {
        playerId: p.id,
        name: `${p.first_name ?? ''} ${p.surname ?? ''}`.trim(),
        pref,
        flightNumber: flight.number,
        ok: pref === 'first' ? idx === 0 : idx === lastIdx,
      })
    }
  })
  return result
}

// ── Flights successifs (table player_pair_constraints, constraint_type = 'adjacent') ──

export type AdjacentCheck = {
  nameA: string
  nameB: string
  /** Numéros (affichés) des flights des deux joueurs. */
  flightA: number
  flightB: number
}

/**
 * Liste les paires « flights successifs » qui ne sont plus respectées : les deux joueurs sont placés,
 * mais pas dans deux flights consécutifs (même flight, ou flights éloignés).
 *
 * `flights` doit être dans l'ordre de départ. Les flights vides sont ignorés. En mode « 18T / 9F / 9B séparés »,
 * `group` identifie la série : une paire dont les joueurs sont dans des séries différentes n'est pas contrôlée
 * (le moteur ne la traite pas non plus). Un joueur pas encore placé ne déclenche rien.
 */
export function checkAdjacentPairs(
  flights: (OrderedFlight & { group?: string | null })[],
  adjacentPairs: Set<string>,
): AdjacentCheck[] {
  if (adjacentPairs.size === 0) return []

  const filled = flights.filter(f => f.players.length > 0)
  const where = new Map<string, { idx: number; number: number; group: string; name: string }>()
  filled.forEach((f, idx) => {
    for (const p of f.players) {
      where.set(p.id, { idx, number: f.number, group: f.group ?? '', name: `${p.first_name ?? ''} ${p.surname ?? ''}`.trim() })
    }
  })

  const result: AdjacentCheck[] = []
  for (const key of adjacentPairs) {
    // Clé = pairKey(a, b) = « idA-idB » ; les ids sont des UUID (qui contiennent des tirets) : on cherche la coupure
    // qui donne deux joueurs connus.
    let a: ReturnType<typeof where.get>, b: ReturnType<typeof where.get>
    for (let i = key.indexOf('-'); i !== -1; i = key.indexOf('-', i + 1)) {
      const x = where.get(key.slice(0, i)), y = where.get(key.slice(i + 1))
      if (x && y) { a = x; b = y; break }
    }
    if (!a || !b || a.group !== b.group) continue
    if (Math.abs(a.idx - b.idx) !== 1) result.push({ nameA: a.name, nameB: b.name, flightA: a.number, flightB: b.number })
  }
  return result
}
