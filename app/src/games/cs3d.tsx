import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { MAPS, MAP_BY_ID, buildTheme, makeSkyTexture, type MapDef, type BoxDef } from './cs3dMaps'

/* cs模拟 —— 第一人称潜入射击（Three.js）
 * 玩法骨架：潜入目标区域 → 切断三处通信中继 → 守卫增援 → 抵达撤离点 → 行动评级。
 * 地图：雨夜港区 / 沙漠小镇 / 海上货轮，全部程序化生成，零贴图资源。
 * 键鼠：WASD 移动 · 鼠标视角 · 左键开火 · 右键瞄准 · R 换弹 · E 切断中继 · Shift 疾跑 · Ctrl 蹲 · Space 跳
 * 触屏：左半屏摇杆移动 · 右半屏拖动转视角 · 右下按钮开火/瞄准/换弹/蹲/切 */

const LS_KEY = 'nice2.games.cs3d.best.v1'

const PLAYER_R = 0.42
const EYE_H = 1.62
const CROUCH_H = 1.02
const GRAVITY = 24
const JUMP_V = 7.4
const WALK = 4.1
const SPRINT = 6.9
const CROUCH_SPD = 2.1
const MAG = 30
const RELOAD_T = 1.9
const FIRE_CD = 0.1
const DMG = 34
const CUT_TIME = 2.6
const REACH = 2.6

interface Enemy {
  g: THREE.Group
  hp: number
  alive: boolean
  home: THREE.Vector3
  patrol: THREE.Vector3[]
  pi: number
  state: 'patrol' | 'chase' | 'dead'
  alerted: boolean
  cool: number
  muzzle: THREE.PointLight
  eye: THREE.Mesh
  hitFlash: number
  speed: number
}

interface Relay {
  def: { id: string; label: string; zone: string; x: number; y: number; z: number }
  g: THREE.Group
  lamp: THREE.Mesh
  done: boolean
  progress: number
}

