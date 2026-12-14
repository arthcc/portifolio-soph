import { useEffect, useRef, useState } from "react"
import { CableSound } from "./cableSound"

type HomeCanvasProps = {
  doodle: string
  doodleAlt: string
  labels: {
    reset: string
    sound: string
    soundOn: string
    soundOff: string
    hint: string
  }
}

/* ------------------------------------------------------------------
   Tuning
   ------------------------------------------------------------------ */

const CABLES = 7
const LINE_WIDTH = 3.5
/** Velocity kept per frame: low = heavy rubber cable that stops almost at once. */
const FRICTION = 0.78
/** Same, for the cable being dragged: it follows the hand with slack, no whip. */
const DRAG_FRICTION = 0.65
const ITERATIONS = 18
/** Plug length in px at scale 1 (boot → tip). */
const PLUG_LENGTH = 72
/** Same tangle on every visit and after every reset. */
const SEED = 0x50_10

type Vec = { x: number; y: number }

type Cable = {
  pos: Float32Array // x0, y0, x1, y1, …
  prev: Float32Array
  home: Float32Array // initial tangled state, for [ ↺ ]
  /** Smallest allowed distance between point i and i+2: keeps curls round, never kinked. */
  bend: Float32Array
  count: number
}

/* ------------------------------------------------------------------
   Tangle generation
   ------------------------------------------------------------------ */

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Resample a dense polyline into points `step` px apart along its length. */
function resample(path: Vec[], step: number): Vec[] {
  const out: Vec[] = [path[0]]
  let carry = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    let d = step - carry
    while (d <= len) {
      const t = d / len
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
      d += step
    }
    carry = len - (d - step)
  }
  return out
}

function buildTangle(w: number, h: number, center: Vec, guard: number, step: number): Cable[] {
  const rand = mulberry32(SEED)
  const between = (a: number, b: number) => a + rand() * (b - a)
  // Ellipse the tangle lives in: ~65% of the screen, clear of the top bar.
  const rx = Math.max(w * 0.46, guard * 1.6)
  const ry = Math.max(Math.min(h * 0.44, center.y - 70, h - center.y - 30), guard * 1.4)
  const minR = guard * 1.12

  return Array.from({ length: CABLES }, (_, c) => {
    const start = (c / CABLES) * Math.PI * 2 + between(-0.4, 0.4)
    const turns = between(0.45, 0.9) * (rand() < 0.5 ? -1 : 1)
    const r0 = between(0.45, 1.1)
    const r1 = between(0.45, 1.1)
    const wobble = between(0.08, 0.22)
    const wobbleK = between(0.8, 2)
    const phase = between(0, Math.PI * 2)
    const loops = Math.round(between(1, 3))
    const loopR = Math.min(rx, ry) * between(0.05, 0.11)
    const loopDir = rand() < 0.5 ? -1 : 1

    const dense: Vec[] = []
    for (let i = 0; i <= 900; i++) {
      const t = i / 900
      const angle = start + turns * Math.PI * 2 * t
      // Loops fade out near both ends so every plug sits on a clean, open tail.
      const ease = Math.min(1, t / 0.12, (1 - t) / 0.12)
      const radius = (r0 + (r1 - r0) * t) * (1 - wobble + wobble * Math.sin(wobbleK * Math.PI * 2 * t + phase))
      const span = Math.max(radius, 0.35)
      const loopA = loopDir * loops * Math.PI * 2 * t
      let x = center.x + Math.cos(angle) * rx * span + Math.cos(loopA) * loopR * ease
      let y = center.y + Math.sin(angle) * ry * span + Math.sin(loopA) * loopR * ease
      const dx = x - center.x
      const dy = y - center.y
      const d = Math.hypot(dx, dy) || 1
      if (d < minR) {
        x = center.x + (dx / d) * minR
        y = center.y + (dy / d) * minR
      }
      dense.push({ x, y })
    }

    const pts = resample(dense, step)
    const count = pts.length
    const pos = new Float32Array(count * 2)
    pts.forEach((p, i) => {
      pos[i * 2] = p.x
      pos[i * 2 + 1] = p.y
    })
    const bend = new Float32Array(Math.max(0, count - 2))
    for (let i = 0; i < count - 2; i++) {
      const d = Math.hypot(pos[i * 2 + 4] - pos[i * 2], pos[i * 2 + 5] - pos[i * 2 + 1])
      bend[i] = Math.min(d, step * 2) * 0.62
    }
    return { pos, prev: pos.slice(), home: pos.slice(), bend, count }
  })
}

/* ------------------------------------------------------------------
   Physics (Verlet, inextensible rope with slack)
   ------------------------------------------------------------------ */

