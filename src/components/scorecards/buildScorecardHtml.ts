import type { Hole, TeeInfo } from './scorecard-types'
import type { EmailT } from '@/lib/i18n/types'
import { composeCards, type TeamFormat, type ComposedCard } from '@/lib/golf/scorecards/composeCards'
import { strokesReceived, getStablefordPoints } from '@/lib/golf/scoring/stableford'
import { DEFAULT_HCP_RULE, type HcpRule } from '@/lib/golf/scoring/handicapAllowance'

const DEFAULT_LOGO_URL = 'https://golfgo.be/logo/GG_Logo_avec_nom_bandeau.jpeg'

export type PrintPlayer = {
  id: string
  first_name: string
  surname: string
  whs: number
  phcp: number
  tee?: TeeInfo
}

// Mêmes couleurs qu'à l'écran (scoreColor) : le document imprimé / envoyé n'a pas Tailwind
function printScoreStyle(strokes: number, par: number): string {
  const d = strokes - par
  const [bg, fg] = d <= -3 ? ['#E6B325', '#000'] : d === -2 ? ['#0C447C', '#fff'] : d === -1 ? ['#BAE6FD', '#0F172A']
    : d === 0 ? ['#86EFAC', '#0F172A'] : d === 1 ? ['#FEF08A', '#0F172A'] : d === 2 ? ['#FB923C', '#000'] : ['#DC2626', '#fff']
  return `background:${bg};color:${fg}`
}