export default function Cs3D() {
  const hostRef = useRef<HTMLDivElement>(null)
  const [mapId, setMapId] = useState(MAPS[0].id)
  const [runId, setRunId] = useState(0)
  const [screen, setScreen] = useState<'select' | 'play' | 'over'>('select')
  const [hud, setHud] = useState({
    hp: 100, armor: 50, ammo: MAG, reloading: false, cut: 0, cutTotal: 3,
    obj: '选择一张地图开始行动', kills: 0, wave: 0, time: 0, alert: false, cutPrompt: '', hitMark: 0,
    bearing: 0, targetDist: 0,
  })
  const [result, setResult] = useState<{ ok: boolean; rank: string; text: string; score: number } | null>(null)
  const [best, setBest] = useState(() => { try { return Number(localStorage.getItem(LS_KEY)) || 0 } catch { return 0 } })

  useEffect(() => {
    document.title = 'cs模拟 — NICE.BLOG 2.0'
  }, [])

  useEffect(() => {
    if (screen !== 'play') return
    const map = MAP_BY_ID[mapId]
    const host = hostRef.current!
    let disposed = false
    let raf = 0

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.setSize(host.clientWidth || 860, 480)
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(map.fog, map.fogNear, map.fogFar)
    const skyTex = makeSkyTexture(map.sky, map.skyLow)
    scene.background = skyTex

    const camera = new THREE.PerspectiveCamera(72, (host.clientWidth || 860) / 480, 0.08, 600)
    camera.position.set(map.playerStart.x, EYE_H, map.playerStart.z)

    scene.add(new THREE.HemisphereLight(map.ambColor, map.groundColor, map.ambInt))
    const sun = new THREE.DirectionalLight(map.sunColor, map.sunInt)
    sun.position.set(...map.sunPos)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    const sc = sun.shadow.camera as THREE.OrthographicCamera
    sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 220
    sun.shadow.bias = -0.0012
    scene.add(sun)
    scene.add(sun.target)

    /* ---------- 地面 ---------- */
    const gGeo = new THREE.PlaneGeometry(map.groundSize, map.groundSize)
    gGeo.rotateX(-Math.PI / 2)
    const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ color: map.groundColor, roughness: 0.95 }))
    ground.receiveShadow = true
    scene.add(ground)

    /* 地面网格辅助线（工业感） */
    if (map.theme !== 'desert') {
      const grid = new THREE.GridHelper(map.groundSize, Math.floor(map.groundSize / 4), 0x2a3038, 0x232830)
      grid.position.y = 0.02
      ;(grid.material as THREE.Material).transparent = true
      ;(grid.material as THREE.Material).opacity = 0.25
      scene.add(grid)
    }

    /* ---------- 静态碰撞体 ---------- */
    const solidBoxes: { min: THREE.Vector3; max: THREE.Vector3 }[] = []
    const boxMesh = new THREE.BoxGeometry(1, 1, 1)
    const matCache = new Map<string, THREE.MeshStandardMaterial>()
    const matFor = (kind: string, color?: number) => {
      const key = kind + (color ?? 0)
      let m = matCache.get(key)
      if (!m) {
        m = new THREE.MeshStandardMaterial({
          color: color ?? 0x8a9099,
          roughness: kind === 'metal' ? 0.55 : kind === 'sand' ? 1 : 0.85,
          metalness: kind === 'metal' ? 0.45 : 0.05,
        })
        matCache.set(key, m)
      }
      return m
    }
    const KIND_COLOR: Record<string, number> = {
      concrete: 0x6b727c, metal: 0x7a828c, wood: 0x8a6a3c, sand: 0xd8b078,
      container: 0x9c3b30, crate: 0x8a6a3c, deck: 0x4b5058, stone: 0x9a9285, emissive: 0xffffff,
    }
    for (const b of map.boxes) {
      const y = b.y ?? 0
      const mesh = new THREE.Mesh(boxGeo(b), matFor(b.kind, b.color ?? KIND_COLOR[b.kind] ?? 0x8a9099))
      mesh.position.set(b.x, y + b.h / 2, b.z)
      if (b.rot) mesh.rotation.y = b.rot
      mesh.castShadow = true
      mesh.receiveShadow = true
      scene.add(mesh)
      if (b.solid !== false) {
        const half = b.rot ? halfExtentsRot(b) : { x: b.w / 2, y: b.h / 2, z: b.d / 2 }
        solidBoxes.push({
          min: new THREE.Vector3(b.x - half.x, y - half.y, b.z - half.z),
          max: new THREE.Vector3(b.x + half.x, y + half.y, b.z + half.z),
        })
      }
    }
    function boxGeo(b: BoxDef) {
      const g = new THREE.BoxGeometry(b.w, b.h, b.d)
      return g
    }
    function halfExtentsRot(b: BoxDef) {
      const c = Math.abs(Math.cos(b.rot ?? 0))
      const s = Math.abs(Math.sin(b.rot ?? 0))
      return {
        x: (b.w * c + b.d * s) / 2,
        y: b.h / 2,
        z: (b.w * s + b.d * c) / 2,
      }
    }

    /* ---------- 中继目标 ---------- */
    const relays: Relay[] = map.relays.map((def) => {
      const g = new THREE.Group()
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 2.4, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x39414c, roughness: 0.6, metalness: 0.5 }),
      )
      body.position.y = 1.2
      body.castShadow = true
      g.add(body)
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.28, 0.16),
        new THREE.MeshBasicMaterial({ color: 0xff4a3c }),
      )
      lamp.position.set(0, 1.85, 0.56)
      g.add(lamp)
      const beacon = new THREE.PointLight(0xff4a3c, 8, 9, 2)
      beacon.position.set(0, 1.85, 0.8)
      g.add(beacon)
      g.position.set(def.x, def.y, def.z)
      scene.add(g)
      return { def, g, lamp, done: false, progress: 0 }
    })

    /* ---------- 撤离点 ---------- */
    const ext = new THREE.Group()
    const extRing = new THREE.Mesh(
      new THREE.RingGeometry(1.7, 2.4, 32),
      new THREE.MeshBasicMaterial({ color: 0x4ad8a0, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    )
    extRing.rotation.x = -Math.PI / 2
    extRing.position.y = 0.05
    ext.add(extRing)
    const extBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 14, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x4ad8a0, transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
    )
    extBeam.position.y = 7
    ext.add(extBeam)
    /* 未解锁时显示一个低调的地面标记，提示撤离点位置 */
    const extHint = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.6, 4),
      new THREE.MeshBasicMaterial({ color: 0x6d747c, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    )
    extHint.rotation.x = -Math.PI / 2
    extHint.position.y = 0.04
    ext.add(extHint)
    ext.position.set(map.extraction.x, 0, map.extraction.z)
    extRing.visible = false
    extBeam.visible = false
    scene.add(ext)

    /* ---------- 敌人 ---------- */
    const enemyGeoBody = new THREE.BoxGeometry(0.72, 1.0, 0.52)
    const enemyGeoHead = new THREE.BoxGeometry(0.42, 0.4, 0.42)
    const enemyGeoLeg = new THREE.BoxGeometry(0.24, 0.9, 0.26)
    const enemyMat = new THREE.MeshStandardMaterial({ color: 0x555c66, roughness: 0.6, metalness: 0.4 })
    const enemyMatDark = new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.7 })
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff3c2c })

    const makeEnemy = (x: number, z: number, patrol: [number, number][], hp = 100): Enemy => {
      const g = new THREE.Group()
      const body = new THREE.Mesh(enemyGeoBody, enemyMat.clone())
      body.position.y = 1.28
      body.castShadow = true
      g.add(body)
      const head = new THREE.Mesh(enemyGeoHead, enemyMatDark.clone())
      head.position.y = 1.98
      head.castShadow = true
      g.add(head)
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.06), eyeMat.clone())
      eye.position.set(0, 1.99, 0.23)
      g.add(eye)
      const legL = new THREE.Mesh(enemyGeoLeg, enemyMatDark)
      legL.position.set(-0.2, 0.45, 0)
      const legR = new THREE.Mesh(enemyGeoLeg, enemyMatDark)
      legR.position.set(0.2, 0.45, 0)
      g.add(legL, legR)
      const muzzle = new THREE.PointLight(0xffaa44, 0, 8, 2)
      muzzle.position.set(0, 1.5, 0.6)
      g.add(muzzle)
      g.position.set(x, 0, z)
      scene.add(g)
      return {
        g, hp, alive: true,
        home: new THREE.Vector3(x, 0, z),
        patrol: patrol.map(([px, pz]) => new THREE.Vector3(px, 0, pz)),
        pi: 0, state: 'patrol', alerted: false, cool: 0, muzzle, eye,
        hitFlash: 0, speed: 1.7 + Math.random() * 0.7,
      }
    }

    const enemies: Enemy[] = map.enemies.map((e) => makeEnemy(e.x, e.z, e.patrol))
    /* 增援刷怪点：从地图外圈随机取点 */
    const spawnPoints: THREE.Vector3[] = []
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.4
      const r = map.theme === 'ship' ? 40 : 46
      spawnPoints.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r))
    }

    /* ---------- 玩家状态 ---------- */
    const st = {
      pos: new THREE.Vector3(map.playerStart.x, 0, map.playerStart.z),
      vel: new THREE.Vector3(),
      yaw: map.playerStart.yaw,
      pitch: 0,
      onGround: true,
      crouch: false,
      sprint: false,
      hp: 100,
      armor: 50,
      ammo: MAG,
      reloading: false,
      reloadT: 0,
      fireCd: 0,
      kills: 0,
      shots: 0,
      hits: 0,
      wave: 0,
      waveT: 0,
      cut: 0,
      time: 0,
      ads: false,
      alert: false,
      dead: false,
      won: false,
      cutTarget: -1,
      shake: 0,
      dmgDir: 0,
      dmgT: 0,
      radioIdx: 0,
      radioT: 0,
      radioMsg: '',
      hitMark: 0,
      recoil: 0,
      cutPrompt: '',
    }

    /* ---------- 武器模型 ---------- */
    const gun = new THREE.Group()
    const gunMat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.5, metalness: 0.6 })
    const gunAcc = new THREE.MeshStandardMaterial({ color: 0x4a5158, roughness: 0.45, metalness: 0.7 })
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.72), gunMat)
    barrel.position.set(0.16, -0.14, -0.42)
    gun.add(barrel)
    const bodyG = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.16, 0.36), gunAcc)
    bodyG.position.set(0.16, -0.15, -0.08)
    gun.add(bodyG)
    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.11), gunMat)
    mag.position.set(0.16, -0.3, -0.03)
    gun.add(mag)
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.1), gunMat)
    grip.position.set(0.16, -0.3, 0.12)
    gun.add(grip)
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.05), gunAcc)
    sight.position.set(0.16, -0.04, -0.2)
    gun.add(sight)
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0 }),
    )
    flash.position.set(0.16, -0.14, -0.8)
    gun.add(flash)
    const flashLight = new THREE.PointLight(0xffc060, 0, 12, 2)
    flashLight.position.set(0.16, -0.14, -0.7)
    gun.add(flashLight)
    camera.add(gun)
    gun.position.set(0.22, -0.2, -0.42)
    scene.add(camera)

    /* ---------- 特效池 ---------- */
    const tracers: { line: THREE.Line; life: number }[] = []
    const impacts: { p: THREE.Mesh; v: THREE.Vector3; life: number }[] = []
    const tracerMat = new THREE.LineBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.9 })
    const impactGeo = new THREE.SphereGeometry(0.07, 5, 4)
    const impactMat = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true })

    const spawnTracer = (from: THREE.Vector3, to: THREE.Vector3) => {
      const geo = new THREE.BufferGeometry().setFromPoints([from, to])
      const line = new THREE.Line(geo, tracerMat)
      scene.add(line)
      tracers.push({ line, life: 0.06 })
    }
    const spawnImpact = (p: THREE.Vector3) => {
      const m = new THREE.Mesh(impactGeo, impactMat.clone())
      m.position.copy(p)
      scene.add(m)
      impacts.push({ p: m, v: new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3), life: 0.45 })
    }

    /* ---------- 雨 / 沙尘 ---------- */
    let rainPts: THREE.Points | null = null
    if (map.rain > 0) {
      const n = map.rain
      const arr = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        arr[i * 3] = (Math.random() - 0.5) * 120
        arr[i * 3 + 1] = Math.random() * 40
        arr[i * 3 + 2] = (Math.random() - 0.5) * 120
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      const m = new THREE.PointsMaterial({ color: 0xa8c4e0, size: 0.1, transparent: true, opacity: 0.55 })
      rainPts = new THREE.Points(g, m)
      scene.add(rainPts)
    }
    let dustPts: THREE.Points | null = null
    if (map.dust > 0) {
      const n = map.dust
      const arr = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        arr[i * 3] = (Math.random() - 0.5) * 140
        arr[i * 3 + 1] = Math.random() * 22
        arr[i * 3 + 2] = (Math.random() - 0.5) * 140
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      const m = new THREE.PointsMaterial({ color: 0xe8c894, size: 0.16, transparent: true, opacity: 0.4 })
      dustPts = new THREE.Points(g, m)
      scene.add(dustPts)
    }

    const theme = buildTheme(map, scene)

    /* ---------- 碰撞 ---------- */
    const collide = (p: THREE.Vector3, h: number) => {
      for (const b of solidBoxes) {
        if (
          p.x + PLAYER_R > b.min.x && p.x - PLAYER_R < b.max.x &&
          p.z + PLAYER_R > b.min.z && p.z - PLAYER_R < b.max.z &&
          b.min.y < h && b.max.y > 0.15
        ) {
          return true
        }
      }
      return false
    }
    const onGroundAt = (x: number, z: number) => {
      for (const b of solidBoxes) {
        if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.max.y <= 0.35 && b.max.y > 0) return b.max.y
      }
      return 0
    }

    /* 视线检测：敌人能否看到玩家 */
    const canSee = (from: THREE.Vector3, to: THREE.Vector3) => {
      const dir = to.clone().sub(from)
      const len = dir.length()
      dir.normalize()
      const ray = new THREE.Ray(from, dir)
      const hitBox = new THREE.Box3()
      for (const b of solidBoxes) {
        hitBox.set(b.min, b.max)
        const p = ray.intersectBox(hitBox, new THREE.Vector3())
        if (p && p.distanceTo(from) < len - 0.3) return false
      }
      return true
    }

    /* ---------- 输入 ---------- */
    const keys: Record<string, boolean> = {}
    const touch = { fwd: 0, side: 0, lookX: 0, lookY: 0, fire: false, ads: false, reload: false, crouch: false, cut: false, cutHeld: false, jump: false }
    let locked = false

    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space') e.preventDefault()
      keys[e.code] = true
      if (e.code === 'KeyR') startReload()
      if (e.code === 'KeyE') doCut()
    }
    const ku = (e: KeyboardEvent) => { keys[e.code] = false }
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)

    const canvas = renderer.domElement
    const onMouseLock = () => { locked = document.pointerLockElement === canvas }
    canvas.addEventListener('click', () => {
      if (screen === 'play' && !locked) canvas.requestPointerLock?.()
    })
    const documentadd = document.addEventListener
    documentadd('pointerlockchange', onMouseLock)
    const mm = (e: MouseEvent) => {
      if (!locked) return
      const s = st.ads ? 0.0016 : 0.0026
      st.yaw -= e.movementX * s
      st.pitch -= e.movementY * s
      st.pitch = Math.max(-1.35, Math.min(1.35, st.pitch))
    }
    document.addEventListener('mousemove', mm)
    const md = (e: MouseEvent) => {
      if (!locked) return
      if (e.button === 0) tryFire()
      if (e.button === 2) st.ads = true
    }
    const mu = (e: MouseEvent) => { if (e.button === 2) st.ads = false }
    const ctx = (e: Event) => e.preventDefault()
    canvas.addEventListener('mousedown', md)
    window.addEventListener('mouseup', mu)
    canvas.addEventListener('contextmenu', ctx)

    /* 触屏：左半屏摇杆，右半屏转视角 */
    const stick = { id: -1, ox: 0, oy: 0 }
    const lookPtr = { id: -1, x: 0, y: 0 }
    const ts = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < window.innerWidth / 2 && stick.id === -1) {
          stick.id = t.identifier; stick.ox = t.clientX; stick.oy = t.clientY; touch.side = 0; touch.fwd = 0
        } else if (lookPtr.id === -1) {
          lookPtr.id = t.identifier; lookPtr.x = t.clientX; lookPtr.y = t.clientY
        }
      }
      e.preventDefault()
    }
    const tm = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === stick.id) {
          const dx = t.clientX - stick.ox
          const dy = t.clientY - stick.oy
          const max = 64
          const len = Math.hypot(dx, dy) || 1
          const cl = Math.min(len, max) / max
          touch.side = (dx / len) * cl
          touch.fwd = (dy / len) * cl
        } else if (t.identifier === lookPtr.id) {
          st.yaw -= (t.clientX - lookPtr.x) * 0.006
          st.pitch -= (t.clientY - lookPtr.y) * 0.006
          st.pitch = Math.max(-1.35, Math.min(1.35, st.pitch))
          lookPtr.x = t.clientX; lookPtr.y = t.clientY
        }
      }
      e.preventDefault()
    }
    const te = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === stick.id) { stick.id = -1; touch.side = 0; touch.fwd = 0 }
        if (t.identifier === lookPtr.id) lookPtr.id = -1
      }
    }
    canvas.addEventListener('touchstart', ts, { passive: false })
    canvas.addEventListener('touchmove', tm, { passive: false })
    canvas.addEventListener('touchend', te)
    canvas.addEventListener('touchcancel', te)

    /* ---------- 动作 ---------- */
    function startReload() {
      if (st.reloading || st.ammo === MAG || st.dead) return
      st.reloading = true
      st.reloadT = RELOAD_T
    }
    /* 切断中继：统一由主循环按 dt 推进，这里只置"按住"标记 */
    function doCut() {
      if (st.dead || st.won) return
      touch.cut = true
    }
    function pushRadio(msg: string) {
      st.radioMsg = msg
      st.radioT = 4.2
    }
    function spawnWave(n: number) {
      st.wave = n
      const count = 2 + n
      for (let i = 0; i < count; i++) {
        const p = spawnPoints[(i * 3 + n) % spawnPoints.length]
        const e = makeEnemy(p.x, p.z, [[p.x, p.z], [p.x + 6, p.z + 4], [p.x - 5, p.z + 6]], 100)
        e.alerted = true
        e.state = 'chase'
        enemies.push(e)
      }
    }
    function tryFire() {
      if (st.dead || st.won || st.reloading || st.fireCd > 0) return
      if (st.ammo <= 0) { startReload(); return }
      st.ammo--
      st.shots++
      st.fireCd = FIRE_CD
      st.recoil = Math.min(1, st.recoil + 0.34)
      flash.material = new THREE.MeshBasicMaterial({ color: 0xffd070, transparent: true, opacity: 0.95 })
      flashLight.intensity = 26
      /* 射线命中检测 */
      const origin = camera.getWorldPosition(new THREE.Vector3())
      const dir = camera.getWorldDirection(new THREE.Vector3())
      let bestD = Infinity
      let bestE: Enemy | null = null
      let bestPt = new THREE.Vector3()
      for (const e of enemies) {
        if (!e.alive) continue
        const p = e.g.position
        const toE = p.clone().sub(origin)
        const along = toE.dot(dir)
        if (along < 0.5 || along > 140) continue
        const closest = origin.clone().add(dir.clone().multiplyScalar(along))
        const d = closest.distanceTo(p.clone().setY(p.y + 1.3))
        if (d < 0.85 && along < bestD) {
          bestD = along
          bestE = e
          bestPt = closest
        }
      }
      /* 与静态盒求交 */
      const ray = new THREE.Ray(origin, dir)
      let wallD = Infinity
      const hb = new THREE.Box3()
      const hitP = new THREE.Vector3()
      for (const b of solidBoxes) {
        hb.set(b.min, b.max)
        if (ray.intersectBox(hb, hitP)) {
          const d = hitP.distanceTo(origin)
          if (d < wallD) wallD = d
        }
      }
      const end = new THREE.Vector3()
      if (bestE && bestD < wallD) {
        end.copy(bestPt)
        st.hits++
        st.hitMark = 0.14
        const head = bestPt.y > bestE.g.position.y + 1.75
        bestE.hp -= head ? DMG * 2.2 : DMG
        bestE.hitFlash = 0.16
        bestE.alerted = true
        bestE.state = 'chase'
        if (bestE.hp <= 0) {
          bestE.alive = false
          bestE.state = 'dead'
          bestE.g.rotation.z = Math.PI / 2
          bestE.g.position.y = 0.35
          bestE.eye.material = new THREE.MeshBasicMaterial({ color: 0x222222 })
          bestE.muzzle.intensity = 0
          st.kills++
        }
      } else {
        end.copy(origin).add(dir.clone().multiplyScalar(Math.min(wallD === Infinity ? 120 : wallD, 120)))
        if (wallD !== Infinity) spawnImpact(end)
      }
      spawnTracer(camera.getWorldPosition(new THREE.Vector3()).add(dir.clone().multiplyScalar(0.6)), end)
    }

    /* 敌人射击玩家 */
    const hurtPlayer = (dmg: number, fromX: number, fromZ: number) => {
      if (st.dead) return
      const armorHit = Math.min(st.armor, dmg * 0.6)
      st.armor -= armorHit
      st.hp -= dmg - armorHit
      st.shake = Math.min(0.5, st.shake + 0.22)
      st.dmgT = 0.8
      st.dmgDir = Math.atan2(fromX - st.pos.x, fromZ - st.pos.z)
      st.alert = true
      if (st.hp <= 0) {
        st.hp = 0
        st.dead = true
        finish(false)
      }
    }

    function finish(ok: boolean) {
      if (st.won || st.dead) return
      if (ok) st.won = true
      const acc = st.shots ? st.hits / st.shots : 0
      const timeScore = Math.max(0, 400 - Math.floor(st.time) * 1.4)
      const accScore = Math.round(acc * 320)
      const hpScore = Math.round((st.hp + st.armor) * 2.2)
      const killScore = st.kills * 55
      const total = Math.max(0, Math.round(timeScore + accScore + hpScore + killScore + (ok ? 600 : 0)))
      let rank = 'D'
      if (ok) rank = total >= 1500 ? 'S' : total >= 1150 ? 'A' : total >= 850 ? 'B' : 'C'
      else rank = 'F'
      setResult({
        ok,
        rank,
        score: total,
        text: ok
          ? `撤离成功 · 耗时 ${Math.floor(st.time)} 秒 · 命中率 ${(acc * 100).toFixed(0)}% · 击杀 ${st.kills}`
          : `行动失败 · 切断 ${st.cut}/3 处中继 · 存活 ${Math.floor(st.time)} 秒`,
      })
      setScreen('over')
      try {
        const prev = Number(localStorage.getItem(LS_KEY)) || 0
        if (total > prev) { localStorage.setItem(LS_KEY, String(total)); setBest(total) }
      } catch { /* 隐私模式 */ }
    }

    /* 找最近的中继（用于交互判定） */
    const nearestRelay = () => {
      let bestI = -1
      let bestD = Infinity
      for (let i = 0; i < relays.length; i++) {
        if (relays[i].done) continue
        const d = Math.hypot(relays[i].g.position.x - st.pos.x, relays[i].g.position.z - st.pos.z)
        if (d < bestD) { bestD = d; bestI = i }
      }
      return { i: bestI, d: bestD }
    }

    /* 当前任务目标：按顺序指向第一个尚未切断的中继（用于 HUD 引导） */
    const objectiveRelay = () => {
      for (let i = 0; i < relays.length; i++) {
        if (!relays[i].done) {
          return { i, d: Math.hypot(relays[i].g.position.x - st.pos.x, relays[i].g.position.z - st.pos.z) }
        }
      }
      return { i: -1, d: Infinity }
    }

    /* ---------- 主循环 ---------- */
    let last = performance.now()
    let hudT = 0
    const loop = (now: number) => {
      if (disposed) return
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const t = now / 1000

      if (!st.dead && !st.won) {
        st.time += dt

        /* --- 移动 --- */
        let fwd = 0
        let side = 0
        if (keys.KeyW || keys.ArrowUp) fwd += 1
        if (keys.KeyS || keys.ArrowDown) fwd -= 1
        if (keys.KeyD || keys.ArrowRight) side += 1
        if (keys.KeyA || keys.ArrowLeft) side -= 1
        fwd -= touch.fwd
        side += touch.side
        st.crouch = !!(keys.ControlLeft || keys.ControlRight || touch.crouch)
        st.sprint = !!(keys.ShiftLeft || keys.ShiftRight) && !st.crouch && fwd > 0

        const speed = st.crouch ? CROUCH_SPD : st.sprint ? SPRINT : WALK
        const sinY = Math.sin(st.yaw)
        const cosY = Math.cos(st.yaw)
        const wish = new THREE.Vector3(
          -sinY * fwd + cosY * side,
          0,
          -cosY * fwd - sinY * side,
        )
        if (wish.lengthSq() > 1) wish.normalize()
        wish.multiplyScalar(speed)

        /* 加速/减速 */
        const accel = st.onGround ? 14 : 3.2
        st.vel.x += (wish.x - st.vel.x) * Math.min(1, accel * dt)
        st.vel.z += (wish.z - st.vel.z) * Math.min(1, accel * dt)

        /* 跳跃与重力 */
        if ((keys.Space || touch.jump) && st.onGround) {
          st.vel.y = JUMP_V
          st.onGround = false
        }
        st.vel.y -= GRAVITY * dt

        /* 位移 + 碰撞（分轴处理，可沿墙滑动） */
        const h = st.crouch ? CROUCH_H : EYE_H
        const nx = st.pos.x + st.vel.x * dt
        if (!collide(new THREE.Vector3(nx, st.pos.y, st.pos.z), h)) st.pos.x = nx
        else st.vel.x = 0
        const nz = st.pos.z + st.vel.z * dt
        if (!collide(new THREE.Vector3(st.pos.x, st.pos.y, nz), h)) st.pos.z = nz
        else st.vel.z = 0
        const ny = st.pos.y + st.vel.y * dt
        const gy = onGroundAt(st.pos.x, st.pos.z)
        if (ny <= gy) {
          st.pos.y = gy
          st.vel.y = 0
          st.onGround = true
        } else {
          st.pos.y = ny
          st.onGround = false
        }
        /* 跌出世界 */
        if (st.pos.y < -12) { hurtPlayer(999, st.pos.x, st.pos.z + 1); }

        /* --- 相机 --- */
        const eye = st.crouch ? CROUCH_H : EYE_H
        st.recoil = Math.max(0, st.recoil - dt * 3.2)
        camera.position.set(st.pos.x, st.pos.y + eye, st.pos.z)
        camera.rotation.set(st.pitch + st.recoil * 0.06, st.yaw, 0, 'YXZ')
        camera.rotation.z = map.roll + (st.shake > 0 ? (Math.random() - 0.5) * st.shake * 0.3 : 0)
        sun.position.set(st.pos.x + map.sunPos[0], map.sunPos[1], st.pos.z + map.sunPos[2])
        sun.target.position.set(st.pos.x, 0, st.pos.z)
        sun.target.updateMatrixWorld()

        /* --- 开火 --- */
        st.fireCd -= dt
        if (touch.fire) tryFire()
        if (st.reloading) {
          st.reloadT -= dt
          if (st.reloadT <= 0) { st.reloading = false; st.ammo = MAG }
        }
        if (touch.reload) startReload()

        /* --- 中继交互 --- */
        const nr = nearestRelay()
        st.cutTarget = nr.i
        const inRange = nr.i >= 0 && nr.d < REACH
        st.cutPrompt = inRange ? (relays[nr.i].done ? '' : '按 E 切断中继') : ''
        if (inRange && (keys.KeyE || touch.cut || touch.cutHeld)) {
          relays[nr.i].progress += dt / CUT_TIME
          if (relays[nr.i].progress >= 1) {
            relays[nr.i].done = true
            relays[nr.i].lamp.material = new THREE.MeshBasicMaterial({ color: 0x4ad8a0 })
            st.cut++
            spawnWave(st.cut)
            pushRadio(map.radio[Math.min(st.radioIdx++, map.radio.length - 1)] ?? '中继已切断。')
          }
        } else if (nr.i >= 0) {
          /* 离开范围或松手，进度缓慢回退 */
          relays[nr.i].progress = Math.max(0, relays[nr.i].progress - dt * 0.5)
        }
        /* 触屏"切"是点按语义，每帧复位 */
        touch.cut = false
        touch.jump = false

        /* --- 撤离点 --- */
        if (st.cut >= 3) {
          extRing.visible = true
          extBeam.visible = true
          extHint.visible = false
          extRing.rotation.z += dt * 0.8
          const dExt = Math.hypot(map.extraction.x - st.pos.x, map.extraction.z - st.pos.z)
          if (dExt < 2.6) finish(true)
        } else {
          extHint.rotation.z += dt * 0.35
        }

        /* --- 敌人 AI --- */
        let anyAlert = false
        for (const e of enemies) {
          if (!e.alive) {
            e.g.rotation.z = Math.min(Math.PI / 2, e.g.rotation.z + dt * 4)
            continue
          }
          e.cool -= dt
          e.hitFlash = Math.max(0, e.hitFlash - dt)
          const ep = e.g.position
          const toP = new THREE.Vector3(st.pos.x - ep.x, 0, st.pos.z - ep.z)
          const dist = toP.length()
          const eyeY = st.pos.y + (st.crouch ? CROUCH_H : EYE_H)
          const target = new THREE.Vector3(st.pos.x, eyeY, st.pos.z)

          /* 侦测 */
          if (!e.alerted) {
            const fwdE = new THREE.Vector3(Math.sin(e.g.rotation.y), 0, Math.cos(e.g.rotation.y))
            const dirTo = toP.clone().normalize()
            const facing = fwdE.dot(dirTo)
            if (dist < 26 && facing > 0.35 && canSee(new THREE.Vector3(ep.x, ep.y + 1.8, ep.z), target)) {
              e.alerted = true
              e.state = 'chase'
            }
          }
          if (e.alerted) anyAlert = true

          let goal: THREE.Vector3
          if (e.state === 'chase') {
            goal = new THREE.Vector3(st.pos.x, 0, st.pos.z)
            /* 保持在一定距离 */
            if (dist < 9) {
              goal = ep.clone().sub(toP.clone().normalize().multiplyScalar(6))
            }
          } else {
            goal = e.patrol[e.pi]
          }
          const dir = goal.clone().sub(ep)
          dir.y = 0
          const dLen = dir.length()
          if (dLen > 0.4) {
            dir.normalize()
            const step = e.speed * dt * (e.state === 'chase' ? 1.25 : 1)
            const tx = ep.x + dir.x * step
            const tz = ep.z + dir.z * step
            const tmp = new THREE.Vector3(tx, ep.y, tz)
            if (!collide(tmp, 1.6)) {
              e.g.position.x = tx
              e.g.position.z = tz
            } else if (e.state === 'patrol') {
              e.pi = (e.pi + 1) % e.patrol.length
            }
            const want = Math.atan2(dir.x, dir.z)
            let diff = want - e.g.rotation.y
            while (diff > Math.PI) diff -= Math.PI * 2
            while (diff < -Math.PI) diff += Math.PI * 2
            e.g.rotation.y += diff * Math.min(1, dt * 7)
          } else if (e.state === 'patrol') {
            e.pi = (e.pi + 1) % e.patrol.length
          }

          /* 行走摆动 */
          const bob = Math.sin(t * 9 + e.home.x) * 0.045
          e.g.position.y = bob

          /* 射击 */
          if (e.state === 'chase' && e.cool <= 0 && dist < 42) {
            const from = new THREE.Vector3(ep.x, ep.y + 1.5, ep.z)
            if (canSee(from, target)) {
              e.cool = 0.9 + Math.random() * 1.4
              e.muzzle.intensity = 22
              e.eye.material = new THREE.MeshBasicMaterial({ color: 0xffcc55 })
              const muzzlePos = from.clone()
              const end = target.clone()
              /* 命中率随距离衰减 */
              const hit = Math.random() < Math.max(0.18, 0.72 - dist * 0.014)
              if (hit) {
                end.x += (Math.random() - 0.5) * 1.4
                end.y += (Math.random() - 0.5) * 1.2
                end.z += (Math.random() - 0.5) * 1.4
                hurtPlayer(9 + Math.random() * 6, ep.x, ep.z)
              } else {
                end.x += (Math.random() - 0.5) * 9
                end.y += (Math.random() - 0.5) * 4
                end.z += (Math.random() - 0.5) * 9
              }
              spawnTracer(muzzlePos, end)
              setTimeout(() => { e.muzzle.intensity = 0; e.eye.material = new THREE.MeshBasicMaterial({ color: 0xff3c2c }) }, 70)
            }
          }
          /* 受击闪白 */
          if (e.hitFlash > 0) {
            const m = e.g.children[0] as THREE.Mesh
            ;(m.material as THREE.MeshStandardMaterial).emissive.setHex(0xff5533)
            ;(m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.9
          } else {
            const m = e.g.children[0] as THREE.Mesh
            ;(m.material as THREE.MeshStandardMaterial).emissiveIntensity = 0
          }
        }
        st.alert = anyAlert

        /* --- 特效 --- */
        for (let i = tracers.length - 1; i >= 0; i--) {
          const tr = tracers[i]
          tr.life -= dt
          ;(tr.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, tr.life / 0.06)
          if (tr.life <= 0) { scene.remove(tr.line); tracers.splice(i, 1) }
        }
        for (let i = impacts.length - 1; i >= 0; i--) {
          const im = impacts[i]
          im.life -= dt
          im.v.y -= 14 * dt
          im.p.position.addScaledVector(im.v, dt)
          ;(im.p.material as THREE.MeshBasicMaterial).opacity = Math.max(0, im.life / 0.45)
          if (im.life <= 0) { scene.remove(im.p); impacts.splice(i, 1) }
        }

        /* --- 枪口闪光衰减 --- */
        const fo = (flash.material as THREE.MeshBasicMaterial).opacity
        flash.material.opacity = Math.max(0, fo - dt * 14)
        flashLight.intensity = Math.max(0, flashLight.intensity - dt * 180)

        /* --- 雨/尘 --- */
        if (rainPts) {
          const pos = rainPts.geometry.attributes.position.array as Float32Array
          for (let i = 0; i < pos.length; i += 3) {
            pos[i + 1] -= dt * 34
            pos[i] += dt * 2.4
            if (pos[i + 1] < 0) {
              pos[i + 1] = 38
              pos[i] = st.pos.x + (Math.random() - 0.5) * 110
              pos[i + 2] = st.pos.z + (Math.random() - 0.5) * 110
            }
          }
          rainPts.geometry.attributes.position.needsUpdate = true
        }
        if (dustPts) {
          const pos = dustPts.geometry.attributes.position.array as Float32Array
          for (let i = 0; i < pos.length; i += 3) {
            pos[i] += dt * 7
            pos[i + 1] += Math.sin(t * 0.6 + i) * dt * 0.6
            if (pos[i] > st.pos.x + 70) pos[i] = st.pos.x - 70
          }
          dustPts.geometry.attributes.position.needsUpdate = true
        }

        st.shake = Math.max(0, st.shake - dt * 1.6)
        st.dmgT = Math.max(0, st.dmgT - dt)
        st.hitMark = Math.max(0, st.hitMark - dt)
        st.radioT = Math.max(0, st.radioT - dt)

        /* --- 武器摆动 --- */
        const bobX = Math.sin(t * 8) * 0.006 * (Math.abs(st.vel.x) + Math.abs(st.vel.z) > 0.5 ? 1 : 0.2)
        const bobY = Math.cos(t * 8) * 0.005
        gun.position.set(0.22 + bobX, -0.2 + bobY - (st.ads ? 0.09 : 0) - st.recoil * 0.03, -0.42 + st.recoil * 0.09)
        gun.rotation.set(st.recoil * 0.22, 0, 0)

        /* --- HUD 上报 --- */
        hudT += dt
        if (hudT > 0.12) {
          hudT = 0
          const nr2 = nearestRelay()
          const ob2 = objectiveRelay()
          let objText: string
          if (st.cut >= 3) {
            const dE = Math.hypot(map.extraction.x - st.pos.x, map.extraction.z - st.pos.z)
            objText = `前往撤离点 · ${map.extraction.label}（${Math.round(dE)} m）`
          }
          else {
            const r = relays[ob2.i]
            objText = r ? `切断${r.def.label}（${Math.round(ob2.d)} m）` : '全部中继已切断'
          }
          setHud({
            hp: Math.round(st.hp), armor: Math.round(st.armor), ammo: st.ammo,
            reloading: st.reloading, cut: st.cut, cutTotal: 3, obj: objText,
            kills: st.kills, wave: st.wave, time: Math.floor(st.time),
            alert: st.alert, cutPrompt: nr2.i >= 0 && nr2.d < REACH ? '按 E 切断中继' : '', hitMark: st.hitMark,
            bearing: (() => {
              const tx = st.cut >= 3 ? map.extraction.x : relays[ob2.i]?.g.position.x ?? st.pos.x
              const tz = st.cut >= 3 ? map.extraction.z : relays[ob2.i]?.g.position.z ?? st.pos.z
              const a = Math.atan2(tx - st.pos.x, tz - st.pos.z)
              return ((a - st.yaw) * 180) / Math.PI
            })(),
            targetDist: st.cut >= 3
              ? Math.hypot(map.extraction.x - st.pos.x, map.extraction.z - st.pos.z)
              : ob2.d,
          })
        }
      }

      theme.update?.(t, dt)
      renderer.render(scene, camera)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)

    /* ---------- 触控按钮 API ---------- */
    const w = window as unknown as Record<string, unknown>
    w.__csTouch = (act: string, down: boolean) => {
      if (act === 'fire') touch.fire = down
      if (act === 'ads') touch.ads = down
      if (act === 'reload' && down) startReload()
      if (act === 'crouch') touch.crouch = down
      if (act === 'cut') touch.cutHeld = down
      if (act === 'jump') touch.jump = down
    }
    w.__csDebug = {
      st,
      scene,
      camera,
      relays,
      enemies,
      tryFire,
      spawnWave,
      finish,
      hurtPlayer,
      cut: (i: number) => {
        if (relays[i].done) return
        relays[i].done = true
        relays[i].lamp.material = new THREE.MeshBasicMaterial({ color: 0x4ad8a0 })
        st.cut = relays.filter((r) => r.done).length
        spawnWave(st.cut)
      },
      teleport: (x: number, z: number) => { st.pos.set(x, 0, z) },
    }

    const onResize = () => {
      const w2 = host.clientWidth || 860
      const h2 = host.clientHeight || 480
      renderer.setSize(w2, h2)
      camera.aspect = w2 / h2
      camera.updateProjectionMatrix()
    }
    window.addEventListener('resize', onResize)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      document.removeEventListener('mousemove', mm)
      document.removeEventListener('mouseup', mu)
      document.removeEventListener('pointerlockchange', onMouseLock)
      canvas.removeEventListener('mousedown', md)
      canvas.removeEventListener('contextmenu', ctx)
      canvas.removeEventListener('touchstart', ts)
      canvas.removeEventListener('touchmove', tm)
      canvas.removeEventListener('touchend', te)
      canvas.removeEventListener('touchcancel', te)
      window.removeEventListener('resize', onResize)
      delete w.__csTouch
      delete w.__csDebug
      renderer.dispose()
      host.removeChild(renderer.domElement)
    }
  }, [mapId, runId, screen])

  const touchBtn = (act: string, label: string, cls = '') => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault()
      ;(window as unknown as { __csTouch?: (a: string, b: boolean) => void }).__csTouch?.(act, true)
    },
    onPointerUp: () => (window as unknown as { __csTouch?: (a: string, b: boolean) => void }).__csTouch?.(act, false),
    onPointerLeave: () => (window as unknown as { __csTouch?: (a: string, b: boolean) => void }).__csTouch?.(act, false),
    onPointerCancel: () => (window as unknown as { __csTouch?: (a: string, b: boolean) => void }).__csTouch?.(act, false),
    className: `cs-btn ${cls}`,
  })

  const startMap = (id: string) => {
    setMapId(id)
    setResult(null)
    setRunId((i) => i + 1)
    setScreen('play')
  }

  const map = MAP_BY_ID[mapId]

  return (
    <div className="cs3d">
      <div className="gm-hud">
        <span>🫀 <b className="mono">{hud.hp}</b></span>
        <span>🛡 <b className="mono">{hud.armor}</b></span>
        <span>🔫 <b className="mono">{hud.reloading ? '换弹…' : hud.ammo}</b></span>
        <span>📡 中继 <b className="mono">{hud.cut}/{hud.cutTotal}</b></span>
        <span>🎯 击杀 <b className="mono">{hud.kills}</b></span>
        <span className="mono">{String(Math.floor(hud.time / 60)).padStart(2, '0')}:{String(hud.time % 60).padStart(2, '0')}</span>
        {hud.alert && <span className="cs-alert">警戒!</span>}
      </div>

      <div className="cs-obj mono">
        <span className="cs-compass">
          <i style={{ transform: `rotate(${hud.bearing}deg)` }}>▲</i>
        </span>
        <span className="cs-obj-text">{hud.obj}</span>
      </div>

      <div ref={hostRef} className="runner-host cs-host" />

      {screen === 'play' && (
        <>
          <div className="cs-crosshair">
            <i /><i /><i /><i />
            {hud.hitMark > 0 && <b className="cs-hitmark">×</b>}
          </div>
          {hud.cutPrompt && <div className="cs-prompt mono">{hud.cutPrompt}</div>}
          <div className="cs-touch">
            <button type="button" {...touchBtn('crouch', '蹲')} aria-label="蹲">蹲</button>
            <button type="button" {...touchBtn('jump', '跳')} aria-label="跳">跳</button>
            <button type="button" {...touchBtn('cut', '切')} aria-label="切断中继">切</button>
            <button type="button" {...touchBtn('reload', '换弹')} aria-label="换弹">换弹</button>
            <button type="button" {...touchBtn('ads', '瞄准')} aria-label="瞄准">瞄</button>
            <button type="button" {...touchBtn('fire', '开火', 'cs-fire')} aria-label="开火">开火</button>
          </div>
        </>
      )}

      {screen === 'select' && (
        <div className="runner-mask cs-mask">
          <div className="cs-select">
            <div className="cs-title mono">CS 模拟 · OPERATION SELECT</div>
            <p className="cs-lead">
              第一人称潜入射击：切断三处通信中继，躲开守卫增援，抵达撤离点。
              行动评级由耗时、命中率、剩余生命与击杀数综合评定。
            </p>
            <div className="cs-map-grid">
              {MAPS.map((m) => (
                <button key={m.id} className="cs-map-card" onClick={() => startMap(m.id)}>
                  <div className="cs-map-name">{m.name}</div>
                  <div className="cs-map-brief">{m.brief}</div>
                  <div className="cs-map-tags mono">
                    <span className="tag">{m.theme === 'port' ? '雷雨夜' : m.theme === 'desert' ? '烈日' : '黄昏海上'}</span>
                    <span className="tag">3 处中继</span>
                    <span className="tag">6 名守卫</span>
                  </div>
                  <div className="cs-map-go mono">行动 ▸</div>
                </button>
              ))}
            </div>
            <p className="mono cs-keys">
              键鼠：WASD 移动 · 鼠标转视角 · 左键开火 · 右键瞄准 · R 换弹 · E 切断中继 · Shift 疾跑 · Ctrl 蹲 · Space 跳<br />
              触屏：左半屏拖动移动 · 右半屏拖动转视角 · 右下按钮开火 / 瞄准 / 换弹 / 蹲 / 跳 / 切
            </p>
            <p className="mono cs-credit">
              玩法骨架参考开源项目 <a href="https://github.com/donghl/jimao-3a" target="_blank" rel="noreferrer">《几猫国产3A大作》</a>（Three.js 单文件 FPS），本作为多地图重写版
            </p>
          </div>
        </div>
      )}

      {screen === 'over' && result && (
        <div className="runner-mask cs-mask">
          <div className="cs-over">
            <div className={`cs-rank mono rank-${result.rank}`}>{result.rank}</div>
            <div className="cs-over-title">{result.ok ? '撤离成功' : '行动失败'}</div>
            <div className="mono">{result.text}</div>
            <div className="mono cs-score">行动评分 <b>{result.score}</b> · 最高 {best}</div>
            <div className="cs-again">
              <button onClick={() => startMap(mapId)}>再来一次</button>
              <button onClick={() => { setScreen('select'); setResult(null) }}>换张地图</button>
            </div>
          </div>
        </div>
      )}

      <p className="game-sub">
        潜入 <b>{map.name}</b>，用步枪逐个切断三处通信中继 —— 每切断一处都会引来守卫增援；
        全部切断后前往 <b>{map.extraction.label}</b> 撤离。命中率、剩余生命与用时共同决定行动评级（S/A/B/C）。
        当前地图：<b>{map.brief}</b>
      </p>
    </div>
  )
}
