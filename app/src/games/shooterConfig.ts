/* 星河突击 · 配置数据
 * 难度 / 战机皮肤 / 敌机种类 / 特效等级 / 商店价格 / 背景
 * 所有数值集中在此，便于平衡性调整。
 */

export type DifficultyKey = 'rookie' | 'normal' | 'veteran' | 'master' | 'hell'

export type Difficulty = {
  key: DifficultyKey
  name: string
  desc: string
  /** 敌方血量倍率 / 速度倍率 / 弹速倍率 / 开火频率倍率(越小越快) */
  hp: number
  speed: number
  bulletSpeed: number
  fireCd: number
  /** 敌机体积倍率（地狱难度敌机更大） */
  scale: number
  /** 得分倍率 */
  scoreMul: number
}

export const DIFFICULTIES: Difficulty[] = [
  { key: 'rookie',  name: '初级', desc: '敌机慢、火力稀，适合熟悉操作', hp: 0.8, speed: 0.75, bulletSpeed: 0.8, fireCd: 1.4, scale: 0.9, scoreMul: 0.8 },
  { key: 'normal',  name: '中级', desc: '标准节奏，攻防均衡',           hp: 1.0, speed: 1.0,  bulletSpeed: 1.0, fireCd: 1.0, scale: 1.0, scoreMul: 1.0 },
  { key: 'veteran', name: '高级', desc: '敌机更快更密，弹幕更急',       hp: 1.4, speed: 1.25, bulletSpeed: 1.2, fireCd: 0.8, scale: 1.1, scoreMul: 1.4 },
  { key: 'master',  name: '大师', desc: '高强度弹幕，容错极低',         hp: 2.0, speed: 1.5,  bulletSpeed: 1.4, fireCd: 0.62, scale: 1.2, scoreMul: 2.0 },
  { key: 'hell',    name: '地狱', desc: '巨型敌机+密集火力，慎入',      hp: 3.0, speed: 1.8,  bulletSpeed: 1.7, fireCd: 0.48, scale: 1.35, scoreMul: 3.0 },
]

/* ---------- 战机皮肤 ----------
 * shape: 剪影机型；color/edge/glow: 涂装；weapon: 武器类型；
 * price: 金币价格（0 = 免费初始）；level: 解锁需要的闯关最高关。 */
export type WeaponKey = 'pulse' | 'laser' | 'ion' | 'plasma' | 'nova'
export type ShapeKey = 'falcon' | 'baidi' | 'anjian' | 'j20' | 'phantom' | 'vanguard' | 'wing' | 'spear'

export type ShipSkin = {
  id: string
  name: string
  desc: string
  shape: ShapeKey
  color: number
  edge: number
  glow: number
  weapon: WeaponKey
  price: number
  fireRate: number   /** 开火间隔 ms，越小越快 */
  damage: number     /** 单发伤害 */
  bullets: number    /** 每次发射弹道数（散射） */
  tag?: string
}

export const SHIPS: ShipSkin[] = [
  { id: 'falcon', name: '猎隼', desc: '初始机体 · 脉冲双炮', shape: 'falcon', color: 0xf0a832, edge: 0x4dd8e6, glow: 0xffd06a, weapon: 'pulse', price: 0, fireRate: 190, damage: 1, bullets: 1, tag: '初始' },
  { id: 'baidi', name: '白帝', desc: '中国概念隐身无人机 · 飞翼布局 · 离子激光', shape: 'baidi', color: 0xd8dee8, edge: 0x6fd0ff, glow: 0x9be8ff, weapon: 'ion', price: 260, fireRate: 150, damage: 2, bullets: 1, tag: '中国概念机' },
  { id: 'anjian', name: '暗剑', desc: '中国隐身验证机 · 三角翼 · 双联激光', shape: 'anjian', color: 0x3a4252, edge: 0xff5a6e, glow: 0xff8a9a, weapon: 'laser', price: 420, fireRate: 170, damage: 2, bullets: 2, tag: '中国概念机' },
  { id: 'j20', name: '威龙', desc: '歼-20 隐身战机 · 鸭式布局 · 等离子炮', shape: 'j20', color: 0x2c3444, edge: 0x7bc96f, glow: 0xa8f0a0, weapon: 'plasma', price: 680, fireRate: 130, damage: 3, bullets: 1, tag: '中国' },
  { id: 'phantom', name: '幻影', desc: '欧系三角翼 · 高速散射脉冲', shape: 'phantom', color: 0x6a5acd, edge: 0xc0b8ff, glow: 0xd8c8ff, weapon: 'pulse', price: 520, fireRate: 110, damage: 1, bullets: 3 },
  { id: 'vanguard', name: '先锋', desc: '重型截击机 · 三联离子炮', shape: 'vanguard', color: 0xb0442a, edge: 0xffb04a, glow: 0xffd06a, weapon: 'ion', price: 900, fireRate: 120, damage: 2, bullets: 3 },
  { id: 'wing', name: '天翼', desc: '纯飞翼 · 高密度等离子 · 极限射速', shape: 'wing', color: 0x1f8a7a, edge: 0x5fffd0, glow: 0x9fffe0, weapon: 'plasma', price: 1200, fireRate: 85, damage: 2, bullets: 2 },
  { id: 'spear', name: '矛尖', desc: '终极座驾 · 新星轨道炮 · 清屏级火力', shape: 'spear', color: 0xf0d048, edge: 0xff5ad0, glow: 0xffe06a, weapon: 'nova', price: 2000, fireRate: 100, damage: 5, bullets: 3, tag: '终极' },
]

