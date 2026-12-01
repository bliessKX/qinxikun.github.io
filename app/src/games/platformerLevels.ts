/* 平台跳跃 · 99 关程序化关卡（9 层 × 9 关）
 * ------------------------------------------------------------------
 * 纯函数、零依赖：给定关卡序号即可稳定复现同一张地图（确定性 PRNG）。
 *
 * 分层结构：99 关 = 9 层 × 每层 9 关
 *   层 layer = floor(index / 9)，层内关 step = index % 9
 *   每层有独立的地形高度带、平台宽度、间隙、长度与障碍密度；
 *   每关在层内再套一种「结构原型」，于是 99 关两两不同。
 *
 * 难度递进四条轴（层内逐关 + 层间逐层同时抬升）：
 *   平台更窄、间隙更大、高度带更宽、关卡更长、障碍更多。
 *
 * 可通关性由物理公式硬约束，而不是靠手感调参：
 *   跳跃初速 V=470、重力 G=900、水平速度 S=190（与 PlatformerScene 一致）
 *   上升到高度 h 后落回该高度的时间 t=(V+√(V²-2Gh))/G，可达水平距离 D=S·t
 *   生成时把间隙压到 D 的 76% 以内，且限制上升高度 ≤ 68px（远小于跳跃极限 122px）
 *   玩家半宽 10px，从上一平台右端起跳时实际只需覆盖 gap-20px，余量更大。
 */

export const LEVELS_PER_LAYER = 9
export const LAYER_COUNT = 11
export const LEVEL_COUNT = LAYER_COUNT * LEVELS_PER_LAYER
export const WORLD_H = 420

/** 平台：[左端 x, 顶面 y, 宽度 w] */
export type Plat = [number, number, number]
/** 点：[x, y] */
export type Pt = [number, number]

export type Level = {
  index: number
  /** 所属层（0-8） */
  layer: number
  /** 层名，如「草地平原」 */
  layerName: string
  /** 结构原型名，如「阶梯上升」 */
  archetype: string
  width: number
  plats: Plat[]
  coins: Pt[]
  spikes: Pt[]
  /** 悬挂箱障碍（碰到扣血） */
  boxes: Pt[]
  flag: Pt
  /** 主题配色，供场景渲染 */
  theme: LayerTheme
}

export type LayerTheme = {
  id: number
  name: string
  /** 砖块主色 / 顶面色 */
  brick: number
  brickTop: number
  /** 场景背景色 */
  bg: number
  /** 金币与旗子点缀色 */
  accent: number
  /** 地形高度带（y 越小越高） */
  yTop: number
  yBottom: number
  /** 平台宽度基准 */
  platW: number
  /** 间隙基准 */
  gap: number
  /** 起伏幅度 */
  amp: number
  /** 平台数量基准 */
  count: number
  /** 尖刺密度 0-1 */
  spikeRate: number
  /** 悬箱密度 0-1 */
  boxRate: number
  /** 关卡长度基准 */
  len: number
}

const JUMP_V = 470
const GRAVITY = 900
const SPEED = 190
const PLAYER_HALF_W = 10

