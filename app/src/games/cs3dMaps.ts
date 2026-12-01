import * as THREE from 'three'

/* cs模拟 · 地图数据层
 * 玩法骨架取自开源项目《几猫国产3A大作》（单文件 Three.js FPS：
 * 潜入港区 → 切断三处中继 → 敌人波次 → 撤离点 → 行动评级结算）。
 * 这里用同一套骨架重建为可扩展的多地图版本，地图全部程序化生成，零贴图资源。
 *
 * 一张地图 = 静态碰撞盒（BoxDef）+ 出生点 + 三个中继 + 撤离点 + 敌人巡逻路线，
 * 外加一段按主题构建视觉场景的 buildTheme()。 */

export type ThemeName = 'port' | 'desert' | 'ship'

/** 静态实体：既是渲染体也是碰撞体。x/z 为中心，y 为底面高度。 */
export interface BoxDef {
  x: number
  z: number
  /** 底面高度，默认 0 */
  y?: number
  w: number
  h: number
  d: number
  /** 绕 Y 轴旋转（弧度），仅 90° 倍数时碰撞与视觉完全一致 */
  rot?: number
  kind: 'concrete' | 'metal' | 'wood' | 'sand' | 'container' | 'crate' | 'deck' | 'stone' | 'emissive'
  /** 覆盖默认配色 */
  color?: number
  /** 是否参与碰撞，默认 true */
  solid?: boolean
}

export interface RelayDef {
  id: string
  label: string
  zone: string
  x: number
  y: number
  z: number
}

export interface ExtractionDef {
  x: number
  z: number
  label: string
}

export interface EnemyDef {
  x: number
  z: number
  /** 巡逻折线 */
  patrol: [number, number][]
}

export interface MapDef {
  id: string
  name: string
  brief: string
  /** 场景主题 */
  theme: ThemeName
  sky: number
  skyLow: number
  fog: number
  fogNear: number
  fogFar: number
  ambColor: number
  ambInt: number
  sunColor: number
  sunInt: number
  sunPos: [number, number, number]
  groundColor: number
  groundSize: number
  /** 雨量（粒子数），0 为无 */
  rain: number
  /** 沙尘量 */
  dust: number
  /** 是否有海面 */
  ocean: boolean
  /** 摄像机轻微横滚（船上） */
  roll: number
  boxes: BoxDef[]
  playerStart: { x: number; z: number; yaw: number }
  relays: RelayDef[]
  extraction: ExtractionDef
  enemies: EnemyDef[]
  /** 任务简报 / 电台字幕 */
  radio: string[]
}

/* ------------------------------------------------------------------ *
 * 小工具：按行列生成集装箱堆
 * ------------------------------------------------------------------ */
const CONTAINER_COLORS = [0x9c3b30, 0x2f6a86, 0x4f7a3a, 0xb07624, 0x6b4f86, 0x8a8f96]

function containerStack(
  out: BoxDef[],
  cx: number,
  cz: number,
  alongX: boolean,
  levels: number,
  rot: number,
): void {
  const w = alongX ? 12.2 : 2.6
  const d = alongX ? 2.6 : 12.2
  for (let i = 0; i < levels; i++) {
    const jitter = (i % 2) * 0.4
    out.push({
      x: cx + (alongX ? 0 : jitter),
      z: cz + (alongX ? jitter : 0),
      y: i * 2.62,
      w,
      h: 2.6,
      d,
      rot,
      kind: 'container',
      color: CONTAINER_COLORS[(Math.abs(Math.round(cx * 3 + cz * 7)) + i) % CONTAINER_COLORS.length],
    })
  }
}

/* ------------------------------------------------------------------ *
 * 地图一 · 雨夜港区
 * 沿用《几猫》的原始布局：西门 → 集装箱堆场 → 仓库 → 码头 → 撤离艇。
 * ------------------------------------------------------------------ */
