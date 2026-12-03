import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import Phaser from 'phaser'
import { submitScore } from '../lib/leaderboard'
import { buildLevel, LEVEL_COUNT, LEVELS_PER_LAYER, LAYER_COUNT, LAYERS, WORLD_H, type Level } from './platformerLevels'

/* 平台跳跃 —— Phaser 3 横版闯关，99 关程序化生成（9 层 × 9 关）。
 * 全部贴图运行时 Graphics 生成，零静态资源。
 * 每层有独立的地形高度带、配色与难度基调；每关在层内套不同结构原型，
 * 于是 99 关的路径长度、高低落差与障碍布局两两不同。
 * 方向键/WASD 移动，空格/↑ 跳；触屏：左右按钮移动、点按右侧跳。
 * 收金币加分，踩尖刺/撞悬箱/坠落损命，抵达旗帜过关；进度自动保存，下次接着玩。 */

const W = 720, H = WORLD_H
const LS_KEY = 'platformer.progress.v2'

/** 11 层背景图文件名（与 public/bg/platformer/ 下的资源一一对应） */
const BG_FILES: string[] = [
  '00-grass.jpg',   // 草地平原
  '02-desert.jpg',  // 沙丘峡谷
  '23-factory.jpg', // 锈蚀工厂
  '07-snow.jpg',    // 冰霜长廊
  '22-volcano.jpg', // 熔岩深坑
  '06-float.jpg',   // 浮空岛
  '13-neon.jpg',    // 夜市屋顶
  '12-storm.jpg',   // 风暴塔
  '29-matrix.jpg',  // 终局矩阵
  '36-clock.jpg',   // 暗夜钟楼
  '33-throne.jpg',  // 终焉王座
]

function readProgress(): number {
  try {
    const raw = localStorage.getItem(LS_KEY)
    const n = raw ? parseInt(raw, 10) : 0
    return Number.isFinite(n) ? Math.min(LEVEL_COUNT - 1, Math.max(0, n)) : 0
  } catch (e) { return 0 }
}
function saveProgress(idx: number) {
  try { localStorage.setItem(LS_KEY, String(idx)) } catch (e) { /* 隐私模式：本次仍可通关 */ }
}

/* React ↔ Phaser 桥 */
const bridge = {
  onScore: (_s: number) => {},
  onLevel: (_l: number) => {},
  onLayer: (_layer: number, _name: string, _arch: string) => {},
  onLives: (_l: number) => {},
  onProgress: (_p: number) => {},
  onWin: () => {},
  onDead: () => {},
}

class PlatformerScene extends Phaser.Scene {
  player!: Phaser.Physics.Arcade.Sprite
  plats!: Phaser.Physics.Arcade.StaticGroup
  coins!: Phaser.Physics.Arcade.StaticGroup
  spikes!: Phaser.Physics.Arcade.StaticGroup
  boxes!: Phaser.Physics.Arcade.StaticGroup
  flagBox!: Phaser.Physics.Arcade.StaticGroup
  colliders: Phaser.Physics.Arcade.Collider[] = []
  current!: Level
  level = 0
  score = 0
  lives = 3
  touchLeft = false
  touchRight = false
  touchJump = false
  jumpCd = 0
  hurtCd = 0
  passing = false
  lastProgress = -1

  constructor() { super('platformer') }