export function buildScorecardCardsHtml(
  i18n: { t: EmailT; lang: string },
  players: PrintPlayer[], holes: Hole[], eventTitle: string, eventDate: string,
  clubName: string, courseName: string, logoUrl: string | null = null,
  teamFormat: TeamFormat = 'individual', hcpRule: HcpRule = DEFAULT_HCP_RULE,
  formatName: string = '', scorecardNotes: string = '',
  cardIndex?: number,   // si fourni : n'affiche que cette carte du flight (envoi par email au joueur concerné)
  filled?: Record<number, number>,   // carte individuelle déjà jouée (hors événement) : coups bruts par trou
): string {
  const { t, lang } = i18n
  const resolvedLogoUrl = logoUrl || DEFAULT_LOGO_URL
  const eventLocation = [clubName, courseName].filter(Boolean).join(' · ')

  const front9   = holes.filter(h => h.hole_number <= 9)
  const back9    = holes.filter(h => h.hole_number > 9)
  const frontPar = front9.reduce((s, h) => s + h.par, 0)
  const backPar  = back9.reduce((s, h) => s + h.par, 0)
  const totalPar = frontPar + backPar

  function recv(playingHcp: number, set: Hole[]) {
    return set.reduce((s, h) => s + strokesReceived(playingHcp, h.stroke_index, holes), 0)
  }

  const composed: ComposedCard[] = composeCards(players, teamFormat, hcpRule, n => t('scoring.team', { n }))

  const shown = cardIndex != null && composed[cardIndex] ? [composed[cardIndex]] : composed

  const cards = shown.map(card => {
    const holeHeaders = [
      ...front9.map(h => `<th class="hole-cell">${h.hole_number}</th>`),
      `<th class="hole-cell sub">Out</th>`,
      ...back9.map(h => `<th class="hole-cell">${h.hole_number}</th>`),
      `<th class="hole-cell sub">In</th>`,
      `<th class="hole-cell tot">Total</th>`,
    ].join('')

    const parRow = [
      ...front9.map(h => `<td class="hole-cell">${h.par}</td>`),
      `<td class="hole-cell sub-val">${frontPar}</td>`,
      ...back9.map(h => `<td class="hole-cell">${h.par}</td>`),
      `<td class="hole-cell sub-val">${backPar}</td>`,
      `<td class="hole-cell tot-val">${totalPar}</td>`,
    ].join('')

    const siRow = [
      ...front9.map(h => `<td class="hole-cell si">${h.stroke_index}</td>`),
      `<td class="hole-cell sub-val"></td>`,
      ...back9.map(h => `<td class="hole-cell si">${h.stroke_index}</td>`),
      `<td class="hole-cell sub-val"></td>`,
      `<td class="hole-cell tot-val"></td>`,
    ].join('')

    function hcpRowFor(playingHcp: number) {
      return [
        ...front9.map(h => {
          const r = strokesReceived(playingHcp, h.stroke_index, holes)
          return `<td class="hole-cell hcp-cell">${r > 0 ? '*'.repeat(r) : '·'}</td>`
        }),
        `<td class="hole-cell hcp-sub">${recv(playingHcp, front9)}</td>`,
        ...back9.map(h => {
          const r = strokesReceived(playingHcp, h.stroke_index, holes)
          return `<td class="hole-cell hcp-cell">${r > 0 ? '*'.repeat(r) : '·'}</td>`
        }),
        `<td class="hole-cell hcp-sub">${recv(playingHcp, back9)}</td>`,
        `<td class="hole-cell hcp-tot">${recv(playingHcp, holes)}</td>`,
      ].join('')
    }

    function blankRow(cls: string) {
      return [
        ...front9.map(() => `<td class="hole-cell ${cls}"></td>`),
        `<td class="hole-cell sub-val"></td>`,
        ...back9.map(() => `<td class="hole-cell ${cls}"></td>`),
        `<td class="hole-cell sub-val"></td>`,
        `<td class="hole-cell tot-val"></td>`,
      ].join('')
    }

    // Ligne remplie : brut (aux couleurs habituelles), net ou points Stableford, avec totaux Out / In / Total
    function filledRow(playingHcp: number, kind: 'gross' | 'net' | 'pts') {
      const value = (h: Hole) => {
        const s = filled?.[h.hole_number]
        if (!s) return null
        const r = strokesReceived(playingHcp, h.stroke_index, holes)
        return kind === 'gross' ? s : kind === 'net' ? s - r : getStablefordPoints(s, h.par, r)
      }
      const cell = (h: Hole) => {
        const v = value(h)
        const style = kind === 'gross' && v != null ? ` style="${printScoreStyle(v, h.par)}"` : ''
        return `<td class="hole-cell filled-${kind}"${style}>${v ?? ''}</td>`
      }
      const sum = (set: Hole[]) => {
        const vs = set.map(value).filter((v): v is number => v != null)
        return vs.length ? String(vs.reduce((a, v) => a + v, 0)) : ''
      }
      return [
        ...front9.map(cell), `<td class="hole-cell sub-val filled-sum">${sum(front9)}</td>`,
        ...back9.map(cell), `<td class="hole-cell sub-val filled-sum">${sum(back9)}</td>`,
        `<td class="hole-cell tot-val filled-sum">${sum(holes)}</td>`,
      ].join('')
    }
    const filledPhcp = card.mainRows[0]?.playingHcp ?? 0
    const filledStrokes = holes.filter(h => filled?.[h.hole_number])
    const totalGross = filledStrokes.reduce((s, h) => s + filled![h.hole_number], 0)
    const totalNet = filledStrokes.reduce((s, h) => s + filled![h.hole_number] - strokesReceived(filledPhcp, h.stroke_index, holes), 0)

    // Cellule joueur : nom(s) avec index WHS, puis le handicap de jeu de la carte
    function playerCell(names: string[], whs: number[], playingHcp: number) {
      const index = (i: number) => `WHS ${Number(whs[i] ?? 0).toLocaleString(lang, { maximumFractionDigits: 1 })}`
      const lines = names.length === 1
        ? `<div class="p-name">${names[0]}</div><div class="p-hcp">${index(0)} · PH ${playingHcp}</div>`
        : names.map((n, i) => `<div class="p-line"><span class="p-name">${n}</span><span class="p-hcp">${index(i)}</span></div>`).join('')
          + `<div class="p-hcp">PH ${playingHcp}</div>`
      return `<td class="label-col player-label">${lines}</td>`
    }

    const mainRowsHtml = card.mainRows.map(row => `
      <tr class="hcp-row">
        <td class="label-col hcp-label">HCP</td>
        ${hcpRowFor(row.playingHcp)}
      </tr>
      <tr class="score-row${row.names.length > 2 ? ' score-row-tall' : ''}">
        ${playerCell(row.names, row.whs, row.playingHcp)}
        ${filled ? filledRow(row.playingHcp, 'gross') : blankRow('score-cell')}
      </tr>
      <tr class="net-row">
        <td class="label-col net-label">${t('scoring.net')}</td>
        ${filled ? filledRow(row.playingHcp, 'net') : blankRow('net-cell')}
      </tr>${filled ? `
      <tr class="net-row">
        <td class="label-col net-label">Stb</td>
        ${filledRow(row.playingHcp, 'pts')}
      </tr>` : ''}`).join('')

    const refRowsHtml = card.refRows.map(row => `
      <tr class="score-row">
        ${playerCell(row.label.split(' & '), row.whs, row.playingHcp)}
        ${blankRow('score-cell')}
      </tr>
      <tr class="net-row">
        <td class="label-col net-label">${t('scoring.net')}</td>
        ${blankRow('net-cell')}
      </tr>`).join('')

    const signerName = card.refRows[0]?.label ?? ''



    return `
<div class="card">
  <div class="header">
    <div class="logo"><img src="${resolvedLogoUrl}" alt="GolfGo" class="logo-img"/></div>
    <div class="event-info">
      <div class="event-title">${eventTitle}</div>
     <div class="event-sub">${eventDate}${eventLocation ? ' · ' + eventLocation : ''}${formatName ? ' · ' + formatName : ''}</div>
    </div>
  </div>

  <table>
    <colgroup>
      <col class="label-col" />
      ${front9.map(() => '<col class="hole-col" />').join('')}
      <col class="sub-col" />
      ${back9.map(() => '<col class="hole-col" />').join('')}
      <col class="sub-col" />
      <col class="tot-col" />
    </colgroup>
    <thead>
      <tr class="hole-row"><th class="label-col">${t('scoring.hole')}</th>${holeHeaders}</tr>
    </thead>
    <tbody>
      <tr class="par-row"><td class="label-col">Par</td>${parRow}</tr>
      <tr class="si-row"><td class="label-col">S.I.</td>${siRow}</tr>
      ${mainRowsHtml}
      ${refRowsHtml}
    </tbody>
  </table>

  ${scorecardNotes ? `<div class="notes-box"><div class="notes-label">${t('scoring.infoLabel')}</div><div class="notes-text">${scorecardNotes.replace(/\n/g, '<br/>')}</div></div>` : ''}


  <div class="footer">
    <div class="footer-cell">
      <div class="footer-label">${t('scoring.markerSignature')}</div>
      <div class="footer-name">${signerName}</div>
    </div>
    <div class="footer-cell">
      <div class="footer-label">${t('scoring.playerSignature')}</div>
      <div class="footer-name">${card.headerLabel}</div>
    </div>
    <div class="footer-cell footer-score"><div class="footer-label">${t('scoring.grossColon')}</div>${filled ? `<div class="footer-name">${totalGross}</div>` : ''}</div>
    <div class="footer-cell footer-score"><div class="footer-label">${t('scoring.netColon')}</div>${filled ? `<div class="footer-name">${totalNet}</div>` : ''}</div>
  </div>
</div>`
  }).join('')

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8"/>
<title>${t('scoring.printTitle', { title: eventTitle })}</title>
<style>${SCORECARD_PRINT_STYLES}</style>
</head>
<body>
${cards}
<script>window.onload = () => window.print()</script>
</body>
</html>`
}

export function buildScorecardHtml(
  i18n: { t: EmailT; lang: string },
  players: PrintPlayer[], holes: Hole[], eventTitle: string, eventDate: string,
  clubName: string, courseName: string, logoUrl: string | null = null,
  teamFormat: TeamFormat = 'individual', hcpRule: HcpRule = DEFAULT_HCP_RULE,
  formatName: string = '', scorecardNotes: string = '',
  cardIndex?: number,
  filled?: Record<number, number>,
  autoPrint: boolean = true,
): string {
  const { t, lang } = i18n
  const cards = buildScorecardCardsHtml(i18n, players, holes, eventTitle, eventDate, clubName, courseName, logoUrl, teamFormat, hcpRule, formatName, scorecardNotes, cardIndex, filled)
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8"/>
<title>${t('scoring.printTitle', { title: eventTitle })}</title>
<style>${SCORECARD_PRINT_STYLES}</style>
</head>
<body>
${cards}
${autoPrint ? '<script>window.onload = () => window.print()</script>' : ''}
</body>
</html>`
}

