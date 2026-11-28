import * as THREE from 'three'
import { noise2 } from '../../utils/math'

/* ──────────────────────────────────────────────────────────────
   THE RANGE
   The Himalaya are 100 km away, so they are not terrain: they are
   layered ridgelines on a ring that follows the camera. Azimuth is
   measured from north, clockwise (east = 90°).

   Heights are real metres (peaks drawn at a vertical exaggeration so
   they stand up over the horizon like they do in photographs).
────────────────────────────────────────────────────────────── */

/** [azimuth °, height m]: Kanchenjunga and the Sleeping Buddha to the east, the Everest group to the north-west */
const HIMALAYA: [number, number][] = [
  [0, 5200], [15, 5900], [30, 5400], [44, 4700], [52, 5500], [58, 6800],
  [62, 7710], // Jannu: the feet
  [66, 6400], [70, 7000], [74, 6300],
  [78, 7900], [82, 8586], // Kanchenjunga: the chest and belly
  [86, 8100], [90, 7400], [94, 7100],
  [97, 7412], // Kabru: the crown of the head
  [99, 6900], [101, 6300], // forehead
  [103, 6900], // the nose
  [105, 6000], [108, 6600], [112, 5600], [120, 4300], [135, 2600], [160, 1200], [180, 800], [200, 1300], [225, 3500], [250, 5200], [270, 6200], [285, 6500],
  [292, 5600], [297, 7600], // Makalu
  [301, 6500], [305, 8100], // Lhotse
  [308, 7200], [312, 8700], // Everest
  [316, 7300], [320, 6500], [330, 5900], [345, 5400], [360, 5200],
]

export const PEAKS = [
  { name: 'Kanchenjunga', alt: '8,586 m', az: 82 },
  { name: 'Kabru (the Buddha’s head)', alt: '7,412 m', az: 97 },
  { name: 'Jannu', alt: '7,710 m', az: 62 },
  { name: 'Makalu', alt: '8,485 m', az: 297 },
  { name: 'Lhotse', alt: '8,516 m', az: 305 },
  { name: 'Everest', alt: '8,849 m', az: 312 },
]

function rawProfile(az: number) {
  const a = ((az % 360) + 360) % 360
  let i = 0
  while (i < HIMALAYA.length - 2 && HIMALAYA[i + 1][0] <= a) i++
  const [a0, h0] = HIMALAYA[i]
  const [a1, h1] = HIMALAYA[i + 1]
  const t = (a - a0) / (a1 - a0)
  // straight slopes between the control points give pointed peaks, not rolling hills
  const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65
  const base = h0 + (h1 - h0) * s
  return base
}

/** the control points are sharp; the real massif is broad, so blur them (peaks keep their order, they just get shoulders) */
const SMOOTH = (() => {
  const N = 1440
  const out = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    let sum = 0
    let wt = 0
    for (let k = -10; k <= 10; k++) {
      const w = Math.exp(-(k * k) / 38)
      sum += w * rawProfile((i / N) * 360 + k * 0.6)
      wt += w
    }
    out[i] = sum / wt
  }
  return out
})()

function profile(az: number) {
  const f = (((az % 360) + 360) % 360) / 360 * 1440
  const i = Math.floor(f)
  const base = SMOOTH[i % 1440] + (SMOOTH[(i + 1) % 1440] - SMOOTH[i % 1440]) * (f - i)
  // jagged crests: ridged noise on top
  const j = noise2(az * 0.32, 3.3)
  const k = noise2(az * 0.9 + 9, 1.1)
  return base * (0.92 + 0.1 * j + 0.04 * k)
}

