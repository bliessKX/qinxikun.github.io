import { useEffect, useRef, useState } from 'react'
import Editor, { loader, type OnMount } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'

/* 关键：@monaco-editor/react 默认从 CDN 拉 monaco，国内网络会挂。
 * 这里把本地 npm 包注入 loader，worker 走 Vite ?worker 打包，全程零外部请求。 */
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'

self.MonacoEnvironment = {
  getWorker(_: string, label: string) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
    return new editorWorker()
  },
}
loader.config({ monaco })

const DEFAULT = `// 终端风格代码工作台 · 本地运行，输入不上传
function fib(n) {
  const dp = [0, 1]
  for (let i = 2; i <= n; i++) dp[i] = dp[i - 1] + dp[i - 2]
  return dp[n]
}
console.log(Array.from({ length: 10 }, (_, i) => fib(i)).join(', '))
`

const LANGS = ['javascript', 'typescript', 'json', 'html', 'css', 'python', 'java', 'sql', 'markdown']
const THEMES = ['vs-dark', 'vs'] as const

export default function MonacoPane() {
  const [lang, setLang] = useState('javascript')
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('vs-dark')
  const [code, setCode] = useState(DEFAULT)
  const [copied, setCopied] = useState(false)
  const ref = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)

  const onMount: OnMount = (editor) => { ref.current = editor }

  useEffect(() => {
    /* 切语言时给个对应示例，避免空编辑器让人无从下手 */
    const samples: Record<string, string> = {
      json: '{\n  "site": "NICE.BLOG",\n  "version": 2,\n  "stack": ["React", "Vite", "TS"]\n}',
      python: '# Python 3\nxs = [1, 2, 3, 4, 5]\nprint(sum(x * x for x in xs))',
      java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("hello, NICE.BLOG");\n  }\n}',
      sql: 'SELECT id, title, created_at\nFROM articles\nWHERE published = 1\nORDER BY created_at DESC\nLIMIT 10;',
      html: '<!-- 片段 -->\n<article class="card">\n  <h4>终端风</h4>\n  <p>粗线框 + 琥珀高亮</p>\n</article>',
      css: '.card {\n  border: 1px solid var(--line);\n  color: var(--amber);\n}',
      markdown: '# 标题\n\n- 列表项一\n- 列表项二\n\n**加粗** 与 `代码`。',
    }
    if (samples[lang]) setCode(samples[lang])
  }, [lang])

  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); window.setTimeout(() => setCopied(false), 1400) } catch { setCopied(false) }
  }

  return (
    <div className="wb-monaco">
      <div className="wb-toolbar">
        <label>语言
          <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label="代码语言">
            {LANGS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
        <label>主题
          <select value={theme} onChange={(e) => setTheme(e.target.value as (typeof THEMES)[number])} aria-label="编辑器主题">
            <option value="vs-dark">vs-dark</option>
            <option value="vs">vs</option>
          </select>
        </label>
        <button type="button" className="kg-chip" onClick={copy}>{copied ? '已复制 ✓' : '复制代码'}</button>
        <span className="wb-hint mono">Ctrl/⌘ + S 格式化 · 本地 worker，零 CDN</span>
      </div>
      <div className="wb-editor-shell">
        <Editor
          height="420px"
          language={lang}
          theme={theme}
          value={code}
          onChange={(v) => setCode(v ?? '')}
          onMount={onMount}
          loading={<div className="wb-loading mono">编辑器加载中…</div>}
          options={{
            fontSize: 13, fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
            lineHeight: 21, minimap: { enabled: false }, scrollBeyondLastLine: false,
            tabSize: 2, automaticLayout: true, padding: { top: 14, bottom: 14 },
            renderLineHighlight: 'line', smoothScrolling: true,
          }}
        />
      </div>
    </div>
  )
}
