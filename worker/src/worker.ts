/* 站点后端 API —— Cloudflare Workers + D1（免费层即可承载）
 *
 * 游戏排行榜：
 *   GET  /api/leaderboard?gameId=snake&limit=20   按游戏取 Top N（每人取最好成绩）
 *   POST /api/scores                              提交成绩
 *
 * 网址收藏聚合（/links 页面）：
 *   GET    /api/links                公开读取全部网址
 *   GET    /api/links/categories     公开读取分类列表（内置 + 自定义）
 *   POST   /api/links/categories     新建分类（需 Bearer token）
 *   POST   /api/links/login          用户名密码登录，签发 7 天 HMAC token
 *   POST   /api/links                新增（需 Bearer token）
 *   PUT    /api/links/:id            修改（需 Bearer token）
 *   DELETE /api/links/:id            删除（需 Bearer token）
 *
 * 排序规则按游戏在 LOWER_BETTER 里声明：扫雷“越快越好”取最小值，其余取最大值。
 * 防刷是基础级：分数上限、格式校验、同一玩家 5 秒内只收一条。
 * 真要防外挂需再加签名/服务端重放校验，这里先保持轻量。 */

const GAME_RE = /^[a-z0-9-]{1,32}$/
const PLAYER_RE = /^[A-Za-z0-9_-]{4,64}$/

/* 网址收藏：管理员凭据与签名密钥优先读 Worker 环境变量，未配置时用默认值开箱即用 */
const LINKS_USER = 'nice'
const LINKS_PASS = '211945'
const LINKS_SECRET_DEFAULT = 'nice-links-hmac-secret-v1'
const LINKS_TOKEN_TTL = 7 * 86400000
const BUILTIN_CATEGORIES = [
  { id: 'ai', label: 'AI会员', desc: 'AI 工具与会员共享入口' },
  { id: 'netease', label: '网易云会员分享', desc: '网易云音乐会员与歌单分享' },
]
const BUILTIN_CATEGORY_IDS = new Set(BUILTIN_CATEGORIES.map((c) => c.id))
const CATEGORY_NAME_RE = /^[\p{L}\p{N}_\- ]{1,24}$/u
const URL_RE = /^https?:\/\/[^\s]+$/i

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
  /** 网址收藏管理员凭据与 token 签名密钥（可选，默认 nice / 211945） */
  LINKS_USER?: string
  LINKS_PASS?: string
  LINKS_SECRET?: string
}

interface LbResultRow {
  playerId: string
  name: string
  score: number
  createdAt: number
}

interface LinkRow {
  id: number
  category: string
  title: string
  url: string
  note: string
  createdAt: number
  updatedAt: number
}

function corsHeaders(env: Bindings): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  }
}

/* ---- 网址收藏：HMAC-SHA256 会话 token ---- */
function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function eqConst(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

async function signPayload(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))))
}

async function issueToken(secret: string): Promise<string> {
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ u: 'admin', exp: Date.now() + LINKS_TOKEN_TTL })))
  return payload + '.' + await signPayload(payload, secret)
}

async function verifyToken(auth: string | null, secret: string): Promise<boolean> {
  if (!auth || !auth.startsWith('Bearer ')) return false
  const parts = auth.slice(7).trim().split('.')
  if (parts.length !== 2) return false
  if (!eqConst(parts[1], await signPayload(parts[0], secret))) return false
  try {
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))))
    return p.u === 'admin' && Number(p.exp) > Date.now()
  } catch {
    return false
  }
}

