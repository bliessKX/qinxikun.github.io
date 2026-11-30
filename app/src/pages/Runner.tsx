import { useEffect, useRef, useState } from 'react'
import { useRise } from '../App'

/* --------------------------------------------------------- Piston 类型与常量 */

interface Runtime { language: string; version: string; aliases?: string[]; runtime?: string }
interface Lang { id: string; version: string; file: string; sample: string }

const API = 'https://emkc.org/api/v2/piston'
const WANTED = ['javascript', 'python', 'java', 'typescript', 'go', 'rust', 'c', 'c++', 'php', 'ruby', 'bash']

const FILES: Record<string, string> = {
  javascript: 'main.js', python: 'main.py', java: 'Main.java', typescript: 'main.ts',
  go: 'main.go', rust: 'main.rs', c: 'main.c', 'c++': 'main.cpp', php: 'main.php',
  ruby: 'main.rb', bash: 'main.sh',
}

const SAMPLES: Record<string, string> = {
  javascript: `// JavaScript (Node)\nconst xs = [1, 2, 3, 4, 5]\nconsole.log('sum =', xs.reduce((a, b) => a + b, 0))\nconsole.log('hello, piston!')\n`,
  python: `# Python 3\nxs = [1, 2, 3, 4, 5]\nprint('sum =', sum(xs))\nprint('hello, piston!')\n`,
  java: `public class Main {\n  public static void main(String[] args) {\n    int sum = 0;\n    for (int i = 1; i <= 5; i++) sum += i;\n    System.out.println("sum = " + sum);\n    System.out.println("hello, piston!");\n  }\n}\n`,
  typescript: `// TypeScript\nconst xs: number[] = [1, 2, 3, 4, 5]\nconsole.log('sum =', xs.reduce((a, b) => a + b, 0))\nconsole.log('hello, piston!')\n`,
  go: `package main\n\nimport "fmt"\n\nfunc main() {\n\tsum := 0\n\tfor i := 1; i <= 5; i++ {\n\t\tsum += i\n\t}\n\tfmt.Println("sum =", sum)\n\tfmt.Println("hello, piston!")\n}\n`,
  rust: `fn main() {\n    let sum: i32 = (1..=5).sum();\n    println!("sum = {}", sum);\n    println!("hello, piston!");\n}\n`,
  c: `#include <stdio.h>\n\nint main(void) {\n    int sum = 0;\n    for (int i = 1; i <= 5; i++) sum += i;\n    printf("sum = %d\\n", sum);\n    printf("hello, piston!\\n");\n    return 0;\n}\n`,
  'c++': `#include <iostream>\n\nint main() {\n    int sum = 0;\n    for (int i = 1; i <= 5; i++) sum += i;\n    std::cout << "sum = " << sum << "\\n";\n    std::cout << "hello, piston!" << std::endl;\n    return 0;\n}\n`,
  php: `<?php\n$sum = array_sum([1, 2, 3, 4, 5]);\necho "sum = $sum\\n";\necho "hello, piston!\\n";\n`,
  ruby: `sum = (1..5).sum\nputs "sum = #{sum}"\nputs "hello, piston!"\n`,
  bash: `#!/usr/bin/env bash\nsum=0\nfor i in 1 2 3 4 5; do sum=$((sum + i)); done\necho "sum = $sum"\necho "hello, piston!"\n`,
}

/* runtimes 拉取失败时的内置兜底列表 */
const FALLBACK: Lang[] = [
  { id: 'javascript', version: '18.15.0', file: FILES.javascript, sample: SAMPLES.javascript },
  { id: 'python', version: '3.10.0', file: FILES.python, sample: SAMPLES.python },
  { id: 'java', version: '15.0.2', file: FILES.java, sample: SAMPLES.java },
  { id: 'typescript', version: '5.0.3', file: FILES.typescript, sample: SAMPLES.typescript },
  { id: 'go', version: '1.16.2', file: FILES.go, sample: SAMPLES.go },
]

