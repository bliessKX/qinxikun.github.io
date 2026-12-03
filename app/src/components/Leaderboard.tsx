import { useCallback, useEffect, useState } from 'react'
import {
  fetchLeaderboard,
  LB_ENABLED,
  playerId,
  playerName,
  setPlayerName,
  type LbPeriod,
  type LbRow,
} from '../lib/leaderboard'

/** 游戏页内嵌排行榜面板：总榜/周榜/月榜切换，Top 20，每 15 秒自动刷新，支持改展示名。
 *  未配置 VITE_LB_API_BASE 时不渲染（站点保持纯静态行为）。 */

const PERIODS: Array<{ key: LbPeriod; label: string }> = [
  { key: 'all', label: '总榜' },
  { key: 'week', label: '周榜' },
  { key: 'month', label: '月榜' },
]

const EMPTY_HINT: Record<LbPeriod, string> = {
  all: '还没有人上榜 —— 打一局，留下第一个成绩。',
  week: '本周还没人上榜 —— 本周一 0 点后的成绩才算，来抢占榜首。',
  month: '本月还没人上榜 —— 这个月 1 号后的成绩才算，来抢占榜首。',
}

const fmtTime = (ts: number) => {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export default function Leaderboard({ gameId, scoreSuffix = '' }: { gameId: string; scoreSuffix?: string }) {
  const [rows, setRows] = useState<LbRow[] | null>(null)
  const [dead, setDead] = useState(false)
  const [name, setName] = useState(playerName())
  const [period, setPeriod] = useState<LbPeriod>('all')
  const me = playerId()

  const load = useCallback(async () => {
    const r = await fetchLeaderboard(gameId, 20, period)
    if (r === null) setDead(true)
    else {
      setRows(r)
      setDead(false)
    }
  }, [gameId, period])

  useEffect(() => {
    if (!LB_ENABLED) return
    setRows(null)
    load()
    const t = window.setInterval(load, 15000)
    return () => window.clearInterval(t)
  }, [load])

  if (!LB_ENABLED) return null

  const saveName = () => {
    setPlayerName(name)
    load()
  }

  return (
    <section
      style={{
        marginTop: 24,
        padding: '14px 16px',
        borderRadius: 12,
        border: '1px solid rgba(232,227,216,.14)',
        background: 'rgba(232,227,216,.04)',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>🏆 排行榜</h3>
        <div style={{ display: 'flex', gap: 4 }}>
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriod(p.key)}
              style={{
                fontSize: 12,
                padding: '3px 10px',
                borderRadius: 8,
                border: `1px solid ${period === p.key ? '#f0a832' : 'rgba(232,227,216,.2)'}`,
                background: period === p.key ? 'rgba(240,168,50,.14)' : 'transparent',
                color: period === p.key ? '#f0a832' : 'inherit',
                cursor: 'pointer',
              }}>
              {p.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={load}
          style={{
            marginLeft: 'auto',
            fontSize: 12,
            padding: '3px 10px',
            borderRadius: 8,
            border: '1px solid rgba(232,227,216,.2)',
            background: 'transparent',
            color: 'inherit',
            cursor: 'pointer',
          }}>
          刷新
        </button>
      </div>

      <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>我的名字</span>
        <input
          value={name}
          maxLength={24}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => { if (e.key === 'Enter') saveName() }}
          style={{
            width: 160,
            fontSize: 13,
            padding: '4px 8px',
            borderRadius: 8,
            border: '1px solid rgba(232,227,216,.2)',
            background: 'transparent',
            color: 'inherit',
          }}
        />
        <span style={{ fontSize: 11, opacity: 0.45, fontFamily: 'var(--mono)' }}>ID {me.slice(-6)}</span>
      </div>

      {dead && <p style={{ margin: '12px 0 0', fontSize: 12.5, opacity: 0.6 }}>排行榜暂时连不上，稍后再试。</p>}
      {!dead && rows && rows.length === 0 && (
        <p style={{ margin: '12px 0 0', fontSize: 12.5, opacity: 0.6 }}>{EMPTY_HINT[period]}</p>
      )}
      {!dead && rows && rows.length > 0 && (
        <ol style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
          {rows.map((r) => (
            <li
              key={r.playerId}
              style={{
                display: 'flex',
                alignItems: 'baseline',
                gap: 10,
                padding: '6px 4px',
                borderTop: '1px solid rgba(232,227,216,.08)',
                fontSize: 13,
                color: r.playerId === me ? '#f0a832' : undefined,
              }}>
              <span style={{ width: 32, fontFamily: 'var(--mono)', opacity: r.rank <= 3 ? 1 : 0.6 }}>
                {r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : `#${r.rank}`}
              </span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.name}
                {r.playerId === me && <span style={{ fontSize: 11, opacity: 0.7 }}>（我）</span>}
              </span>
              <span style={{ fontFamily: 'var(--mono)' }}>
                {r.score}
                {scoreSuffix}
              </span>
              <span style={{ fontSize: 11, opacity: 0.45 }}>{fmtTime(r.createdAt)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
