import * as THREE from 'three'
import { noise2, rng } from '../utils/math'

/* Procedural trees with painted vertex colours: dark, shaded interior and sunlit
   light tips, ragged silhouettes and no two seeds alike. All geometries are
   indexed, carry position / normal / color and stand on y = 0. */

type Acc = { pos: number[]; col: number[]; idx: number[] }
const acc = (): Acc => ({ pos: [], col: [], idx: [] })
const lerpC = (a: THREE.Color, b: THREE.Color, t: number) => new THREE.Color().copy(a).lerp(b, THREE.MathUtils.clamp(t, 0, 1))
const C = (hex: string) => new THREE.Color(hex)

function push(a: Acc, x: number, y: number, z: number, c: THREE.Color) {
  a.pos.push(x, y, z)
  a.col.push(c.r, c.g, c.b)
  return a.pos.length / 3 - 1
}

function finish(parts: Acc[]) {
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  for (const p of parts) {
    const o = pos.length / 3
    pos.push(...p.pos)
    col.push(...p.col)
    for (const i of p.idx) idx.push(i + o)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

function trunk(h: number, r0: number, r1: number, c0: string, c1: string, seed: number, flare = 1.6): Acc {
  const a = acc()
  const rings = 6
  const seg = 6
  const bottom = C(c0)
  const top = C(c1)
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    const r = (r0 + (r1 - r0) * t) * (1 + (flare - 1) * Math.pow(1 - t, 6))
    const bend = noise2(seed + t * 2, seed) - 0.5
    for (let k = 0; k < seg; k++) {
      const ang = (k / seg) * Math.PI * 2
      push(a, Math.cos(ang) * r + bend * 0.5 * t, t * h, Math.sin(ang) * r, lerpC(bottom, top, t * 0.8 + 0.2 * noise2(k, i)))
    }
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) {
    const p = i * seg + k
    const q = i * seg + ((k + 1) % seg)
    a.idx.push(p, p + seg, q, q, p + seg, q + seg)
  }
  return a
}

/** drooping skirts of branches, ragged at the rim: spruce and fir */
export function conifer(opts: { h: number; r: number; tiers: number; droop?: number; seed: number; trunkH?: number; dark?: string; mid?: string; light?: string }) {
  const { h, r, tiers, seed } = opts
  const droop = opts.droop ?? 0.35
  const trunkH = opts.trunkH ?? h * 0.12
  const dark = C(opts.dark ?? '#0c2416')
  const mid = C(opts.mid ?? '#1a4527')
  const light = C(opts.light ?? '#3d7240')
  const rnd = rng(seed)
  const a = acc()
  const S = 11
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1)
    const y0 = trunkH + t * (h - trunkH) * 0.9
    const R = Math.max(r * 0.09, r * Math.pow(1 - t, 0.82) * (0.78 + 0.34 * rnd()))
    const tierH = ((h - trunkH) / tiers) * 2.3
    const rot = rnd() * 6.28
    const lean = (rnd() - 0.5) * r * 0.08
    const topC = lerpC(dark, mid, t * 0.6)
    const centre = push(a, lean, y0 + tierH, 0, topC)
    const A: number[] = []
    const B: number[] = []
    for (let k = 0; k < S; k++) {
      const ang = rot + (k / S) * Math.PI * 2
      const ca = Math.cos(ang)
      const sa = Math.sin(ang)
      // fronds alternate long and short so the rim is a star, never a circle
      const jag = (k % 2 ? 0.62 : 1.05) * (0.8 + 0.4 * rnd())
      const tip = R * jag
      const lit = 0.5 + 0.5 * (ca * 0.6 + sa * 0.3) + 0.25 * (rnd() - 0.5)
      A.push(push(a, lean + ca * R * 0.5, y0 + tierH * 0.3, sa * R * 0.5, lerpC(dark, mid, 0.3 + t * 0.4 + 0.2 * rnd())))
      B.push(push(a, lean + ca * tip, y0 - droop * tip, sa * tip, lerpC(mid, light, lit * (0.6 + 0.4 * (1 - t)))))
    }
    for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S
      a.idx.push(centre, A[k1], A[k])
      a.idx.push(A[k], A[k1], B[k1], A[k], B[k1], B[k])
    }
  }
  return finish([trunk(h * 0.92, r * 0.07, r * 0.012, '#2e2118', '#3a2a1c', seed), a])
}

