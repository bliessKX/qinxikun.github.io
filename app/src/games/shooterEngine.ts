/* 星河突击 · Phaser 场景引擎
 * 特效方案：程序化生成柔光贴图 + Phaser 粒子发射器 + ADD 叠加混合。
 * 激光/离子/等离子不是静态图，而是「弹体 + 发光光晕 + 拖尾粒子 + 命中爆散」，
 * 动态感与真实感远超贴图；按武器类型调色、调宽度、调粒子量，实现升级差异。
 */
import Phaser from 'phaser'
import {
  DIFFICULTIES, SHIPS, ENEMIES, BG_FILES, WEAPON_FX, COIN,
  loadSave, writeSave,
  type DifficultyKey, type ShipSkin, type EnemyType, type WeaponKey,
} from './shooterConfig'

export const W = 720, H = 480

export type GameMode = 'endless' | 'campaign'

/* React ↔ Phaser 桥 */
export const bridge = {
  onHud: (_d: HudData) => {},
  onGameOver: (_s: { score: number; wave: number; coins: number; reason: string }) => {},
  onLevelClear: (_level: number, _coins: number) => {},
  onVictory: (_coins: number) => {},
}

export type HudData = {
  mode: GameMode
  difficulty: DifficultyKey
  score: number
  wave: number
  level: number
  lives: number
  coins: number
  time: number
  ship: string
  kills: number
}

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')

/* ---------- 战机剪影绘制：按机型画真实感轮廓 ---------- */
function drawShip(g: Phaser.GameObjects.Graphics, shape: string, color: number, edge: number) {
  g.clear()
  g.fillStyle(color, 1)
  g.lineStyle(1.5, edge, 1)
  const P = (pts: number[][]) => {
    g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath()
    g.fillPath(); g.strokePath()
  }
  switch (shape) {
    case 'baidi': // 白帝：纯飞翼，菱形无尾
      P([[20, 6], [34, 20], [30, 30], [20, 26], [10, 30], [6, 20]])
      g.fillStyle(edge, 0.6); g.fillTriangle(20, 8, 24, 22, 16, 22)
      break
    case 'anjian': // 暗剑：三角翼 + 边条
      P([[20, 4], [32, 22], [26, 30], [20, 24], [14, 30], [8, 22]])
      g.fillStyle(edge, 0.7); g.fillRect(18, 12, 4, 10)
      break
    case 'j20': // 歼20：鸭式布局，主翼+小鸭翼
      P([[20, 4], [28, 20], [34, 28], [22, 24], [18, 24], [6, 28], [12, 20]])
      g.fillStyle(edge, 0.8); g.fillTriangle(8, 18, 14, 16, 12, 22)
      break
    case 'phantom': // 幻影：大三角翼
      P([[20, 4], [36, 28], [20, 22], [4, 28]])
      g.fillStyle(edge, 0.7); g.fillTriangle(20, 8, 24, 20, 16, 20)
      break
    case 'vanguard': // 先锋：重型宽体
      P([[20, 4], [30, 16], [34, 30], [20, 24], [6, 30], [10, 16]])
      g.fillStyle(edge, 0.7); g.fillRect(17, 10, 6, 12)
      break
    case 'wing': // 天翼：细长飞翼
      P([[20, 6], [38, 24], [20, 20], [2, 24]])
      g.fillStyle(edge, 0.8); g.fillRect(18, 12, 4, 8)
      break
    case 'spear': // 矛尖：尖锥 + 后掠翼
      P([[20, 2], [26, 18], [36, 30], [20, 22], [4, 30], [14, 18]])
      g.fillStyle(edge, 0.9); g.fillTriangle(20, 4, 23, 18, 17, 18)
      break
    default: // falcon 猎隼
      P([[18, 2], [34, 28], [20, 22], [6, 28]])
      g.fillStyle(edge, 0.8); g.fillRect(16, 14, 4, 8)
  }
  // 座舱高光
  g.fillStyle(0xffffff, 0.85); g.fillCircle(20, 12, 2)
}

