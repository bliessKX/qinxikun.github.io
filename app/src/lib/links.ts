/** 网址收藏聚合站数据层 —— 基于 Cloudflare Worker + D1。
 *
 *  所有访客共享同一份网址；GET /api/links 公开读取，增删改由服务端签发的会话令牌保护。
 *  前端不保存任何管理员凭据，登录校验全部在 worker/src/worker.ts 完成。
 *  接口不可达时降级为只读内置示例，管理入口隐藏并给出提示。 */

import { LB_BASE, LB_ENABLED } from './leaderboard'

export type LinkCategory = string
export type LinksSource = 'cloud' | 'offline'

export interface LinkCategoryItem {
  id: LinkCategory
  label: string
  desc: string
}

export interface LinkItem {
  id: number | string
  category: LinkCategory
  title: string
  url: string
  note: string
  createdAt: number
  updatedAt: number
}

export const DEFAULT_CATEGORIES: LinkCategoryItem[] = [
  { id: 'ai', label: 'AI会员', desc: 'AI 工具与会员共享入口' },
  { id: 'netease', label: '网易云会员分享', desc: '网易云音乐会员与歌单分享' },
]

const TOKEN_KEY = 'nice-links-token.v1'

const SEED_TS = Date.now()
/** 云端不可用时的只读兜底数据，与 D1 links 表初始内容保持一致 */
const SEED: LinkItem[] = [
  {
    id: 1,
    category: 'ai',
    title: 'AI 中专站',
    url: 'https://shanyiapi.com/dashboard/overview',
    note: 'shanyiapi 控制台',
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 2,
    category: 'netease',
    title: '网易云会员分享',
    url: 'https://h.m4a.cn/',
    note: 'h.m4a.cn 分享入口',
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
  {
    id: 3,
    category: 'ai',
    title: 'AI 网址',
    url: 'https://wzyp.cn/shop/TAFHH1PS',
    note: 'wzyp 店铺分享',
    createdAt: SEED_TS,
    updatedAt: SEED_TS,
  },
]

export function getToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' }
}

export function isLoggedIn(): boolean {
  return Boolean(getToken())
}

export function logout() {
  try { localStorage.removeItem(TOKEN_KEY) } catch { /* 忽略 */ }
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> || {}),
  }
  const token = getToken()
  if (token) headers.Authorization = 'Bearer ' + token
  return fetch(LB_BASE + path, { ...init, headers })
}

/** 拉取全部网址；服务不可用时降级为本机只读示例 */
export async function loadLinks(): Promise<{ source: LinksSource; rows: LinkItem[] }> {
  if (LB_ENABLED) {
    try {
      const res = await fetch(LB_BASE + '/api/links')
      if (res.ok) {
        const j = (await res.json()) as { rows?: LinkItem[] }
        if (Array.isArray(j.rows)) return { source: 'cloud', rows: j.rows }
      }
    } catch { /* 网络异常或旧版 Worker → 只读降级 */ }
  }
  return { source: 'offline', rows: SEED }
}

/** 登录：由服务端校验并返回会话令牌 */
export async function login(username: string, password: string): Promise<void> {
  if (!LB_ENABLED) throw new Error('未配置云端接口，管理功能暂不可用')
  let res: Response
  try {
    res = await fetch(LB_BASE + '/api/links/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    })
  } catch {
    throw new Error('云端登录服务暂不可用，请稍后重试')
  }
  if (res.status === 401) throw new Error('用户名或密码错误')
  if (!res.ok) throw new Error('登录失败，请稍后重试')
  const j = (await res.json()) as { token?: string }
  if (!j.token) throw new Error('登录响应异常')
  try { localStorage.setItem(TOKEN_KEY, j.token) } catch { /* 忽略 */ }
}

export interface LinkInput {
  category: LinkCategory
  title: string
  url: string
  note: string
}

function validate(input: LinkInput): string | null {
  if (!input.category.trim()) return '请选择分类'
  if (!input.title.trim()) return '请填写名称'
  if (!/^https?:\/\/\S+$/i.test(input.url.trim())) return '网址需以 http:// 或 https:// 开头'
  return null
}

/** 拉取分类列表（内置 + 自定义）；服务不可用时返回内置分类 */
export async function loadCategories(): Promise<LinkCategoryItem[]> {
  if (LB_ENABLED) {
    try {
      const res = await fetch(LB_BASE + '/api/links/categories')
      if (res.ok) {
        const j = (await res.json()) as { rows?: LinkCategoryItem[] }
        if (Array.isArray(j.rows) && j.rows.length) return j.rows
      }
    } catch { /* 降级 */ }
  }
  return DEFAULT_CATEGORIES
}

/** 新建自定义分类（需管理员 token），返回最新分类列表 */
export async function addCategory(name: string): Promise<LinkCategoryItem[]> {
  if (!LB_ENABLED) throw new Error('未配置云端接口，分类管理暂不可用')
  const clean = name.trim()
  if (!/^[\p{L}\p{N}_\- ]{1,24}$/u.test(clean)) throw new Error('分类名需为 1–24 个汉字、字母、数字、空格、- 或 _')
  let res: Response
  try {
    res = await api('/api/links/categories', { method: 'POST', body: JSON.stringify({ name: clean }) })
  } catch {
    throw new Error('云端服务暂不可用，请稍后重试')
  }
  if (res.status === 401) throw new Error('登录已过期，请重新登录')
  if (res.status === 409) throw new Error('该分类已存在')
  if (res.status === 400) throw new Error('分类名不合法')
  if (!res.ok) throw new Error('新建分类失败，请稍后重试')
  return loadCategories()
}

async function handleWrite(res: Response): Promise<void> {
  if (res.status === 401) throw new Error('登录已过期，请重新登录')
  if (!res.ok) throw new Error('操作失败，请稍后重试')
}

export async function addLink(input: LinkInput): Promise<LinkItem[]> {
  const err = validate(input)
  if (err) throw new Error(err)
  const res = await api('/api/links', { method: 'POST', body: JSON.stringify(input) })
  await handleWrite(res)
  return (await loadLinks()).rows
}

export async function updateLink(id: number | string, input: LinkInput): Promise<LinkItem[]> {
  const err = validate(input)
  if (err) throw new Error(err)
  const res = await api('/api/links/' + encodeURIComponent(String(id)), {
    method: 'PUT',
    body: JSON.stringify(input),
  })
  await handleWrite(res)
  return (await loadLinks()).rows
}

export async function deleteLink(id: number | string): Promise<LinkItem[]> {
  const res = await api('/api/links/' + encodeURIComponent(String(id)), { method: 'DELETE' })
  await handleWrite(res)
  return (await loadLinks()).rows
}

/** 复制网址：优先 Clipboard API，非 HTTPS/旧浏览器回退 textarea */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* 回退 */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}
