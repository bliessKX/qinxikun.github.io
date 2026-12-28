import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useRise } from '../App'
import {
  DEFAULT_CATEGORIES,
  type LinkCategory,
  type LinkCategoryItem,
  type LinkInput,
  type LinkItem,
  type LinksSource,
  addCategory,
  addLink,
  copyText,
  deleteLink,
  isLoggedIn,
  loadCategories,
  loadLinks,
  login,
  logout,
  updateLink,
} from '../lib/links'

type Tab = 'all' | LinkCategory

const EMPTY_FORM: LinkInput = { category: 'ai', title: '', url: '', note: '' }
const NEW_CAT = '__new__'

function fmtDate(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const FEEDBACK_MAIL = 'iceio@outlook.com'

export default function Links() {
  useRise()
  const navigate = useNavigate()
  const [rows, setRows] = useState<LinkItem[]>([])
  const [categories, setCategories] = useState<LinkCategoryItem[]>(DEFAULT_CATEGORIES)
  const [source, setSource] = useState<LinksSource>('offline')
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [admin, setAdmin] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  const [authOpen, setAuthOpen] = useState(false)
  const [authUser, setAuthUser] = useState('')
  const [authPass, setAuthPass] = useState('')
  const [authErr, setAuthErr] = useState('')
  const [authBusy, setAuthBusy] = useState(false)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<LinkItem | null>(null)
  const [form, setForm] = useState<LinkInput>(EMPTY_FORM)
  const [formErr, setFormErr] = useState('')
  const [formBusy, setFormBusy] = useState(false)
  const [newCatOpen, setNewCatOpen] = useState(false)
  const [newCatName, setNewCatName] = useState('')
  const [newCatErr, setNewCatErr] = useState('')
  const [newCatBusy, setNewCatBusy] = useState(false)

  useEffect(() => {
    document.title = '网址收藏 — NICE.BLOG 2.0'
    setAdmin(isLoggedIn())
    Promise.all([loadLinks(), loadCategories()]).then(([res, cats]) => {
      setRows(res.rows)
      setCategories(cats)
      setSource(res.source)
      if (res.source === 'offline') { logout(); setAdmin(false) }
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 2400)
    return () => clearTimeout(t)
  }, [toast])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) =>
      (tab === 'all' || r.category === tab) &&
      (!q || r.title.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.note.toLowerCase().includes(q)),
    )
  }, [rows, tab, query])

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: rows.length }
    for (const r of rows) map[r.category] = (map[r.category] || 0) + 1
    return map
  }, [rows])

  async function handleCopy(row: LinkItem) {
    const ok = await copyText(row.url)
    if (!ok) { setToast('复制失败，请手动选中网址复制'); return }
    setCopiedId(String(row.id))
    setToast('网址已复制：' + row.title)
    setTimeout(() => setCopiedId((cur) => cur === String(row.id) ? null : cur), 1800)
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setAuthErr('')
    setAuthBusy(true)
    try {
      await login(authUser.trim(), authPass)
      setAdmin(true)
      setAuthOpen(false)
      setAuthPass('')
      setToast('已登录，可新增与编辑网址')
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : '登录失败')
    } finally {
      setAuthBusy(false)
    }
  }

  function openAdd() {
    setEditing(null)
    setForm({ ...EMPTY_FORM, category: tab === 'all' ? (categories[0]?.id || 'ai') : tab })
    setFormErr('')
    setNewCatOpen(false)
    setNewCatName('')
    setNewCatErr('')
    setFormOpen(true)
  }

  function openEdit(row: LinkItem) {
    setEditing(row)
    setForm({ category: row.category, title: row.title, url: row.url, note: row.note })
    setFormErr('')
    setNewCatOpen(false)
    setNewCatName('')
    setNewCatErr('')
    setFormOpen(true)
  }

  async function handleCreateCategory() {
    setNewCatErr('')
    setNewCatBusy(true)
    try {
      const next = await addCategory(newCatName)
      setCategories(next)
      setForm((cur) => ({ ...cur, category: newCatName.trim() }))
      setNewCatOpen(false)
      setNewCatName('')
      setToast('已新建分类：' + newCatName.trim())
    } catch (err) {
      setNewCatErr(err instanceof Error ? err.message : '新建分类失败')
    } finally {
      setNewCatBusy(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormErr('')
    setFormBusy(true)
    try {
      const next = editing
        ? await updateLink(editing.id, form)
        : await addLink(form)
      setRows(next)
      setFormOpen(false)
      setToast(editing ? '已更新网址' : '已新增网址')
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : '保存失败')
    } finally {
      setFormBusy(false)
    }
  }

  async function handleDelete(row: LinkItem) {
    if (!window.confirm(`确认删除「${row.title}」？`)) return
    try {
      setRows(await deleteLink(row.id))
      setToast('已删除网址')
    } catch (err) {
      setToast(err instanceof Error ? err.message : '删除失败')
    }
  }

  function handleLogout() {
    logout()
    setAdmin(false)
    setToast('已退出登录')
  }

  function handleBack() {
    const idx = (window.history.state as { idx?: number } | null)?.idx
    if (typeof idx === 'number' && idx > 0) navigate(-1)
    else navigate('/')
  }

  const feedbackHref = 'mailto:' + FEEDBACK_MAIL
    + '?subject=' + encodeURIComponent('网址收藏反馈')
    + '&body=' + encodeURIComponent('页面：' + window.location.href + '\n反馈内容：')

  return (
    <div className="page lk-page">
      <div className="page-head">
        <h1><span className="slash">/</span>links</h1>
      </div>

      <div className="lk-toolbar rise">
        <div className="lk-tabs" role="tablist" aria-label="网址分类">
          <button className={'lk-tab' + (tab === 'all' ? ' on' : '')} onClick={() => setTab('all')}>
            全部 <span className="mono">{counts.all}</span>
          </button>
          {categories.map((c) => (
            <button key={c.id} className={'lk-tab' + (tab === c.id ? ' on' : '')} onClick={() => setTab(c.id)}>
              {c.label} <span className="mono">{counts[c.id] || 0}</span>
            </button>
          ))}
        </div>
        <div className="lk-tools">
          <button className="btn ghost" onClick={handleBack}>← 返回</button>
          <input
            className="lk-input lk-search"
            type="search"
            placeholder="搜索名称 / 网址 / 备注…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="搜索网址"
          />
          <a className="btn ghost" href={feedbackHref}>反馈</a>
          {admin ? (
            <>
              <button className="btn" onClick={openAdd}>+ 新增网址</button>
              <button className="btn ghost" onClick={handleLogout}>退出</button>
            </>
          ) : (
            <button
              className="btn ghost"
              disabled={source === 'offline'}
              title={source === 'offline' ? '云端服务未就绪，暂不可登录' : undefined}
              onClick={() => { setAuthErr(''); setAuthOpen(true) }}
            >管理员登录</button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="lk-empty card rise mono">// 载入网址中…</div>
      ) : filtered.length === 0 ? (
        <div className="lk-empty card rise">
          <p className="mono">// NO LINKS</p>
          <p className="muted">{query ? '没有匹配的网址，换个关键词试试。' : '该分类暂无网址，管理员登录后可添加。'}</p>
        </div>
      ) : (
        categories.filter((c) => tab === 'all' || tab === c.id).map((c) => {
          const list = filtered.filter((r) => r.category === c.id)
          if (!list.length) return null
          return (
            <section className="section lk-section" key={c.id}>
              <h3>{c.label} <span className="lk-cat-desc">· {c.desc}</span></h3>
              <div className="grid c2">
                {list.map((r) => (
                  <div className="card lk-card" key={String(r.id)}>
                    <div className="lk-card-top">
                      <span className={'tag ' + (r.category === 'ai' ? 'amber' : '')}>{c.label}</span>
                      <span className="lk-date mono">{fmtDate(r.updatedAt)}</span>
                    </div>
                    <h4 className="lk-title">{r.title}</h4>
                    {r.note && <p className="lk-note">{r.note}</p>}
                    <div className="lk-url mono" title={r.url}>{r.url}</div>
                    <div className="lk-actions">
                      <button className="btn lk-copy" onClick={() => handleCopy(r)}>
                        {copiedId === String(r.id) ? '已复制 ✓' : '复制网址'}
                      </button>
                      <a className="lk-open mono" href={r.url} target="_blank" rel="noopener noreferrer">打开 ↗</a>
                      {admin && (
                        <span className="lk-admin-actions">
                          <button className="lk-mini" onClick={() => openEdit(r)}>编辑</button>
                          <button className="lk-mini danger" onClick={() => handleDelete(r)}>删除</button>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        })
      )}

      {toast && <div className="lk-toast mono" role="status">{toast}</div>}

      {authOpen && (
        <div className="lk-mask" onMouseDown={(e) => e.target === e.currentTarget && setAuthOpen(false)}>
          <div className="lk-modal card" role="dialog" aria-modal="true" aria-label="管理员登录">
            <div className="lk-modal-h mono">// ADMIN LOGIN</div>
            <form onSubmit={handleLogin}>
              <label className="lk-field">
                <span>用户名</span>
                <input className="lk-input" value={authUser} onChange={(e) => setAuthUser(e.target.value)} autoComplete="username" autoFocus required />
              </label>
              <label className="lk-field">
                <span>密码</span>
                <input className="lk-input" type="password" value={authPass} onChange={(e) => setAuthPass(e.target.value)} autoComplete="current-password" required />
              </label>
              {authErr && <p className="lk-err mono">{authErr}</p>}
              <div className="lk-modal-actions">
                <button type="button" className="btn ghost" onClick={() => setAuthOpen(false)}>取消</button>
                <button type="submit" className="btn" disabled={authBusy}>{authBusy ? '验证中…' : '登录'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {formOpen && (
        <div className="lk-mask" onMouseDown={(e) => e.target === e.currentTarget && setFormOpen(false)}>
          <div className="lk-modal card" role="dialog" aria-modal="true" aria-label={editing ? '编辑网址' : '新增网址'}>
            <div className="lk-modal-h mono">// {editing ? 'EDIT LINK' : 'NEW LINK'}</div>
            <form onSubmit={handleSubmit}>
              <label className="lk-field">
                <span>分类</span>
                <select
                  className="lk-input"
                  value={form.category}
                  onChange={(e) => {
                    if (e.target.value === NEW_CAT) {
                      setNewCatOpen(true)
                      setNewCatErr('')
                    } else {
                      setForm({ ...form, category: e.target.value })
                    }
                  }}
                >
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  <option value={NEW_CAT}>+ 新建分类…</option>
                </select>
              </label>
              {newCatOpen && (
                <div className="lk-newcat">
                  <div className="lk-newcat-row">
                    <input
                      className="lk-input"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      maxLength={24}
                      placeholder="输入新分类名，如：视频会员"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); handleCreateCategory() }
                        if (e.key === 'Escape') { setNewCatOpen(false); setNewCatErr('') }
                      }}
                    />
                    <button type="button" className="btn" disabled={newCatBusy} onClick={handleCreateCategory}>
                      {newCatBusy ? '创建中…' : '创建并选中'}
                    </button>
                    <button type="button" className="btn ghost" onClick={() => { setNewCatOpen(false); setNewCatErr('') }}>取消</button>
                  </div>
                  {newCatErr && <p className="lk-err mono">{newCatErr}</p>}
                </div>
              )}
              <label className="lk-field">
                <span>名称</span>
                <input className="lk-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={80} placeholder="如：某 AI 会员共享" required />
              </label>
              <label className="lk-field">
                <span>网址</span>
                <input className="lk-input mono" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} maxLength={1000} placeholder="https://…" required />
              </label>
              <label className="lk-field">
                <span>备注（可选）</span>
                <input className="lk-input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} placeholder="有效期、使用说明等" />
              </label>
              {formErr && <p className="lk-err mono">{formErr}</p>}
              <div className="lk-modal-actions">
                <button type="button" className="btn ghost" onClick={() => setFormOpen(false)}>取消</button>
                <button type="submit" className="btn" disabled={formBusy}>{formBusy ? '保存中…' : '保存'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