function mapLinkRow(r: Record<string, unknown>): LinkRow {
  return {
    id: Number(r.id),
    category: String(r.category),
    title: String(r.title),
    url: String(r.url),
    note: String(r.note || ''),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

/** 读取全部分类：内置 + link_categories 自定义 + links 中出现过的历史分类 */
async function listCategories(db: D1Like): Promise<{ id: string; label: string; desc: string }[]> {
  const custom = await db.prepare('SELECT name FROM link_categories ORDER BY id ASC').all()
  const ids = new Set<string>(BUILTIN_CATEGORY_IDS)
  const extra: { id: string; label: string; desc: string }[] = []
  for (const row of custom.results || []) {
    const name = String(row.name)
    if (!ids.has(name)) { ids.add(name); extra.push({ id: name, label: name, desc: '自定义分类' }) }
  }
  /* 兼容旧数据：分类表里没有但 links 里已使用的分类也展示出来 */
  const used = await db.prepare('SELECT DISTINCT category FROM links').all()
  for (const row of used.results || []) {
    const name = String(row.category)
    if (!ids.has(name)) { ids.add(name); extra.push({ id: name, label: name, desc: '自定义分类' }) }
  }
  return [...BUILTIN_CATEGORIES, ...extra]
}

async function parseLinkBody(body: Record<string, unknown>, db: D1Like): Promise<{ category: string; title: string; url: string; note: string } | null> {
  const category = String(body.category || '').trim()
  const title = String(body.title || '').trim().slice(0, 80)
  const url = String(body.url || '').trim().slice(0, 1000)
  const note = String(body.note || '').trim().slice(0, 300)
  if (!title || !URL_RE.test(url) || !category) return null
  if (!BUILTIN_CATEGORY_IDS.has(category)) {
    const hit = await db.prepare('SELECT 1 FROM link_categories WHERE name = ?').bind(category).first()
    if (!hit) return null
  }
  return { category, title, url, note }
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
      const period = url.searchParams.get('period') || 'all'
      if (!GAME_RE.test(gameId)) return json({ error: 'bad gameId' }, 400, env)
      if (period !== 'all' && period !== 'week' && period !== 'month') return json({ error: 'bad period' }, 400, env)

      /* 周界（周一 0 点）/ 月界（1 号 0 点）按 UTC+8 计算 */
      const now = Date.now()
      const shifted = new Date(now + 8 * 3600000) /* 先拨到东八区再取 UTC 分量 */
      let since = 0
      if (period === 'week') {
        const daysFromMonday = (shifted.getUTCDay() + 6) % 7
        since = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - daysFromMonday) - 8 * 3600000
      } else if (period === 'month') {
        since = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - 8 * 3600000
      }

      const lower = LOWER_BETTER.has(gameId)
      const agg = lower ? 'MIN' : 'MAX'
      const dir = lower ? 'ASC' : 'DESC'
      const { results } = await env.DB.prepare(
        `SELECT player_id AS playerId, name, ${agg}(score) AS score, MIN(created_at) AS createdAt
           FROM scores
          WHERE game_id = ? AND created_at >= ?
          GROUP BY player_id
          ORDER BY score ${dir}
          LIMIT ?`,
      )
        .bind(gameId, since, limit)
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

    /* ---- 访问统计：上报（/stats 前端路由变化时批量推送） ---- */
    if (url.pathname === '/api/track' && request.method === 'POST') {
      let body: { events?: unknown }
      try {
        body = (await request.json()) as { events?: unknown }
      } catch {
        return json({ error: 'bad json' }, 400, env)
      }
      if (!Array.isArray(body.events)) return json({ error: 'bad events' }, 400, env)

      const now = Date.now()
      let saved = 0
      for (const raw of body.events.slice(0, 50)) {
        if (!raw || typeof raw !== 'object') continue
        const e = raw as Record<string, unknown>
        const ts = Number(e.ts)
        const path = String(e.path || '/').slice(0, 200)
        const ref = String(e.ref || 'other').slice(0, 16)
        const referrer = String(e.referrer || '').slice(0, 500)
        const session = String(e.session || '').slice(0, 64)
        const device = String(e.device || 'desktop').slice(0, 16)
        const browser = String(e.browser || '').slice(0, 32)
        const dwell = Math.max(0, Math.min(86400, Math.round(Number(e.dwell) || 0)))
        /* 只收 90 天内、未来 1 天内的合法时间戳，其余丢弃 */
        if (!Number.isFinite(ts) || ts < now - 90 * 86400000 || ts > now + 86400000 || !path) continue
        await env.DB.prepare(
          'INSERT INTO visits (ts, path, ref, referrer, session, device, browser, dwell) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
          .bind(ts, path, ref, referrer, session, device, browser, dwell)
          .run()
        saved++
      }
      return json({ ok: true, saved }, 200, env)
    }

    /* ---- 访问统计：拉取（/stats 页「云端」数据源） ---- */
    if (url.pathname === '/api/track/list' && request.method === 'GET') {
      const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 60, 1), 90)
      const max = Math.min(Math.max(Number(url.searchParams.get('max')) || 10000, 1), 20000)
      const since = Date.now() - days * 86400000
      const { results } = await env.DB.prepare(
        'SELECT ts, path, ref, referrer, session, device, browser, dwell FROM visits WHERE ts >= ? ORDER BY ts ASC LIMIT ?',
      )
        .bind(since, max)
        .all()
      const rows = (results || []).map((r) => ({
        ts: Number(r.ts),
        path: String(r.path),
        ref: String(r.ref),
        referrer: String(r.referrer),
        session: String(r.session),
        device: String(r.device),
        browser: String(r.browser),
        dwell: Number(r.dwell),
      }))
      return json({ rows }, 200, env)
    }

    /* ---- 网址收藏聚合：公开读取 ---- */
    if (url.pathname === '/api/links' && request.method === 'GET') {
      const { results } = await env.DB.prepare(
        'SELECT id, category, title, url, note, created_at, updated_at FROM links ORDER BY category ASC, updated_at DESC, id DESC',
      ).all()
      return json({ rows: (results || []).map(mapLinkRow) }, 200, env)
    }

    /* ---- 网址收藏聚合：分类列表（公开） / 新建分类（需鉴权） ---- */
    if (url.pathname === '/api/links/categories') {
      if (request.method === 'GET') {
        return json({ rows: await listCategories(env.DB) }, 200, env)
      }
      if (request.method === 'POST') {
        if (!await verifyToken(request.headers.get('Authorization'), env.LINKS_SECRET || LINKS_SECRET_DEFAULT)) {
          return json({ error: 'unauthorized' }, 401, env)
        }
        let body: Record<string, unknown>
        try {
          body = (await request.json()) as Record<string, unknown>
        } catch {
          return json({ error: 'bad json' }, 400, env)
        }
        const name = String(body.name || '').trim()
        if (!CATEGORY_NAME_RE.test(name)) return json({ error: 'bad category name' }, 400, env)
        if (BUILTIN_CATEGORY_IDS.has(name) || BUILTIN_CATEGORIES.some((c) => c.label === name)) {
          return json({ error: 'category exists' }, 409, env)
        }
        const exists = await env.DB.prepare('SELECT 1 FROM link_categories WHERE name = ?').bind(name).first()
        if (exists) return json({ error: 'category exists' }, 409, env)
        await env.DB.prepare('INSERT INTO link_categories (name, created_at) VALUES (?, ?)')
          .bind(name, Date.now())
          .run()
        return json({ ok: true, category: { id: name, label: name, desc: '自定义分类' } }, 200, env)
      }
    }

    /* ---- 网址收藏聚合：管理员登录签发 token ---- */
    if (url.pathname === '/api/links/login' && request.method === 'POST') {
      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return json({ error: 'bad json' }, 400, env)
      }
      const user = String(body.username || '')
      const pass = String(body.password || '')
      const okUser = eqConst(user, env.LINKS_USER || LINKS_USER)
      const okPass = eqConst(pass, env.LINKS_PASS || LINKS_PASS)
      if (!okUser || !okPass) return json({ error: 'invalid credentials' }, 401, env)
      const token = await issueToken(env.LINKS_SECRET || LINKS_SECRET_DEFAULT)
      return json({ ok: true, token, expiresAt: Date.now() + LINKS_TOKEN_TTL }, 200, env)
    }

    /* ---- 网址收藏聚合：新增 ---- */
    if (url.pathname === '/api/links' && request.method === 'POST') {
      if (!await verifyToken(request.headers.get('Authorization'), env.LINKS_SECRET || LINKS_SECRET_DEFAULT)) {
        return json({ error: 'unauthorized' }, 401, env)
      }
      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return json({ error: 'bad json' }, 400, env)
      }
      const link = await parseLinkBody(body, env.DB)
      if (!link) return json({ error: 'bad payload' }, 400, env)
      const now = Date.now()
      await env.DB.prepare(
        'INSERT INTO links (category, title, url, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(link.category, link.title, link.url, link.note, now, now)
        .run()
      return json({ ok: true }, 200, env)
    }

    /* ---- 网址收藏聚合：修改 / 删除 ---- */
    const linkMatch = url.pathname.match(/^\/api\/links\/(\d+)$/)
    if (linkMatch) {
      if (!await verifyToken(request.headers.get('Authorization'), env.LINKS_SECRET || LINKS_SECRET_DEFAULT)) {
        return json({ error: 'unauthorized' }, 401, env)
      }
      const id = Number(linkMatch[1])
      const exists = await env.DB.prepare('SELECT id FROM links WHERE id = ?').bind(id).first()
      if (!exists) return json({ error: 'not found' }, 404, env)

      if (request.method === 'PUT') {
        let body: Record<string, unknown>
        try {
          body = (await request.json()) as Record<string, unknown>
        } catch {
          return json({ error: 'bad json' }, 400, env)
        }
        const link = await parseLinkBody(body, env.DB)
        if (!link) return json({ error: 'bad payload' }, 400, env)
        await env.DB.prepare(
          'UPDATE links SET category = ?, title = ?, url = ?, note = ?, updated_at = ? WHERE id = ?',
        )
          .bind(link.category, link.title, link.url, link.note, Date.now(), id)
          .run()
        return json({ ok: true }, 200, env)
      }

      if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM links WHERE id = ?').bind(id).run()
        return json({ ok: true }, 200, env)
      }
    }

    return json({ error: 'not found' }, 404, env)
  },
}
