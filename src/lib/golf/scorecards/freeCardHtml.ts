// Carte « hors événement » au format imprimé habituel (A4 paysage).
// Sans scores : carte vierge à emporter sur le parcours. Avec scores : carte remplie (brut, net, points).
// Utilisé dans le navigateur (imprimer / aperçu) et par la route d'envoi par e-mail.

import { buildScorecardHtml } from '@/components/scorecards/buildScorecardHtml'
import type { Hole } from '@/components/scorecards/scorecard-types'
import type { EmailT } from '@/lib/i18n/types'
import { DEFAULT_HCP_RULE } from '@/lib/golf/scoring/handicapAllowance'

export type FreeCard = {
  firstName: string
  surname: string
  whs: number
  phcp: number
  holes: Hole[]
  clubName: string
  courseName: string
  teeName: string
  dateLabel: string
  scores: Record<number, number>
}

export function buildFreeCardHtml(i18n: { t: EmailT; lang: string }, card: FreeCard, autoPrint: boolean): string {
  const holes = [...card.holes].sort((a, b) => a.hole_number - b.hole_number)
  const filled = Object.keys(card.scores).length > 0 ? card.scores : undefined
  return buildScorecardHtml(
    i18n,
    [{ id: 'me', first_name: card.firstName, surname: card.surname, whs: card.whs, phcp: card.phcp }],
    holes, i18n.t('freeRound.title'), card.dateLabel, card.clubName, card.courseName, null,
    'individual', DEFAULT_HCP_RULE, card.teeName, '', undefined, filled, autoPrint,
  )
}
