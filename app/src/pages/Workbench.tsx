import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
import imageCompression from 'browser-image-compression'
import { useRise } from '../App'

/* 重依赖拆独立 chunk：只有切到对应 tab 才下载 */
const MonacoPane = lazy(() => import('../components/wb/MonacoPane'))
const SqlPane = lazy(() => import('../components/wb/SqlPane'))
const MermaidPane = lazy(() => import('../components/wb/MermaidPane'))
const ChartPane = lazy(() => import('../components/wb/ChartPane'))

type Tab = 'code' | 'sql' | 'mermaid' | 'chart' | 'http' | 'encode' | 'qr' | 'image'
const TABS: { id: Tab; label: string; hint: string }[] = [
  { id: 'code', label: '代码编辑器', hint: 'Monaco · 多语言高亮' },
  { id: 'sql', label: 'SQL 沙箱', hint: 'sql.js · SQLite 内存库' },
  { id: 'mermaid', label: '流程图', hint: 'Mermaid · 架构可视化' },
  { id: 'chart', label: '图表渲染', hint: 'ECharts · CSV 出图' },
  { id: 'http', label: 'HTTP 请求台', hint: 'fetch · 自定义调试' },
  { id: 'encode', label: '编码工具', hint: 'JWT / UUID / 哈希' },
  { id: 'qr', label: '二维码', hint: 'qrcode · 链接生成' },
  { id: 'image', label: '图片压缩', hint: '本地压缩 · 不上传' },
]

const Fallback = () => <div className="wb-loading mono">组件加载中…</div>

/* ---------------- HTTP 请求台 ---------------- */
function HttpPane() {
  const [method, setMethod] = useState('GET')
  const [url, setUrl] = useState('https://jsonplaceholder.typicode.com/posts/1')
  const [headers, setHeaders] = useState('Accept: application/json')
  const [body, setBody] = useState('')
  const [out, setOut] = useState('')
  const [ms, setMs] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true); setOut(''); setMs(null)
    const t0 = performance.now()
    try {
      const hdrs: Record<string, string> = {}
      headers.split(/\r?\n/).forEach((line) => { const i = line.indexOf(':'); if (i > 0) hdrs[line.slice(0, i).trim()] = line.slice(i + 1).trim() })
      const res = await fetch(url, {
        method,
        headers: hdrs,
        ...(method === 'GET' || method === 'HEAD' ? {} : { body }),
        signal: AbortSignal.timeout(12000),
      })
      const text = await res.text()
      setMs(Math.round(performance.now() - t0))
      setOut(`${res.status} ${res.statusText}\n${'-'.repeat(40)}\n${text.slice(0, 20000)}`)
    } catch (e) { setOut('请求失败：' + (e as Error).message) }
    finally { setBusy(false) }
  }

  return (
    <div className="wb-http">
      <div className="wb-http-bar">
        <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="请求方法">
          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'].map((m) => <option key={m}>{m}</option>)}
        </select>
        <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label="请求地址" spellCheck={false} />
        <button type="button" className="kg-chip on" onClick={send} disabled={busy}>{busy ? '请求中…' : '发送'}</button>
        {ms !== null && <span className="mono wb-hint">{ms}ms</span>}
      </div>
      <div className="wb-http-grid">
        <div>
          <label className="wb-label mono">请求头（每行 key: value）</label>
          <textarea className="wb-codearea" value={headers} onChange={(e) => setHeaders(e.target.value)} spellCheck={false} />
          {method !== 'GET' && method !== 'HEAD' && <>
            <label className="wb-label mono">请求体</label>
            <textarea className="wb-codearea" value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} />
          </>}
        </div>
        <div>
          <label className="wb-label mono">响应</label>
          <pre className="wb-codearea wb-out" aria-live="polite">{out || '等待发送…'}</pre>
        </div>
      </div>
    </div>
  )
}

