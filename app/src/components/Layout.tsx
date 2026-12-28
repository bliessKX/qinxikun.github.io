import type { ReactNode } from 'react'
import { NavLink, Link, useLocation } from 'react-router-dom'
import { GUESTBOOK_ENABLED } from '../lib/backend'
import { toggleTheme, useTheme } from '../lib/theme'

const NAV = [
  { to: '/', label: 'home' },
  { to: '/blog', label: 'blog' },
  { to: '/tools', label: 'tools' },
  { to: '/links', label: 'links' },
  { to: '/flights', label: 'flights' },
  { to: '/news', label: 'news' },
  { to: '/apis', label: 'apis' },
  { to: '/games', label: 'games' },
  { to: '/knowledge', label: 'knowledge' },
  { to: '/lab', label: 'lab' },
  { to: '/workbench', label: 'workbench' },
  { to: '/projects', label: 'projects' },
  { to: '/guestbook', label: 'guestbook' },
  { to: '/about', label: 'about' },
].filter((n) => n.to !== '/guestbook' || GUESTBOOK_ENABLED)

/* 明暗切换图标：暗色下显示太阳（点一下到亮色），亮色下显示月亮 */
const SUN = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
  </svg>
)
const MOON = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

export default function Layout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const section = pathname.split('/')[1] || ''
  const theme = useTheme()

  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand">
          NICE<span className="dot">.</span>BLOG<sup style={{ fontSize: 9, color: 'var(--muted)' }}>2.0</sup>
        </Link>
        <nav className="nav" aria-label="主导航">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={() => (n.to === '/' ? (section === '' ? 'on' : '') : n.to.startsWith('/' + section) && section ? 'on' : '')}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <button
          className="theme-toggle"
          onClick={toggleTheme}
          title={theme === 'dark' ? '切换到亮色' : '切换到暗色'}
          aria-label={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
        >
          {theme === 'dark' ? SUN : MOON}
        </button>
      </header>

      <main>{children}</main>

      <footer className="footer">
        <div>NICE.BLOG 2.0 · Interactive Developer Platform</div>
        <div className="f-links">
          <Link to="/stats">访问统计</Link>
          <Link to="/links">网址收藏</Link>
          <Link to="/flights">航班动态</Link>
          <Link to="/news">新闻检索</Link>
          <Link to="/apis">公共接口台</Link>
          <Link to="/games">街机大厅</Link>
          {GUESTBOOK_ENABLED && <Link to="/guestbook">留言板</Link>}
          <a href="./tools/json.html">JSON 工具</a>
          <a href="./tools/commands.html">命令速查</a>
          <a href="./tools/what-to-eat.html">吃什么转盘</a>
          <a href="mailto:iceio@outlook.com">iceio@outlook.com</a>
        </div>
      </footer>
    </>
  )
}