function buildPort(): MapDef {
  const boxes: BoxDef[] = []

  /* 围墙与大门（x -40..40, z -30..30） */
  const wall = (x: number, z: number, w: number, d: number, h = 4.5) =>
    boxes.push({ x, z, w, h, d, kind: 'concrete', color: 0x3a3f47 })
  wall(-40, 0, 1.2, 60, 6)
  wall(40, 0, 1.2, 60, 6)
  wall(0, 30, 80, 1.2, 6)
  wall(0, -30, 80, 1.2, 6)
  /* 大门 */
  boxes.push({ x: -40, z: -12, w: 1.2, h: 6, d: 36, kind: 'metal', color: 0x2b3138 })
  boxes.push({ x: -40, z: 14, w: 1.2, h: 6, d: 32, kind: 'metal', color: 0x2b3138 })

  /* 仓库（shed）：x -24..16, z -30..-10，南北各留门洞 */
  boxes.push({ x: -30, z: -30, w: 12, h: 7, d: 1, kind: 'metal', color: 0x4a5058 })
  boxes.push({ x: 10, z: -30, w: 12, h: 7, d: 1, kind: 'metal', color: 0x4a5058 })
  boxes.push({ x: -30, z: -10, w: 12, h: 7, d: 1, kind: 'metal', color: 0x4a5058 })
  boxes.push({ x: 7, z: -10, w: 18, h: 7, d: 1, kind: 'metal', color: 0x4a5058 })
  boxes.push({ x: -24, z: -20, w: 1, h: 7, d: 20, kind: 'metal', color: 0x444a52 })
  boxes.push({ x: 16, z: -20, w: 1, h: 7, d: 20, kind: 'metal', color: 0x444a52 })
  /* 屋顶 */
  boxes.push({ x: -4, z: -20, y: 7, w: 40, h: 0.5, d: 20, kind: 'metal', color: 0x2f343a })

  /* 堆场集装箱 */
  containerStack(boxes, -14, 4, true, 2, 0)
  containerStack(boxes, -14, 9, true, 1, 0)
  containerStack(boxes, 4, 16, true, 2, 0)
  containerStack(boxes, 4, 21, true, 1, 0)
  containerStack(boxes, -10, 24, false, 2, 0)
  containerStack(boxes, -16, 15, false, 1, 0)
  containerStack(boxes, 11, 6, false, 1, 0)

  /* 仓库内货架与货箱 */
  boxes.push({ x: -18, z: -24, w: 6, h: 4.2, d: 1.2, kind: 'metal', color: 0x6b6257 })
  boxes.push({ x: -8, z: -26, w: 6, h: 4.2, d: 1.2, kind: 'metal', color: 0x6b6257 })
  boxes.push({ x: 2, z: -23, w: 1.2, h: 4.2, d: 6, kind: 'metal', color: 0x6b6257 })
  boxes.push({ x: -16, z: -14, w: 3.2, h: 2.6, d: 3.2, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: -11, z: -17, w: 2.6, h: 2.2, d: 2.6, kind: 'crate', color: 0x7d6035 })
  boxes.push({ x: 8, z: -26, w: 3.4, h: 2.8, d: 3.4, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: -20, z: -13, w: 2.4, h: 2, d: 2.4, kind: 'crate', color: 0x7d6035 })

  /* 码头：系缆桩、托盘、探照灯杆 */
  for (let i = 0; i < 7; i++) {
    boxes.push({ x: 37.5, z: -24 + i * 8, w: 1, h: 1.1, d: 1, kind: 'metal', color: 0x50565e })
  }
  boxes.push({ x: 24, z: -20, w: 3, h: 1.4, d: 3, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: 28.5, z: -18, w: 2.4, h: 1.2, d: 2.4, kind: 'crate', color: 0x7d6035 })
  boxes.push({ x: 22, z: 6, w: 3.6, h: 2.4, d: 2.4, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: 30, z: 18, w: 2.4, h: 2.4, d: 3.6, kind: 'crate', color: 0x7d6035 })

  return {
    id: 'port',
    name: '雨夜港区',
    brief: '雷雨夜的货运码头。穿过闸门、绕过堆场的集装箱，切断三处通信中继，再从东侧栈桥登船撤离。',
    theme: 'port',
    sky: 0x080b12,
    skyLow: 0x1b2333,
    fog: 0x0a0f18,
    fogNear: 14,
    fogFar: 82,
    ambColor: 0x4a5a7c,
    ambInt: 0.75,
    sunColor: 0x9fb6e0,
    sunInt: 0.75,
    sunPos: [-30, 42, -24],
    groundColor: 0x2c3037,
    groundSize: 130,
    rain: 2600,
    dust: 0,
    ocean: true,
    roll: 0,
    boxes,
    playerStart: { x: -32, z: 6, yaw: -Math.PI / 2 },
    relays: [
      { id: 'relay_a', label: '甲号中继 · 堆场', zone: 'yard', x: 1.5, y: 0, z: 7.5 },
      { id: 'relay_b', label: '乙号中继 · 仓库', zone: 'shed', x: -12.4, y: 0, z: -24.8 },
      { id: 'relay_c', label: '丙号中继 · 码头', zone: 'quay', x: 27.7, y: 0, z: -24.2 },
    ],
    extraction: { x: 34, z: 14, label: '撤离艇 · 栈桥' },
    enemies: [
      { x: -6, z: 2, patrol: [[-6, 2], [6, 10], [-2, 18], [-12, 8]] },
      { x: 12, z: 20, patrol: [[12, 20], [-4, 24], [-8, 16], [4, 12]] },
      { x: -6, z: -18, patrol: [[-6, -18], [6, -16], [6, -26], [-10, -26]] },
      { x: 22, z: -22, patrol: [[22, -22], [30, -12], [24, 2], [18, -14]] },
      { x: 30, z: 4, patrol: [[30, 4], [34, 20], [22, 24], [20, 8]] },
      { x: -18, z: -22, patrol: [[-18, -22], [-4, -22], [-4, -14], [-18, -16]] },
    ],
    radio: [
      '接入港区网络……信号不稳。',
      '目标：三处通信中继，逐个切断。',
      '第一处中继在堆场中央，靠近集装箱。',
      '注意：切断中继会触发守卫增援。',
      '第二处在西侧仓库内，注意货架遮挡。',
      '第三处在码头北侧的系缆桩旁。',
      '全部切断后前往东侧栈桥的撤离艇。',
      '行动评级取决于耗时、命中率与剩余生命。',
    ],
  }
}