/* ---------------- 编码工具 ---------------- */
function b64url(s: string) { return s.replace(/-/g, '+').replace(/_/g, '/') }
function decodeJwt(token: string) {
  try {
    const parts = token.trim().split('.')
    if (parts.length < 2) return { error: '不是有效的 JWT（缺少载荷段）' }
    const dec = (p: string) => JSON.parse(decodeURIComponent(Array.from(atob(b64url(p))).map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join('')))
    return { header: dec(parts[0]), payload: dec(parts[1]) }
  } catch (e) { return { error: (e as Error).message } }
}
async function digest(msg: string, alg: 'SHA-256' | 'SHA-1' | 'SHA-512') {
  const buf = await crypto.subtle.digest(alg, new TextEncoder().encode(msg))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function EncodePane() {
  const [jwt, setJwt] = useState('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6Ik5JQ0UuQkxPRyIsImlhdCI6MTcxMDAwMDAwMH0.signature')
  const [msg, setMsg] = useState('NICE.BLOG 2.0')
  const [hashes, setHashes] = useState<Record<string, string>>({})
  const [uuid, setUuid] = useState(() => crypto.randomUUID())

  useEffect(() => {
    let alive = true
    Promise.all([digest(msg, 'SHA-256'), digest(msg, 'SHA-1'), digest(msg, 'SHA-512')]).then((v) => {
      if (alive) setHashes({ 'SHA-256': v[0], 'SHA-1': v[1], 'SHA-512': v[2] })
    })
    return () => { alive = false }
  }, [msg])

  const decoded = decodeJwt(jwt)
  return (
    <div className="wb-encode">
      <div className="card wb-card">
        <h4>JWT 解码</h4>
        <p className="wb-desc mono">只看不验签 · 数据不上传</p>
        <textarea className="wb-codearea" value={jwt} onChange={(e) => setJwt(e.target.value)} spellCheck={false} aria-label="JWT Token" />
        {'error' in decoded
          ? <pre className="err">{decoded.error}</pre>
          : <div className="wb-jwt">
              <div><span className="wb-label mono">HEADER</span><pre>{JSON.stringify(decoded.header, null, 2)}</pre></div>
              <div><span className="wb-label mono">PAYLOAD</span><pre>{JSON.stringify(decoded.payload, null, 2)}</pre></div>
            </div>}
      </div>
      <div className="card wb-card">
        <h4>哈希 / UUID</h4>
        <p className="wb-desc mono">Web Crypto 本地计算</p>
        <input className="wb-input" value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="哈希原文" />
        {Object.entries(hashes).map(([k, v]) => (
          <div key={k} className="wb-hash"><span className="mono">{k}</span><code>{v || '计算中…'}</code></div>
        ))}
        <div className="wb-hash"><span className="mono">UUID v4</span><code>{uuid}</code></div>
        <button type="button" className="kg-chip" onClick={() => setUuid(crypto.randomUUID())}>换一个</button>
      </div>
    </div>
  )
}

/* ---------------- 二维码 ---------------- */
function QrPane() {
  const [text, setText] = useState('https://qxkk.dpdns.org/2.0/')
  const [url, setUrl] = useState('')
  const [fg, setFg] = useState('#0b0e14')
  const [bg, setBg] = useState('#f0a832')

  useEffect(() => {
    let alive = true
    QRCode.toDataURL(text, { width: 320, margin: 2, color: { dark: fg, light: bg }, errorCorrectionLevel: 'M' })
      .then((u) => { if (alive) setUrl(u) }).catch(() => { if (alive) setUrl('') })
    return () => { alive = false }
  }, [text, fg, bg])

  const download = () => {
    const a = document.createElement('a'); a.href = url; a.download = 'nice-blog-qr.png'; a.click()
  }

  return (
    <div className="wb-qr">
      <div className="card wb-card">
        <h4>生成二维码</h4>
        <p className="wb-desc mono">文章链接 / 游戏分享 · 本地生成</p>
        <textarea className="wb-codearea" value={text} onChange={(e) => setText(e.target.value)} aria-label="二维码内容" />
        <div className="wb-colors">
          <label>前景<input type="color" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="前景色" /></label>
          <label>背景<input type="color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="背景色" /></label>
          <button type="button" className="kg-chip" onClick={() => { setFg('#0b0e14'); setBg('#f0a832') }}>站点配色</button>
        </div>
      </div>
      <div className="card wb-card wb-qr-preview">
        {url ? <img src={url} alt="生成的二维码" /> : <span className="mono">生成中…</span>}
        <button type="button" className="kg-chip on" onClick={download} disabled={!url}>下载 PNG</button>
      </div>
    </div>
  )
}

/* ---------------- 图片压缩 ---------------- */
function ImagePane() {
  const [file, setFile] = useState<File | null>(null)
  const [quality, setQuality] = useState(0.75)
  const [maxSize, setMaxSize] = useState(1)
  const [result, setResult] = useState<{ url: string; size: number; type: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const compress = async () => {
    if (!file) return
    setBusy(true)
    try {
      const out = await imageCompression(file, {
        maxSizeMB: maxSize, maxWidthOrHeight: 1920,
        initialQuality: quality, useWebWorker: true,
      })
      setResult({ url: URL.createObjectURL(out), size: out.size, type: out.type })
    } catch (e) { setResult(null); alert('压缩失败：' + (e as Error).message) }
    finally { setBusy(false) }
  }

  const fmtSize = (n: number) => n > 1024 * 1024 ? (n / 1024 / 1024).toFixed(2) + ' MB' : Math.round(n / 1024) + ' KB'
  const download = () => {
    if (!result) return
    const a = document.createElement('a'); a.href = result.url; a.download = 'compressed-' + (file?.name ?? 'image'); a.click()
  }

  return (
    <div className="wb-image">
      <div className="card wb-card">
        <h4>图片压缩</h4>
        <p className="wb-desc mono">浏览器本地处理 · 图片不上传服务器</p>
        <input ref={inputRef} type="file" accept="image/*" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null) }} aria-label="选择图片" />
        {file && <div className="mono wb-hint">原图：{file.name} · {fmtSize(file.size)}</div>}
        <label className="wb-range mono">质量 {Math.round(quality * 100)}%
          <input type="range" min={0.1} max={1} step={0.05} value={quality} onChange={(e) => setQuality(+e.target.value)} />
        </label>
        <label className="wb-range mono">上限 {maxSize} MB
          <input type="range" min={0.1} max={5} step={0.1} value={maxSize} onChange={(e) => setMaxSize(+e.target.value)} />
        </label>
        <button type="button" className="kg-chip on" onClick={compress} disabled={!file || busy}>{busy ? '压缩中…' : '开始压缩'}</button>
      </div>
      <div className="card wb-card wb-image-preview">
        {result ? <>
          <img src={result.url} alt="压缩预览" />
          <div className="mono wb-hint">压缩后 {fmtSize(result.size)} · {result.type}</div>
          <button type="button" className="kg-chip on" onClick={download}>下载</button>
        </> : <span className="mono wb-hint">选择图片后在此预览</span>}
      </div>
    </div>
  )
}

