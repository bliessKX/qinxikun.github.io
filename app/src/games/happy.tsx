import { useCallback, useEffect, useRef, useState } from 'react'
import { submitScore } from '../lib/leaderboard'

/* 开心消消乐（动物图片版）—— 原生 JS + CSS。
 * 与旧版消消乐同一套「交换三消 + 级联下落」逻辑，但把纯色块换成动物 emoji 图片，
 * 凑成三个相同动物即可消除，连锁下落翻倍计分。零资源、断网可玩。 */

const COLS = 8, ROWS = 8, KINDS = 6
const MOVES = 30, TARGET = 1500
const ANIMALS = ['🐱', '🐶', '🐰', '🐼', '🐯', '🐸']

interface Tile { id: number; kind: number; row: number; col: number }

let uid = 1
const nextId = () => uid++
const rnd = () => Math.floor(Math.random() * KINDS)
const keyOf = (t: { row: number; col: number }) => t.row * COLS + t.col

/** 生成不含初始三连的满盘。 */
function newTiles(): Tile[] {
  const tiles: Tile[] = []
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    let kind = rnd()
    for (let guard = 0; guard < 20; guard++) {
      const h2 = tiles.find((t) => t.row === r && t.col === c - 1 && t.kind === kind)
        && tiles.find((t) => t.row === r && t.col === c - 2 && t.kind === kind)
      const v2 = tiles.find((t) => t.row === r - 1 && t.col === c && t.kind === kind)
        && tiles.find((t) => t.row === r - 2 && t.col === c && t.kind === kind)
      if (!h2 && !v2) break
      kind = rnd()
    }
    tiles.push({ id: nextId(), kind, row: r, col: c })
  }
  return tiles
}

/** 找出所有 ≥3 连的组，返回命中的 tile id 集合。 */
function findMatches(tiles: Tile[]): Set<number> {
  const grid = new Map<number, Tile>()
  tiles.forEach((t) => grid.set(keyOf(t), t))
  const hit = new Set<number>()
  for (let r = 0; r < ROWS; r++) {
    let run = 1
    for (let c = 1; c <= COLS; c++) {
      const prev = grid.get(r * COLS + c - 1)
      const cur = c < COLS ? grid.get(r * COLS + c) : undefined
      if (prev && cur && prev.kind === cur.kind) run++
      else {
        if (run >= 3) for (let k = c - run; k < c; k++) hit.add(grid.get(r * COLS + k)!.id)
        run = 1
      }
    }
  }
  for (let c = 0; c < COLS; c++) {
    let run = 1
    for (let r = 1; r <= ROWS; r++) {
      const prev = grid.get((r - 1) * COLS + c)
      const cur = r < ROWS ? grid.get(r * COLS + c) : undefined
      if (prev && cur && prev.kind === cur.kind) run++
      else {
        if (run >= 3) for (let k = r - run; k < r; k++) hit.add(grid.get(k * COLS + c)!.id)
        run = 1
      }
    }
  }
  return hit
}

const adjacent = (a: Tile, b: Tile) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1

/** 死局检测：存在一次交换使得 findMatches 非空。 */
function hasAnyMove(tiles: Tile[]): boolean {
  const grid = new Map<number, Tile>()
  tiles.forEach((t) => grid.set(keyOf(t), t))
  for (const t of tiles) {
    for (const [dr, dc] of [[0, 1], [1, 0]] as const) {
      const other = grid.get((t.row + dr) * COLS + (t.col + dc))
      if (!other) continue
      const swapped = tiles.map((x) =>
        x.id === t.id ? { ...x, row: other.row, col: other.col }
          : x.id === other.id ? { ...x, row: t.row, col: t.col } : x)
      if (findMatches(swapped).size > 0) return true
    }
  }
  return false
}

const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms))

