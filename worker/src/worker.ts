/* 游戏排行榜 API —— Cloudflare Workers + D1（免费层即可承载）
 *
 * 接口：
 *   GET  /api/leaderboard?gameId=snake&limit=20   按游戏取 Top N（每人取最好成绩）
 *   POST /api/scores                              提交成绩
 *
 * 排序规则按游戏在 LOWER_BETTER 里声明：扫雷“越快越好”取最小值，其余取最大值。
 * 防刷是基础级：分数上限、格式校验、同一玩家 5 秒内只收一条。
 * 真要防外挂需再加签名/服务端重放校验，这里先保持轻量。 */

const GAME_RE = /^[a-z0-9-]{1,32}$/
const PLAYER_RE = /^[A-Za-z0-9_-]{4,64}$/

/** 分数越小越好的游戏（如扫雷按用时秒数） */
const LOWER_BETTER = new Set(['mines'])

/** 每个游戏的成绩上限（防明显离谱值），未登记的游戏放行常规范围 */
const LIMITS: Record<string, { max: number; lowerBetter?: boolean }> = {
  snake: { max: 100000 },
  g2048: { max: 5000000 },
  mines: { max: 3600, lowerBetter: true },
  balloon: { max: 2000 },
  happy: { max: 100000 },
  platformer: { max: 1000000 },
  racer3d: { max: 1000000 },
  runner3d: { max: 1000000 },
  shooter: { max: 10000000 },
  slingshot: { max: 100000 },
  stack3d: { max: 10000 },
}

interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all(): Promise<{ results?: Record<string, unknown>[] }>
      first<T = Record<string, unknown>>(): Promise<T | null>
      run(): Promise<unknown>
    }
  }
}

interface Bindings {
  DB: D1Like
  /** 收紧跨域来源，如 https://qxkk.dpdns.org；留空则放行所有来源 */
  ALLOWED_ORIGIN?: string
}

interface LbResultRow {
  playerId: string
  name: string
  score: number
  createdAt: number
}

function corsHeaders(env: Bindings): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  }
}

function json(data: unknown, status: number, env: Bindings): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(env) },
  })
}

export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) })
    }

    /* ---- Top 榜 ---- */
    if (url.pathname === '/api/leaderboard' && request.method === 'GET') {
      const gameId = url.searchParams.get('gameId') || ''
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 100)
      if (!GAME_RE.test(gameId)) return json({ error: 'bad gameId' }, 400, env)

      const lower = LOWER_BETTER.has(gameId)
      const agg = lower ? 'MIN' : 'MAX'
      const dir = lower ? 'ASC' : 'DESC'
      const { results } = await env.DB.prepare(
        `SELECT player_id AS playerId, name, ${agg}(score) AS score, MIN(created_at) AS createdAt
           FROM scores
          WHERE game_id = ?
          GROUP BY player_id
          ORDER BY score ${dir}
          LIMIT ?`,
      )
        .bind(gameId, limit)
        .all()

      const rows: LbResultRow[] = (results || []).map((r, i) => ({
        rank: 0,
        playerId: String(r.playerId),
        name: String(r.name),
        score: Number(r.score),
        createdAt: Number(r.createdAt),
      }))
      const withRank = rows.map((r, i) => ({ ...r, rank: i + 1 }))
      return json({ rows: withRank }, 200, env)
    }

    /* ---- 提交成绩 ---- */
    if (url.pathname === '/api/scores' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return json({ error: 'bad json' }, 400, env)
      }

      const gameId = String(body.gameId || '')
      const playerId = String(body.playerId || '')
      const name = String(body.name || '玩家').slice(0, 24) || '玩家'
      const score = Number(body.score)

      if (!GAME_RE.test(gameId) || !PLAYER_RE.test(playerId)) return json({ error: 'bad payload' }, 400, env)
      if (!Number.isInteger(score) || score < 0 || score > 1e9) return json({ error: 'bad score' }, 400, env)

      const cfg = LIMITS[gameId]
      if (cfg) {
        if (cfg.lowerBetter) {
          if (score <= 0 || score > cfg.max) return json({ error: 'bad score' }, 400, env)
        } else if (score > cfg.max) {
          return json({ error: 'bad score' }, 400, env)
        }
      }

      /* 基础频控：同一玩家同一游戏 5 秒内只收一条 */
      const last = await env.DB.prepare(
        'SELECT created_at FROM scores WHERE game_id = ? AND player_id = ? ORDER BY id DESC LIMIT 1',
      )
        .bind(gameId, playerId)
        .first<{ created_at: number }>()
      const now = Date.now()
      if (last && now - Number(last.created_at) < 5000) {
        return json({ error: 'too fast' }, 429, env)
      }

      await env.DB.prepare(
        'INSERT INTO scores (game_id, player_id, name, score, created_at) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(gameId, playerId, name, score, now)
        .run()

      return json({ ok: true }, 200, env)
    }

    return json({ error: 'not found' }, 404, env)
  },
}
