// A visitor's whole session in the real app: load, walk, run, jump, companion, drive with engine audio,
// map, phone, time of day, named people, project card, Panda's scooty, landmark fps, hills and back, phone-sized screen.
// Usage: npm run test:play [screenshot-folder]
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const dir = process.argv[2]
if (dir) await mkdir(dir, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const URL = server.resolvedUrls.local[0] + '?debug'
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] })
const errors = [], toasts = []
const issues = []
const check = (ok, what, info = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (info ? ' — ' + info : '')); if (!ok) issues.push(what + ' ' + info) }
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)) })
page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()) })
const shot = (n) => dir ? page.screenshot({ path: join(dir, `p-${n}.png`) }) : null
const G = (fn, arg) => page.evaluate(fn, arg)
const pos = () => G(() => { const p = __app.game.player; const v = p.vehicle; const q = v ? v.position : p.position; return { x: +q.x.toFixed(1), y: +q.y.toFixed(1), z: +q.z.toFixed(1), driving: !!v } })
const fps = () => G(() => new Promise((r) => { let k = 0; const s = performance.now(); const f = () => { k++; performance.now() - s < 1500 ? requestAnimationFrame(f) : r(Math.round(k / 1.5)) }; requestAnimationFrame(f) }))
const put = (x, y, z, yaw = 0) => G(([x, y, z, yaw]) => { const p = __app.game.player; p.teleport(p.position.clone().set(x, y, z), yaw) }, [x, y, z, yaw])
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k) }
await page.exposeFunction('__toast', (t) => toasts.push(t))

// 1. load
const t0 = Date.now()
await page.goto(URL)
await shot('01-loader')
await page.waitForSelector('#start:not([disabled])', { timeout: 300000 })
check(true, 'loader ready', ((Date.now() - t0) / 1000).toFixed(1) + ' s')
await page.evaluate(() => new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.textContent && window.__toast(n.textContent.trim())))).observe(document.getElementById('toasts'), { childList: true, subtree: true }))
await page.click('#start')
await page.waitForSelector('body.is-ready', { state: 'attached', timeout: 60000 })
await page.waitForTimeout(2500)
await shot('02-spawn')
const sf = await fps(); check(sf > 40, 'spawn fps', String(sf))

// 2. walk, run, jump, companion
await G(() => { const p = __app.game.player; p.teleport(p.position.clone().set(0, 0.3, 90), 0); p.yaw = 0 }); await page.waitForTimeout(800)
let a = await pos()
await hold(['KeyW'], 2500)
let c = await pos()
const walk = Math.hypot(c.x - a.x, c.z - a.z) / 2.5
check(walk > 2.8 && walk < 4.2, 'jog speed (default pace)', walk.toFixed(2) + ' m/s')
await G(() => { const p = __app.game.player; p.teleport(p.position.clone().set(0, 0.3, 90), 0); p.yaw = 0 }); await page.waitForTimeout(800)
a = await pos()
await hold(['ShiftLeft', 'KeyW'], 2500)
c = await pos()
const run = Math.hypot(c.x - a.x, c.z - a.z) / 2.5
check(run > walk * 1.4, 'sprint faster than walk', run.toFixed(2) + ' m/s')
const y0 = (await pos()).y
await page.keyboard.down('Space'); await page.waitForTimeout(250); const yj = (await pos()).y; await page.keyboard.up('Space'); await page.waitForTimeout(1200)
check(yj > y0 + 0.2, 'jump lifts player', `${y0} -> ${yj}`)
await page.waitForTimeout(1500)
const sv = await G(() => { const c = __app.game.characters; const s = c.souvik.root.position, p = __app.game.player.position; return { d: +Math.hypot(s.x - p.x, s.z - p.z).toFixed(1), vis: c.souvik.root.visible } })
check(sv.d < 6 && sv.vis, 'Souvik follows on foot', JSON.stringify(sv))
await shot('03-walk')

// 3. car: walk up, get in, drive, sound, out
const car = await G(() => { const v = __app.game.vehicles.find((v) => v.kind === 'car' && /bugatti|jesko|lambo|bmw/i.test(v.profile?.name || '')) || __app.game.vehicles.find((v) => v.kind === 'car'); const p = v.position; return { x: p.x, y: p.y, z: p.z, name: v.profile?.name } })
await put(car.x + 2.2, car.y + 0.3, car.z, 0)
await page.waitForTimeout(800)
await page.keyboard.press('KeyF'); await page.waitForTimeout(800)
check((await pos()).driving, 'get into car with F', car.name)
await G(() => __app.game.player.vehicle.teleport(__app.game.player.vehicle.position.clone().set(-100, 0.5, 60), Math.PI))
await page.waitForTimeout(800)
await page.keyboard.down('KeyW'); await page.waitForTimeout(4000)
const drv = await G(() => ({ speed: +Math.abs(__app.game.player.vehicle.speed).toFixed(1), audio: JSON.stringify(__app.audio.state ?? {}) }))
await shot('04-drive')
await page.keyboard.up('KeyW')
check(drv.speed > 8, 'car accelerates', drv.speed + ' m/s')
check(/rpm/.test(drv.audio), 'engine audio state live', drv.audio.slice(0, 120))
const sd = await G(() => __app.game.characters.souvik.root.visible)
check(!sd, 'Souvik hidden while driving')
await page.keyboard.down('KeyS'); await page.waitForTimeout(2500); await page.keyboard.up('KeyS')
await page.keyboard.press('KeyF'); await page.waitForTimeout(1500)
const out = await G(() => { const c = __app.game.characters; const s = c.souvik.root.position, p = __app.game.player.position; return { driving: !!__app.game.player.vehicle, d: +Math.hypot(s.x - p.x, s.z - p.z).toFixed(1), vis: c.souvik.root.visible } })
check(!out.driving && out.vis && out.d < 8, 'get out, Souvik back beside you', JSON.stringify(out))