const VERT = /* glsl */ `
  attribute float aV;
  varying float vV;
  varying vec3 vPos;
  varying vec3 vN;
  varying float vAz;
  varying float vDepth;
  void main() {
    vV = aV;
    vPos = position;
    vN = normal;
    vAz = atan(position.x, -position.z);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const FRAG = /* glsl */ `
  uniform vec3 uTint;      // rock / forest colour of this layer
  uniform vec3 uForest;
  uniform vec3 uSnow;
  uniform float uSnowLine; // world y above which there is snow
  uniform vec3 uHaze;      // colour of the air
  uniform float uHazeAmt;
  uniform float uAlpen;    // 0..1 first light on the peaks
  uniform float uNight;
  uniform vec3 uSun;       // sun direction
  uniform float uDetail;
  varying float vV;
  varying vec3 vPos;
  varying vec3 vN;
  varying float vAz;
  varying float vDepth;
  float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
  float ridged(vec2 p){
    float a = 0.0, w = 0.55;
    for (int i = 0; i < 5; i++) { a += w * (1.0 - abs(vn(p) * 2.0 - 1.0)); p *= 2.07; w *= 0.5; }
    return a;
  }
  void main() {
    // fine relief the mesh is too coarse to carry: ridged noise in (distance along the crest, height), used as a bump
    vec2 uv = vec2(vAz * 260.0 * uDetail, vPos.y * 0.03 * uDetail);
    float n = ridged(uv);
    float nx = ridged(uv + vec2(0.04, 0.0));
    float ny = ridged(uv + vec2(0.0, 0.04));
    vec3 N = normalize(vN + vec3(-(nx - n), 0.0, 0.0) * 1.6 * vec3(1.0, 0.0, 0.0) + vec3(0.0, -(ny - n) * 1.4, 0.0));
    float slope = 1.0 - clamp(N.y, 0.0, 1.0);
    float diff = max(dot(N, normalize(uSun)), 0.0);
    // sky light from above, a little bounce from the snow
    float amb = 0.34 + 0.2 * N.y;
    float light = amb + 1.05 * diff;

    float macro = vn(vec2(vAz * 40.0, vPos.y * 0.004));
    float snowLine = uSnowLine + (macro - 0.5) * 220.0 + slope * 260.0 - (n - 0.5) * 120.0;
    float snow = smoothstep(snowLine - 70.0, snowLine + 90.0, vPos.y);
    // steep faces shed the snow: rock bands show through
    snow *= 1.0 - smoothstep(0.52, 0.8, slope + (n - 0.5) * 0.25) * 0.85;
    // glaciers: long blue-white streaks down the gullies
    float streak = vn(vec2(vAz * 900.0, vPos.y * 0.01));
    vec3 snowC = mix(vec3(0.74, 0.82, 0.96), uSnow, clamp(0.55 + diff * 0.6 + (streak - 0.5) * 0.35, 0.0, 1.0));

    vec3 rock = uTint * (0.55 + 0.9 * n) * mix(vec3(1.0), vec3(1.15, 1.0, 0.85), vn(vec2(vAz * 120.0, vPos.y * 0.02)));
    // the lower slopes are dark conifer forest
    float forest = 1.0 - smoothstep(uSnowLine * 0.42, uSnowLine * 0.78, vPos.y + (macro - 0.5) * 140.0);
    vec3 ground = mix(rock, uForest * (0.7 + 0.7 * n), forest * (1.0 - smoothstep(0.35, 0.6, slope)));
    vec3 col = mix(ground, snowC, snow) * light;

    // first light: gold-pink on the sunward faces of the high snow
    float tip = smoothstep(0.35, 1.0, vV);
    col = mix(col, vec3(1.0, 0.55, 0.36) * (0.5 + diff), clamp(uAlpen * tip * snow * 0.9, 0.0, 1.0));
    // air: the lower and further, the paler and bluer
    float haze = clamp(uHazeAmt + (1.0 - smoothstep(0.0, 1.0, vV)) * 0.5 + (1.0 - exp(-vDepth / 9000.0)) * 0.2, 0.0, 0.94);
    col = mix(col, uHaze, haze);
    // at night only the snow glows faintly in starlight
    vec3 night = uSnow * vec3(0.06, 0.08, 0.14) * snow * (0.5 + diff) + uTint * 0.01;
    col = mix(col, night + uHaze * 0.5, uNight);
    gl_FragColor = vec4(col, 1.0);
  }
