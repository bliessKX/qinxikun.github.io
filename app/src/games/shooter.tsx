import { useEffect, useRef, useState } from 'react'
import Phaser from 'phaser'
import { submitScore } from '../lib/leaderboard'
import { ShooterScene, bridge, W, H, type GameMode, type HudData } from './shooterEngine'
import {
  DIFFICULTIES, SHIPS, ENEMIES, COIN,
  loadSave, writeSave,
  type DifficultyKey, type SaveData,
} from './shooterConfig'

/** 星河突击 —— 双模式太空射击
 *  无限模式：敌机/伤害随时间叠加增大；闯关模式：关卡递进难度提升。
 *  击败敌机/通关得金币，商店购买战机皮肤，进度存 localStorage。
 */

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')

const DEFAULT_HUD: HudData = {
  mode: 'endless', difficulty: 'normal', score: 0, wave: 1, level: 1,
  lives: 3, coins: 0, time: 0, ship: '猎隼', kills: 0,
}

export default function Shooter() {
  const hostRef = useRef<HTMLDivElement>(null)
  const gameRef = useRef<Phaser.Game | null>(null)
  const [hud, setHud] = useState<HudData>(DEFAULT_HUD)
  const [mode, setMode] = useState<GameMode>('endless')
  const [difficulty, setDifficulty] = useState<DifficultyKey>('normal')
  const [save, setSave] = useState<SaveData>(() => loadSave())
  const [shopOpen, setShopOpen] = useState(false)
  const [result, setResult] = useState<{ score: number; wave: number; coins: number; reason: string } | null>(null)
  const [notice, setNotice] = useState('')

  // Phaser 实例只创建一次；模式/难度通过 scene.restart(data) 切换
  useEffect(() => {
    document.title = '星河突击 — NICE.BLOG 2.0'
    bridge.onHud = (d) => setHud(d)
    bridge.onGameOver = (r) => { setResult(r); void submitScore('shooter', r.score) }
    bridge.onLevelClear = (lv, coins) => setNotice(`第 ${lv} 关通过！+${coins} 金币`)
    bridge.onVictory = () => setNotice('全部关卡通关！')
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      width: W, height: H,
      parent: hostRef.current!,
      backgroundColor: '#050810',
      physics: { default: 'arcade', arcade: { debug: false } },
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
      scene: ShooterScene,
    })
    gameRef.current = game
    ;(window as unknown as Record<string, unknown>).__shooterGame = game
    return () => { game.destroy(true); gameRef.current = null }
  }, [])

  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(''), 3200); return () => clearTimeout(t) } }, [notice])

  const restart = (m: GameMode = mode, d: DifficultyKey = difficulty) => {
    setMode(m); setDifficulty(d); setResult(null)
    const game = gameRef.current
    if (!game) return
    const scene = game.scene.getScene('shooter') as ShooterScene
    if (scene) {
      scene.scene.restart({ mode: m, difficulty: d })
    }
  }

  const buy = (id: string) => {
    const ship = SHIPS.find(s => s.id === id)!
    const cur = loadSave()
    if (cur.owned.includes(id)) {
      // 已拥有 → 装备
      cur.equipped = id; writeSave(cur); setSave(cur)
      setNotice(`已装备「${ship.name}」`)
      restart()
      return
    }
    if (cur.coins < ship.price) { setNotice(`金币不足：还差 ${ship.price - cur.coins}`); return }
    cur.coins -= ship.price
    cur.owned.push(id)
    cur.equipped = id
    writeSave(cur); setSave(cur)
    setNotice(`购买并装备「${ship.name}」成功！`)
    restart()
  }

  const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
  const D = DIFFICULTIES.find(d => d.key === difficulty)!
  const equipped = SHIPS.find(s => s.id === save.equipped) || SHIPS[0]

  return (
    <div className="shooter">
      <div className="shooter-toolbar">
        <div className="seg" role="group" aria-label="游戏模式">
          <button className={mode === 'endless' ? 'on' : ''} onClick={() => restart('endless', difficulty)}>∞ 无限模式</button>
          <button className={mode === 'campaign' ? 'on' : ''} onClick={() => restart('campaign', difficulty)}>🏁 闯关模式</button>
        </div>
        <div className="seg" role="group" aria-label="难度">
          {DIFFICULTIES.map(d => (
            <button key={d.key} className={difficulty === d.key ? 'on' : ''}
              onClick={() => restart(mode, d.key)} title={d.desc}>{d.name}</button>
          ))}
        </div>
        <div className="shooter-coins">🪙 <b>{hud.coins}</b></div>
        <button className="btn" onClick={() => {
          if (!shopOpen) setSave(loadSave()) // 打开时同步最新金币/皮肤（可能刚结算写入）
          setShopOpen(v => !v)
        }}>🔧 机库商店</button>
        <button className="btn" onClick={() => restart()}>↻ 重开</button>
      </div>

      <div ref={hostRef} className="shooter-host" />

      <div className="shooter-hud mono">
        <span>得分 <b>{String(hud.score).padStart(6, '0')}</b></span>
        <span>{mode === 'campaign' ? `第 ${hud.level} 关` : `波次 ${hud.wave}`}</span>
        <span>击落 <b>{hud.kills}</b></span>
        <span>时间 <b>{fmtTime(hud.time)}</b></span>
        <span>生命 <b className="shooter-lives">{'◆'.repeat(Math.max(0, hud.lives))}</b></span>
        <span className="shooter-ship-tag">座驾 {hud.ship}</span>
      </div>

      {mode === 'endless' && (
        <p className="mono muted gm-tip">无限模式：敌机随时间变大变强、弹幕越来越密。每存活 1 分钟 +{COIN.endlessPerMinute} 金币。</p>
      )}
      {mode === 'campaign' && (
        <p className="mono muted gm-tip">闯关模式：每 5 波通过一关，关卡越高敌机越强。通关 +{COIN.levelClear} 金币。</p>
      )}

      {result && (
        <div className="shooter-result">
          <b>GAME OVER</b>
          <span>{result.reason} · {result.score} 分 · 获得 {result.coins} 金币</span>
          <button className="btn" onClick={() => restart()}>再来一局</button>
        </div>
      )}
      {notice && <div className="shooter-notice">{notice}</div>}

      {shopOpen && (
        <div className="shop-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShopOpen(false) }}>
          <div className="shop-panel">
            <div className="shop-head">
              <div>
                <h2>机库商店</h2>
                <p className="mono muted">金币购买战机皮肤 · 每款有独立武器与攻击特效 · 进度自动保存</p>
              </div>
              <div className="shop-wallet">🪙 <b>{save.coins}</b></div>
              <button className="btn" onClick={() => setShopOpen(false)}>关闭</button>
            </div>
            <div className="shop-grid">
              {SHIPS.map(s => {
                const owned = save.owned.includes(s.id)
                const equippedNow = save.equipped === s.id
                const fx = s.weapon
                return (
                  <div key={s.id} className={'shop-card' + (equippedNow ? ' equipped' : '')}>
                    <div className="shop-ship-art" style={{
                      background: `radial-gradient(circle at 50% 40%, ${hex(s.glow)}33, transparent 70%)`,
                    }}>
                      <svg viewBox="0 0 40 32" width="72" height="58" aria-hidden="true">
                        <polygon points={
                          s.shape === 'baidi' ? '20,6 34,20 30,30 20,26 10,30 6,20' :
                          s.shape === 'anjian' ? '20,4 32,22 26,30 20,24 14,30 8,22' :
                          s.shape === 'j20' ? '20,4 28,20 34,28 22,24 18,24 6,28 12,20' :
                          s.shape === 'phantom' ? '20,4 36,28 20,22 4,28' :
                          s.shape === 'vanguard' ? '20,4 30,16 34,30 20,24 6,30 10,16' :
                          s.shape === 'wing' ? '20,6 38,24 20,20 2,24' :
                          s.shape === 'spear' ? '20,2 26,18 36,30 20,22 4,30 14,18' :
                          '18,2 34,28 20,22 6,28'
                        } fill={hex(s.color)} stroke={hex(s.edge)} strokeWidth="1.2" />
                        <circle cx="20" cy="12" r="2" fill="#fff" opacity=".85" />
                      </svg>
                    </div>
                    <div className="shop-card-body">
                      <div className="shop-name">
                        <b>{s.name}</b>
                        {s.tag && <span className="shop-tag">{s.tag}</span>}
                      </div>
                      <p>{s.desc}</p>
                      <div className="shop-stats mono">
                        <span>武器 {fx.toUpperCase()}</span>
                        <span>伤害 {s.damage}</span>
                        <span>弹道 {s.bullets}</span>
                        <span>射速 {s.fireRate}ms</span>
                      </div>
                      <button className={'btn shop-buy' + (owned ? ' owned' : '')}
                        disabled={!owned && save.coins < s.price}
                        onClick={() => buy(s.id)}>
                        {equippedNow ? '✓ 使用中' : owned ? '装备' : `🪙 ${s.price} 购买`}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="shop-enemies mono">
              <b>敌机图鉴</b>：
              {ENEMIES.map(e => <span key={e.key} style={{ color: hex(e.edge) }}>
                {e.name}({e.minLevel}关/{e.minSeconds}秒) ·
              </span>)}
              <span>难度倍率 {D.name} ×{D.scoreMul}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