  makeTextures() {
    if (this.textures.exists('brick0')) return // restart 不重复生成同名纹理
    const g = this.add.graphics()
    /* 每层一套砖块纹理：主色 + 顶面高光，层与层一眼可辨 */
    LAYERS.forEach((L, idx) => {
      g.clear()
      g.fillStyle(L.brick, 1); g.fillRect(0, 0, 32, 16)
      g.fillStyle(L.brickTop, 1); g.fillRect(0, 0, 32, 4)
      g.generateTexture('brick' + idx, 32, 16)
    })
    /* 悬吊箱障碍 */
    g.clear()
    g.fillStyle(0x8a5a2b, 1); g.fillRect(0, 0, 32, 32)
    g.fillStyle(0xb07c40, 1); g.fillRect(0, 0, 32, 6); g.fillRect(0, 26, 32, 6)
    g.fillStyle(0x5a3a18, 1); g.fillRect(14, 0, 4, 32)
    g.generateTexture('box', 32, 32)
    /* 玩家：琥珀方块+眼睛 */
    g.clear()
    g.fillStyle(0xf0a832, 1); g.fillRect(0, 0, 20, 24)
    g.fillStyle(0x0b0e14, 1); g.fillRect(12, 6, 4, 5); g.fillRect(5, 6, 4, 5)
    g.generateTexture('hero', 20, 24)
    /* 金币 */
    g.clear()
    g.fillStyle(0xf0d048, 1); g.fillCircle(8, 8, 7)
    g.fillStyle(0xf0a832, 1); g.fillCircle(8, 8, 4)
    g.generateTexture('coin', 16, 16)
    /* 尖刺 */
    g.clear()
    g.fillStyle(0xe06c60, 1)
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * 8, 12); g.lineTo(i * 8 + 4, 0); g.lineTo(i * 8 + 8, 12); g.closePath(); g.fillPath() }
    g.generateTexture('spike', 32, 12)
    /* 旗帜 */
    g.clear()
    g.fillStyle(0x7bc96f, 1); g.fillRect(0, 0, 4, 40)
    g.fillStyle(0x4dd8e6, 1); g.beginPath(); g.moveTo(4, 2); g.lineTo(24, 8); g.lineTo(4, 16); g.closePath(); g.fillPath()
    g.generateTexture('flag', 24, 40)
    g.destroy()
  }

  loadLevel(idx: number) {
    this.level = idx
    const L = buildLevel(idx)
    this.current = L
    saveProgress(idx)
    /* 关卡可长于视口：扩展物理世界并让相机水平跟随 */
    this.physics.world.setBounds(0, 0, L.width, H)
    this.cameras.main.setBounds(0, 0, L.width, H)
    this.cameras.main.startFollow(this.player, false, 0.12, 0)
    this.player.setCollideWorldBounds(true)
    /* 先移除上一关注册的碰撞/重叠，否则每过一关就叠加一套，玩家会被多次处理而卡住 */
    this.colliders.forEach((c) => c.destroy())
    this.colliders = []
    this.plats?.destroy(true)
    this.coins?.destroy(true)
    this.spikes?.destroy(true)
    this.boxes?.destroy(true)
    this.flagBox?.destroy(true)
    this.plats = this.physics.add.staticGroup()
    this.coins = this.physics.add.staticGroup()
    this.spikes = this.physics.add.staticGroup()
    this.boxes = this.physics.add.staticGroup()
    this.flagBox = this.physics.add.staticGroup()
    /* 每层换一套配色与主题背景图 */
    const brickKey = 'brick' + L.theme.id
    this.cameras.main.setBackgroundColor(L.theme.bg)
    /* 背景图：按视口铺满，scrollFactor 0.15 做视差（相机跟随时背景缓慢移动）。
       上面盖一层主题色半透明蒙版，压暗照片保证平台/金币/尖刺清晰可读。 */
    if (this.bgSprite) this.bgSprite.destroy()
    if (this.bgDark) this.bgDark.destroy()
    this.bgSprite = this.add.image(0, 0, 'bg' + L.theme.id).setOrigin(0, 0)
    this.bgSprite.setDisplaySize(W, H).setScrollFactor(0.15).setDepth(-100)
    this.bgDark = this.add.rectangle(0, 0, W, H, L.theme.bg, 0.46)
      .setOrigin(0, 0).setScrollFactor(0).setDepth(-99)
    for (const [x, y, w] of L.plats) {
      for (let bx = 0; bx < w; bx += 32) this.plats.create(x + bx + 16, y + 8, brickKey)
    }
    for (const [x, y] of L.coins) this.coins.create(x, y, 'coin')
    for (const [x, y] of L.spikes) this.spikes.create(x, y, 'spike')
    for (const [x, y] of L.boxes) this.boxes.create(x, y, 'box')
    this.flagBox.create(L.flag[0], L.flag[1], 'flag')
    this.colliders.push(this.physics.add.collider(this.player, this.plats))
    this.colliders.push(this.physics.add.overlap(this.player, this.coins, (_p, c) => {
      const coin = c as Phaser.Physics.Arcade.Sprite
      coin.destroy()
      this.score += 10
      bridge.onScore(this.score)
      this.tweens.add({ targets: this.add.text(coin.x, coin.y - 6, '+10', { fontFamily: 'Consolas', fontSize: '13px', color: '#f0d048' }), y: coin.y - 30, alpha: 0, duration: 500, onComplete: (t) => (t.targets[0] as Phaser.GameObjects.Text).destroy() })
    }))
    this.colliders.push(this.physics.add.overlap(this.player, this.spikes, () => this.hurt()))
    this.colliders.push(this.physics.add.overlap(this.player, this.boxes, () => this.hurt()))
    this.colliders.push(this.physics.add.overlap(this.player, this.flagBox, () => this.pass()))
    this.lastProgress = -1
    bridge.onLevel(idx + 1)
    bridge.onLayer(L.layer, L.layerName, L.archetype)
    bridge.onProgress(0)
  }

  /** 每层主题背景图：11 张本地资源，对应 LAYERS 的 id。
   *  网上素材 9 张（Unsplash，已本地化）+ 生成 2 张（熔岩/工厂），
   *  统一 1600×900 暗调场景图；运行时按视口铺满并做视差滚动。 */
  private bgSprite?: Phaser.GameObjects.Image
  private bgDark?: Phaser.GameObjects.Rectangle

  create() {
    this.makeTextures()
    /* 预加载 11 层背景；加载完成后才进入关卡，避免首帧黑屏。
       scene.restart() 会重跑 create，但纹理已缓存，load 会立即完成。 */
    if (!this.textures.exists('bg0')) {
      LAYERS.forEach((L) => this.load.image('bg' + L.id, `${import.meta.env.BASE_URL}bg/platformer/${BG_FILES[L.id]}`))
      this.load.once('complete', () => this.startGame())
      this.load.start()
      return
    }
    this.startGame()
  }

  startGame() {
    /* scene.restart() 复用同一实例，类字段不会自动归零，这里显式重置 */
    this.score = 0; this.lives = 3
    this.jumpCd = 0; this.hurtCd = 0; this.passing = false
    this.touchLeft = false; this.touchRight = false; this.touchJump = false
    this.colliders = []
    this.plats = this.physics.add.staticGroup()
    this.coins = this.physics.add.staticGroup()
    this.spikes = this.physics.add.staticGroup()
    this.boxes = this.physics.add.staticGroup()
    this.flagBox = this.physics.add.staticGroup()
    bridge.onScore(0); bridge.onLives(3)

    this.player = this.physics.add.sprite(40, 320, 'hero')
    this.player.setCollideWorldBounds(true)
    this.player.setGravityY(900)

    this.loadLevel(readProgress())

    const kb = this.input.keyboard!
    kb.on('keydown-SPACE', () => this.tryJump())
    kb.on('keydown-UP', () => this.tryJump())

    /* 触屏控制由 React 按钮写入 bridge 触发 */
    ;(window as unknown as Record<string, unknown>).__pfTouch = (dir: 'l' | 'r' | 'j', down: boolean) => {
      if (dir === 'l') this.touchLeft = down
      if (dir === 'r') this.touchRight = down
      if (dir === 'j') this.touchJump = down
    }
  }

  tryJump() {
    if (!this.player.body.touching.down && this.jumpCd > 0) return
    if (this.player.body.touching.down) {
      this.player.setVelocityY(-470)
      this.jumpCd = 220
    }
  }

  hurt() {
    if (this.lives <= 0 || this.hurtCd > 0) return
    this.hurtCd = 800
    this.lives -= 1
    bridge.onLives(this.lives)
    this.cameras.main.shake(120, 0.008)
    this.cameras.main.flash(120, 160, 40, 40)
    this.player.setTint(0xff6a5a)
    this.time.delayedCall(300, () => this.player?.clearTint())
    if (this.lives <= 0) { bridge.onDead(); this.scene.restart(); return }
    this.player.setPosition(40, 320).setVelocity(0, 0)
  }

  pass() {
    if (this.passing) return
    this.passing = true
    /* 延迟到下一帧再重建关卡：overlap 回调里直接销毁物理对象会打断引擎迭代 */
    this.time.delayedCall(0, () => {
      if (this.level >= LEVEL_COUNT - 1) {
        saveProgress(0) // 全通后下次从头挑战
        bridge.onWin()
        this.scene.restart()
        return
      }
      this.loadLevel(this.level + 1)
      this.player.setPosition(40, 320).setVelocity(0, 0)
      this.cameras.main.centerOn(0, H / 2)
      this.passing = false
    })
  }

  update(_t: number, delta: number) {
    /* 背景异步加载期间 player/current 尚未创建，跳过本帧逻辑 */
    if (!this.player || !this.current) return
    this.jumpCd = Math.max(0, this.jumpCd - delta)
    this.hurtCd = Math.max(0, this.hurtCd - delta)
    const kb = this.input.keyboard!
    const left = this.touchLeft || kb.addKey('A').isDown || this.input.keyboard!.addKey('LEFT').isDown
    const right = this.touchRight || kb.addKey('D').isDown || this.input.keyboard!.addKey('RIGHT').isDown
    this.player.setVelocityX(left && !right ? -190 : right && !left ? 190 : 0)
    if (this.touchJump || kb.addKey('SPACE').isDown || kb.addKey('UP').isDown || kb.addKey('W').isDown) this.tryJump()
    /* 掉下平台 = 坠落死亡，损命重生（玩家半高12px，贴世界底边时 y≈408） */
    if (this.player.y > H - 16 && this.lives > 0) this.hurt()
    /* 长关卡的推进反馈：每变化 1% 才通知一次 React，避免每帧 setState */
    const pct = Math.round(Math.min(100, Math.max(0, this.player.x / this.current.width * 100)))
    if (pct !== this.lastProgress) { this.lastProgress = pct; bridge.onProgress(pct) }
  }
}

