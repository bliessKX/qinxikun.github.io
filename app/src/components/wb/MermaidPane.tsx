import { useEffect, useRef, useState } from 'react'
import mermaid from 'mermaid'
import { useTheme } from '../../lib/theme'

const SAMPLE = `flowchart LR
  A[客户端] --> B{网关}
  B -->|认证| C[Shiro]
  B -->|业务| D[curing 服务]
  D --> E[(MySQL)]
  D --> F[(Redis)]
  D --> G[RabbitMQ]
  G --> H[消息消费者]`

export default function MermaidPane() {
  const [text, setText] = useState(SAMPLE)
  const [svg, setSvg] = useState('')
  const [error, setError] = useState('')
  const seqRef = useRef(0)
  const mode = useTheme()

  /* 跟随站点明暗主题，避免亮色皮肤下生成深灰底黑字看不清 */
  useEffect(() => {
    mermaid.initialize({
      startOnLoad: false,
      theme: mode === 'dark' ? 'dark' : 'base',
      themeVariables: mode === 'dark' ? undefined : {
        primaryColor: '#fff8e8', primaryTextColor: '#1a1208', primaryBorderColor: '#c9962e',
        lineColor: '#8a6a2e', secondaryColor: '#e8f4f5', tertiaryColor: '#f0ede2',
        fontFamily: 'monospace',
      },
      securityLevel: 'strict', fontFamily: 'monospace',
    })
  }, [mode])

  const render = async () => {
    try {
      const { svg: out } = await mermaid.render('wb-graph-' + (++seqRef.current), text)
      setSvg(out); setError('')
    } catch (e) { setError((e as Error).message) }
  }

  useEffect(() => { void render() /* eslint-disable-line react-hooks/exhaustive-deps */ }, [mode])

  return (
    <div className="wb-mermaid">
      <div className="wb-toolbar">
        <span className="mono wb-hint">架构图 / 时序图 · Mermaid 语法</span>
        <button type="button" className="kg-chip on" onClick={render}>重新渲染</button>
      </div>
      <div className="wb-mermaid-grid">
        <textarea className="wb-codearea" value={text} onChange={(e) => setText(e.target.value)} aria-label="Mermaid 源码" spellCheck={false} />
        <div className="wb-mermaid-out" aria-live="polite">
          {error ? <pre className="err">{error}</pre> : <div className="wb-svg" dangerouslySetInnerHTML={{ __html: svg }} />}
        </div>
      </div>
    </div>
  )
}
