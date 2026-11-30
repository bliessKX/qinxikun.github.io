import { useEffect, useRef, useState } from 'react'
import initSqlJs, { type Database } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

/* sql.js 的 wasm 走 Vite ?url 本地打包，不依赖 CDN。 */

const SEED = `CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, tags TEXT, views INTEGER);
INSERT INTO notes (title, tags, views) VALUES
  ('Spring Boot 多环境配置', 'java,config', 128),
  ('MyBatis-Plus 公共字段填充', 'java,mybatis', 96),
  ('GitHub Pages 子路径部署', 'vite,devops', 74),
  ('Rapier 物理叠塔实践', 'game,three', 52);

SELECT id, title, tags, views FROM notes WHERE views >= 70 ORDER BY views DESC;`

type Result = { cols: string[]; rows: (string | number | null)[][]; error?: string; ms?: number }

export default function SqlPane() {
  const [sql, setSql] = useState(SEED)
  const [result, setResult] = useState<Result | null>(null)
  const [ready, setReady] = useState(false)
  const dbRef = useRef<Database | null>(null)

  useEffect(() => {
    let alive = true
    initSqlJs({ locateFile: () => wasmUrl }).then((SQL) => {
      if (!alive) return
      dbRef.current = new SQL.Database()
      setReady(true)
      runSql(SEED)
    }).catch((e: Error) => setResult({ cols: [], rows: [], error: 'WASM 加载失败：' + e.message }))
    return () => { alive = false; dbRef.current?.close(); dbRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const runSql = (text: string) => {
    const db = dbRef.current
    if (!db) return
    const t0 = performance.now()
    /* 用 exec 一次性跑多语句；取最后有列名的结果集展示 */
    try {
      const sets = db.exec(text)
      const last = sets[sets.length - 1]
      setResult(last
        ? { cols: last.columns, rows: last.values, ms: Math.round((performance.now() - t0) * 10) / 10 }
        : { cols: [], rows: [], ms: Math.round((performance.now() - t0) * 10) / 10 })
    } catch (e) {
      setResult({ cols: [], rows: [], error: (e as Error).message, ms: Math.round((performance.now() - t0) * 10) / 10 })
    }
  }

  const reset = () => { dbRef.current?.close(); setReady(false); setResult(null); initSqlJs({ locateFile: () => wasmUrl }).then((SQL) => { dbRef.current = new SQL.Database(); setReady(true) }) }

  return (
    <div className="wb-sql">
      <div className="wb-toolbar">
        <span className="mono wb-hint">SQLite 沙箱 · 数据只在当前标签页内存里</span>
        <button type="button" className="kg-chip" onClick={reset}>重置数据库</button>
        <button type="button" className="kg-chip on" disabled={!ready} onClick={() => runSql(sql)}>▶ 运行 SQL</button>
      </div>
      <textarea className="wb-codearea" value={sql} onChange={(e) => setSql(e.target.value)} aria-label="SQL 语句" spellCheck={false} />
      {result && (
        <div className="wb-result" aria-live="polite">
          {result.error ? (
            <pre className="err">{result.error}</pre>
          ) : result.cols.length ? (
            <>
              <div className="mono wb-result-meta">{result.rows.length} 行 · {result.cols.length} 列 · {result.ms}ms</div>
              <div className="wb-table-wrap">
                <table className="wb-table">
                  <thead><tr>{result.cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                  <tbody>{result.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v === null ? <em>NULL</em> : String(v)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="mono wb-result-meta">执行成功，无结果集 · {result.ms}ms</div>
          )}
        </div>
      )}
    </div>
  )
}
