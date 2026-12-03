/** 游戏排行榜前端接入 —— Cloudflare Workers + D1。
 *
 *  app/.env 里配 VITE_LB_API_BASE（Worker 部署地址）才启用；
 *  未配置时 LB_ENABLED=false，页面不渲染榜单、提交静默跳过，站点保持纯静态行为。 */

const RAW_BASE = (import.meta.env.VITE_LB_API_BASE as string | undefined) ?? ''
export const LB_BASE = RAW_BASE.replace(/\/+$/, '')
export const LB_ENABLED = LB_BASE.length > 0

const PID_KEY = 'lb.pid.v1'
const NAME_KEY = 'lb.name.v1'

/** 游客身份：首次访问生成，存 localStorage；清缓存会换新身份 */
export function playerId(): string {
  try {
    let id = localStorage.getItem(PID_KEY)
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
      localStorage.setItem(PID_KEY, id)
    }
    return id
  } catch {
    return 'anonymous'
  }
}

/** 展示名：默认「玩家 + 末四位」，可自行改名 */
export function playerName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || '玩家' + playerId().slice(-4)
  } catch {
    return '玩家'
  }
}

export function setPlayerName(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name.trim().slice(0, 24))
  } catch {
    /* 隐私模式忽略 */
  }
}

export interface LbRow {
  rank: number
  playerId: string
  name: string
  score: number
  createdAt: number
}

/** 榜单周期：all 总榜 / week 周一 0 点起（北京时间）/ month 每月 1 号起 */
export type LbPeriod = 'all' | 'week' | 'month'

/** 取某游戏的 Top N；网络失败返回 null（页面展示「暂时连不上」） */
export async function fetchLeaderboard(gameId: string, limit = 20, period: LbPeriod = 'all'): Promise<LbRow[] | null> {
  if (!LB_ENABLED) return null
  try {
    const res = await fetch(`${LB_BASE}/api/leaderboard?gameId=${encodeURIComponent(gameId)}&limit=${limit}&period=${period}`)
    if (!res.ok) return null
    const j = (await res.json()) as { rows?: LbRow[] }
    return Array.isArray(j.rows) ? j.rows : null
  } catch {
    return null
  }
}

/** 提交成绩；失败/未启用返回 false，游戏流程不受影响（fire-and-forget） */
export async function submitScore(gameId: string, score: number): Promise<boolean> {
  if (!LB_ENABLED || !Number.isFinite(score)) return false
  try {
    const res = await fetch(`${LB_BASE}/api/scores`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gameId,
        playerId: playerId(),
        name: playerName(),
        score: Math.round(score),
      }),
    })
    return res.ok
  } catch {
    return false
  }
}
