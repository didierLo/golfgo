'use client'

import { useEffect, useState } from 'react'

// ── Réglages ────────────────────────────────────────────────────────────
const DURATION_MS = 4000            // durée d'affichage
const SHOW_UNTIL = '2027-01-06'     // plus affichée après cette date (incluse)
const STORAGE_KEY = 'golfgo-greeting-2026'   // changer le nom = ré-afficher à tout le monde
const ONCE_PER_DAY = true           // false = à chaque ouverture de l'app

const IMG_LANDSCAPE = '/greeting/noel-2026-paysage.jpg'
const IMG_PORTRAIT = '/greeting/noel-2026-portrait.jpg'

function today() {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export default function GreetingSplash() {
  const [visible, setVisible] = useState(false)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const t = today()
    if (t > SHOW_UNTIL) return
    try {
      if (ONCE_PER_DAY && localStorage.getItem(STORAGE_KEY) === t) return
      localStorage.setItem(STORAGE_KEY, t)
    } catch {
      // localStorage indisponible : on affiche quand même
    }
    setVisible(true)
  }, [])

  useEffect(() => {
    if (!visible) return
    const fade = setTimeout(() => setFading(true), DURATION_MS)
    const end = setTimeout(() => setVisible(false), DURATION_MS + 600)
    return () => {
      clearTimeout(fade)
      clearTimeout(end)
    }
  }, [visible])

  if (!visible) return null

  const close = () => {
    setFading(true)
    setTimeout(() => setVisible(false), 400)
  }

  return (
    <div
      onClick={close}
      role="dialog"
      aria-label="Joyeux Noël et bonne année"
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 2147483000,
        background: '#c9dcf0',
        opacity: fading ? 0 : 1,
        transition: 'opacity 0.5s ease',
        WebkitTransition: 'opacity 0.5s ease',
        cursor: 'pointer',
      }}
    >
      <picture>
        <source media="(orientation: portrait)" srcSet={IMG_PORTRAIT} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={IMG_LANDSCAPE}
          alt="Joyeux Noël et bonne année"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: '65% center',
          }}
        />
      </picture>
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          textAlign: 'center',
          color: 'rgba(255,255,255,0.9)',
          fontSize: 13,
          textShadow: '0 1px 3px rgba(0,0,0,0.5)',
        }}
      >
        Touchez pour continuer
      </div>
    </div>
  )
}