export default function Platformer() {
  const hostRef = useRef<HTMLDivElement>(null)
  const [score, setScore] = useState(0)
  const scoreRef = useRef(0)
  const [level, setLevel] = useState(1)
  const [layerInfo, setLayerInfo] = useState({ layer: 1, name: '草地平原', arch: '阶梯上升' })
  const [lives, setLives] = useState(3)
  const [progress, setProgress] = useState(0)
  const [win, setWin] = useState(false)

  useEffect(() => {
    document.title = '平台跳跃 — NICE.BLOG 2.0'
    bridge.onScore = (v: number) => { scoreRef.current = v; setScore(v) }
    bridge.onLevel = setLevel
    bridge.onLayer = (l, n, a) => setLayerInfo({ layer: l + 1, name: n, arch: a })
    bridge.onLives = setLives
    bridge.onProgress = setProgress
    bridge.onWin = () => { setWin(true); void submitScore('platformer', scoreRef.current) }
    bridge.onDead = () => { setWin(false); void submitScore('platformer', scoreRef.current) }
    const game = new Phaser.Game({
      type: Phaser.AUTO, width: W, height: H, parent: hostRef.current!,
      backgroundColor: '#0b0e14',
      physics: { default: 'arcade', arcade: { gravity: { x: 0, y: 0 }, debug: false } },
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: PlatformerScene,
    })
    ;(window as unknown as Record<string, unknown>).__pfGame = game
    return () => { game.destroy(true) }
  }, [])

  const restart = () => {
    try { localStorage.removeItem(LS_KEY) } catch (e) { /* 隐私模式忽略 */ }
    const g = (window as unknown as { __pfGame?: Phaser.Game }).__pfGame
    g?.scene.getScene('platformer')?.scene.restart()
    setWin(false); setLevel(1); setLives(3); setProgress(0)
  }

  const hold = (dir: 'l' | 'r' | 'j', down: boolean) => {
    const w = window as unknown as { __pfTouch?: (d: 'l' | 'r' | 'j', b: boolean) => void }
    w.__pfTouch?.(dir, down)
  }
  const padProps = (dir: 'l' | 'r' | 'j') => ({
    onPointerDown: (e: RPointerEvent<HTMLButtonElement>) => { e.preventDefault(); hold(dir, true) },
    onPointerUp: () => hold(dir, false),
    onPointerLeave: () => hold(dir, false),
    onPointerCancel: () => hold(dir, false),
  })

  return (
    <div className="platformer">
      <div className="gm-hud">
        <span>分数 <b className="mono">{score}</b></span>
        <span>第 <b className="mono">{layerInfo.layer}</b> 层 · {layerInfo.name}</span>
        <span>关卡 <b className="mono">{level}/{LEVEL_COUNT}</b></span>
        <span className="pf-arch">{layerInfo.arch}</span>
        <span className="gm-progress" title="本关推进进度"><i><i style={{ width: `${progress}%` }} /></i><b className="mono">{progress}%</b></span>
        <span>生命 <b className="mono">{'◆'.repeat(Math.max(lives, 0))}</b></span>
        {win && <span className="gm-chain">🏆 {LEVEL_COUNT} 关全通！</span>}
        <span className="gm-hud-ops"><button type="button" onClick={restart}>从第 1 关重来</button></span>
      </div>
      <div ref={hostRef} className="pf-host" />
      {/* 触屏虚拟键：仅触控设备显示 */}
      <div className="pf-pad">
        <div className="pf-dpad">
          <button type="button" className="pf-btn pf-l" {...padProps('l')} aria-label="向左">◀</button>
          <button type="button" className="pf-btn pf-r" {...padProps('r')} aria-label="向右">▶</button>
        </div>
        <button type="button" className="pf-btn pf-j" {...padProps('j')} aria-label="跳跃">⬆ 跳</button>
      </div>
      <p className="game-sub">←→/AD 移动，空格/↑ 跳跃；收集金币、躲开红色尖刺与悬吊木箱、抵达绿色旗帜过关。共 {LEVEL_COUNT} 关，{LAYER_COUNT} 层 × {LEVELS_PER_LAYER} 关：每层换地形高度带与配色，每关换结构原型（阶梯、波浪、断桥、蛇形、深井、螺旋…），路径长度、高低落差与障碍随关数递增。进度自动保存，下次接着玩。手机用屏幕左右键与跳跃键。</p>
    </div>
  )
}