function blob(a: Acc, cx: number, cy: number, cz: number, rx: number, ry: number, seed: number, dark: THREE.Color, light: THREE.Color, cy0: number, cy1: number) {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const p = g.attributes.position as THREE.BufferAttribute
  const base = a.pos.length / 3
  const verts = new Map<string, number>()
  const map: number[] = []
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i)
    const ny = p.getY(i)
    const nz = p.getZ(i)
    const key = `${nx.toFixed(3)},${ny.toFixed(3)},${nz.toFixed(3)}`
    let v = verts.get(key)
    if (v === undefined) {
      // two octaves of lumps: big clusters and small leaf clumps
      const k = 0.78 + 0.36 * noise2(nx * 2.2 + seed, nz * 2.2 + ny * 1.7) + 0.12 * (noise2(nx * 6 + seed * 3, nz * 6 + ny * 5) - 0.5)
      const x = cx + nx * rx * k
      const y = cy + ny * ry * k
      const z = cz + nz * rx * k
      // inner and lower foliage sits in shade; the top and the outer edge catch the sun
      const height = (y - cy0) / Math.max(0.01, cy1 - cy0)
      const out = Math.hypot(x, z) / Math.max(0.01, rx * 1.8)
      const f = 0.22 + 0.55 * height + 0.2 * out + 0.25 * (noise2(x * 1.7 + seed, z * 1.7 + y) - 0.5)
      v = push(a, x, y, z, lerpC(dark, light, f))
      verts.set(key, v)
    }
    map.push(v)
  }
  for (let i = 0; i < p.count; i += 3) a.idx.push(map[i], map[i + 1], map[i + 2])
  void base
}

/** a spreading crown of lumpy leaf masses on a forked trunk: oak, rhododendron, shade trees */
export function broadleaf(opts: { h: number; r: number; seed: number; dark?: string; light?: string; blobs?: number }) {
  const { h, r, seed } = opts
  const dark = C(opts.dark ?? '#1f3f1a')
  const light = C(opts.light ?? '#6e9a38')
  const rnd = rng(seed)
  const crown = acc()
  const n = opts.blobs ?? 8
  const baseY = h * 0.5
  const top = h
  for (let i = 0; i < n; i++) {
    const ang = rnd() * 6.28
    const d = i === 0 ? 0 : r * (0.35 + 0.5 * rnd())
    const y = baseY + (top - baseY) * (i === 0 ? 0.62 : 0.2 + 0.7 * rnd())
    const s = r * (0.5 + 0.35 * rnd()) * (1 - 0.35 * (d / r))
    blob(crown, Math.cos(ang) * d, y, Math.sin(ang) * d, s, s * (0.62 + 0.2 * rnd()), seed * 7 + i * 13, dark, light, baseY - r * 0.3, top + r * 0.2)
  }
  return finish([trunk(h * 0.62, r * 0.1, r * 0.045, '#2f241a', '#4a3a2a', seed, 2.0), crown])
}

/** columnar cypress, a flame of dark foliage */
export function cypress(h: number, r: number, seed: number) {
  const a = acc()
  const rings = 14
  const seg = 12
  const dark = C('#102a18')
  const light = C('#3b6a37')
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    // belly in the lower third, then a long taper to a point
    const prof = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.9)
    for (let k = 0; k < seg; k++) {
      const ang = (k / seg) * Math.PI * 2
      const n = 0.8 + 0.4 * noise2(k * 1.7 + seed, i * 0.9)
      const rr = Math.max(0.02, r * prof * n)
      const lit = 0.25 + 0.5 * t + 0.3 * (noise2(k + seed, i * 1.3) - 0.5) + 0.15 * Math.cos(ang - 0.8)
      push(a, Math.cos(ang) * rr, h * 0.06 + t * h * 0.94, Math.sin(ang) * rr, lerpC(dark, light, lit))
    }
  }
  for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) {
    const p = i * seg + k
    const q = i * seg + ((k + 1) % seg)
    a.idx.push(p, p + seg, q, q, p + seg, q + seg)
  }
  return finish([trunk(h * 0.2, r * 0.1, r * 0.08, '#2f241a', '#3a2c1f', seed, 1.3), a])
}

/** a shrub: several low leaf masses sitting on the ground */
export function bush(seed: number, dark = '#25451f', light = '#5f8f35') {
  const a = acc()
  const rnd = rng(seed)
  for (let i = 0; i < 4; i++) {
    const ang = rnd() * 6.28
    const d = i ? 0.55 * rnd() + 0.2 : 0
    const s = 0.55 + 0.4 * rnd()
    blob(a, Math.cos(ang) * d, 0.45 * s + 0.1, Math.sin(ang) * d, s, s * 0.75, seed * 5 + i, C(dark), C(light), 0, 1.3)
  }
  return finish([a])
}

export function treeMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide })
}
