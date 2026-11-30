import { useCallback, useEffect, useState } from 'react'
import { useRise } from '../App'

/* GitHub 个人面板：REST 免认证接口（60 次/小时）+ ghchart 贡献热力图。 */

interface GhUser {
  login: string
  name: string | null
  avatar_url: string
  bio: string | null
  followers: number
  following: number
  public_repos: number
  created_at: string
  html_url: string
}

interface GhRepo {
  id: number
  name: string
  description: string | null
  language: string | null
  stargazers_count: number
  forks_count: number
  pushed_at: string
  html_url: string
}

type SortKey = 'star' | 'pushed'

const fmtDate = (iso: string) => iso.slice(0, 10)

export default function Github() {
  useRise()
  useEffect(() => { document.title = 'GitHub — NICE.BLOG 2.0' }, [])

  const [draft, setDraft] = useState('qinxikun')
  const [user, setUser] = useState<GhUser | null>(null)
  const [repos, setRepos] = useState<GhRepo[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [sort, setSort] = useState<SortKey>('star')
  const [chartFailed, setChartFailed] = useState(false)

  const load = useCallback(async (name: string) => {
    const login = name.trim()
    if (!login) return
    setLoading(true)
    setError('')
    setUser(null)
    setRepos([])
    setChartFailed(false)
    try {
      const [uRes, rRes] = await Promise.all([
        fetch(`https://api.github.com/users/${encodeURIComponent(login)}`),
        fetch(`https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed`),
      ])
      const limited = [uRes, rRes].find(
        (r) => r.status === 403 && r.headers.get('X-RateLimit-Remaining') === '0',
      )
      if (limited) {
        const reset = Number(limited.headers.get('X-RateLimit-Reset') || 0) * 1000
        const when = reset
          ? new Date(reset).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
          : '下个整点'
        setError(`接口限流中，${when} 点后重置`)
        return
      }
      if (uRes.status === 404) {
        setError('用户不存在')
        return
      }
      if (!uRes.ok || !rRes.ok) {
        setError(`请求失败（HTTP ${uRes.ok ? rRes.status : uRes.status}），稍后再试`)
        return
      }
      setUser(await uRes.json())
      setRepos(await rRes.json())
    } catch {
      setError('网络异常，请求没发出去')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load('qinxikun') }, [load])

  const totalStars = repos.reduce((s, r) => s + r.stargazers_count, 0)
  const totalForks = repos.reduce((s, r) => s + r.forks_count, 0)
  const langCount = new Map<string, number>()
  repos.forEach((r) => {
    if (r.language) langCount.set(r.language, (langCount.get(r.language) || 0) + 1)
  })
  const topLangs = [...langCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const langMax = topLangs[0]?.[1] || 1

  const shownRepos = [...repos]
    .sort((a, b) => {
      const starFirst = b.stargazers_count - a.stargazers_count
      if (sort === 'star') return starFirst || b.pushed_at.localeCompare(a.pushed_at)
      return b.pushed_at.localeCompare(a.pushed_at) || starFirst
    })
    .slice(0, 30)

  return (
    <div className="page">
      <div className="page-head">
        <h1><span className="slash">/</span>github</h1>
        <p>GitHub 个人面板：资料、仓库、语言分布与贡献热力图，全部走免认证 REST 接口实时拉取。</p>
        <div style={{ marginTop: 18, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); load(draft) } }}
            placeholder="GitHub 用户名"
            aria-label="GitHub 用户名"
            spellCheck={false}
            style={{
              maxWidth: 260, width: '100%',
              fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--ink)',
              background: 'var(--bg-elev)', border: '1px solid var(--line)',
              borderRadius: 4, padding: '9px 13px',
            }}
          />
          <button className="btn" type="button" onClick={() => load(draft)} disabled={loading}>
            {loading ? '查询中…' : '查询'}
          </button>
        </div>
      </div>

      {loading && <p className="mono muted" style={{ marginBottom: 20 }}>正在请求 api.github.com …</p>}

      {error && (
        <div className="card rise" style={{ marginBottom: 24 }} role="alert">
          <b>{error}</b>
          <p className="muted" style={{ margin: '8px 0 14px' }}>
            免认证接口限 60 次/小时（按出口 IP 计），到点自动恢复。
          </p>
          <button className="btn ghost" type="button" onClick={() => load(draft)}>重试</button>
        </div>
      )}

      {user && !loading && (
        <>
          <div className="grid c2" style={{ marginBottom: 24 }}>
            <div className="card rise">
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 12 }}>
                <img
                  src={user.avatar_url} alt={`${user.login} 的头像`} width={64} height={64}
                  style={{ borderRadius: '50%', border: '1px solid var(--line)' }}
                />
                <div>
                  <div style={{ fontSize: 17, fontWeight: 600 }}>
                    {user.name || user.login}
                    <span className="mono muted" style={{ marginLeft: 8, fontSize: 12, fontWeight: 400 }}>@{user.login}</span>
                  </div>
                  <a className="mono" href={user.html_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>
                    {user.html_url} ↗
                  </a>
                </div>
              </div>
              {user.bio && <p className="muted" style={{ marginBottom: 12 }}>{user.bio}</p>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <span className="tag">followers {user.followers}</span>
                <span className="tag">following {user.following}</span>
                <span className="tag">公开仓库 {user.public_repos}</span>
                <span className="tag">注册于 {fmtDate(user.created_at)}</span>
              </div>
            </div>

            <div className="card rise">
              <h3 style={{ marginTop: 0 }}>仓库统计</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                <span className="tag">★ 总 star {totalStars}</span>
                <span className="tag">⑂ 总 fork {totalForks}</span>
                <span className="tag">已抓取 {repos.length} 个仓库</span>
              </div>
              {topLangs.length > 0 ? topLangs.map(([lang, n]) => (
                <div key={lang} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                    <span className="mono">{lang}</span>
                    <span className="muted mono">{n}</span>
                  </div>
                  <div style={{ height: 6, background: 'var(--bg-hover)', borderRadius: 3 }}>
                    <div style={{
                      height: '100%', borderRadius: 3, background: 'var(--amber)',
                      width: `${Math.max(4, (n / langMax) * 100)}%`,
                    }} />
                  </div>
                </div>
              )) : <p className="muted">这批仓库没有标注语言。</p>}
            </div>
          </div>

          <section className="section rise" style={{ marginTop: 0, marginBottom: 24 }}>
            <h3>贡献热力图</h3>
            {chartFailed ? (
              <p className="muted">热力图加载失败（ghchart.rshah.org 可能暂时不可用），稍后再试。</p>
            ) : (
              <img
                key={user.login}
                src={`https://ghchart.rshah.org/${user.login}`}
                alt={`${user.login} 的 GitHub 贡献热力图`}
                onError={() => setChartFailed(true)}
                style={{ width: '100%', maxWidth: 720, border: '1px solid var(--line-soft)', borderRadius: 'var(--radius)', background: 'var(--bg-elev)' }}
              />
            )}
          </section>

          <section className="section rise" style={{ marginTop: 0, marginBottom: 24 }}>
            <h3>仓库列表 <span className="muted mono" style={{ fontSize: 12 }}>star &gt; 0 优先 · 最多 30 个</span></h3>
            <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
              <button className={sort === 'star' ? 'btn' : 'btn ghost'} type="button" onClick={() => setSort('star')}>按 star</button>
              <button className={sort === 'pushed' ? 'btn' : 'btn ghost'} type="button" onClick={() => setSort('pushed')}>按最近更新</button>
            </div>
            <div className="grid c2">
              {shownRepos.map((r) => (
                <div key={r.id} className="card rise in">
                  <a href={r.html_url} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 600 }}>
                    {r.name} ↗
                  </a>
                  <p className="muted" style={{ margin: '8px 0 10px', fontSize: 13 }}>
                    {r.description || '（没有描述）'}
                  </p>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {r.language && <span className="tag">{r.language}</span>}
                    <span className="tag">★ {r.stargazers_count}</span>
                    <span className="tag">⑂ {r.forks_count}</span>
                    <span className="tag">push {fmtDate(r.pushed_at)}</span>
                  </div>
                </div>
              ))}
            </div>
            {shownRepos.length === 0 && <p className="muted">这个用户还没有公开仓库。</p>}
          </section>
        </>
      )}

      <section className="section" style={{ marginTop: 24 }}>
        <h3>说明</h3>
        <p className="muted">
          数据来自 <a href="https://api.github.com" target="_blank" rel="noopener noreferrer">GitHub REST API</a>
          （用户资料 + 仓库列表两个端点）。免认证访问限 60 次/小时（按出口 IP 计），触发限流后按响应头
          <span className="mono"> X-RateLimit-Reset</span> 的时间点自动恢复，页面会给出提示与重试按钮。
        </p>
        <p className="muted">
          贡献热力图由开源项目 <a href="https://github.com/2016rshah/githubchart-api" target="_blank" rel="noopener noreferrer">ghchart.rshah.org</a> 提供（MIT，作者 Rushi Shah）。
        </p>
      </section>
    </div>
  )
}