function drawEnemy(g: Phaser.GameObjects.Graphics, type: EnemyType) {
  g.clear()
  const c = type.color, e = type.edge
  g.fillStyle(c, 1); g.lineStyle(1.2, e, 1)
  const P = (pts: number[][]) => {
    g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath()
    g.fillPath(); g.strokePath()
  }
  if (type.key === 'scout') {
    P([[16, 26], [0, 6], [8, 10], [16, 2], [24, 10], [32, 6]])
  } else if (type.key === 'interceptor') {
    P([[16, 28], [2, 4], [10, 12], [16, 2], [22, 12], [30, 4]])
    g.fillStyle(e, 0.8); g.fillTriangle(16, 8, 20, 18, 12, 18)
  } else if (type.key === 'bomber') {
    P([[16, 30], [0, 8], [6, 16], [16, 4], [26, 16], [32, 8]])
    g.fillStyle(e, 0.7); g.fillRect(4, 12, 24, 4)
  } else {
    // 母舰：菱形主体 + 侧翼
    P([[16, 30], [2, 10], [10, 14], [16, 2], [22, 14], [30, 10]])
    g.fillStyle(e, 0.6); g.fillRect(2, 14, 28, 6)
    g.fillStyle(0xffffff, 0.8); g.fillCircle(16, 12, 3)
  }
}

/* ---------- 程序化生成柔光/光束贴图 ---------- */
function makeFxTextures(scene: Phaser.Scene) {
  if (scene.textures.exists('glow')) return
  // 星尘（前景星点）
  const sg = scene.add.graphics()
  sg.fillStyle(0xffffff, 0.85); sg.fillRect(0, 0, 2, 2)
  sg.generateTexture('star', 2, 2)
  sg.clear()
  // 弹体（武器发光叠加在其上；白底便于 setTint 染色）
  sg.fillStyle(0xffffff, 1); sg.fillRect(0, 0, 4, 14)
  sg.generateTexture('bullet', 4, 14)
  sg.clear()
  sg.fillStyle(0xffffff, 1); sg.fillRect(0, 0, 4, 12)
  sg.generateTexture('ebullet', 4, 12)
  sg.destroy()
  // 柔光圆点：径向渐变（用多层半透明圆模拟）
  const gg = scene.add.graphics()
  for (let i = 12; i > 0; i--) {
    gg.fillStyle(0xffffff, 0.055)
    gg.fillCircle(16, 16, i * 1.3)
  }
  gg.generateTexture('glow', 32, 32)
  gg.clear()
  // 火花：细长条
  gg.fillStyle(0xffffff, 0.9); gg.fillRect(0, 0, 2, 8)
  gg.generateTexture('spark', 2, 8)
  gg.clear()
  // 冲击波环
  gg.lineStyle(2, 0xffffff, 0.9); gg.strokeCircle(24, 24, 20)
  gg.lineStyle(1, 0xffffff, 0.4); gg.strokeCircle(24, 24, 15)
  gg.generateTexture('ring', 48, 48)
  gg.destroy()
}

export class ShooterScene extends Phaser.Scene {
  mode: GameMode = 'endless'
  difficulty: DifficultyKey = 'normal'
  ship!: ShipSkin
  save = loadSave()

  player!: Phaser.Physics.Arcade.Image
  bullets!: Phaser.Physics.Arcade.Group
  ebullets!: Phaser.Physics.Arcade.Group
  enemies!: Phaser.Physics.Arcade.Group
  stars!: Phaser.GameObjects.Image[]
  bg!: Phaser.GameObjects.Image
  cursors!: Phaser.Types.Input.Keyboard.CursorKeys

  score = 0
  lives = 3
  wave = 1
  level = 1
  kills = 0
  sessionCoins = 0
  elapsed = 0
  canFire = 0
  enemyDir = 1
  enemySpeed = 40
  fireCd = 900
  nextFire = 0
  nextDive = 0
  running = false
  infoText!: Phaser.GameObjects.Text
  bannerText!: Phaser.GameObjects.Text
  toastText!: Phaser.GameObjects.Text