type Grab = { cable: number; index: number } | null
/** A point held in place by the hand. */
type Pin = { cable: number; index: number; x: number; y: number }

function step(cables: Cable[], pins: Pin[], seg: number, center: Vec, guard: number): number {
  let motion = 0
  const held = new Map<number, Pin[]>()
  for (const pin of pins) held.set(pin.cable, [...(held.get(pin.cable) ?? []), pin])

  cables.forEach((cable, ci) => {
    const { pos, prev, count } = cable
    const friction = held.has(ci) ? DRAG_FRICTION : FRICTION
    for (let i = 0; i < count; i++) {
      const ix = i * 2
      const vx = (pos[ix] - prev[ix]) * friction
      const vy = (pos[ix + 1] - prev[ix + 1]) * friction
      prev[ix] = pos[ix]
      prev[ix + 1] = pos[ix + 1]
      pos[ix] += vx
      pos[ix + 1] += vy
      motion = Math.max(motion, Math.abs(vx) + Math.abs(vy))
    }
  })

  for (let it = 0; it < ITERATIONS; it++) {
    cables.forEach((cable, ci) => {
      const { pos, count, bend } = cable
      const mine = held.get(ci) ?? []
      const fixed = new Set(mine.map((p) => p.index))
      for (const pin of mine) {
        pos[pin.index * 2] = pin.x
        pos[pin.index * 2 + 1] = pin.y
      }
      const share = (a: number, b: number) => {
        const fa = fixed.has(a)
        const fb = fixed.has(b)
        if (fa && fb) return [0, 0]
        if (fa) return [0, 1]
        if (fb) return [1, 0]
        return [0.5, 0.5]
      }
      // A cable cannot stretch, but it can go slack: only pull when too far.
      for (let i = 0; i < count - 1; i++) {
        const a = i * 2
        const b = a + 2
        const dx = pos[b] - pos[a]
        const dy = pos[b + 1] - pos[a + 1]
        const d = Math.hypot(dx, dy)
        if (d <= seg || d === 0) continue
        const diff = (d - seg) / d
        const [wa, wb] = share(i, i + 1)
        pos[a] += dx * diff * wa
        pos[a + 1] += dy * diff * wa
        pos[b] -= dx * diff * wb
        pos[b + 1] -= dy * diff * wb
      }
      // Rubber has some stiffness: no hairpin folds.
      for (let i = 0; i < count - 2; i++) {
        const a = i * 2
        const b = a + 4
        const dx = pos[b] - pos[a]
        const dy = pos[b + 1] - pos[a + 1]
        const d = Math.hypot(dx, dy)
        const min = bend[i]
        if (d >= min || d === 0) continue
        const push = ((min - d) / d) * 0.25
        const [wa, wb] = share(i, i + 2)
        pos[a] -= dx * push * wa * 2
        pos[a + 1] -= dy * push * wa * 2
        pos[b] += dx * push * wb * 2
        pos[b + 1] += dy * push * wb * 2
      }
      // Soft repulsion around the mascot: cables coil around it, never over its face.
      for (let i = 0; i < count; i++) {
        if (fixed.has(i)) continue
        const ix = i * 2
        const dx = pos[ix] - center.x
        const dy = pos[ix + 1] - center.y
        const d = Math.hypot(dx, dy)
        if (d >= guard || d === 0) continue
        const push = ((guard - d) / d) * 0.35
        pos[ix] += dx * push
        pos[ix + 1] += dy * push
      }
    })
  }
  return motion
}

/** The cable rolled up into a loose coil at `at`, its two plugs hanging out. */
function coilShape(cable: Cable, at: Vec, seg: number, s: number, center: Vec, guard: number) {
  const { count } = cable
  const tail = Math.min(14, Math.floor(count / 6))
  const loops = count - tail * 2
  const r = 44 * s
  // keep the whole coil off the mascot
  const c = { ...at }
  const dx = c.x - center.x
  const dy = c.y - center.y
  const d = Math.hypot(dx, dy) || 1
  const min = guard + r * 1.25 + 20 * s
  if (d < min) {
    c.x = center.x + (dx / d) * min
    c.y = center.y + (dy / d) * min
  }
  const out = new Float32Array(count * 2)
  const a0 = Math.random() * Math.PI * 2
  const turn = seg / r
  for (let i = 0; i < loops; i++) {
    const angle = a0 + i * turn
    // Each wrap lands off the last one, like a cable coiled by hand and dropped:
    // the loops drift, swell and squash instead of stacking into one ring.
    const wrap = (i * turn) / (Math.PI * 2)
    const radius = r * (1 + 0.2 * Math.sin(wrap * 1.7 + a0))
    const ox = Math.cos(wrap * 2.3 + a0) * 16 * s
    const oy = Math.sin(wrap * 1.9) * 12 * s
    const squash = 0.82 + 0.12 * Math.sin(wrap * 1.1)
    out[(tail + i) * 2] = c.x + ox + Math.cos(angle) * radius
    out[(tail + i) * 2 + 1] = c.y + oy + Math.sin(angle) * radius * squash
  }
  const hang = (from: number, dir: number, angle: number) => {
    for (let j = 1; j <= tail; j++) {
      const i = from + dir * j
      out[i * 2] = out[from * 2] + Math.cos(angle) * seg * j * 0.97
      out[i * 2 + 1] = out[from * 2 + 1] + Math.sin(angle) * seg * j * 0.97
    }
  }
  const startA = a0
  const endA = a0 + (loops - 1) * turn
  hang(tail, -1, startA + 0.5)
  hang(tail + loops - 1, 1, endA - 0.9)
  return out
}