export default function Happy() {
  const [tiles, setTiles] = useState<Tile[]>(() => {
    for (let i = 0; i < 30; i++) { const t = newTiles(); if (hasAnyMove(t)) return t }
    return newTiles()
  })
  const [picked, setPicked] = useState<Tile | null>(null)
  const [popping, setPopping] = useState<Set<number>>(new Set())
  const [score, setScore] = useState(0)
  const scoreRef = useRef(0)
  const [moves, setMoves] = useState(MOVES)
  const [chain, setChain] = useState(0)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState<'' | 'win' | 'lose'>('')
  const [msg, setMsg] = useState('')
  const busyRef = useRef(false)
  const overRef = useRef(over); overRef.current = over
  const tilesRef = useRef(tiles); tilesRef.current = tiles
  const movesRef = useRef(moves); movesRef.current = moves
  const boardRef = useRef<HTMLDivElement>(null)
  const swipedAt = useRef(0)

  useEffect(() => { document.title = '开心消消乐 — NICE.BLOG 2.0' }, [])

  /** 级联结算：爆闪 → 下落补块 → 再查，直到无消。返回本次结算总分。 */
  const resolve = useCallback(async (start: Tile[]): Promise<number> => {
    let current = start
    let n = 0
    let gained = 0
    for (;;) {
      const hit = findMatches(current)
      if (hit.size === 0) break
      n++
      setChain(n)
      setPopping(hit)
      await sleep(200)
      const gain = hit.size * 15 * n
      gained += gain
      setScore((prev) => { scoreRef.current = prev + gain; return scoreRef.current })
      current = current.filter((t) => !hit.has(t.id))
      const next: Tile[] = []
      for (let c = 0; c < COLS; c++) {
        const col = current.filter((t) => t.col === c).sort((a, b) => b.row - a.row)
        col.forEach((t, i) => { t.row = ROWS - 1 - i; next.push(t) })
        for (let r = col.length; r < ROWS; r++) {
          next.push({ id: nextId(), kind: rnd(), row: r - ROWS, col: c })
        }
      }
      current = next
      setTiles(current.map((t) => ({ ...t })))
      setPopping(new Set())
      await sleep(30)
      current = current.map((t) => (t.row < 0 ? { ...t, row: t.row + ROWS } : t))
      setTiles(current.map((t) => ({ ...t })))
      await sleep(180)
    }
    setChain(0)
    if (current.length === ROWS * COLS && !hasAnyMove(current)) {
      for (let i = 0; i < 20; i++) {
        const shuffled = current.map((t) => ({ ...t, kind: rnd() }))
        if (findMatches(shuffled).size === 0 && hasAnyMove(shuffled)) {
          setTiles(shuffled); setMsg('死局，已重排动物')
          setTimeout(() => setMsg(''), 1600)
          break
        }
      }
    }
    return gained
  }, [])

  /** 无状态依赖的交换：点选与滑动共用（经 ref 读最新盘面，不会读到过期状态） */
  const trySwap = (a: Tile, b: Tile) => {
    if (busyRef.current || overRef.current) return
    const revert = tilesRef.current.map((x) => ({ ...x }))
    const swapped = tilesRef.current.map((x) =>
      x.id === a.id ? { ...x, row: b.row, col: b.col } : x.id === b.id ? { ...x, row: a.row, col: a.col } : x)
    setPicked(null)
    if (findMatches(swapped).size === 0) {
      busyRef.current = true; setBusy(true); setTiles(swapped)
      void (async () => {
        await sleep(160)
        setTiles(revert)
        busyRef.current = false; setBusy(false)
      })()
      return
    }
    const nextMoves = movesRef.current - 1
    setMoves(nextMoves)
    busyRef.current = true; setBusy(true); setTiles(swapped)
    void (async () => {
      await sleep(160)
      await resolve(swapped)
      busyRef.current = false; setBusy(false)
      if (scoreRef.current >= TARGET) { setOver('win'); void submitScore('happy', scoreRef.current) }
      else if (nextMoves <= 0) { setOver('lose'); void submitScore('happy', scoreRef.current) }
    })()
  }
  const trySwapRef = useRef(trySwap); trySwapRef.current = trySwap

  const clickTile = (t: Tile) => {
    if (busyRef.current || overRef.current) return
    if (!picked) { setPicked(t); return }
    if (picked.id === t.id) { setPicked(null); return }
    if (!adjacent(picked, t)) { setPicked(t); return }
    trySwap(picked, t)
  }
  const clickRef = useRef(clickTile); clickRef.current = clickTile

  /* 触屏滑动交换：在棋盘上朝相邻动物滑过去即交换；轻点仍走 onClick 选中 */
  useEffect(() => {
    const el = boardRef.current
    if (!el) return
    const tileAt = (cx: number, cy: number): Tile | null => {
      const r = el.getBoundingClientRect()
      const col = Math.floor(((cx - r.left) / r.width) * COLS)
      const row = Math.floor(((cy - r.top) / r.height) * ROWS)
      return tilesRef.current.find((t) => t.row === row && t.col === col) ?? null
    }
    let sx = 0, sy = 0, start: Tile | null = null
    const ts = (e: TouchEvent) => {
      const t0 = e.touches[0]
      sx = t0.clientX; sy = t0.clientY
      start = tileAt(sx, sy)
    }
    const te = (e: TouchEvent) => {
      if (!start) return
      const t1 = e.changedTouches[0]
      const dx = t1.clientX - sx, dy = t1.clientY - sy
      const from = start; start = null
      if (Math.hypot(dx, dy) < 18) return /* 轻点交给 onClick */
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? [0, 1] : [0, -1]) : (dy > 0 ? [1, 0] : [-1, 0])
      const to = tilesRef.current.find((t) => t.row === from.row + dir[0] && t.col === from.col + dir[1])
      if (to) { swipedAt.current = Date.now(); trySwapRef.current(from, to) }
    }
    el.addEventListener('touchstart', ts, { passive: true })
    el.addEventListener('touchend', te, { passive: true })
    return () => { el.removeEventListener('touchstart', ts); el.removeEventListener('touchend', te) }
  }, [])

  const restart = () => {
    busyRef.current = false; setBusy(false)
    setTiles(newTiles()); setPicked(null); setScore(0); scoreRef.current = 0
    setMoves(MOVES); setOver(''); setChain(0)
  }

  return (
    <div className="happy">
      <div className="gm-hud">
        <span>分数 <b className="mono">{score}</b><i className="mono gm-target"> / {TARGET}</i></span>
        <span>步数 <b className="mono">{moves}</b></span>
        {chain > 1 && <span className="gm-chain mono">连锁 ×{chain}</span>}
        <span className="gm-hud-ops">
          <button onClick={restart}>重开</button>
        </span>
      </div>
      {msg && <div className="gm-msg mono">{msg}</div>}

      <div ref={boardRef} className={`happy-board${busy ? ' busy' : ''}`}>
        {tiles.map((t) => (
          <div
            key={t.id}
            className={`happy-tile${popping.has(t.id) ? ' pop' : ''}${picked && picked.id === t.id ? ' pick' : ''}`}
            style={{ transform: `translate(${t.col * 100}%, ${t.row * 100}%)` }}
            onClick={() => { if (Date.now() - swipedAt.current < 400) return; clickTile(t) }}
            role="button" aria-label={`动物 ${ANIMALS[t.kind]}`}
          >
            <span className="happy-emoji">{ANIMALS[t.kind]}</span>
          </div>
        ))}
        {over && (
          <div className="gm-over">
            <div className="gm-over-title">{over === 'win' ? 'WIN' : 'GAME OVER'}</div>
            <div className="mono">分数 {score} · 剩余步数 {moves}</div>
            <button onClick={restart}>再来一局</button>
          </div>
        )}
      </div>
      <p className="muted gm-tip mono">点两块相邻动物交换位置，凑成三个相同即消除；连锁下落会翻倍计分。</p>
    </div>
  )
}
