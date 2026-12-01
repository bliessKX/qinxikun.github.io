import * as THREE from 'three'

/* 赛道外世界 —— 3D 赛车
 *
 * 地形、河流都用「连续网格 + 每帧按弧长重算顶点」实现：
 *   顶点(s, dist) = 道路中心点(s) + 法向 * dist
 *   中心点 P(s) = (curveX(s), 0, -(s-d))
 *   法向   N(s) = (1, 0, curveC(s)) / √(1+curveC²)
 * 这样地形严丝合缝贴合弯道、块与块之间零接缝，且随里程真正向前流动。
 * 高度场只依赖 dist 与 s 的低频起伏，树木岩石用同一函数取高，保证不浮空。
 */

export interface RaceWorld {
  /** d 玩家弧长 / speed 当前速度（m/s）/ xOff 道路横向偏移 / curveC 曲率 */
  update(dt: number, d: number, speed: number, xOff: (s: number) => number, curveC: (s: number) => number): void
  dispose(): void
}

const ROAD_HALF = 5.6
const SHOULDER = 1.5

/* 地形网格参数 */
const S_BACK = -280        /* 身后/前方最远弧长偏移 */
const S_FRONT = 26         /* 身前弧长偏移 */
const SEG_S = 34           /* 纵向分段 */
const D_NEAR = ROAD_HALF + SHOULDER   /* 紧贴路肩外沿 */
const D_FAR = 104          /* 最远横向距离 */
const SEG_D = 18           /* 横向分段 */
const RIVER_DIST = 19      /* 河流中心距路缘 */
const RIVER_W = 13
const LOOP = 372           /* 树木岩石循环长度 */

/* 高度场：离路缘越远越高，中段有一道河谷洼地 */
function heightAt(s: number, dist: number): number {
  let h: number
  if (dist < 8) h = 0.02 + 0.06 * (dist / 8)
  else if (dist < 13) h = 0.08 + 0.34 * ((dist - 8) / 5)
  else if (dist < 44) h = 0.42 + 4.2 * Math.pow((dist - 13) / 31, 1.35)
  else h = 4.62 + 1.5 * Math.min(1, (dist - 44) / 6)
  /* 河谷（要足够深，保证水面高于谷底、不被地形遮挡） */
  h -= 2.7 * Math.exp(-Math.pow((dist - RIVER_DIST) / 5.5, 2))
  /* 低频起伏，随弧长流动 */
  const n = Math.sin(s * 0.021 + dist * 0.075) * Math.cos(dist * 0.055 - s * 0.013)
  const n2 = Math.sin(s * 0.0083 - dist * 0.021) * 1.3
  const fade = Math.min(1, Math.max(0, (dist - 4) / 16))
  return h + (n + n2) * fade * 0.66
}

