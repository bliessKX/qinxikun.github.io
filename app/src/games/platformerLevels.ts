/* 平台跳跃 · 99 关程序化关卡
 * ------------------------------------------------------------------
 * 纯函数、零依赖：给定关卡序号即可稳定复现同一张地图（确定性 PRNG）。
 * 难度沿四条轴递进：平台更窄、间隙更大、起伏更陡、关卡更长。
 *
 * 可通关性由物理公式硬约束，而不是靠手感调参：
 *   跳跃初速 V=470、重力 G=900、水平速度 S=190（与 PlatformerScene 一致）
 *   上升到高度 h 后落回该高度的时间 t=(V+√(V²-2Gh))/G，可达水平距离 D=S·t
 *   生成时把间隙压到 D 的 76% 以内，且限制上升高度 ≤ 68px（远小于跳跃极限 122px）
 *   玩家半宽 10px，从上一平台右端起跳时实际只需覆盖 gap-20px，余量更大。
 */

export const LEVEL_COUNT = 99
export const WORLD_H = 420

/** 平台：[左端 x, 顶面 y, 宽度 w] */
export type Plat = [number, number, number]
/** 点：[x, y] */
export type Pt = [number, number]

export type Level = {
  index: number
  width: number
  plats: Plat[]
  coins: Pt[]
  spikes: Pt[]
  flag: Pt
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

/** 生成第 index 关（0-based，0…98） */
export function buildLevel(index: number): Level {
  const i = clamp(Math.floor(index), 0, LEVEL_COUNT - 1)
  const p = i / (LEVEL_COUNT - 1) // 难度进度 0 → 1
  const rnd = rngFor(0x9e3779b9 ^ Math.imul(i + 1, 2654435761))

  const count = 4 + Math.round(p * 15)   // 平台 4 → 19 个
  const baseGap = 62 + p * 68           // 基础间隙 62 → 130
  const baseW = 128 - p * 62            // 平台宽度 128 → 66
  const amp = 12 + p * 58               // 高度起伏 ±12 → ±70

  /* 起点始终是宽平台，保证玩家重生点 (40,320) 站得住 */
  const plats: Plat[] = [[0, 360, 150]]
  let prevY = 360
  for (let k = 1; k < count; k++) {
    const prev = plats[k - 1]
    const y = clamp(prevY + (rnd() * 2 - 1) * amp, 150, 360)
    const up = Math.max(0, prevY - y)
    /* 上升越陡，允许的间隙越小；76% 余量留给操作误差 */
    const wanted = baseGap + (rnd() * 24 - 12)
    const gap = Math.round(clamp(Math.min(wanted, jumpReach(up) * 0.76), 48, 150))
    const w = Math.round(clamp(baseW + (rnd() * 22 - 11), 48, 150))
    plats.push([prev[0] + prev[2] + gap, y, w])
    prevY = y
  }

  const last = plats[plats.length - 1]
  const width = Math.ceil(last[0] + last[2] + 160)

  const coins: Pt[] = []
  const spikes: Pt[] = []
  for (let k = 1; k < plats.length; k++) {
    const prev = plats[k - 1]
    const cur = plats[k]
    const gapLeft = prev[0] + prev[2]
    const gapMid = gapLeft + (cur[0] - gapLeft) / 2
    const lowTop = Math.min(prev[1], cur[1])

    /* 平台上方的金币：站上去要跳一下才吃得到 */
    const n = rnd() < 0.45 + p * 0.25 ? 2 : 1
    for (let c = 0; c < n; c++) {
      coins.push([Math.round(cur[0] + 16 + (cur[2] - 32) * ((c + 1) / (n + 1))), cur[1] - 40])
    }
    /* 跳跃弧线上的奖励金币 */
    if (rnd() < 0.5) coins.push([Math.round(gapMid), Math.round(lowTop - 58)])

    /* 尖刺放在间隙下方：正常跳跃不会碰到，失足落下去才会受伤 */
    spikes.push([Math.round(gapMid), 384])
    /* 高难度追加一枚「失误惩罚」尖刺，位置仍在跳跃弧线之下 */
    if (p > 0.35 && rnd() < (p - 0.35) * 1.3) {
      spikes.push([Math.round(clamp(gapMid + (rnd() * 40 - 20), gapLeft + 8, cur[0] - 8)), Math.round(lowTop + 34)])
    }
  }

  coins.push([Math.round(last[0] + last[2] * 0.35), last[1] - 40])
  /* 旗帜立在终点平台上，走到即过关（纹理高 40，中心下移 20 让旗杆贴住平台顶面） */
  const flag: Pt = [Math.round(last[0] + last[2] - 26), last[1] - 20]

  return { index: i, width, plats, coins, spikes, flag }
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
    if (cy < 150 || cy > 360) bad.push(`step ${k}: platform y out of range ${cy}`)
    if (up > 100) bad.push(`step ${k}: climb too high ${up}`)
  }
  const last = L.plats[L.plats.length - 1]
  if (L.flag[0] < last[0] || L.flag[0] > last[0] + last[2]) bad.push('flag outside last platform')
  return bad
}