export const SCORECARD_PRINT_STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
  body { font-family: Arial, sans-serif; background: white; }
  @page { size: A4 landscape; margin: 8mm; }
  @media print {
    .card { page-break-after: always; }
    .card:last-child { page-break-after: auto; }
  }
  .card { width: 100%; padding: 4mm; display: flex; flex-direction: column; align-items: center; gap: 4mm; }
  .header { position: relative; width: 260mm; min-height: 12mm; display: flex; align-items: center; justify-content: center; }
  .logo { position: absolute; left: 0; top: 50%; transform: translateY(-50%); }
  .logo-img { height: 11mm; max-width: 45mm; object-fit: contain; }
  .event-info { text-align: center; padding: 0 48mm; }
  .event-title { font-size: 16px; font-weight: 900; color: #0F172A; text-decoration: underline; }
  .event-sub { font-size: 11px; color: #64748B; margin-top: 3px; }
  table { width: 260mm; border-collapse: collapse; table-layout: fixed; border: 2px solid #185FA5; }
  .label-col { width: 38mm; }
  .hole-col  { width: 10mm; }
  .sub-col   { width: 14mm; }
  .tot-col   { width: 14mm; }
  .label-col { text-align: left; padding: 0 6px; font-size: 10px; font-weight: 600; color: #475569; border: 1px solid #CBD5E1; white-space: nowrap; background: #fff; }
  .hole-cell { text-align: center; border: 1px solid #CBD5E1; }
  .hole-row th, .hole-row td.label-col, .par-row td, .si-row td, .hcp-row td { height: 8mm; }
  .score-row td, .net-row td { height: 10mm; }
  .score-row-tall td { height: 18mm; }
  .hole-row th { background: #3B6D11; color: #FFFFFF; font-size: 11px; font-weight: 700; border: 1px solid rgba(255,255,255,0.3); }
  .hole-row .label-col { background: #3B6D11; color: #FFFFFF; font-size: 12px; }
  .hole-row th.sub { background: #2A5009; }
  .hole-row th.tot { background: #185FA5; }
  .par-row td { font-size: 11px; color: #334155; background: #F8FAFC; }
  .par-row .label-col { font-size: 11px; }
  .si-row td { font-size: 10px; color: #94A3B8; }
  .si-row .label-col { color: #475569; font-weight: 600; font-size: 10px; }
  .hcp-row td { font-size: 11px; font-weight: 700; background: #EBF3FC; color: #185FA5; border-bottom: 2px solid #185FA5; }
  .hcp-row .hcp-label { color: #185FA5; font-weight: 700; font-size: 11px; background: #EBF3FC; }
  .hcp-row .hcp-cell { color: #185FA5; }
  .sub-val { background: #EAF3DE !important; border-left: 1px solid #185FA5; }
  .tot-val { background: #DBEAFE !important; border-left: 1px solid #185FA5; font-weight: 900; }
  .hcp-row .sub-val, .hcp-row .hcp-sub { background: #D7EAC3 !important; font-weight: 700; }
  .hcp-row .tot-val, .hcp-row .hcp-tot { background: #BFDBFE !important; font-weight: 900; color: #1E40AF; }
  .score-row .label-col.player-label { color: #0F172A; padding: 1px 6px; vertical-align: middle; line-height: 1.15; overflow: hidden; }
  .p-name { font-size: 11px; font-weight: 700; text-overflow: ellipsis; overflow: hidden; min-width: 0; }
  .p-line { display: flex; align-items: baseline; gap: 4px; }
  .p-line .p-hcp { flex-shrink: 0; }
  .p-hcp { font-size: 9px; font-weight: 600; color: #475569; }
  .score-row .score-cell { background: white; }
  .net-row .net-label { font-size: 10px; font-style: italic; color: #64748B; padding: 0 6px; }
  .net-row .net-cell { background: #F8FAFC; }
  .filled-gross { font-size: 14px; font-weight: 900; }
  .filled-net, .filled-pts { font-size: 11px; color: #334155; }
  .filled-sum { font-size: 13px; font-weight: 900; color: #0F172A; }
  .footer { display: grid; grid-template-columns: 90mm 90mm 40mm 1fr; border: 2px solid #185FA5; border-radius: 4px; overflow: hidden; width: 260mm; }
  .footer-cell { height: 20mm; padding: 10px 14px; border-right: 1px solid #185FA5; }
  .footer-cell:last-child { border-right: none; }
  .footer-score { background: #F8FAFC; }
  .footer-label { font-size: 9px; color: #94A3B8; margin-bottom: 10px; }
  .footer-name { font-size: 12px; font-weight: 700; color: #0F172A; }
  .notes-box { border: 1px solid #CBD5E1; border-radius: 4px; padding: 6px 10px; width: 260mm; font-size: 10px; color: #334155; }
  .notes-label { font-size: 9px; font-weight: 700; color: #94A3B8; margin-bottom: 3px; text-transform: uppercase; }
  .notes-text { line-height: 1.4; }
`