/* ------------------------------------------------------------------ *
 * 地图二 · 沙漠小镇
 * 正午烈日下的土坯小镇：加油站、集市、水塔，三条街道纵横。
 * ------------------------------------------------------------------ */
function buildDesert(): MapDef {
  const boxes: BoxDef[] = []

  /* 镇子外圈土墙 */
  const wall = (x: number, z: number, w: number, d: number, h = 3.2) =>
    boxes.push({ x, z, w, h, d, kind: 'sand', color: 0xc39a63 })
  wall(0, -34, 72, 1, 3.4)
  wall(0, 34, 72, 1, 3.4)
  wall(-36, 0, 1, 68, 3.4)
  wall(36, 0, 1, 68, 3.4)
  /* 缺口作为入口 */
  boxes.push({ x: 0, z: -34, w: 72, h: 0.6, d: 1, kind: 'sand', color: 0xc39a63, solid: false })
  boxes.push({ x: -36, z: 0, w: 1, h: 0.6, d: 68, kind: 'sand', color: 0xc39a63, solid: false })

  /* 沿街土坯房 */
  const house = (x: number, z: number, w: number, d: number, h: number, c: number) =>
    boxes.push({ x, z, w, h, d, kind: 'sand', color: c })
  house(-24, -20, 12, 10, 4.6, 0xd8b078)
  house(-24, 6, 12, 14, 5.4, 0xcfa267)
  house(-24, 22, 12, 9, 4.2, 0xe0bb85)
  house(20, -22, 14, 11, 5.2, 0xd2a463)
  house(22, 6, 12, 13, 4.8, 0xc99b5c)
  house(20, 24, 13, 8, 4.4, 0xdcb47c)
  /* 南北两道横街的房子各留一个门洞，中央大街贯通（街道留足 14m 宽） */
  house(-12, 24, 8, 8, 4.0, 0xd6ab71)
  house(12, 24, 8, 8, 4.0, 0xcda366)
  house(-11, -26, 6, 8, 3.8, 0xcb9f63)
  house(11, -26, 6, 8, 3.8, 0xd4a869)

  /* 门洞（掏空由两块墙拼出视觉，这里加门框柱与门楣） */
  const doorFrame = (x: number, z: number, w: number, d: number, rot: number) => {
    boxes.push({ x, z, w: w + 0.8, h: 0.5, d: d + 0.8, y: 3.4, kind: 'wood', color: 0x7a5a34, rot })
  }
  doorFrame(-17.6, -20, 3, 0.6, Math.PI / 2)
  doorFrame(-17.6, 6, 3, 0.6, Math.PI / 2)
  doorFrame(13.6, -22, 3, 0.6, Math.PI / 2)
  doorFrame(16, 6, 3, 0.6, Math.PI / 2)
  doorFrame(0, -21.6, 3, 0.6, 0)
  doorFrame(0, 19.6, 3, 0.6, 0)
  /* 街道两侧的路灯杆 */
  for (const lz of [-14, -2, 10, 20]) {
    boxes.push({ x: -7.4, z: lz, w: 0.3, h: 5.2, d: 0.3, kind: 'metal', color: 0x8f8a7a })
    boxes.push({ x: 7.4, z: lz, w: 0.3, h: 5.2, d: 0.3, kind: 'metal', color: 0x8f8a7a })
  }

  /* 加油棚 */
  boxes.push({ x: 10, z: -8, w: 12, h: 0.6, d: 9, y: 4.4, kind: 'metal', color: 0xd8d2c4 })
  for (const [px, pz] of [[4.6, -12], [15.4, -12], [4.6, -4], [15.4, -4]]) {
    boxes.push({ x: px, z: pz, w: 0.7, h: 4.4, d: 0.7, kind: 'metal', color: 0xb9b2a4 })
  }
  boxes.push({ x: 10, z: -3.4, w: 1.6, h: 2.2, d: 0.8, kind: 'metal', color: 0xa8352c })
  boxes.push({ x: 6.4, z: -3.4, w: 1.2, h: 1.6, d: 0.7, kind: 'metal', color: 0x4a5058 })

  /* 水塔 */
  boxes.push({ x: -8, z: 14, w: 7, h: 6.5, d: 7, y: 7, kind: 'metal', color: 0x8a9099 })
  for (const [px, pz] of [[-10.6, 11.6], [-5.4, 11.6], [-10.6, 16.4], [-5.4, 16.4]]) {
    boxes.push({ x: px, z: pz, w: 0.7, h: 7, d: 0.7, kind: 'metal', color: 0x6e747c })
  }

  /* 集市摊位与货箱 */
  for (let i = 0; i < 6; i++) {
    const x = -12 + i * 5
    boxes.push({ x, z: 2, w: 3, h: 2.4, d: 2.4, kind: 'crate', color: i % 2 ? 0x9a6b38 : 0x8a6a3c })
  }
  boxes.push({ x: -16, z: 8, w: 4, h: 1.2, d: 2.4, kind: 'wood', color: 0x9a6b38 })
  boxes.push({ x: 8, z: 12, w: 3, h: 2, d: 3, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: -6, z: -12, w: 2.6, h: 2.2, d: 2.6, kind: 'crate', color: 0x9a6b38 })
  boxes.push({ x: 26, z: -8, w: 3.6, h: 2.8, d: 2.4, kind: 'crate', color: 0x7d6035 })
  boxes.push({ x: 30, z: 14, w: 2.6, h: 2.4, d: 2.6, kind: 'crate', color: 0x8a6a3c })

  /* 棕榈树（树干 + 树冠） */
  for (const [px, pz] of [[-32, -8], [-30, 16], [30, -28], [32, 30], [-14, 30], [14, 30]]) {
    boxes.push({ x: px, z: pz, w: 0.6, h: 6.5, d: 0.6, kind: 'wood', color: 0x8b6b40 })
  }

  return {
    id: 'desert',
    name: '沙漠小镇',
    brief: '正午的沙暴边缘。一座土坯小镇横在戈壁上：加油站顶棚、集市、水塔，三处信号点必须同时切断，守卫会从街口包抄。',
    theme: 'desert',
    sky: 0x3f6ea8,
    skyLow: 0xf0c98a,
    fog: 0xe3bb85,
    fogNear: 40,
    fogFar: 165,
    ambColor: 0xffd9a8,
    ambInt: 0.85,
    sunColor: 0xfff2cf,
    sunInt: 1.75,
    sunPos: [42, 54, 22],
    groundColor: 0xd2a867,
    groundSize: 150,
    rain: 0,
    dust: 900,
    ocean: false,
    roll: 0,
    boxes,
    playerStart: { x: 0, z: 31.5, yaw: 0 },
    relays: [
      { id: 'relay_a', label: '甲号中继 · 加油站', zone: 'gas', x: 10, y: 0, z: -1.4 },
      { id: 'relay_b', label: '乙号中继 · 集市', zone: 'market', x: 0, y: 0, z: 2 },
      { id: 'relay_c', label: '丙号中继 · 水塔', zone: 'tower', x: -8, y: 0, z: 10.4 },
    ],
    extraction: { x: 30, z: 28, label: '吉普车 · 镇口' },
    enemies: [
      { x: 8, z: -12, patrol: [[8, -12], [16, -18], [22, -12], [14, -4]] },
      { x: -18, z: 12, patrol: [[-18, 12], [-10, 18], [-4, 10], [-12, 4]] },
      { x: 22, z: 12, patrol: [[22, 12], [28, 6], [30, 18], [20, 22]] },
      { x: -2, z: -18, patrol: [[-2, -18], [6, -24], [0, -28], [-10, -24]] },
      { x: 0, z: 8, patrol: [[0, 8], [-8, 4], [-4, 16], [6, 18]] },
      { x: 26, z: -24, patrol: [[26, -24], [30, -14], [18, -10], [16, -22]] },
    ],
    radio: [
      '这里是沙暴边缘的小镇，通讯塔还在工作。',
      '三处信号点：加油站、集市、水塔。',
      '切断加油站的那台，监控会先发现你。',
      '集市人多眼杂，趁守卫换岗动手。',
      '水塔在镇子西侧高处。',
      '沙暴要来了，动作快一点。',
      '完成后到镇口吉普车撤离。',
    ],
  }
}

