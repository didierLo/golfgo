// Envoie au joueur connecté SA carte hors événement, à SA propre adresse (jamais à une adresse reçue du navigateur).

import { createServerClient } from '@/lib/supabase/server'
import { buildFreeCardHtml } from '@/lib/golf/scorecards/freeCardHtml'
import { serverT, DATE_LOCALE, normalizeLocale } from '@/lib/i18n/server'
import { sendOrQueueEmail } from '@/lib/email/queueEmail'

const EMAIL_ENABLED = process.env.EMAIL_ENABLED === 'true'

export async function POST(req: Request) {
  try {
    const body = await req.json() as {
      courseId?: string; teeId?: string | null; playedOn?: string; phcp?: number
      scores?: Record<string, number>; locale?: string
    }
    const { courseId, playedOn } = body
    const phcp = Number(body.phcp)
    if (!courseId || !/^\d{4}-\d{2}-\d{2}$/.test(playedOn ?? '') || !Number.isInteger(phcp) || phcp < -10 || phcp > 60) {
      return Response.json({ success: false, error: 'bad request' }, { status: 400 })
    }
    const scores: Record<number, number> = {}
    for (const [k, v] of Object.entries(body.scores ?? {})) {
      const hole = Number(k)
      if (Number.isInteger(hole) && hole >= 1 && hole <= 18 && Number.isInteger(v) && v >= 1 && v <= 20) scores[hole] = v
    }

    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return Response.json({ success: false, error: 'Unauthorized' }, { status: 401 })

    const { data: me } = await supabase.from('players')
      .select('id, first_name, surname, whs, email').eq('user_id', user.id).single()
    if (!me?.email) return Response.json({ success: false, error: 'no email' }, { status: 400 })

    const [{ data: course }, { data: holes }, { data: tee }] = await Promise.all([
      supabase.from('courses').select('course_name, clubs(name)').eq('id', courseId).single(),
      supabase.from('course_holes').select('hole_number, par, stroke_index').eq('course_id', courseId).order('hole_number'),
      body.teeId
        ? supabase.from('course_tees').select('tee_name').eq('id', body.teeId).eq('course_id', courseId).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    if (!course || !holes?.length) return Response.json({ success: false, error: 'course not found' }, { status: 404 })

    const locale = normalizeLocale(body.locale)
    const t = serverT(locale)
    const clubName = (course as any).clubs?.name ?? ''
    const dateLabel = new Date(`${playedOn}T12:00:00Z`).toLocaleDateString(DATE_LOCALE[locale], {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    })
    const html = buildFreeCardHtml({ t, lang: locale }, {
      firstName: me.first_name ?? '', surname: me.surname ?? '', whs: me.whs ?? 0, phcp, holes,
      clubName, courseName: course.course_name ?? '', teeName: tee?.tee_name ?? '', dateLabel, scores,
    }, false)

    if (!EMAIL_ENABLED) return Response.json({ success: false, error: 'email disabled' }, { status: 503 })

    const result = await sendOrQueueEmail({
      category: 'scorecard',
      playerId: me.id,
      from:     'GolfGo <noreply@golfgo.be>',
      replyTo:  'info@golfgo.be',
      to:       me.email,
      subject:  t('email.scorecard.subject', { title: `${clubName} · ${dateLabel}` }),
      html,
    })
    if (!result.sent && !result.queued) return Response.json({ success: false, error: result.error }, { status: 502 })
    return Response.json({ success: true, queued: !result.sent, to: me.email })
  } catch (error) {
    console.error('SEND FREE CARD ERROR:', error)
    return Response.json({ success: false, error: 'server error' }, { status: 500 })
  }
}
