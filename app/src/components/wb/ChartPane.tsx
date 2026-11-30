import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, TitleComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { token, useTheme } from '../../lib/theme'

echarts.use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer, TitleComponent])

const SAMPLE = `label,value
首页,128
博客,96
工具,74
游戏,52
知识库,41
关于,23`

type Kind = 'bar' | 'line' | 'pie'

function parse(csv: string): { label: string; value: number }[] {
  return csv.trim().split(/\r?\n/).slice(1).map((line) => {
    const [label, value] = line.split(',')
    return { label: (label ?? '').trim(), value: Number(value) || 0 }
  }).filter((d) => d.label)
}

export default function ChartPane() {
  const [csv, setCsv] = useState(SAMPLE)
  const [kind, setKind] = useState<Kind>('bar')
  const hostRef = useRef<HTMLDivElement>(null)
  const mode = useTheme()
  const data = useMemo(() => parse(csv), [csv])

  useEffect(() => {
    if (!hostRef.current || !data.length) return
    const chart = echarts.init(hostRef.current, undefined, { renderer: 'canvas' })
    const ink = { ink: token('--ink'), muted: token('--muted'), line: token('--line'), amber: token('--amber'), cyan: token('--cyan'), green: token('--green') }
    const base = {
      backgroundColor: 'transparent',
      color: [ink.amber, ink.cyan, ink.green, '#b98ae0', '#8a93a6', '#e06c60'],
      textStyle: { color: ink.ink, fontFamily: 'monospace' },
      tooltip: { trigger: kind === 'pie' ? 'item' : 'axis', backgroundColor: token('--bg-elev'), borderColor: ink.line, textStyle: { color: ink.ink } },
      grid: { left: 48, right: 20, top: 30, bottom: 44 },
      xAxis: { type: 'category', data: data.map((d) => d.label), axisLine: { lineStyle: { color: ink.line } }, axisLabel: { color: ink.muted } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: ink.line, type: 'dashed' } }, axisLabel: { color: ink.muted } },
      series: kind === 'pie'
        ? [{ type: 'pie', radius: ['38%', '66%'], data: data.map((d) => ({ name: d.label, value: d.value })), label: { color: ink.ink } }]
        : [{ type: kind, data: data.map((d) => d.value), smooth: true, barMaxWidth: 36, itemStyle: { borderRadius: kind === 'bar' ? [3, 3, 0, 0] : 0 } }],
    }
    chart.setOption(base, true)
    const ro = new ResizeObserver(() => chart.resize())
    ro.observe(hostRef.current)
    return () => { ro.disconnect(); chart.dispose() }
  }, [data, kind, mode])

  return (
    <div className="wb-chart">
      <div className="wb-toolbar">
        <span className="mono wb-hint">粘 CSV（表头 label,value）即时出图</span>
        {(['bar', 'line', 'pie'] as Kind[]).map((k) => (
          <button key={k} type="button" className={`kg-chip ${kind === k ? 'on' : ''}`} onClick={() => setKind(k)}>{k === 'bar' ? '柱状' : k === 'line' ? '折线' : '饼图'}</button>
        ))}
      </div>
      <div className="wb-mermaid-grid">
        <textarea className="wb-codearea" value={csv} onChange={(e) => setCsv(e.target.value)} aria-label="CSV 数据" spellCheck={false} />
        <div className="wb-chart-host" ref={hostRef} aria-label="图表预览" />
      </div>
    </div>
  )
}