/* 河流贴图：横向波纹条带，用作流动水面 */
function makeWaterTexture(): THREE.Texture {
  const c = document.createElement('canvas')
  c.width = 256; c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#16394f')
  grad.addColorStop(0.5, '#1d4d68')
  grad.addColorStop(1, '#123145')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
  g.globalAlpha = 0.5
  for (let i = 0; i < 34; i++) {
    const y = (i / 34) * 256 + Math.sin(i * 1.7) * 6
    g.strokeStyle = i % 3 === 0 ? '#3f7f9e' : '#20556f'
    g.lineWidth = 1 + (i % 4)
    g.beginPath()
    for (let x = 0; x <= 256; x += 8) {
      const yy = y + Math.sin(x * 0.06 + i) * 3.2
      x === 0 ? g.moveTo(x, yy) : g.lineTo(x, yy)
    }
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1.4, 4)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function createWorld(scene: THREE.Scene): RaceWorld {
  const disposables: Array<{ dispose(): void }> = []
  const track = <T extends { dispose(): void }>(o: T) => { disposables.push(o); return o }

  /* ---------- 连续地形网格（左右各一张） ---------- */
  interface Sheet { mesh: THREE.Mesh; geo: THREE.BufferGeometry; side: 1 | -1 }
  const sheets: Sheet[] = []

  const terrainMat = track(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, metalness: 0.02,
  }))

  const cGrass = new THREE.Color(0x2b3a26)
  const cGrass2 = new THREE.Color(0x3d4a2c)
  const cDirt = new THREE.Color(0x4a3f2c)
  const cRock = new THREE.Color(0x565b63)
  const tmp = new THREE.Color()

  const buildSheet = (side: 1 | -1) => {
    const nx = SEG_D + 1
    const nz = SEG_S + 1
    const count = nx * nz
    const pos = new Float32Array(count * 3)
    const col = new Float32Array(count * 3)
    /* 顶点色只依赖横向距离（静态），明暗交给光照 */
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const dist = D_NEAR + (D_FAR - D_NEAR) * (i / SEG_D)
        const t1 = Math.min(1, Math.max(0, (dist - 6) / 12))
        const t2 = Math.min(1, Math.max(0, (dist - 34) / 20))
        tmp.copy(cDirt).lerp(cGrass, t1).lerp(cGrass2, Math.min(1, dist / 30) * 0.6).lerp(cRock, t2 * 0.75)
        const k = (j * nx + i) * 3
        col[k] = tmp.r; col[k + 1] = tmp.g; col[k + 2] = tmp.b
      }
    }
    const idx: number[] = []
    for (let j = 0; j < SEG_S; j++) {
      for (let i = 0; i < SEG_D; i++) {
        const a = j * nx + i
        const b = a + 1
        const c = a + nx
        const dd = c + 1
        /* 左右两侧横向朝向相反，绕向需镜像，保证法线朝上 */
        if (side > 0) idx.push(a, b, c, b, dd, c)
        else idx.push(a, c, b, b, c, dd)
      }
    }
    const geo = track(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    geo.setIndex(idx)
    const mesh = new THREE.Mesh(geo, terrainMat)
    mesh.frustumCulled = false
    scene.add(mesh)
    sheets.push({ mesh, geo, side })
  }
  buildSheet(1)
  buildSheet(-1)

  /* ---------- 河流（同样连续网格） ---------- */
  const waterTex = track(makeWaterTexture())
  const waterMat = track(new THREE.MeshStandardMaterial({
    map: waterTex, color: 0x9fdcff, transparent: true, opacity: 0.88,
    roughness: 0.13, metalness: 0.6, emissive: 0x0b2436, emissiveIntensity: 0.8,
  }))
  interface Water { mesh: THREE.Mesh; geo: THREE.BufferGeometry; side: 1 | -1 }
  const waters: Water[] = []
  const buildWater = (side: 1 | -1) => {
    const nx = 4, nz = SEG_S + 1
    const count = nx * nz
    const pos = new Float32Array(count * 3)
    const uv = new Float32Array(count * 2)
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i
        uv[k * 2] = i / (nx - 1)
        uv[k * 2 + 1] = j / SEG_S
      }
    }
    const idx: number[] = []
    for (let j = 0; j < SEG_S; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i
        const b = a + 1
        const c = a + nx
        const dd = c + 1
        if (side > 0) idx.push(a, b, c, b, dd, c)
        else idx.push(a, c, b, b, c, dd)
      }
    }
    const geo = track(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geo.setIndex(idx)
    const mesh = new THREE.Mesh(geo, waterMat)
    mesh.frustumCulled = false
    mesh.renderOrder = 1
    scene.add(mesh)
    waters.push({ mesh, geo, side })
  }
  buildWater(1)
  buildWater(-1)

  /* ---------- 树林 / 岩石（实例化） ---------- */
  interface Scatter { off: number; side: 1 | -1; dist: number; sc: number; rot: number }
  const trees: Scatter[] = []
  const rocks: Scatter[] = []
  let rs = 1
  const rnd = () => { rs = (rs * 9301 + 49297) % 233280; return rs / 233280 }
  for (let i = 0; i < 130; i++) {
    const side: 1 | -1 = rnd() < 0.5 ? 1 : -1
    const dist = i % 5 === 0 ? 9.6 + rnd() * 2.2 : 29 + rnd() * 14
    trees.push({ off: S_BACK + rnd() * (S_FRONT - S_BACK), side, dist, sc: 0.85 + rnd() * 0.95, rot: rnd() * 6.28 })
  }
  for (let i = 0; i < 56; i++) {
    const side: 1 | -1 = rnd() < 0.5 ? 1 : -1
    const dist = i % 4 === 0 ? 9.4 + rnd() * 2.4 : 28 + rnd() * 16
    rocks.push({ off: S_BACK + rnd() * (S_FRONT - S_BACK), side, dist, sc: 0.5 + rnd() * 1.7, rot: rnd() * 6.28 })
  }

  const trunkGeo = track(new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6))
  const trunkMat = track(new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 1 }))
  const crownGeo = track(new THREE.ConeGeometry(1.05, 3.4, 7))
  const crownMat = track(new THREE.MeshStandardMaterial({ color: 0x1e3524, roughness: 1 }))
  const rockGeo = track(new THREE.DodecahedronGeometry(0.8, 0))
  const rockMat = track(new THREE.MeshStandardMaterial({ color: 0x4b5058, roughness: 0.95 }))

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length)
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, trees.length)
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length)
  for (const m of [trunkMesh, crownMesh, rockMesh]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    m.frustumCulled = false
  }
  scene.add(trunkMesh, crownMesh, rockMesh)
  const dummy = new THREE.Object3D()

  /* ---------- 远景山峦 ---------- */
  const mkRidge = (dist: number, height: number, color: number, seedOff: number) => {
    const shape = new THREE.Shape()
    const w = 900
    shape.moveTo(-w / 2, 0)
    const steps = 26
    for (let i = 0; i <= steps; i++) {
      const x = -w / 2 + (w * i) / steps
      const h = height * (0.42 + 0.58 * Math.abs(Math.sin(i * 0.73 + seedOff) * Math.cos(i * 0.31 + seedOff * 1.9)))
      shape.lineTo(x, h)
    }
    shape.lineTo(w / 2, 0)
    shape.closePath()
    const geo = track(new THREE.ShapeGeometry(shape))
    const mat = track(new THREE.MeshBasicMaterial({ color, fog: false }))
    const m = new THREE.Mesh(geo, mat)
    m.position.set(0, -2, -dist)
    scene.add(m)
    return m
  }
  const ridgeNear = mkRidge(300, 30, 0x2c3654, 4.7)
  const ridgeMid = mkRidge(352, 48, 0x232d4c, 2.1)
  const ridgeFar = mkRidge(392, 66, 0x1b2340, 0.4)

  /* ---------- 更新 ---------- */
  let normTick = 0
  const update = (
    dt: number, d: number, speed: number,
    xOff: (s: number) => number, curveC: (s: number) => number,
  ) => {
    const ds = (S_FRONT - S_BACK) / SEG_S
    /* 地形顶点 */
    for (const sh of sheets) {
      const attr = sh.geo.attributes.position as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      for (let j = 0; j <= SEG_S; j++) {
        const s = d + S_BACK + j * ds
        const c = curveC(s)
        const inv = 1 / Math.sqrt(1 + c * c)
        const cx = xOff(s)
        const cz = -(s - d)
        for (let i = 0; i <= SEG_D; i++) {
          const lat = sh.side * (D_NEAR + (D_FAR - D_NEAR) * (i / SEG_D))
          const k = (j * (SEG_D + 1) + i) * 3
          arr[k] = cx + lat * inv
          arr[k + 1] = heightAt(s, D_NEAR + (D_FAR - D_NEAR) * (i / SEG_D))
          arr[k + 2] = cz + lat * c * inv
        }
      }
      attr.needsUpdate = true
      /* 法线每两帧重算一次即可（地形起伏平缓，省一半开销） */
      if ((normTick & 1) === 0) sh.geo.computeVertexNormals()
    }
    /* 河流顶点 */
    waterTex.offset.x -= dt * 0.06
    waterTex.offset.y += dt * 0.012
    for (const w of waters) {
      const attr = w.geo.attributes.position as THREE.BufferAttribute
      const arr = attr.array as Float32Array
      for (let j = 0; j <= SEG_S; j++) {
        const s = d + S_BACK + j * ds
        const c = curveC(s)
        const inv = 1 / Math.sqrt(1 + c * c)
        const cx = xOff(s)
        const cz = -(s - d)
        for (let i = 0; i < 4; i++) {
          const lat = w.side * (RIVER_DIST + (i / 3 - 0.5) * RIVER_W)
          const k = (j * 4 + i) * 3
          arr[k] = cx + lat * inv
          arr[k + 1] = -0.45
          arr[k + 2] = cz + lat * c * inv
        }
      }
      attr.needsUpdate = true
      if ((normTick & 1) === 0) w.geo.computeVertexNormals()
    }
    /* 树林 / 岩石：随里程向玩家靠近，出了视野再回收到远端 */
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i]
      tr.off += speed * dt
      if (tr.off > S_FRONT) tr.off -= S_FRONT - S_BACK
      const s = d + tr.off
      const c = curveC(s)
      const inv = 1 / Math.sqrt(1 + c * c)
      const lat = tr.side * (ROAD_HALF + tr.dist)
      const wx = xOff(s) + lat * inv
      const wz = -(s - d) + lat * c * inv
      const gy = heightAt(s, tr.dist)
      dummy.position.set(wx, gy + 1.2 * tr.sc, wz)
      dummy.rotation.set(0, tr.rot, 0)
      dummy.scale.setScalar(tr.sc)
      dummy.updateMatrix()
      trunkMesh.setMatrixAt(i, dummy.matrix)
      dummy.position.set(wx, gy + 3.4 * tr.sc, wz)
      dummy.updateMatrix()
      crownMesh.setMatrixAt(i, dummy.matrix)
    }
    trunkMesh.instanceMatrix.needsUpdate = true
    crownMesh.instanceMatrix.needsUpdate = true
    for (let i = 0; i < rocks.length; i++) {
      const rk = rocks[i]
      rk.off += speed * dt
      if (rk.off > S_FRONT) rk.off -= S_FRONT - S_BACK
      const s = d + rk.off
      const c = curveC(s)
      const inv = 1 / Math.sqrt(1 + c * c)
      const lat = rk.side * (ROAD_HALF + rk.dist)
      const wx = xOff(s) + lat * inv
      const wz = -(s - d) + lat * c * inv
      const gy = heightAt(s, rk.dist)
      dummy.position.set(wx, gy + 0.3 * rk.sc, wz)
      dummy.rotation.set(rk.rot * 0.3, rk.rot, rk.rot * 0.2)
      dummy.scale.setScalar(rk.sc)
      dummy.updateMatrix()
      rockMesh.setMatrixAt(i, dummy.matrix)
    }
    rockMesh.instanceMatrix.needsUpdate = true
    /* 远景随曲率缓慢横移 */
    ridgeNear.position.x = xOff(d + 300) * 0.7
    ridgeMid.position.x = xOff(d + 352) * 0.62
    ridgeFar.position.x = xOff(d + 392) * 0.55
    normTick++
  }

  const dispose = () => {
    scene.remove(trunkMesh, crownMesh, rockMesh)
    trunkMesh.dispose(); crownMesh.dispose(); rockMesh.dispose()
    for (const sh of sheets) scene.remove(sh.mesh)
    for (const w of waters) scene.remove(w.mesh)
    scene.remove(ridgeNear, ridgeMid, ridgeFar)
    for (const o of disposables) { try { o.dispose() } catch { /* ignore */ } }
  }

  return { update, dispose }
}