/* ---------- 敌机种类 ----------
 * 随关卡/时间逐级出现：侦察机 → 拦截机 → 轰炸机 → 母舰。
 */
export type EnemyKey = 'scout' | 'interceptor' | 'bomber' | 'carrier'

export type EnemyType = {
  key: EnemyKey
  name: string
  hp: number
  score: number
  color: number
  edge: number
  glow: number
  /** 出现需要的最低关卡/无限模式秒数 */
  minLevel: number
  minSeconds: number
  /** 体积倍率 */
  scale: number
}

export const ENEMIES: EnemyType[] = [
  { key: 'scout',       name: '侦察机', hp: 1, score: 10, color: 0xe06c60, edge: 0xff9a8a, glow: 0xff6a5a, minLevel: 1, minSeconds: 0,   scale: 1.0 },
  { key: 'interceptor', name: '拦截机', hp: 2, score: 25, color: 0xc45ad8, edge: 0xe8a0ff, glow: 0xff6ae0, minLevel: 3, minSeconds: 30,  scale: 1.15 },
  { key: 'bomber',      name: '轰炸机', hp: 4, score: 60, color: 0xd88a2a, edge: 0xffc86a, glow: 0xff9a2a, minLevel: 6, minSeconds: 75,  scale: 1.45 },
  { key: 'carrier',     name: '母舰',   hp: 9, score: 150, color: 0x4a6ad8, edge: 0x8fb0ff, glow: 0x6a9aff, minLevel: 10, minSeconds: 140, scale: 2.0 },
]

/* ---------- 背景 ---------- */
export const BG_FILES = [
  '00-nebula.jpg', '01-stars.jpg', '02-earth.jpg',
  '03-deep.jpg', '04-galaxy.jpg', '05-purple.jpg',
]

/* ---------- 武器特效配置 ---------- */
export type WeaponFx = {
  key: WeaponKey
  name: string
  color: number
  glow: number
  /** 弹体长度/宽度 */
  len: number
  width: number
  /** 命中爆炸粒子数 */
  burst: number
}

export const WEAPON_FX: Record<WeaponKey, WeaponFx> = {
  pulse:  { key: 'pulse',  name: '脉冲',  color: 0x4dd8e6, glow: 0x9be8ff, len: 14, width: 4, burst: 8 },
  laser:  { key: 'laser',  name: '激光',  color: 0xff5a6e, glow: 0xffa0b0, len: 26, width: 3, burst: 12 },
  ion:    { key: 'ion',    name: '离子',  color: 0x6fd0ff, glow: 0xc8f0ff, len: 20, width: 6, burst: 16 },
  plasma: { key: 'plasma', name: '等离子', color: 0x7bc96f, glow: 0xc8ffb0, len: 18, width: 8, burst: 20 },
  nova:   { key: 'nova',   name: '新星',  color: 0xff5ad0, glow: 0xffe06a, len: 30, width: 10, burst: 28 },
}

/* ---------- 金币 ---------- */
export const COIN = {
  perKill: 2,          /** 每击落一架普通敌机 */
  perBomber: 8,        /** 轰炸机额外 */
  perCarrier: 20,      /** 母舰额外 */
  waveClear: 30,       /** 闯关模式过波 */
  levelClear: 120,     /** 闯关模式通关一整关 */
  endlessPerMinute: 15,/** 无限模式每分钟存活奖励 */
}

/* ---------- 存档 ---------- */
export const SAVE_KEY = 'shooter.save.v1'
export type SaveData = {
  coins: number
  owned: string[]
  equipped: string
  bestEndless: number
  bestLevel: number
  maxLevel: number
}
export const DEFAULT_SAVE: SaveData = {
  coins: 0, owned: ['falcon'], equipped: 'falcon',
  bestEndless: 0, bestLevel: 0, maxLevel: 1,
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(SAVE_KEY)
    if (!raw) return { ...DEFAULT_SAVE }
    const d = JSON.parse(raw) as Partial<SaveData>
    return {
      coins: Math.max(0, Number(d.coins) || 0),
      owned: Array.isArray(d.owned) && d.owned.length ? d.owned : ['falcon'],
      equipped: typeof d.equipped === 'string' ? d.equipped : 'falcon',
      bestEndless: Math.max(0, Number(d.bestEndless) || 0),
      bestLevel: Math.max(0, Number(d.bestLevel) || 0),
      maxLevel: Math.max(1, Number(d.maxLevel) || 1),
    }
  } catch { return { ...DEFAULT_SAVE } }
}

export function writeSave(d: SaveData) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(d)) } catch { /* 隐私模式忽略 */ }
}