  constructor() { super('shooter') }

  init(data: { mode?: GameMode; difficulty?: DifficultyKey }) {
    this.mode = data.mode || 'endless'
    this.difficulty = data.difficulty || 'normal'
  }

  create() {
    makeFxTextures(this)
    this.save = loadSave()
    this.ship = SHIPS.find(s => s.id === this.save.equipped) || SHIPS[0]
    const D = DIFFICULTIES.find(d => d.key === this.difficulty) || DIFFICULTIES[1]

    this.score = 0; this.lives = 3; this.wave = 1
    this.level = this.mode === 'campaign' ? this.save.maxLevel : 1
    this.kills = 0; this.sessionCoins = 0; this.elapsed = 0
    this.enemyDir = 1; this.enemySpeed = 40 * D.speed
    this.fireCd = 900 * D.fireCd
    this.running = false

    // 背景图：按关卡/难度切换
    const bgIdx = this.mode === 'campaign'
      ? (this.level - 1) % BG_FILES.length
      : Math.min(DIFFICULTIES.indexOf(D), BG_FILES.length - 1)
    if (!this.textures.exists('bg0')) {
      BG_FILES.forEach((f, i) => this.load.image('bg' + i, `${import.meta.env.BASE_URL}bg/shooter/${f}`))
      this.load.once('complete', () => this.setupScene(bgIdx))
      this.load.start()
      return
    }
    this.setupScene(bgIdx)
  }