interface RunResult { stdout: string; stderr: string; code: number | null }

/* --------------------------------------------------------------- 页面组件 */

export default function Runner() {
  useRise()
  useEffect(() => { document.title = '代码运行器 — NICE.BLOG 2.0' }, [])

  const [langs, setLangs] = useState<Lang[]>(FALLBACK)
  const [langId, setLangId] = useState('javascript')
  const [code, setCode] = useState(SAMPLES.javascript)
  const [dirty, setDirty] = useState(false)          /* 用户是否改过编辑器内容 */
  const [stdin, setStdin] = useState('')
  const [showStdin, setShowStdin] = useState(false)
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunResult | null>(null)
  const [error, setError] = useState('')
  const [ranAt, setRanAt] = useState('')
  const outRef = useRef<HTMLPreElement>(null)

  const lang = langs.find((l) => l.id === langId) ?? langs[0]

  /* 拉取可用运行时，筛出常用语言；失败时保留兜底列表 */
  useEffect(() => {
    let dead = false
    fetch(`${API}/runtimes`)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() })
      .then((rts: Runtime[]) => {
        if (dead) return
        const picked: Lang[] = []
        for (const id of WANTED) {
          const rt = rts.find((r) => r.language === id)
          if (rt) picked.push({ id, version: rt.version, file: FILES[id] ?? 'main.txt', sample: SAMPLES[id] ?? '' })
        }
        if (picked.length) setLangs(picked)
      })
      .catch(() => { /* 静默回退到 FALLBACK */ })
    return () => { dead = true }
  }, [])

  /* 输出更新后自动滚到底部 */
  useEffect(() => {
    const el = outRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [result, error, running])

  function switchLang(id: string) {
    setLangId(id)
    if (!dirty) {
      const next = langs.find((l) => l.id === id)
      setCode(next?.sample ?? '')
    }
  }

  function onEditorKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Tab') return
    e.preventDefault()
    const el = e.currentTarget
    const { selectionStart: s, selectionEnd: t, value } = el
    const next = value.slice(0, s) + '  ' + value.slice(t)
    setCode(next)
    setDirty(true)
    requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2 })
  }

  async function run() {
    setRunning(true)
    setError('')
    setResult(null)
    try {
      const r = await fetch(`${API}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: lang.id,
          version: lang.version,
          files: [{ name: lang.file, content: code }],
          stdin,
        }),
      })
      if (!r.ok) throw new Error(`执行服务返回 HTTP ${r.status}`)
      const data = await r.json()
      const runOut = data.run ?? {}
      setResult({
        stdout: runOut.stdout ?? '',
        stderr: runOut.stderr ?? '',
        code: typeof runOut.code === 'number' ? runOut.code : null,
      })
      setRanAt(new Date().toLocaleTimeString('zh-CN', { hour12: false }))
    } catch (e) {
      setError(e instanceof TypeError
        ? '网络请求失败：无法连接 Piston 执行服务，请检查网络后重试。'
        : `执行失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setRunning(false)
    }
  }

  const editorStyle: React.CSSProperties = {
    width: '100%', minHeight: 260, resize: 'vertical', boxSizing: 'border-box',
    fontFamily: 'var(--mono)', fontSize: 13, lineHeight: 1.65,
    background: 'var(--bg-elev)', color: 'var(--ink)',
    border: '1px solid var(--line)', borderRadius: 'var(--radius)',
    padding: '12px 14px', outline: 'none', tabSize: 2, whiteSpace: 'pre',
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1><span className="slash">/</span>runner</h1>
        <p>在线代码运行器：选择语言、粘贴代码、一键在远端沙箱执行，stdout / stderr 实时回显。</p>
      </div>

      <div className="rise" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', marginBottom: 14 }}>
        <select
          className="mono"
          value={langId}
          onChange={(e) => switchLang(e.target.value)}
          style={{
            fontFamily: 'var(--mono)', fontSize: 13, padding: '8px 10px',
            background: 'var(--bg-elev)', color: 'var(--ink)',
            border: '1px solid var(--line)', borderRadius: 'var(--radius)', outline: 'none',
          }}
        >
          {langs.map((l) => <option key={l.id} value={l.id}>{l.id}</option>)}
        </select>
        <span className="tag">{lang.version}</span>
        <span className="muted mono" style={{ fontSize: 12 }}>{lang.file}</span>
        <span style={{ flex: 1 }} />
        <button className="btn" onClick={run} disabled={running}>
          {running ? '运行中…' : '▶ 运行'}
        </button>
        <button className="btn ghost" onClick={() => { setResult(null); setError('') }} disabled={running && !result && !error}>
          清空输出
        </button>
      </div>

      <textarea
        className="rise"
        style={editorStyle}
        value={code}
        spellCheck={false}
        onChange={(e) => { setCode(e.target.value); setDirty(true) }}
        onKeyDown={onEditorKeyDown}
        aria-label="代码编辑器"
      />

      <div className="rise" style={{ marginTop: 10 }}>
        <button className="btn ghost" style={{ fontSize: 12 }} onClick={() => setShowStdin((v) => !v)}>
          {showStdin ? '▾ 收起 stdin' : '▸ stdin 输入（可选）'}
        </button>
        {showStdin && (
          <textarea
            className="mono"
            style={{ ...editorStyle, minHeight: 72, marginTop: 8 }}
            value={stdin}
            spellCheck={false}
            onChange={(e) => setStdin(e.target.value)}
            placeholder="程序运行时从这里读标准输入…"
            aria-label="标准输入"
          />
        )}
      </div>

      <div className="rise" style={{ marginTop: 18 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
          <span className="mono" style={{ fontSize: 12, color: 'var(--muted)' }}>$ output</span>
          {ranAt && !error && <span className="muted mono" style={{ fontSize: 11 }}>{ranAt}</span>}
          {result && result.code !== null && result.code !== 0 && (
            <span className="tag" style={{ color: '#e06c60', borderColor: 'rgba(224,108,96,.4)' }}>exit {result.code}</span>
          )}
          {result && result.code === 0 && <span className="tag">exit 0</span>}
        </div>
        <pre
          ref={outRef}
          className="mono"
          style={{
            margin: 0, padding: '12px 14px', minHeight: 120, maxHeight: 360, overflow: 'auto',
            background: 'var(--bg-elev)', border: '1px solid var(--line)',
            borderRadius: 'var(--radius)', fontSize: 12.5, lineHeight: 1.6,
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
          }}
        >
          {running && <span className="muted">正在远端沙箱执行，请稍候…</span>}
          {!running && error && (
            <span style={{ color: '#e06c60' }}>{error}{'\n'}<button className="btn ghost" style={{ fontSize: 12, marginTop: 6 }} onClick={run}>重试</button></span>
          )}
          {!running && !error && result && (
            <>
              {result.stdout}
              {result.stderr && <span style={{ color: '#e06c60' }}>{result.stderr}</span>}
              {!result.stdout && !result.stderr && <span className="muted">（无输出）</span>}
            </>
          )}
          {!running && !error && !result && <span className="muted">点击「运行」后，这里显示 stdout 与 stderr。</span>}
        </pre>
      </div>

      <section className="section rise">
        <h3>说明</h3>
        <div className="card" style={{ cursor: 'default' }}>
          <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.9 }}>
            本页面由 <span className="mono">Piston</span>（emkc.org）免费开源的公共执行实例驱动。
            代码在远端沙箱中执行，本站不保存你的代码。公共实例有执行超时与 CPU / 内存 / 网络限制，
            请勿运行死循环、大内存或网络请求类程序；高频调用可能被限流，稍后再试即可。
          </p>
        </div>
      </section>
    </div>
  )
}