/* ------------------------------------------------------------------
   Drawing
   ------------------------------------------------------------------ */

function strokeCable(ctx: CanvasRenderingContext2D, pos: Float32Array, count: number) {
  ctx.beginPath()
  ctx.moveTo(pos[0], pos[1])
  for (let i = 1; i < count - 1; i++) {
    const mx = (pos[i * 2] + pos[i * 2 + 2]) / 2
    const my = (pos[i * 2 + 1] + pos[i * 2 + 3]) / 2
    ctx.quadraticCurveTo(pos[i * 2], pos[i * 2 + 1], mx, my)
  }
  ctx.lineTo(pos[(count - 1) * 2], pos[(count - 1) * 2 + 1])
  ctx.stroke()
}

/** 1/4" TS jack, drawn outward from the cable end along `angle`. */
function drawPlug(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, s: number) {
  const W = "#fff"
  const K = "#0a0a0a"
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(s, s)
  ctx.lineJoin = "round"

  // 1. strain-relief boot: tapered, black with a white edge
  ctx.beginPath()
  ctx.moveTo(-1, -3.2)
  ctx.lineTo(16, -6.2)
  ctx.lineTo(16, 6.2)
  ctx.lineTo(-1, 3.2)
  ctx.closePath()
  ctx.fillStyle = K
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = W
  ctx.stroke()
  ctx.lineWidth = 1
  for (const rib of [5, 10]) {
    ctx.beginPath()
    ctx.moveTo(rib, -3.6 - rib * 0.16)
    ctx.lineTo(rib, 3.6 + rib * 0.16)
    ctx.stroke()
  }

  // 2. knurled metal barrel with two grip rings
  ctx.fillStyle = W
  ctx.beginPath()
  ctx.roundRect(16, -7.5, 24, 15, 2)
  ctx.fill()
  ctx.strokeStyle = K
  ctx.lineWidth = 1.6
  for (const ring of [24, 31]) {
    ctx.beginPath()
    ctx.moveTo(ring, -7.5)
    ctx.lineTo(ring, 7.5)
    ctx.stroke()
  }

  // 3. insulator ring, 1/4" sleeve, insulator band, pointed tip
  ctx.fillStyle = K
  ctx.strokeStyle = W
  ctx.lineWidth = 1.5
  ctx.fillRect(40, -5.2, 4, 10.4)
  ctx.strokeRect(40, -5.2, 4, 10.4)
  ctx.fillRect(44, -3.7, 18, 7.4)
  ctx.strokeRect(44, -3.7, 18, 7.4)
  ctx.fillRect(62, -3, 2.6, 6)
  ctx.strokeRect(62, -3, 2.6, 6)
  ctx.beginPath()
  ctx.moveTo(64.6, -2.4)
  ctx.lineTo(67.4, -3.6)
  ctx.lineTo(PLUG_LENGTH, 0)
  ctx.lineTo(67.4, 3.6)
  ctx.lineTo(64.6, 2.4)
  ctx.closePath()
  ctx.fillStyle = W
  ctx.fill()

  ctx.restore()
}

/** Angle pointing out of the cable at its first (`atStart`) or last point. */
function endAngle(pos: Float32Array, count: number, atStart: boolean) {
  const reach = Math.min(3, count - 1)
  const [i, j] = atStart ? [0, reach] : [count - 1, count - 1 - reach]
  return Math.atan2(pos[i * 2 + 1] - pos[j * 2 + 1], pos[i * 2] - pos[j * 2])
}