/** 一次跳跃在「目标平台比起点高 up 像素」时能覆盖的最大水平距离 */
export function jumpReach(up: number): number {
  const disc = JUMP_V * JUMP_V - 2 * GRAVITY * Math.max(0, up)
  if (disc <= 0) return 0
  return SPEED * ((JUMP_V + Math.sqrt(disc)) / GRAVITY)
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** mulberry32：同一关号永远生成同一张图，方便复现与调试 */
function rngFor(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ===================== 九层主题 ===================== */
export const LAYERS: LayerTheme[] = [
  { id: 0, name: '草地平原', brick: 0x2f6b45, brickTop: 0x4fa36a, bg: 0x0e1a16, accent: 0xf0d048, yTop: 300, yBottom: 360, platW: 140, gap: 58, amp: 12, count: 7, spikeRate: 0.10, boxRate: 0.00, len: 1500 },
  { id: 1, name: '沙丘峡谷', brick: 0x8a6a3a, brickTop: 0xc39a5c, bg: 0x1a1409, accent: 0xffd76a, yTop: 258, yBottom: 360, platW: 128, gap: 66, amp: 26, count: 8, spikeRate: 0.18, boxRate: 0.05, len: 1650 },
  { id: 2, name: '锈蚀工厂', brick: 0x5a4436, brickTop: 0x8d6b52, bg: 0x140f0c, accent: 0xff8a3d, yTop: 228, yBottom: 360, platW: 112, gap: 72, amp: 34, count: 10, spikeRate: 0.26, boxRate: 0.14, len: 1820 },
  { id: 3, name: '冰霜长廊', brick: 0x2c5a78, brickTop: 0x69aacb, bg: 0x0a1520, accent: 0x9be8ff, yTop: 205, yBottom: 360, platW: 104, gap: 66, amp: 22, count: 13, spikeRate: 0.30, boxRate: 0.12, len: 1980 },
  { id: 4, name: '熔岩深坑', brick: 0x5c2418, brickTop: 0xa8452a, bg: 0x1c0a06, accent: 0xff6a2a, yTop: 182, yBottom: 358, platW: 98, gap: 80, amp: 42, count: 12, spikeRate: 0.46, boxRate: 0.18, len: 2100 },
  { id: 5, name: '浮空岛', brick: 0x3c3a63, brickTop: 0x6f6cb0, bg: 0x0b0b18, accent: 0xc0b8ff, yTop: 158, yBottom: 356, platW: 86, gap: 96, amp: 50, count: 11, spikeRate: 0.42, boxRate: 0.26, len: 2250 },
  { id: 6, name: '夜市屋顶', brick: 0x5b2a4a, brickTop: 0x9c4d7c, bg: 0x150a14, accent: 0xff7ec8, yTop: 150, yBottom: 352, platW: 78, gap: 88, amp: 46, count: 14, spikeRate: 0.44, boxRate: 0.30, len: 2380 },
  { id: 7, name: '风暴塔', brick: 0x37415c, brickTop: 0x6b7ba3, bg: 0x0a0d16, accent: 0x8fd0ff, yTop: 146, yBottom: 348, platW: 72, gap: 84, amp: 58, count: 15, spikeRate: 0.50, boxRate: 0.32, len: 2520 },
  { id: 8, name: '终局矩阵', brick: 0x4a2340, brickTop: 0x8f4a7d, bg: 0x120610, accent: 0xff5ad0, yTop: 142, yBottom: 344, platW: 66, gap: 94, amp: 66, count: 16, spikeRate: 0.58, boxRate: 0.38, len: 2700 },
  { id: 9, name: '暗夜钟楼', brick: 0x2c2450, brickTop: 0x5b4a96, bg: 0x08060f, accent: 0xa48cff, yTop: 140, yBottom: 342, platW: 62, gap: 98, amp: 70, count: 17, spikeRate: 0.62, boxRate: 0.42, len: 2850 },
  { id: 10, name: '终焉王座', brick: 0x521a1a, brickTop: 0x9e3535, bg: 0x120404, accent: 0xff6a4d, yTop: 138, yBottom: 340, platW: 58, gap: 104, amp: 74, count: 18, spikeRate: 0.68, boxRate: 0.46, len: 3000 },
]

/* ===================== 九种结构原型 ===================== */
export const ARCHETYPES = [
  '阶梯上升', '阶梯下降', '波浪长廊', '塔式攀爬', '断桥残垣',
  '蛇形折返', '阶梯深井', '往复折线', '螺旋高塔',
] as const

type Ctx = {
  rnd: () => number
  /** 结构原型序号 */
  arch: number
  /** 本关平台数量 */
  count: number
  /** 间隙基准 */
  gap: number
  /** 平台宽度基准 */
  platW: number
  /** 起伏幅度 */
  amp: number
  /** 高度带 */
  yTop: number
  yBottom: number
}

/** 依原型给出第 k 步的目标高度 y（k 从 0 起，k=0 为起点平台之后） */
function heightAt(ctx: Ctx, k: number): number {
  const { rnd, count, amp, yTop, yBottom } = ctx
  const mid = (yTop + yBottom) / 2
  const half = (yBottom - yTop) / 2
  const t = k / Math.max(1, count - 1)
  switch (ctx.arch) {
    case 0: // 阶梯上升：一路向上
      return clamp(yBottom - amp * 2.4 * t - rnd() * amp * 0.5, yTop, yBottom)
    case 1: // 阶梯下降：一路向下
      return clamp(yTop + amp * 2.2 * t + rnd() * amp * 0.5, yTop, yBottom)
    case 2: // 波浪长廊：正弦起伏
      return clamp(mid + Math.sin(t * Math.PI * 3.2) * half * 0.72, yTop, yBottom)
    case 3: // 塔式攀爬：两段上升夹一段平台
      return clamp(yBottom - amp * 2.6 * t - (k % 3 === 2 ? amp * 0.6 : 0), yTop, yBottom)
    case 4: // 断桥残垣：高度随机但跳距大
      return clamp(mid + (rnd() * 2 - 1) * half * 0.8, yTop, yBottom)
    case 5: // 蛇形折返：高低剧烈交替
      return clamp((k % 2 === 0 ? yBottom - half * 0.5 : yTop + half * 0.4) + (rnd() * 2 - 1) * amp * 0.4, yTop, yBottom)
    case 6: // 阶梯深井：先下到谷底再爬回
      return clamp(k < count / 2
        ? yBottom - (yBottom - yTop) * 0.85 * (k / (count / 2))
        : (yTop + (yBottom - yTop) * 0.85) - (yBottom - yTop) * 0.85 * ((k - count / 2) / (count / 2)),
        yTop, yBottom)
    case 7: // 往复折线：锯齿式横向推进
      return clamp(mid + (k % 2 === 0 ? -1 : 1) * half * 0.55 + (rnd() * 2 - 1) * amp * 0.3, yTop, yBottom)
    default: // 螺旋高塔：四段上升循环
      return clamp(yBottom - amp * 2.8 * t + Math.sin(t * Math.PI * 8) * amp * 0.35, yTop, yBottom)
  }
}

/** 依原型给出第 k 步的间隙倍数 */
function gapScale(arch: number, k: number): number {
  switch (arch) {
    case 2: return 0.85 + (k % 3) * 0.12       // 长廊：间距小
    case 3: return 0.9 + (k % 2) * 0.1
    case 4: return 1.25 + (k % 2) * 0.15        // 断桥：间距大
    case 5: return 0.95
    case 7: return 1.0 + (k % 2) * 0.18
    case 8: return 0.92 + (k % 4) * 0.08
    default: return 1.0
  }
}

/** 依原型给出平台宽度倍数 */
function widthScale(arch: number, k: number): number {
  switch (arch) {
    case 4: return 1.25 + (k % 2) * 0.15        // 断桥：平台反而宽
    case 3: return 0.86
    case 6: return 1.1
    case 8: return 0.9
    default: return 1
  }
}

/** 生成第 index 关（0-based，0…98） */
export function buildLevel(index: number): Level {
  const i = clamp(Math.floor(index), 0, LEVEL_COUNT - 1)
  const layer = Math.floor(i / LEVELS_PER_LAYER)
  const step = i % LEVELS_PER_LAYER
  const L = LAYERS[layer]
  const arch = step % ARCHETYPES.length
  const rnd = rngFor(0x9e3779b9 ^ Math.imul(i + 1, 2654435761))

  /* 层内逐关递进：0 → 1（步进 8 次），叠加全局进度 */
  const localP = step / (LEVELS_PER_LAYER - 1)      // 0 → 1
  const globalP = i / (LEVEL_COUNT - 1)             // 0 → 1
  const diff = localP * 0.68 + globalP * 0.32

  /* 高度带：层基准再按层内关卡轻微收窄/偏移，让每关高度也不同 */
  const bandShift = (rnd() * 2 - 1) * 8
  const yTop = clamp(Math.round(L.yTop + bandShift + (L.yBottom - L.yTop) * diff * 0.18), 140, 330)
  const yBottom = L.yBottom
  const count = Math.max(5, Math.round(L.count * (0.82 + diff * 0.45)))
  const gapBase = L.gap * (0.92 + diff * 0.34)
  const platWBase = L.platW * (1.02 - diff * 0.34)

  const ctx: Ctx = {
    rnd, arch, count, gap: gapBase, platW: platWBase,
    amp: L.amp * (0.85 + diff * 0.45),
    yTop, yBottom,
  }

  /* 起点始终是宽平台，保证玩家重生点 (40,320) 站得住 */
  const plats: Plat[] = [[0, 360, 150]]
  let prevY = 360
  /* 单步上升硬约束：跳跃极限 122px，留到 68px 才有操作余量 */
  const MAX_UP = 68
  for (let k = 1; k < count; k++) {
    const prev = plats[k - 1]
    let y = clamp(Math.round(heightAt(ctx, k)), yTop, 360)
    if (prevY - y > MAX_UP) y = prevY - MAX_UP
    if (y > 360) y = 360
    const up = Math.max(0, prevY - y)
    const wanted = gapBase * gapScale(arch, k) + (rnd() * 20 - 10)
    const gap = Math.round(clamp(Math.min(wanted, jumpReach(up) * 0.76), 44, 168))
    const w = Math.round(clamp(platWBase * widthScale(arch, k) + (rnd() * 18 - 9), 48, 168))
    plats.push([prev[0] + prev[2] + gap, y, w])
    prevY = y
  }

  const last = plats[plats.length - 1]
  const width = Math.ceil(last[0] + last[2] + 160 + L.len * diff * 0.25)

  const coins: Pt[] = []
  const spikes: Pt[] = []
  const boxes: Pt[] = []
  const spikeRate = L.spikeRate + diff * 0.16
  const boxRate = L.boxRate + diff * 0.14

  for (let k = 1; k < plats.length; k++) {
    const prev = plats[k - 1]
    const cur = plats[k]
    const gapLeft = prev[0] + prev[2]
    const gapMid = gapLeft + (cur[0] - gapLeft) / 2
    const lowTop = Math.min(prev[1], cur[1])

    /* 平台上方的金币：站上去要跳一下才吃得到 */
    const n = rnd() < 0.45 + diff * 0.25 ? 2 : 1
    for (let c = 0; c < n; c++) {
      coins.push([Math.round(cur[0] + 16 + (cur[2] - 32) * ((c + 1) / (n + 1))), cur[1] - 40])
    }
    /* 跳跃弧线上的奖励金币 */
    if (rnd() < 0.5) coins.push([Math.round(gapMid), Math.round(lowTop - 58)])

    /* 尖刺放在间隙下方：正常跳跃不会碰到，失足落下去才会受伤 */
    spikes.push([Math.round(gapMid), 384])
    /* 高难度追加一枚「失误惩罚」尖刺，位置仍在跳跃弧线之下 */
    if (diff > 0.3 && rnd() < (diff - 0.3) * 1.5) {
      spikes.push([Math.round(clamp(gapMid + (rnd() * 40 - 20), gapLeft + 8, cur[0] - 8)), Math.round(lowTop + 34)])
    }
    /* 断裂层：间隙正下方铺一排尖刺，落下去必伤 */
    if (arch === 4 && rnd() < 0.55) {
      spikes.push([Math.round(gapMid - 34), 384])
      spikes.push([Math.round(gapMid + 34), 384])
    }
    /* 熔岩层：深坑里多撒几枚 */
    if (layer >= 4 && rnd() < spikeRate * 0.6) {
      spikes.push([Math.round(clamp(gapLeft + 12 + rnd() * 40, gapLeft + 6, cur[0] - 6)), 384])
    }

    /* 悬吊箱：挂在宽平台上方，站着不挡，跳起来会撞 */
    if (rnd() < boxRate && cur[2] >= 84) {
      boxes.push([Math.round(cur[0] + cur[2] * 0.5), cur[1] - 46])
    }
    /* 塔层：垂直方向也放一枚悬箱 */
    if (layer >= 7 && rnd() < boxRate * 0.5) {
      boxes.push([Math.round(gapMid), Math.round(lowTop - 66)])
    }
  }

  coins.push([Math.round(last[0] + last[2] * 0.35), last[1] - 40])
  /* 旗帜立在终点平台上，走到即过关（纹理高 40，中心下移 20 让旗杆贴住平台顶面） */
  const flag: Pt = [Math.round(last[0] + last[2] - 26), last[1] - 20]

  return {
    index: i, layer, layerName: L.name, archetype: ARCHETYPES[arch],
    width, plats, coins, spikes, boxes, flag, theme: L,
  }
}

/** 自检：返回该关的物理违规项，供测试脚本遍历 99 关使用 */
export function auditLevel(L: Level): string[] {
  const bad: string[] = []
  for (let k = 1; k < L.plats.length; k++) {
    const [px, py, pw] = L.plats[k - 1]
    const [cx, cy, cw] = L.plats[k]
    const gap = cx - (px + pw)
    const up = Math.max(0, py - cy)
    const need = Math.max(0, gap - PLAYER_HALF_W * 2)
    if (need > jumpReach(up) * 0.92) {
      bad.push(`step ${k}: gap=${gap} up=${up} reach=${jumpReach(up).toFixed(1)}`)
    }
    if (cw < 48) bad.push(`step ${k}: platform too narrow ${cw}`)
    if (cy < 140 || cy > 360) bad.push(`step ${k}: platform y out of range ${cy}`)
    if (up > 100) bad.push(`step ${k}: climb too high ${up}`)
  }
  const last = L.plats[L.plats.length - 1]
  if (L.flag[0] < last[0] || L.flag[0] > last[0] + last[2]) bad.push('flag outside last platform')
  /* 悬箱不能压在平台顶面上（否则玩家站上去就撞） */
  for (const [bx, by] of L.boxes) {
    for (const [px, py, pw] of L.plats) {
      if (bx >= px - 16 && bx <= px + pw + 16 && by > py - 30) bad.push(`box overlaps platform at ${bx},${by}`)
    }
  }
  return bad
}
