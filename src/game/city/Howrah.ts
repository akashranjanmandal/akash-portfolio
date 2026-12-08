import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Physics } from '../Physics'
import { Batch, M } from './Batch'
import type { Materials } from './Town'
import { RAIL_GAPS, GHAT } from './Plan'

/* ──────────────────────────────────────────────────────────────
   THE HOOGHLY, HOWRAH BRIDGE AND HOWRAH STATION
   The river runs north–south west of town. The main east–west road
   (z = 0) leaves town, crosses the river on a steel cantilever
   truss, and ends at the red-brick station on the far bank.
────────────────────────────────────────────────────────────── */

export const RIVER = { x: -272, half: 32, bank: 9 }
export const BRIDGE = { x0: -212, x1: -332, half: 6.2 }
export const STATION = { x: -372, z: 0 }

/** depth of the river bed at x (0 outside the river) */
export function riverDepth(x: number) {
  const d = Math.abs(x - RIVER.x)
  if (d > RIVER.half + RIVER.bank) return 0
  if (d < RIVER.half) return 4.8
  const t = 1 - (d - RIVER.half) / RIVER.bank
  return 4.8 * t * t * (3 - 2 * t)
}

function strut(a: THREE.Vector3, b: THREE.Vector3, t: number) {
  const len = a.distanceTo(b)
  const g = new THREE.BoxGeometry(t, t, len)
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize())
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)))
  return g.toNonIndexed()
}

export class Howrah {
  readonly group = new THREE.Group()
  private lights: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>