function draw(ctx: CanvasRenderingContext2D, cables: Cable[], s: number) {
  ctx.lineCap = "round"
  ctx.lineJoin = "round"
  for (const { pos, count } of cables) {
    // Black underlay so each cable reads as passing over the ones drawn before it.
    ctx.strokeStyle = "#0a0a0a"
    ctx.lineWidth = LINE_WIDTH + 5
    strokeCable(ctx, pos, count)
    ctx.strokeStyle = "#fff"
    ctx.lineWidth = LINE_WIDTH
    strokeCable(ctx, pos, count)
    const last = (count - 1) * 2
    drawPlug(ctx, pos[0], pos[1], endAngle(pos, count, true), s)
    drawPlug(ctx, pos[last], pos[last + 1], endAngle(pos, count, false), s)
  }
}

/* ------------------------------------------------------------------
   Hit testing
   ------------------------------------------------------------------ */

function distToSegment(p: Vec, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / len2)) : 0
  return { d: Math.hypot(p.x - (ax + dx * t), p.y - (ay + dy * t)), t }
}

/** Topmost plug or cable point under the pointer. */
function pick(cables: Cable[], p: Vec, s: number, reach: number): Grab {
  for (let c = cables.length - 1; c >= 0; c--) {
    const { pos, count } = cables[c]
    for (const atStart of [true, false]) {
      const i = atStart ? 0 : count - 1
      const a = endAngle(pos, count, atStart)
      const len = PLUG_LENGTH * s
      const hit = distToSegment(
        p,
        pos[i * 2],
        pos[i * 2 + 1],
        pos[i * 2] + Math.cos(a) * len,
        pos[i * 2 + 1] + Math.sin(a) * len,
      )
      if (hit.d < 9 * s + 6) return { cable: c, index: i }
    }
  }
  for (let c = cables.length - 1; c >= 0; c--) {
    const { pos, count } = cables[c]
    for (let i = 0; i < count - 1; i++) {
      const hit = distToSegment(p, pos[i * 2], pos[i * 2 + 1], pos[i * 2 + 2], pos[i * 2 + 3])
      if (hit.d < reach) return { cable: c, index: hit.t < 0.5 ? i : i + 1 }
    }
  }
  return null
}

/* ------------------------------------------------------------------
   Component
   ------------------------------------------------------------------ */

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

const DOUBLE_TAP_MS = 320