// 4. map, phone, time
await page.keyboard.press('KeyM'); await page.waitForTimeout(800)
check(await page.isVisible('#worldmap'), 'map opens with M'); await shot('05-map')
await page.keyboard.press('KeyM'); await page.waitForTimeout(500)
check(!(await page.isVisible('#worldmap')), 'map closes with M')
await page.keyboard.press('Tab'); await page.waitForTimeout(900)
check(await G(() => document.getElementById('phone').getAttribute('aria-hidden') === 'false' || __app.phone.open), 'phone opens with Tab'); await shot('06-phone')
await page.keyboard.press('Tab'); await page.waitForTimeout(600)
check(!(await G(() => __app.phone.open)), 'phone closes with Tab')
await page.click('#btn-time'); await page.waitForTimeout(1500); await shot('07-time-toggle')

// 5. landmarks + named people
for (const name of ['Suprime', 'Subhodeep', 'Harshit', 'Yuvraj']) {
  toasts.length = 0
  await page.waitForTimeout(4500)
  const at = await G((n) => { const p = __app.game.characters.people.find((q) => q.name === n).root.position; return [p.x, p.z] }, name)
  await put(at[0] + 1.6, 0.5, at[1] + 1.2); await page.waitForTimeout(1500)
  check(toasts.some((t) => t.includes(name)), `${name} greets you`, toasts.join(' | ').slice(0, 100))
}
await shot('08-xeta-inside')
await G(async () => { const { PLOTS, plotToWorld } = await import('/src/game/city/Plan.ts'); const w = plotToWorld(PLOTS.find((p) => p.id === 'gobt'), 0, -8); __app.game.player.teleport(__app.game.player.position.clone().set(w.x, 0.5, w.z), 0) })
await page.waitForTimeout(1500); await shot('09-gobt-inside')
// E to open the project card at a landmark entrance
await G(async () => { const { PLOTS, plotToWorld } = await import('/src/game/city/Plan.ts'); const w = plotToWorld(PLOTS.find((p) => p.id === 'gobt'), 0, 3); __app.game.player.teleport(__app.game.player.position.clone().set(w.x, 0.5, w.z), 0) })
await page.waitForTimeout(1200)
const near = await page.isVisible('#near')
check(near, 'project card prompt near GOBT entrance')
await page.keyboard.press('KeyE'); await page.waitForTimeout(1000); await shot('10-open-project')
await page.keyboard.press('Escape'); await page.waitForTimeout(400)

// 6. Panda rides
const p1 = await G(() => __app.game.characters.ride.position.clone())
await page.waitForTimeout(4000)
const p2 = await G(() => __app.game.characters.ride.position.clone())
check(Math.hypot(p2.x - p1.x, p2.z - p1.z) > 3, 'Panda rides the scooty', Math.hypot(p2.x - p1.x, p2.z - p1.z).toFixed(1) + ' m in 4 s')

// 7. landmark tour fps + shots
for (const [n, x, y, z, yaw] of [['metro', 293.6, 10.5, -38, -0.19], ['eden', 200, 0.3, 215, 3.14], ['victoria', 0, 0.3, -225, 0], ['ghat', -222, 0.3, 190, 1.57], ['howrah', -330, 0.3, 20, 1.57], ['sealdah', 135, 0.3, 408, 3.14], ['flyover', -82, 9.4, -213, -1.65]]) {
  // measured the way a visitor gets it: the quality governor is free to adapt
  await put(x, y, z, yaw); await page.waitForTimeout(5000)
  const f = await fps(); check(f > 40, 'fps at ' + n, String(f)); await shot('11-' + n)
}

// 8. hills and back
await G(() => __app.game.travel('hills')); await page.waitForTimeout(3000)
check(await G(() => __app.game.region === 'hills'), 'travel to hills'); await shot('12-hills')
const hf = await fps(); check(hf > 40, 'hills fps', String(hf))
await G(() => __app.game.travel('city')); await page.waitForTimeout(2500)
check(await G(() => __app.game.region === 'city'), 'back to city')

console.log('\nERRORS', errors.length); for (const e of errors.slice(0, 20)) console.log(' ', e)
console.log('ISSUES', issues.length); for (const i of issues) console.log(' -', i)

// 9. phone-sized
const m = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
const merr = []
m.on('pageerror', (e) => merr.push(e.message))
await m.goto(URL); await m.waitForSelector('#start:not([disabled])', { timeout: 300000 })
if (dir) await m.screenshot({ path: join(dir, 'p-20-mobile-loader.png') })
await m.tap('#start'); await m.waitForSelector('body.is-ready', { state: 'attached', timeout: 60000 }); await m.waitForTimeout(3000)
if (dir) await m.screenshot({ path: join(dir, 'p-21-mobile-game.png') })
console.log('MOBILE errors', merr.length, merr.slice(0, 5).join(' | '))
await b.close()
await server.close()
if (issues.length || errors.length || merr.length) process.exit(1)