  constructor(physics: Physics, m: Materials) {
    const { x0, x1, half } = BRIDGE
    const tA = RIVER.x + 32
    const tB = RIVER.x - 32
    // Straight chords transfer the suspended centre span to the two riverbank towers.
    const profile = [[0, 9], [16, 13], [28, 30], [33, 26], [48, 12], [72, 12], [87, 26], [92, 30], [104, 13], [120, 9]]
    const yTop = (x: number) => {
      const d = x0 - x
      const i = Math.max(1, profile.findIndex(([at]) => at >= d))
      const [a, y] = profile[i - 1], [b, h] = profile[i]
      return y + (h - y) * THREE.MathUtils.clamp((d - a) / (b - a), 0, 1)
    }
    const parts: THREE.BufferGeometry[] = []
    const lightPts: number[] = []
    const xs: number[] = []
    for (let x = x0; x >= x1 - 0.01; x -= 4) xs.push(x)
    const deckY = 0.7
    for (const side of [-1, 1]) {
      const z = side * half
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i]
        const yt = yTop(x)
        const tower = Math.abs(x - tA) < 1.3 || Math.abs(x - tB) < 1.3
        parts.push(strut(new THREE.Vector3(x, deckY, z), new THREE.Vector3(x, yt, z), tower ? 1.0 : 0.26))
        if (i < xs.length - 1) {
          const xn = xs[i + 1]
          const ytn = yTop(xn)
          parts.push(strut(new THREE.Vector3(x, yt, z), new THREE.Vector3(xn, ytn, z), 0.55))
          parts.push(strut(new THREE.Vector3(x, deckY, z), new THREE.Vector3(xn, deckY, z), 0.7))
          if ((yt + ytn) / 2 > 3) {
            // K-bracing
            parts.push(strut(new THREE.Vector3(x, deckY, z), new THREE.Vector3(xn, (ytn + deckY) * 0.55, z), 0.18))
            parts.push(strut(new THREE.Vector3(x, (yt + deckY) * 0.55, z), new THREE.Vector3(xn, ytn, z), 0.18))
          }
        }
        if (i % 2 === 0) lightPts.push(x, yt + 0.5, z)
      }
      for (const tx of [tA, tB]) {
        for (const d of [-1, 1]) parts.push(strut(new THREE.Vector3(tx + d * 3.6, 0.6, z), new THREE.Vector3(tx + d * 0.8, 20.2, z), 0.65))
        lightPts.push(tx, 20.6, z)
      }
    }
    // portal bracing over the road wherever it clears a bus
    for (const x of xs) {
      const yt = yTop(x)
      if (yt < 8) continue
      parts.push(strut(new THREE.Vector3(x, yt, -half), new THREE.Vector3(x, yt, half), 0.24))
      if (Math.round((x - x0) / 4) % 2 === 0) {
        parts.push(strut(new THREE.Vector3(x, yt, -half), new THREE.Vector3(x - 4, yTop(x - 4), half), 0.12))
      }
    }
    for (const tx of [tA, tB]) {
      for (const y of [10, 15, 20]) parts.push(strut(new THREE.Vector3(tx, y, -half), new THREE.Vector3(tx, y, half), 0.7))
      parts.push(strut(new THREE.Vector3(tx, 10, -half), new THREE.Vector3(tx, 20, half), 0.35))
      parts.push(strut(new THREE.Vector3(tx, 10, half), new THREE.Vector3(tx, 20, -half), 0.35))
    }
    const steel = new THREE.MeshStandardMaterial({ color: '#8a8d8f', roughness: 0.75, metalness: 0.3 })
    const truss = new THREE.Mesh(mergeGeometries(parts.map((p) => { for (const k of Object.keys(p.attributes)) if (!['position', 'normal'].includes(k)) p.deleteAttribute(k); return p }))!, steel)
    truss.castShadow = true
    truss.receiveShadow = true
    this.group.add(truss)

    // deck, footways, railings, piers
    const b = new Batch()
    const len = x0 - x1
    const cx = (x0 + x1) / 2
    b.box(len + 2, 0.9, half * 2 + 1, m.concrete, M(cx, -0.25, 0), 4)
    b.box(len, 0.04, 10, m.asphalt, M(cx, 0.22, 0), 6)
    for (const side of [-1, 1]) {
      b.box(len, 0.25, 2.2, m.pavement, M(cx, 0.32, side * (half + 1.4)), 2)
      b.box(len, 1.0, 0.08, m.rail, M(cx, 0.9, side * (half + 2.45)))
      for (const tx of [tA, tB]) b.box(4, 10, 4, m.concrete, M(tx, -5.5, side * half), 3)
    }
    for (let x = x1 + 4; x < x0; x += 8) {
      b.box(3.3, 0.02, 0.12, m.line, M(x, 0.25, 0))
      for (const side of [-1, 1]) {
        b.box(0.08, 1.05, 0.08, m.rail, M(x, 0.94, side * (half + 2.45)))
        b.box(0.34, 0.38, 2.9, m.frame, M(x, 0, side * (half + 1.4)))
      }
    }
    for (const [a, c] of [[x0, -205], [-362, x1]]) {
      b.box(c - a, 0.04, 10, m.asphalt, M((a + c) / 2, 0.03, 0), 6)
      for (const side of [-1, 1]) b.box(c - a, 0.22, 2.2, m.pavement, M((a + c) / 2, 0.1, side * (half + 1.4)))
    }
    b.build(this.group)

    physics.fixedBox(cx, -0.25, 0, (len + 2) / 2, 0.45, half + 0.5)
    physics.fixedBox(cx, 0.2, 0, len / 2, 0.02, half + 2.5)
    for (const side of [-1, 1]) {
      physics.fixedBox(cx, 0.32, side * (half + 1.4), len / 2, 0.125, 1.1)
      physics.fixedBox(cx, 1.5, side * (half + 2.45), len / 2, 1.5, 0.12)
      for (const tx of [tA, tB]) physics.fixedBox(tx, 4, side * half, 0.6, 4, 0.6)
    }
    physics.fixedBox(-221, -0.2, 0, 16, 0.22, 5)
    physics.fixedBox(-340, -0.2, 0, 32, 0.22, 5)

    // a string of lamps along the top chords, lit at night
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lightPts, 3))
    this.lights = new THREE.Points(lg, new THREE.PointsMaterial({ color: '#ffd89a', size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))
    this.group.add(this.lights)

    this.station(m, physics)
    this.river()
    this.embankments(m, physics)
  }

  /** stone embankments with iron railings on both banks; the only way across is the bridge */
  private embankments(m: Materials, physics: Physics) {
    const b = new Batch()
    const edge = RIVER.half + RIVER.bank + 0.6
    for (const side of [-1, 1]) {
      const x = RIVER.x + side * edge
      // the embankment stops where the two railway bridges cross
      const segs: [number, number][] = []
      for (const [a, c] of [[-700, -9.5], [9.5, 700]]) {
        let from = a
        for (const [g0, g1] of RAIL_GAPS) if (g0 > from && g1 < c) {
          segs.push([from, g0])
          from = g1
        }
        segs.push([from, c])
      }
      // on the east bank the embankment also stops for the ghat's steps
      const cut: [number, number][] = []
      for (const [a, c] of segs) {
        if (side === 1 && a < GHAT.z1 && c > GHAT.z0) {
          if (a < GHAT.z0) cut.push([a, GHAT.z0])
          if (c > GHAT.z1) cut.push([GHAT.z1, c])
        } else cut.push([a, c])
      }
      for (const [z0, z1] of cut) {
        const len = z1 - z0
        const cz = (z0 + z1) / 2
        b.box(1.2, 1.4, len, m.concrete, M(x, 0.25, cz), 3)
        b.box(0.08, 0.08, len, m.rail, M(x, 1.9, cz))
        for (let z = z0; z < z1; z += 2.5) b.box(0.07, 1.0, 0.07, m.rail, M(x, 1.45, z))
        physics.fixedBox(x, 1, cz, 0.6, 2, len / 2)
      }
    }
    b.build(this.group)
  }

  /** muddy Hooghly water over the river bed */
  private river() {
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry((RIVER.half + RIVER.bank) * 2, 1400).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#3f5246', roughness: 0.18, metalness: 0.1 }),
    )
    water.position.set(RIVER.x, -1.2, 0)
    water.receiveShadow = true
    this.group.add(water)
  }

  /** Howrah Station: long red-brick front with square clock towers */
  private station(m: Materials, physics: Physics) {
    const b = new Batch()
    const { x, z } = STATION
    // the forecourt: paving from the station front to the embankment, as at the real Howrah
    b.box(46, 0.04, 96, m.paving, M(x + 34, 0.02, z), 3)
    const at = (lx: number, ly: number, lz: number) => M(x + lx, ly, z + lz, Math.PI / 2)
    b.box(90, 11, 22, m.redBrick, at(0, 5.5, 0), 2)
    b.box(91, 0.6, 23, m.trim, at(0, 11.3, 0))
    // arched openings along the front (facing east, +x)
    for (let i = 0; i < 14; i++) {
      b.box(3.2, 4.4, 0.2, m.frame, M(x + 11.05, 2.6, z - 39 + i * 6, Math.PI / 2))
      b.box(2.2, 2.4, 0.15, m.glass, M(x + 11.05, 8, z - 39 + i * 6, Math.PI / 2))
    }
    for (const t of [-39, -13, 13, 39]) {
      const tall = Math.abs(t) < 20 ? 30 : 22
      b.box(9, tall, 9, m.redBrick, at(0, tall / 2, t), 2)
      b.box(9.6, 0.6, 9.6, m.trim, at(0, tall + 0.3, t))
      b.add(new THREE.ConeGeometry(6.4, 4.5, 4).rotateY(Math.PI / 4), m.roof, at(0, tall + 2.8, t))
      // a clock face on the front of the tall towers
      if (tall === 30) {
        b.add(new THREE.CircleGeometry(2.2, 32), m.trim, M(x + 4.62, tall - 5, z + t, Math.PI / 2))
        b.box(0.12, 1.5, 0.12, m.frame, M(x + 4.7, tall - 4.4, z + t, Math.PI / 2))
        b.box(0.12, 1.1, 0.12, m.frame, M(x + 4.7, tall - 5, z + t + 0.45, Math.PI / 2).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2.4)))
      }
    }
    b.build(this.group)
    physics.fixedBox(x, 5.5, z, 11, 5.5, 45)
    for (const t of [-39, -13, 13, 39]) physics.fixedBox(x, 15, z + t, 4.5, 15, 4.5)
  }

  update(night: number) {
    this.lights.material.opacity = Math.min(1, Math.max(0, (night - 0.3) / 0.4))
    this.lights.visible = night > 0.3
  }
}