/** Black stage floor: the doodle in the middle, a tangle of P10 cables around it. */
export function HomeCanvas({
  doodle,
  doodleAlt,
  labels,
}: HomeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const doodleRef = useRef<HTMLImageElement>(null)
  const resetRef = useRef<() => void>(() => {})
  const soundRef = useRef<CableSound | null>(null)
  const [soundOn, setSoundOn] = useState(false)

  const toggleSound = () => {
    const sound = (soundRef.current ??= new CableSound())
    const next = !sound.enabled
    sound.setEnabled(next)
    setSoundOn(next)
  }

  useEffect(() => () => soundRef.current?.setEnabled(false), [])

  useEffect(() => {
    const canvas = canvasRef.current
    const mascot = doodleRef.current
    if (!canvas || !mascot) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    let cables: Cable[] = []
    let scale = 1
    let seg = 9
    let center: Vec = { x: 0, y: 0 }
    let guard = 0
    let grab: Grab = null
    let pointerId: number | null = null
    const target: Vec = { x: 0, y: 0 }
    let lastPointer: Vec | null = null
    let tween: { cables: number[]; from: Float32Array[]; to: Float32Array[]; t0: number; ms: number } | null = null
    let lastTap = { time: 0, cable: -1, x: 0, y: 0 }
    let frame = 0

    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = window.innerWidth
      const h = window.innerHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const box = mascot.getBoundingClientRect()
      center = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      guard = (box.width || Math.min(w, h) * 0.25) * 0.52
      scale = Math.max(0.6, Math.min(1, Math.min(w, h) / 820))
      seg = 9 * scale
      cables = buildTangle(w, h, center, guard, seg)
      grab = null
      tween = null
      render()
    }

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      draw(ctx, cables, scale)
    }

    const tick = (now: number) => {
      frame = 0
      if (tween) {
        const t = Math.min(1, (now - tween.t0) / tween.ms)
        const k = easeInOut(t)
        tween.cables.forEach((c, n) => {
          const { pos, prev } = cables[c]
          const from = tween!.from[n]
          const to = tween!.to[n]
          for (let i = 0; i < pos.length; i++) pos[i] = from[i] + (to[i] - from[i]) * k
          prev.set(pos)
        })
        if (t >= 1) tween = null
        render()
        frame = requestAnimationFrame(tick)
        return
      }
      const pins: Pin[] = grab ? [{ ...grab, x: target.x, y: target.y }] : []
      const motion = step(cables, pins, seg, center, guard)
      render()
      // Sleep once everything lies still; wake on the next touch.
      if (grab !== null || motion > 0.02) frame = requestAnimationFrame(tick)
    }

    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick)
    }

    const animate = (indices: number[], to: Float32Array[], ms: number) => {
      tween = {
        cables: indices,
        from: indices.map((c) => cables[c].pos.slice()),
        to,
        t0: performance.now(),
        ms,
      }
      wake()
    }

    const point = (event: PointerEvent): Vec => {
      const box = canvas.getBoundingClientRect()
      return { x: event.clientX - box.left, y: event.clientY - box.top }
    }

    const reach = (event: PointerEvent) => (event.pointerType === "touch" ? 18 : 10)
    const isPlug = (g: Grab) => g !== null && (g.index === 0 || g.index === cables[g.cable].count - 1)

    const onDown = (event: PointerEvent) => {
      if (tween) return
      const p = point(event)
      const hit = pick(cables, p, scale, reach(event))
      if (!hit) return
      event.preventDefault()

      // Double click / double tap on a cable rolls it up.
      const now = performance.now()
      if (
        now - lastTap.time < DOUBLE_TAP_MS &&
        lastTap.cable === hit.cable &&
        Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30
      ) {
        lastTap = { time: 0, cable: -1, x: 0, y: 0 }
        grab = null
        animate([hit.cable], [coilShape(cables[hit.cable], p, seg, scale, center, guard)], 700)
        return
      }
      lastTap = { time: now, cable: hit.cable, x: p.x, y: p.y }

      grab = hit
      pointerId = event.pointerId
      target.x = p.x
      target.y = p.y
      lastPointer = p
      canvas.setPointerCapture(event.pointerId)
      canvas.style.cursor = "grabbing"
      if (isPlug(hit)) soundRef.current?.grab()
      wake()
    }

    const onMove = (event: PointerEvent) => {
      const p = point(event)
      if (grab && event.pointerId === pointerId) {
        if (lastPointer) soundRef.current?.move(Math.hypot(p.x - lastPointer.x, p.y - lastPointer.y))
        lastPointer = p
        target.x = p.x
        target.y = p.y
        wake()
        return
      }
      if (event.pointerType === "mouse") {
        canvas.style.cursor = pick(cables, p, scale, reach(event)) ? "grab" : ""
      }
    }

    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId || !grab) return
      pointerId = null
      lastPointer = null
      // Land on the final pointer position even if no frame ran since the last move.
      const p = point(event)
      target.x = p.x
      target.y = p.y
      step(cables, [{ ...grab, x: p.x, y: p.y }], seg, center, guard)
      soundRef.current?.release()
      // Dropped cables stay exactly where they are: no fling, no rebound.
      for (const cable of cables) cable.prev.set(cable.pos)
      grab = null
      canvas.style.cursor = event.pointerType === "mouse" ? "grab" : ""
      render()
    }

    resetRef.current = () => {
      grab = null
      animate(
        cables.map((_, i) => i),
        cables.map((c) => c.home),
        900,
      )
    }

    let resizeTimer: number | undefined
    const onResize = () => {
      window.clearTimeout(resizeTimer)
      resizeTimer = window.setTimeout(layout, 120)
    }

    if (mascot.complete) layout()
    else mascot.addEventListener("load", layout, { once: true })
    canvas.addEventListener("pointerdown", onDown)
    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerup", onUp)
    canvas.addEventListener("pointercancel", onUp)
    window.addEventListener("resize", onResize)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(resizeTimer)
      mascot.removeEventListener("load", layout)
      canvas.removeEventListener("pointerdown", onDown)
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerup", onUp)
      canvas.removeEventListener("pointercancel", onUp)
      window.removeEventListener("resize", onResize)
    }
  }, [])

  return (
    <section className="home-canvas" aria-label="sophia lino">
      <canvas className="cable-layer" ref={canvasRef} aria-hidden="true" />
      <img
        className="home-doodle"
        ref={doodleRef}
        src={doodle}
        alt={doodleAlt}
        draggable="false"
      />
      <div className="cable-tools">
        <button type="button" aria-pressed={soundOn} onClick={toggleSound} title={labels.sound}>
          [ {soundOn ? labels.soundOn : labels.soundOff} ]
        </button>
        <button
          type="button"
          aria-label={labels.reset}
          title={labels.reset}
          onClick={() => resetRef.current()}
        >
          [ ↺ ]
        </button>
      </div>
      <p className="cable-hint">{labels.hint}</p>
    </section>
  )
}
