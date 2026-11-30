import { useEffect, useRef, useState } from 'react'
import { useRise } from '../App'

type Role = 'user' | 'assistant'
interface Msg { role: Role; content: string; ts: number }

const LS_KEY = 'nice2.ai.chat.v1'
const MAX_KEEP = 50
const SYSTEM_PROMPT = '你是本技术博客站内的 AI 助手，回答简洁专业。'

const SAMPLES = [
  '这个博客用了哪些技术栈？',
  '推荐几篇值得先读的笔记',
  '知识图谱页面是怎么实现的？',
  '帮我解释一下什么是 CORS',
]

function loadMsgs(): Msg[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return []
    const arr: unknown = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((m): m is Msg =>
        !!m && typeof m === 'object'
        && ((m as Msg).role === 'user' || (m as Msg).role === 'assistant')
        && typeof (m as Msg).content === 'string')
      .slice(-MAX_KEEP)
  } catch { return [] }
}

export default function AiChat() {
  useRise()
  const [msgs, setMsgs] = useState<Msg[]>(loadMsgs)
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [err, setErr] = useState('')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => { document.title = 'AI 聊天 — NICE.BLOG 2.0' }, [])

  useEffect(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(msgs.slice(-MAX_KEEP))) } catch { /* 忽略 */ }
  }, [msgs])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [msgs, sending])

  async function requestReply(history: Msg[]) {
    setSending(true)
    setErr('')
    try {
      const r = await fetch('https://text.pollinations.ai/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'openai',
          private: true,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            ...history.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      const text = (await r.text()).trim()
      if (!text) throw new Error('空响应')
      setMsgs((prev) => [...prev, { role: 'assistant', content: text, ts: Date.now() }])
    } catch (e) {
      setErr('发送失败：' + (e instanceof Error ? e.message : '网络异常') + '，请检查网络后重试。')
    } finally {
      setSending(false)
    }
  }

  function send(text: string) {
    const content = text.trim()
    if (!content || sending) return
    const next: Msg[] = [...msgs, { role: 'user', content, ts: Date.now() }]
    setMsgs(next)
    setInput('')
    void requestReply(next)
  }

  function retry() {
    const last = msgs[msgs.length - 1]
    if (sending || !last || last.role !== 'user') return
    void requestReply(msgs)
  }

  function clearAll() {
    if (sending || msgs.length === 0) return
    if (!window.confirm('清空全部对话记录？')) return
    setMsgs([])
    setErr('')
    try { localStorage.removeItem(LS_KEY) } catch { /* 忽略 */ }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send(input)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1><span className="slash">/</span>ai</h1>
        <p>站内 AI 助手：聊代码、聊工具、聊博客内容。由 Pollinations.ai 免费开源模型驱动。</p>
      </div>

      <div className="card rise" style={{ padding: 16 }}>
        {msgs.length === 0 && (
          <div style={{ marginBottom: 14 }}>
            <p className="muted" style={{ marginTop: 0 }}>还没开始对话，试试这些：</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {SAMPLES.map((s) => (
                <button key={s} className="kg-chip" onClick={() => send(s)} disabled={sending}>{s}</button>
              ))}
            </div>
          </div>
        )}

        <div ref={listRef} style={{ maxHeight: '52vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
          {msgs.map((m, i) => (
            <div
              key={m.ts + '-' + i}
              style={{
                alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                maxWidth: '82%',
                padding: '8px 12px',
                borderRadius: 'var(--radius)',
                border: '1px solid var(--line-soft)',
                background: m.role === 'user' ? 'var(--bg-hover)' : 'var(--bg-elev)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              <div className="mono muted" style={{ fontSize: 11, marginBottom: 4 }}>
                {m.role === 'user' ? '你' : 'AI'}
              </div>
              {m.content}
            </div>
          ))}
          {sending && (
            <div className="mono muted" style={{ alignSelf: 'flex-start', fontSize: 12 }}>AI 正在输入…</div>
          )}
        </div>

        {err && (
          <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--amber)' }}>{err}</span>
            <button className="btn ghost" onClick={retry} disabled={sending}>重试</button>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'flex-end' }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            placeholder="输入消息，Enter 发送，Shift+Enter 换行"
            style={{
              flex: 1,
              padding: '10px 12px',
              background: 'var(--bg-elev)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius)',
              color: 'var(--ink)',
              font: 'inherit',
              resize: 'vertical',
            }}
          />
          <button className="btn" onClick={() => send(input)} disabled={sending || !input.trim()}>
            {sending ? '发送中…' : '发送'}
          </button>
          <button className="btn ghost" onClick={clearAll} disabled={sending || msgs.length === 0}>
            清空对话
          </button>
        </div>
      </div>

      <section className="section rise">
        <h3>说明</h3>
        <p className="muted">
          本页由 <a href="https://pollinations.ai" target="_blank" rel="noopener">Pollinations.ai</a> 免费开源模型驱动；
          对话仅保存在本机浏览器（localStorage，最多保留 {MAX_KEEP} 条），纯前端实现、无后端服务，刷新页面后自动恢复。
        </p>
      </section>
    </div>
  )
}
