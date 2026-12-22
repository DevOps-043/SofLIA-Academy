'use client'
import { useState, useEffect, useRef } from 'react'
import { useReducedMotion } from 'motion/react'
import s from './Evolution.module.css'

import academy from '../../../../../public/products/academy.png'
import architect from '../../../../../public/products/architect.png'
import checkup from '../../../../../public/products/checkup.png'
import hub from '../../../../../public/products/hub.png'
import academyStill from '../../../../../public/products/academy.webp'
import architectStill from '../../../../../public/products/architect.webp'
import checkupStill from '../../../../../public/products/checkup.webp'
import hubStill from '../../../../../public/evolution-glass.webp'
import type { Product } from './productGlass'
// Static imports give each revision its own content-hashed Next.js URL.
const artwork = {
  Checkup: [checkup, checkupStill],
  Architect: [architect, architectStill],
  Academy: [academy, academyStill],
  Hub: [hub, hubStill],
}
export function productImage(product: Product, icon = false) {
  return artwork[product][icon ? 0 : 1].src
}
export function Sculpture({
  product = 'Academy',
  inline = false,
}: {
  product?: Product
  inline?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = canvas.current!
    if (reduced || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    let active = true
    let scene:
      | ReturnType<typeof import('./evolutionGlass').mountGlass>
      | undefined
    function lost() {
      setReady(false)
      scene?.dispose()
      scene = undefined
    }
    el.addEventListener('webglcontextlost', lost)
    async function start() {
      if (!el.getContext('webgl2', { alpha: true, antialias: true })) return
      let next
      if (product === 'Academy') {
        const { mountAcademy } = await import('./academyModel')
        if (!active) return
        next = await mountAcademy(el)
      } else {
        const { mountGlass } = await import('./evolutionGlass')
        if (!active) return
        next = mountGlass(el, product)
      }
      if (!active) {
        next.dispose()
        return
      }
      scene = next
      setReady(true)
    }
    start().catch(lost)
    return () => {
      active = false
      el.removeEventListener('webglcontextlost', lost)
      scene?.dispose()
      setReady(false)
    }
  }, [reduced, product])
  return (
    <div className={inline ? s.inlineArt : s.art} aria-hidden>
      <div
        className={s.shape}
        style={{
          backgroundImage:
            ready && !reduced ? 'none' : 'url(' + productImage(product) + ')',
        }}
      >
        <canvas
          key={product === 'Academy' ? 'glb' : 'glass'}
          ref={canvas}
          style={{ visibility: ready && !reduced ? 'visible' : 'hidden' }}
        />
      </div>
    </div>
  )
}