/* ------------------------------------------------------------------ *
 * 地图三 · 海上货轮
 * 甲板上的集装箱战场，货轮正在航行，两侧是不断晃动的海面。
 * ------------------------------------------------------------------ */
function buildShip(): MapDef {
  const boxes: BoxDef[] = []

  /* 船体：甲板层（视觉与碰撞）*/
  boxes.push({ x: 0, z: 0, y: -2.4, w: 96, h: 2.4, d: 22, kind: 'deck', color: 0x4b5058 })
  /* 舷墙 */
  boxes.push({ x: 0, z: -11, y: 0, w: 96, h: 1.6, d: 0.5, kind: 'metal', color: 0x6d747c })
  boxes.push({ x: 0, z: 11, y: 0, w: 96, h: 1.6, d: 0.5, kind: 'metal', color: 0x6d747c })
  boxes.push({ x: -48, z: 0, y: 0, w: 0.6, h: 1.6, d: 22, kind: 'metal', color: 0x6d747c })
  boxes.push({ x: 48, z: 0, y: 0, w: 0.6, h: 1.6, d: 22, kind: 'metal', color: 0x6d747c })

  /* 集装箱堆：艏部、中部、艉部 */
  containerStack(boxes, -28, -6, true, 2, 0)
  containerStack(boxes, -28, -1.5, true, 1, 0)
  containerStack(boxes, -28, 3, true, 2, 0)
  containerStack(boxes, -6, -7.5, true, 1, 0)
  containerStack(boxes, -6, -3, true, 2, 0)
  containerStack(boxes, -6, 1.5, true, 1, 0)
  containerStack(boxes, 14, -7.5, true, 2, 0)
  containerStack(boxes, 14, -3, true, 1, 0)
  containerStack(boxes, 14, 1.5, true, 2, 0)
  containerStack(boxes, 34, -6, true, 1, 0)
  containerStack(boxes, 34, -1.5, true, 2, 0)

  /* 驾驶台 / 烟囱（艉部） */
  boxes.push({ x: -42, z: 0, w: 9, h: 9, d: 16, kind: 'metal', color: 0x767d86 })
  boxes.push({ x: -42, z: 0, y: 9, w: 10, h: 0.5, d: 17, kind: 'metal', color: 0x5d646c })
  boxes.push({ x: -37, z: 4.5, w: 2.6, h: 7, d: 2.6, kind: 'metal', color: 0x8a3f33 })
  boxes.push({ x: -37, z: -4.5, w: 2.6, h: 7, d: 2.6, kind: 'metal', color: 0x8a3f33 })

  /* 桅杆 */
  boxes.push({ x: 24, z: 0, w: 0.8, h: 12, d: 0.8, kind: 'metal', color: 0x9aa1a9 })
  boxes.push({ x: 24, z: 0, y: 9.5, w: 7, h: 0.5, d: 0.5, kind: 'metal', color: 0x9aa1a9 })

  /* 货舱盖与货箱 */
  boxes.push({ x: 4, z: 8, w: 8, h: 0.7, d: 5, kind: 'metal', color: 0x596069 })
  boxes.push({ x: 44, z: 7, w: 5, h: 2.4, d: 3, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: 30, z: 8.5, w: 3, h: 2.2, d: 2.4, kind: 'crate', color: 0x7d6035 })
  boxes.push({ x: -20, z: 9, w: 4, h: 2.6, d: 2.6, kind: 'crate', color: 0x8a6a3c })
  boxes.push({ x: -34, z: 8.5, w: 2.6, h: 2.2, d: 2.6, kind: 'crate', color: 0x9a6b38 })

  return {
    id: 'ship',
    name: '海上货轮',
    brief: '一艘正在航行的万吨货轮。甲板上的集装箱就是你的战场：三处通讯中继分布在货舱、桅杆与驾驶台，货轮不会为你停船。',
    theme: 'ship',
    sky: 0x1d2c4d,
    skyLow: 0xf0a05c,
    fog: 0x2f4468,
    fogNear: 30,
    fogFar: 165,
    ambColor: 0x7d92c4,
    ambInt: 0.7,
    sunColor: 0xffb072,
    sunInt: 1.35,
    sunPos: [-52, 26, -34],
    groundColor: 0x4b5058,
    groundSize: 96,
    rain: 0,
    dust: 260,
    ocean: true,
    roll: 0.012,
    boxes,
    playerStart: { x: 40, z: 7, yaw: Math.PI / 2 },
    relays: [
      { id: 'relay_a', label: '甲号中继 · 货舱', zone: 'hold', x: 4, y: 0, z: 6 },
      { id: 'relay_b', label: '乙号中继 · 桅杆', zone: 'mast', x: 24, y: 0, z: 3.2 },
      { id: 'relay_c', label: '丙号中继 · 驾驶台', zone: 'bridge', x: -38, y: 0, z: 5 },
    ],
    extraction: { x: -45, z: -8, label: '救生艇 · 艉部' },
    enemies: [
      { x: -30, z: 8, patrol: [[-30, 8], [-18, 8], [-16, -8], [-28, -8]] },
      { x: -2, z: -9, patrol: [[-2, -9], [10, -9], [12, 6], [0, 8]] },
      { x: 16, z: 8, patrol: [[16, 8], [28, 8], [30, -8], [18, -8]] },
      { x: 38, z: -8, patrol: [[38, -8], [44, -2], [38, 6], [30, 2]] },
      { x: -36, z: -8, patrol: [[-36, -8], [-30, -8], [-30, 6], [-36, 6]] },
      { x: 8, z: -6, patrol: [[8, -6], [18, -6], [18, 2], [8, 2]] },
    ],
    radio: [
      '货轮已经离港，船上还残留着走私者的通讯设备。',
      '三处中继：货舱盖、桅杆、驾驶台。',
      '先从艉部往前推进，别在货堆里绕远路。',
      '切断中继会引来守卫增援，注意交叉火力。',
      '海面很开阔，暴露在甲板上就是活靶子。',
      '全部切断后，去艉部放下救生艇。',
    ],
  }
}