`

const ridged = (x: number, y: number, oct = 3) => {
  let a = 0
  let w = 0.55
  for (let i = 0; i < oct; i++) {
    a += w * (1 - Math.abs(noise2(x, y) * 2 - 1))
    x *= 2.07
    y *= 2.07
    w *= 0.5
  }
  return a
}

type Layer = {
  /** distance of the near edge from the camera and the depth of the band (m) */
  R: number
  D: number
  tint: string
  forest: string
  snowLine: number
  haze: number
  detail: number
  /** world height at azimuth (deg) and depth 0..1 across the band */
  height: (az: number, d: number) => number
}

/** the great range: a steep front face rising to a crest that follows the real skyline, carved by spurs and gullies */
const range = (az: number, d: number) => {
  const top = 330 + profile(az) * 0.16
  const crest = 0.45
  // a broad massif: steep toe, long shoulders and a rounded crest
  const f = d < crest ? Math.pow(d / crest, 1.5) : Math.pow(1 - (d - crest) / (1 - crest), 0.7)
  // spurs run radially from the crest toward the viewer: ridged noise stretched along depth
  const spur = noise2(az * 0.35, d * 2.6)
  const gully = noise2(az * 0.9 + 7, d * 5.5)
  return -160 + (top + 160) * f * (0.64 + 0.26 * spur + 0.1 * gully)
}

/** dark forested spurs between the viewer and the snow */
const foothills = (az: number, d: number) => {
  const f = Math.sin(Math.PI * Math.pow(d, 0.8))
  return -80 + f * (140 + 260 * ridged(az * 0.7 + 3, d * 2.1, 2))
}

export class Panorama {
  readonly group = new THREE.Group()
  private mats: THREE.ShaderMaterial[] = []
  /** 0 = at the viewpoint; 1 = at the base camp (the range rises as you approach) */
  approach = 0

  constructor(private sun: THREE.Vector3) {
    const layers: Layer[] = [
      { R: 2300, D: 700, tint: '#3f4a5c', forest: '#1d3a2c', snowLine: 1e5, haze: 0.4, detail: 0.5, height: foothills },
      { R: 2650, D: 2300, tint: '#59534f', forest: '#22402f', snowLine: 880, haze: 0.1, detail: 1.0, height: range },
    ]
    layers.forEach((l, li) => {
      const N = 1440
      const M = 32
      const pos: number[] = []
      const v: number[] = []
      const idx: number[] = []
      for (let i = 0; i <= N; i++) {
        const az = (i / N) * 360
        const rad = (az * Math.PI) / 180
        for (let j = 0; j <= M; j++) {
          // rows bunch toward the front where the face is steepest
          const d = j / M
          const R = l.R + l.D * d
          const y = l.height(az % 360, d)
          pos.push(Math.sin(rad) * R, y, -Math.cos(rad) * R)
          v.push(THREE.MathUtils.clamp((y + 160) / 1500, 0, 1))
        }
      }
      for (let i = 0; i < N; i++)
        for (let j = 0; j < M; j++) {
          const a = i * (M + 1) + j
          const b = a + 1
          const c = a + M + 1
          const e = c + 1
          idx.push(a, c, b, b, c, e)
        }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setAttribute('aV', new THREE.Float32BufferAttribute(v, 1))
      g.setIndex(idx)
      g.computeVertexNormals()
      const m = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uTint: { value: new THREE.Color(l.tint) },
          uForest: { value: new THREE.Color(l.forest) },
          uSnow: { value: new THREE.Color('#eef3ff') },
          uSnowLine: { value: l.snowLine },
          uHaze: { value: new THREE.Color('#b9c8e0') },
          uHazeAmt: { value: l.haze },
          uAlpen: { value: 0 },
          uNight: { value: 0 },
          uSun: { value: this.sun },
          uDetail: { value: l.detail },
        },
        side: THREE.DoubleSide,
        fog: false,
        depthWrite: true,
      })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      mesh.renderOrder = -2 + li * 0.1
      this.group.add(mesh)
      this.mats.push(m)
    })
    this.group.visible = false
  }

  /** follow the camera; haze colour from the sky; light on the peaks from the time of day */
  update(cam: THREE.Vector3, haze: THREE.Color, alpenglow: number, night: number) {
    this.group.position.set(cam.x, 0, cam.z)
    // approaching the range: it grows (heights scale up, the whole ring comes in a little)
    const s = 1 + this.approach * 0.9
    this.group.scale.set(1 + this.approach * 0.1, s, 1 + this.approach * 0.1)
    for (const m of this.mats) {
      m.uniforms.uHaze.value.copy(haze)
      m.uniforms.uAlpen.value = alpenglow
      m.uniforms.uNight.value = night
    }
  }
}