  setupScene(bgIdx: number) {
    // 主题背景
    this.bg = this.add.image(W / 2, H / 2, 'bg' + bgIdx)
      .setDisplaySize(W, H).setDepth(-30)
    this.add.rectangle(W / 2, H / 2, W, H, 0x050810, 0.32).setDepth(-29)

    // 星尘前景
    this.stars = []
    for (let i = 0; i < 70; i++) {
      const s = this.add.image(Math.random() * W, Math.random() * H, 'star')
        .setAlpha(0.3 + Math.random() * 0.5).setDepth(-20)
      this.stars.push(s)
    }

    // 玩家战机纹理（按皮肤）
    if (!this.textures.exists('ship-' + this.ship.id)) {
      const g = this.add.graphics()
      drawShip(g, this.ship.shape, this.ship.color, this.ship.edge)
      g.generateTexture('ship-' + this.ship.id, 40, 32)
      g.destroy()
    }
    this.player = this.physics.add.image(W / 2, H - 50, 'ship-' + this.ship.id)
      .setDamping(true).setDrag(0.88).setCollideWorldBounds(true)

    // 敌机纹理（按种类，全部预生成）
    ENEMIES.forEach(e => {
      if (!this.textures.exists('e-' + e.key)) {
        const g = this.add.graphics()
        drawEnemy(g, e)
        g.generateTexture('e-' + e.key, 32, 32)
        g.destroy()
      }
    })

    this.bullets = this.physics.add.group({ classType: Phaser.Physics.Arcade.Image, maxSize: 80 })
    this.ebullets = this.physics.add.group({ classType: Phaser.Physics.Arcade.Image, maxSize: 120 })
    this.enemies = this.physics.add.group()

    this.cursors = this.input.keyboard!.createCursorKeys()
    this.infoText = this.add.text(12, 10, '', {
      fontFamily: 'Consolas, monospace', fontSize: '13px', color: '#e8e3d8',
      backgroundColor: '#050810aa', padding: { x: 6, y: 4 },
    }).setDepth(60)
    this.bannerText = this.add.text(W / 2, H / 2 - 30, '', {
      fontFamily: 'Consolas, monospace', fontSize: '26px', color: hex(this.ship.glow), align: 'center',
    }).setOrigin(0.5).setDepth(70)
    this.toastText = this.add.text(W / 2, 56, '', {
      fontFamily: 'Consolas, monospace', fontSize: '16px', color: '#ffd06a',
    }).setOrigin(0.5).setDepth(70).setAlpha(0)

    this.showBanner(
      this.mode === 'endless' ? '无限模式' : `第 ${this.level} 关`,
      `${DIFFICULTIES.find(d => d.key === this.difficulty)!.name} · ${this.ship.name} · 空格/点击开始`)

    this.input.keyboard!.on('keydown-SPACE', () => this.startOrRestart())
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (!this.running) { this.startOrRestart(); return }
      // 商店区域点击由 React 处理，这里只处理游戏内
      if (p.y < H) this.tryFire()
    })

    // 碰撞
    this.physics.add.overlap(this.bullets, this.enemies, (_b, eObj) => {
      const b = _b as Phaser.Physics.Arcade.Image
      const e = eObj as Phaser.Physics.Arcade.Image
      if (!e.active || !b.active) return
      const type = ENEMIES.find(t => 'e-' + t.key === e.texture.key) || ENEMIES[0]
      const dmg = (b.getData('dmg') as number) || 1
      const hp = (e.getData('hp') as number) || type.hp
      b.destroy()
      if (hp <= dmg) {
        this.killEnemy(e, type)
      } else {
        e.setData('hp', hp - dmg)
        this.hitFx(e.x, e.y, type.glow, 4)
        e.setTintFill(0xffffff)
        this.time.delayedCall(60, () => e.active && e.clearTint())
      }
    })
    const hitPlayer = () => this.hitPlayer()
    this.physics.add.overlap(this.player, this.ebullets, (_p, bObj) => {
      const b = bObj as Phaser.Physics.Arcade.Image
      if (!b.active) return
      b.destroy(); hitPlayer()
    })
    this.physics.add.overlap(this.player, this.enemies, (_p, eObj) => {
      const e = eObj as Phaser.Physics.Arcade.Image
      if (!e.active) return
      e.destroy(); hitPlayer()
    })

    this.spawnWave()
    this.emitHud()
  }

  startOrRestart() {
    if (this.running) return
    if (this.lives <= 0) { this.scene.restart(); return }
    this.running = true
    this.bannerText.setVisible(false)
  }

  showBanner(title: string, sub: string) {
    this.bannerText.setText(`${title}\n${sub}`).setVisible(true)
  }

  toast(msg: string) {
    this.toastText.setText(msg).setAlpha(1)
    this.tweens.add({ targets: this.toastText, alpha: 0, delay: 900, duration: 500 })
  }

  /* ---------- 特效系统 ---------- */
  makeGlow(x: number, y: number, color: number, scale: number, life = 260) {
    const g = this.add.image(x, y, 'glow').setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setScale(scale).setDepth(15)
    this.tweens.add({ targets: g, scale: scale * 2.2, alpha: 0, duration: life, onComplete: () => g.destroy() })
  }

  /** 弹道拖尾：沿子弹路径发射柔光粒子 */
  bulletFx(x: number, y: number, fx: typeof WEAPON_FX[WeaponKey]) {
    const p = this.add.image(x, y, 'glow').setTint(fx.glow)
      .setBlendMode(Phaser.BlendModes.ADD).setScale(fx.width / 12).setAlpha(0.6).setDepth(8)
    this.tweens.add({ targets: p, alpha: 0, scale: 0.1, duration: 180, onComplete: () => p.destroy() })
  }

  /** 命中爆散：火花粒子 + 光晕 + 冲击环 */
  hitFx(x: number, y: number, color: number, count: number) {
    this.makeGlow(x, y, color, 0.8, 200)
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const sp = 40 + Math.random() * 90
      const s = this.add.image(x, y, 'spark').setTint(color)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(18)
      s.setRotation(a + Math.PI / 2)
      this.tweens.add({
        targets: s, x: x + Math.cos(a) * sp * 0.4, y: y + Math.sin(a) * sp * 0.4,
        alpha: 0, scale: 0.2, duration: 220 + Math.random() * 160,
        onComplete: () => s.destroy(),
      })
    }
  }

  /** 击毁爆炸：多层光晕 + 冲击波 + 大量火花 */
  explodeFx(x: number, y: number, color: number, glow: number, big: boolean) {
    const s = big ? 1.8 : 1
    this.makeGlow(x, y, glow, 1.6 * s, 420)
    this.makeGlow(x, y, 0xffffff, 0.9 * s, 200)
    const ring = this.add.image(x, y, 'ring').setTint(color)
      .setBlendMode(Phaser.BlendModes.ADD).setScale(0.3 * s).setDepth(17)
    this.tweens.add({ targets: ring, scale: 2.6 * s, alpha: 0, duration: 380, onComplete: () => ring.destroy() })
    for (let i = 0; i < (big ? 26 : 14); i++) {
      const a = Math.random() * Math.PI * 2
      const r = (30 + Math.random() * 110) * s
      const spark = this.add.image(x, y, 'spark').setTint(i % 3 ? color : 0xffffff)
        .setBlendMode(Phaser.BlendModes.ADD).setDepth(18)
      spark.setRotation(a + Math.PI / 2)
      this.tweens.add({
        targets: spark, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r,
        alpha: 0, scale: 0.1, duration: 300 + Math.random() * 350,
        ease: 'Cubic.easeOut', onComplete: () => spark.destroy(),
      })
    }
  }

  /* ---------- 射击 ---------- */
  tryFire() {
    if (!this.running || this.canFire > 0) return
    this.canFire = this.ship.fireRate
    const fx = WEAPON_FX[this.ship.weapon]
    const n = this.ship.bullets
    for (let i = 0; i < n; i++) {
      const offset = n === 1 ? 0 : (i - (n - 1) / 2) * 11
      const b = this.bullets.get(this.player.x + offset, this.player.y - 16, 'bullet') as Phaser.Physics.Arcade.Image
      if (!b) continue
      b.setActive(true).setVisible(true).setTexture('bullet')
        .setDisplaySize(fx.width, fx.len).setTint(fx.color)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setData('dmg', this.ship.damage)
      b.setVelocityY(-(560 + (this.ship.weapon === 'nova' ? 120 : 0)))
      if (n > 1) b.setVelocityX(offset * 1.2)
      this.bulletFx(b.x, b.y, fx)
    }
    this.makeGlow(this.player.x, this.player.y - 14, fx.glow, 0.45, 120)
  }

  /* ---------- 敌机 ---------- */
  currentEnemyType(): EnemyType {
    const D = DIFFICULTIES.find(d => d.key === this.difficulty)!
    // 无限模式按存活秒数、闯关按关卡解锁更高级敌机
    const progress = this.mode === 'endless' ? this.elapsed : (this.level - 1) * 45
    let pool = ENEMIES.filter(e => progress >= (this.mode === 'endless' ? e.minSeconds : e.minLevel * 20))
    if (!pool.length) pool = [ENEMIES[0]]
    // 越往后越倾向高级机
    const idx = Math.min(pool.length - 1, Math.floor(Math.random() * (1 + progress / 90)))
    return pool[idx]
  }

  spawnWave() {
    const D = DIFFICULTIES.find(d => d.key === this.difficulty)!
    const rows = Math.min(2 + Math.floor(this.wave / 2), 4)
    const cols = 8
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const type = this.currentEnemyType()
        const e = this.enemies.create(80 + c * 72, 70 + r * 52, 'e-' + type.key) as Phaser.Physics.Arcade.Image
        e.setData('hp', type.hp * D.hp)
        e.setData('type', type.key)
        // 无限模式：时间越长敌机越大
        const grow = this.mode === 'endless' ? 1 + Math.min(1.6, this.elapsed / 180) : 1 + (this.level - 1) * 0.06
        e.setScale(type.scale * D.scale * grow)
        e.setData('row', r)
      }
    }
    this.enemySpeed = (40 + this.wave * 8 + (this.mode === 'endless' ? this.elapsed * 0.12 : 0)) * D.speed
    this.fireCd = Math.max(260, (900 - this.wave * 70) * D.fireCd)
  }

  killEnemy(e: Phaser.Physics.Arcade.Image, type: EnemyType) {
    const D = DIFFICULTIES.find(d => d.key === this.difficulty)!
    const pts = Math.round(type.score * D.scoreMul)
    this.addScore(pts)
    this.kills++
    const coin = type.key === 'carrier' ? COIN.perCarrier : type.key === 'bomber' ? COIN.perBomber : COIN.perKill
    this.sessionCoins += coin
    this.explodeFx(e.x, e.y, type.color, type.glow, type.key === 'carrier' || type.key === 'bomber')
    e.destroy()
    if (this.enemies.countActive() === 0) this.waveClear()
  }

  addScore(n: number) {
    this.score += n
    this.emitHud()
  }

  waveClear() {
    this.wave++
    if (this.mode === 'campaign') {
      const reward = COIN.waveClear + this.level * 5
      this.sessionCoins += reward
      this.toast(`编队全灭 +${reward} 金币`)
      // 每 5 波算一关
      if (this.wave % 5 === 0) {
        this.level++
        const bonus = COIN.levelClear
        this.sessionCoins += bonus
        this.save = loadSave()
        this.save.coins += this.sessionCoins
        this.save.maxLevel = Math.max(this.save.maxLevel, this.level)
        writeSave(this.save)
        bridge.onLevelClear(this.level - 1, this.sessionCoins)
        this.toast(`通关奖励 +${bonus} 金币！`)
        this.running = false
        this.showBanner(`第 ${this.level - 1} 关通过`, `+${this.sessionCoins} 金币 · 空格继续`)
        this.time.delayedCall(800, () => { this.spawnWave(); this.emitHud() })
        return
      }
    } else {
      this.toast(`第 ${this.wave} 波清除`)
    }
    this.running = false
    this.showBanner(`WAVE ${this.wave}`, '空格继续')
    this.time.delayedCall(600, () => { this.spawnWave(); this.emitHud() })
  }

  hitPlayer() {
    if (!this.running || this.lives <= 0) return
    this.lives--
    this.updateHud()
    this.cameras.main.shake(150, 0.012)
    this.explodeFx(this.player.x, this.player.y, 0xe06c60, 0xff6a5a, true)
    if (this.lives <= 0) this.gameOver('战机被击毁')
  }

  gameOver(reason: string) {
    this.running = false
    this.player.setActive(false).setVisible(false)
    this.save = loadSave()
    const survival = this.mode === 'endless' ? Math.floor(this.elapsed / 60) * COIN.endlessPerMinute : 0
    const total = this.sessionCoins + survival
    this.save.coins += total
    if (this.mode === 'endless') this.save.bestEndless = Math.max(this.save.bestEndless, this.score)
    else this.save.bestLevel = Math.max(this.save.bestLevel, this.level - 1)
    writeSave(this.save)
    this.showBanner('GAME OVER', `${reason} · ${this.score} 分 · +${total} 金币`)
    bridge.onGameOver({ score: this.score, wave: this.wave, coins: total, reason })
  }

  updateHud() { this.emitHud() }

  emitHud() {
    bridge.onHud({
      mode: this.mode, difficulty: this.difficulty,
      score: this.score, wave: this.wave, level: this.level,
      lives: this.lives, coins: this.save.coins + this.sessionCoins,
      time: this.elapsed, ship: this.ship.name, kills: this.kills,
    })
  }

  update(_t: number, delta: number) {
    // 星尘飘动
    this.stars?.forEach(s => {
      s.y += (14 + s.alpha * 42) * delta / 1000
      if (s.y > H) { s.y = 0; s.x = Math.random() * W }
    })
    if (!this.player || !this.running) { if (this.player) this.player.setVelocityX(0); return }

    this.elapsed += delta / 1000
    const D = DIFFICULTIES.find(d => d.key === this.difficulty)!
    // 无限模式：难度随时间线性叠加
    this.enemySpeed = (40 + this.wave * 8 + (this.mode === 'endless' ? this.elapsed * 0.12 : 0)) * D.speed
    this.fireCd = Math.max(220, (900 - this.wave * 70 - (this.mode === 'endless' ? this.elapsed * 3 : 0)) * D.fireCd)

    // 操控
    const kb = this.input.keyboard!
    const left = this.cursors.left.isDown || kb.addKey('A').isDown
    const right = this.cursors.right.isDown || kb.addKey('D').isDown
    const ptr = this.input.activePointer
    if (ptr.isDown && ptr.worldX >= 0 && ptr.worldX <= W) {
      const targetX = Phaser.Math.Clamp(ptr.worldX, 24, W - 24)
      this.player.setVelocityX(Phaser.Math.Clamp((targetX - this.player.x) * 9, -460, 460))
    } else if (left) this.player.setVelocityX(this.player.body.velocity.x - delta * 2)
    else if (right) this.player.setVelocityX(this.player.body.velocity.x + delta * 2)
    else this.player.setVelocityX(0)
    this.player.x = Phaser.Math.Clamp(this.player.x, 24, W - 24)

    // 射击
    this.canFire -= delta
    if ((this.cursors.space.isDown || this.input.activePointer.isDown) && this.canFire <= 0) this.tryFire()

    this.bullets.children.each((s) => {
      const b = s as Phaser.Physics.Arcade.Image
      if (b.active && b.y < -30) b.destroy()
      return true
    })
    this.ebullets.children.each((s) => {
      const b = s as Phaser.Physics.Arcade.Image
      if (b.active && b.y > H + 30) b.destroy()
      return true
    })

    // 敌机编队
    let minX = W, maxX = 0
    const actives: Phaser.Physics.Arcade.Image[] = []
    this.enemies.children.each((s) => {
      const e = s as Phaser.Physics.Arcade.Image
      if (e.active) { actives.push(e); minX = Math.min(minX, e.x); maxX = Math.max(maxX, e.x) }
      return true
    })
    if (actives.length) {
      if (maxX > W - 30 && this.enemyDir > 0) this.enemyDir = -1
      if (minX < 30 && this.enemyDir < 0) this.enemyDir = 1
      for (const e of actives) e.x += this.enemyDir * this.enemySpeed * delta / 1000

      this.nextFire -= delta
      if (this.nextFire <= 0) {
        this.nextFire = this.fireCd
        const shooter = actives[Phaser.Math.Between(0, actives.length - 1)]
        const b = this.ebullets.get(shooter.x, shooter.y + 14, 'ebullet') as Phaser.Physics.Arcade.Image
        if (b) {
          b.setActive(true).setVisible(true).setTint(0xff6a5a).setBlendMode(Phaser.BlendModes.ADD)
          this.physics.moveTo(b, this.player.x, this.player.y + 300, 260 * D.bulletSpeed)
          this.makeGlow(shooter.x, shooter.y + 12, 0xff6a5a, 0.3, 140)
        }
      }

      // 俯冲机
      this.nextDive -= delta
      if (this.nextDive <= 0 && actives.length > 4) {
        this.nextDive = Math.max(900, 3200 - this.wave * 160 - (this.mode === 'endless' ? this.elapsed * 4 : 0))
        const diver = actives[Phaser.Math.Between(0, actives.length - 1)]
        this.physics.moveTo(diver, this.player.x, this.player.y, (150 + this.wave * 12) * D.speed)
        this.tweens.add({ targets: diver, angle: 180, duration: 400 })
        this.time.delayedCall(2600, () => {
          if (diver.active && diver.y < H) { diver.y = 60; diver.x = Phaser.Math.Between(40, W - 40); diver.setAngle(0) }
        })
      }
      for (const e of actives) if (e.y > H - 70) { e.destroy(); this.hitPlayer() }
    }

    // HUD 每秒刷新一次即可
    if (Math.floor(this.elapsed) !== Math.floor(this.elapsed - delta / 1000)) this.emitHud()
  }
}