export const MAPS: MapDef[] = [buildPort(), buildDesert(), buildShip()]

export const MAP_BY_ID: Record<string, MapDef> = Object.fromEntries(MAPS.map((m) => [m.id, m]))

/* ------------------------------------------------------------------ *
 * 主题视觉构建
 * ------------------------------------------------------------------ */

export interface ThemeResult {
  /** 每帧动画回调（海浪等） */
  update?: (t: number, dt: number) => void
  /** 额外的非碰撞装饰物父节点 */
  group?: THREE.Group
}

/** 生成天空渐变贴图 */
function skyTexture(top: number, low: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 8
  c.height = 256
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 0, 256)
  g.addColorStop(0, `#${top.toString(16).padStart(6, '0')}`)
  g.addColorStop(0.62, `#${low.toString(16).padStart(6, '0')}`)
  g.addColorStop(1, `#${low.toString(16).padStart(6, '0')}`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 8, 256)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function makeSkyTexture(top: number, low: number): THREE.CanvasTexture {
  return skyTexture(top, low)
}

/** 海面：Gerstner 风格波动网格 */
function buildOcean(color: number): { mesh: THREE.Mesh; update: (t: number) => void } {
  const seg = 90
  const geo = new THREE.PlaneGeometry(420, 420, seg, seg)
  geo.rotateX(-Math.PI / 2)
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.24,
    metalness: 0.42,
    transparent: true,
    opacity: 0.94,
  })
  const mesh = new THREE.Mesh(geo, mat)
  const base = geo.attributes.position.array.slice() as Float32Array
  const update = (t: number) => {
    const pos = geo.attributes.position.array as Float32Array
    for (let i = 0; i < pos.length; i += 3) {
      const x = base[i]
      const z = base[i + 2]
      pos[i + 1] =
        Math.sin(x * 0.045 + t * 1.1) * 0.42 +
        Math.sin(z * 0.037 - t * 0.85) * 0.34 +
        Math.sin((x + z) * 0.021 + t * 0.5) * 0.22
    }
    geo.attributes.position.needsUpdate = true
    geo.computeVertexNormals()
  }
  return { mesh, update }
}