/* ---------------- 主页面 ---------------- */
export default function Workbench() {
  useRise()
  const [tab, setTab] = useState<Tab>('code')
  useEffect(() => { document.title = 'Workbench — NICE.BLOG 2.0' }, [])
  const current = useMemo(() => TABS.find((t) => t.id === tab)!, [tab])

  return (
    <div className="page wb-page">
      <div className="page-head">
        <h1><span className="slash">/</span>workbench</h1>
        <p>开源组件工作台 —— 代码、SQL、图表、编码、二维码，全部在本机浏览器完成，输入不上传。</p>
      </div>

      <div className="wb-tabs" role="tablist" aria-label="工具分类">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id}
            className={`wb-tab ${tab === t.id ? 'on' : ''}`} onClick={() => setTab(t.id)}>
            <b>{t.label}</b><small className="mono">{t.hint}</small>
          </button>
        ))}
      </div>

      <div className="wb-panel" role="tabpanel">
        <div className="wb-panel-head mono">
          <span className="wb-dot" /> {current.label} <span className="wb-hint">· {current.hint}</span>
        </div>
        {tab === 'code' && <Suspense fallback={<Fallback />}><MonacoPane /></Suspense>}
        {tab === 'sql' && <Suspense fallback={<Fallback />}><SqlPane /></Suspense>}
        {tab === 'mermaid' && <Suspense fallback={<Fallback />}><MermaidPane /></Suspense>}
        {tab === 'chart' && <Suspense fallback={<Fallback />}><ChartPane /></Suspense>}
        {tab === 'http' && <HttpPane />}
        {tab === 'encode' && <EncodePane />}
        {tab === 'qr' && <QrPane />}
        {tab === 'image' && <ImagePane />}
      </div>
    </div>
  )
}