/** 港口海面（静态大平面） */
function buildStaticSea(color: number): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(400, 400, 1, 1)
  geo.rotateX(-Math.PI / 2)
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.3 }),
  )
  mesh.position.y = -2.6
  return mesh
}

/** 棕榈树冠 */
function palmCrown(x: number, z: number, y = 6.4): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshStandardMaterial({ color: 0x4f7a34, roughness: 0.9 })
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.16, 0.9), mat)
    leaf.position.set(Math.cos(a) * 2.1, -0.5 - Math.random() * 0.5, Math.sin(a) * 2.1)
    leaf.rotation.y = -a
    leaf.rotation.z = 0.45
    g.add(leaf)
  }
  g.position.set(x, y, z)
  return g
}

/**
 * 按主题构建装饰物（不参与碰撞）。
 * 返回的 update 会在每帧被调用。
 */
export function buildTheme(map: MapDef, scene: THREE.Scene): ThemeResult {
  const group = new THREE.Group()
  scene.add(group)
  const updates: ((t: number, dt: number) => void)[] = []

  if (map.theme === 'port') {
    /* 探照灯杆 + 灯头 */
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.7 })
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0 })
    for (const [lx, lz] of [[-30, 12], [-30, -18], [6, 26], [16, -4], [30, 22]]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 9, 6), poleMat)
      pole.position.set(lx, 4.5, lz)
      group.add(pole)
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.7), lampMat)
      head.position.set(lx, 9.1, lz)
      group.add(head)
      const l = new THREE.PointLight(0xffd9a0, 22, 26, 2)
      l.position.set(lx, 8.8, lz)
      group.add(l)
    }
    /* 起重机 */
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xc9762c, roughness: 0.65 })
    const crane = new THREE.Group()
    for (const lx of [0, 7]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.7, 17, 0.7), craneMat)
      leg.position.set(lx, 8.5, 0)
      crane.add(leg)
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(16, 0.9, 1.1), craneMat)
    beam.position.set(3.5, 17, 0)
    crane.add(beam)
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.2, 1.6), new THREE.MeshStandardMaterial({ color: 0x33383f }))
    trolley.position.set(8, 15.6, 0)
    crane.add(trolley)
    crane.position.set(30, 0, 22)
    group.add(crane)
    /* 远处山影 */
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x161c28, roughness: 1 })
    for (let i = 0; i < 14; i++) {
      const h = 8 + Math.random() * 20
      const hill = new THREE.Mesh(new THREE.ConeGeometry(14 + Math.random() * 16, h, 5), hillMat)
      const a = (i / 14) * Math.PI * 2
      hill.position.set(Math.cos(a) * 135, h / 2 - 3, Math.sin(a) * 135)
      group.add(hill)
    }
    group.add(buildStaticSea(0x0a1420))
  } else if (map.theme === 'desert') {
    /* 沙丘 */
    const duneMat = new THREE.MeshStandardMaterial({ color: 0xd8b076, roughness: 1 })
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2
      const r = 78 + Math.random() * 70
      const h = 4 + Math.random() * 11
      const dune = new THREE.Mesh(new THREE.SphereGeometry(12 + Math.random() * 14, 10, 6), duneMat)
      dune.scale.set(1, h / 14, 0.7)
      dune.position.set(Math.cos(a) * r, -4, Math.sin(a) * r)
      group.add(dune)
    }
    /* 棕榈树冠 */
    for (const [px, pz] of [[-32, -8], [-30, 16], [30, -28], [32, 30], [-14, 30], [14, 30]]) {
      group.add(palmCrown(px, pz))
    }
    /* 街道路灯：暖色灯头 + 点光源 */
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe4a8 })
    for (const lz of [-14, -2, 10, 20]) {
      for (const lx of [-7.4, 7.4]) {
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.28, 0.5), lampMat)
        head.position.set(lx, 5.2, lz)
        group.add(head)
        const l = new THREE.PointLight(0xffcf90, 16, 22, 2)
        l.position.set(lx, 5.0, lz)
        group.add(l)
      }
    }
    /* 远处岩层 */
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xa8763f, roughness: 1 })
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2
      const r = 110 + Math.random() * 45
      const h = 10 + Math.random() * 26
      const rock = new THREE.Mesh(new THREE.CylinderGeometry(5 + Math.random() * 9, 8 + Math.random() * 10, h, 6), rockMat)
      rock.position.set(Math.cos(a) * r, h / 2 - 3, Math.sin(a) * r)
      rock.rotation.y = Math.random() * 3
      group.add(rock)
    }
  } else if (map.theme === 'ship') {
    const ocean = buildOcean(0x12314f)
    ocean.mesh.position.y = -7.5
    group.add(ocean.mesh)
    updates.push((t) => ocean.update(t))
    /* 远处海平线上的集装箱船剪影 */
    const silMat = new THREE.MeshStandardMaterial({ color: 0x1b2740, roughness: 1 })
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.6
      const r = 150 + Math.random() * 60
      const hull = new THREE.Mesh(new THREE.BoxGeometry(46, 9, 14), silMat)
      hull.position.set(Math.cos(a) * r, -3, Math.sin(a) * r)
      hull.rotation.y = -a
      group.add(hull)
      const stack = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 12), silMat)
      stack.position.set(Math.cos(a) * r, 6, Math.sin(a) * r)
      stack.rotation.y = -a
      group.add(stack)
    }
    /* 甲板上的系缆桩与灯 */
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0x585f68, roughness: 0.7 })
    for (let i = 0; i < 8; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 1, 8), bollardMat)
      b.position.set(-42 + i * 12, 0.5, 10.2)
      group.add(b)
    }
  }

  return {
    group,
    update: (t, dt) => updates.forEach((u) => u(t, dt)),
  }
}
