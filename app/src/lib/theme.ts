import { useSyncExternalStore } from 'react'

/* 主题切换：暗色是设计默认（CRT 琥珀终端），亮色是可选皮肤。
 * data-theme 写在 <html> 上；index.html 的内联脚本在 React 挂载前
 * 就把它设好（localStorage 优先，其次跟随系统），避免亮色用户先看到暗色闪烁。
 * 这里只负责读写、广播与 React 订阅；色板本身只在 global.css 维护一份。 */

export type Theme = 'dark' | 'light'

const KEY = 'nice-theme'
export const THEME_EVENT = 'nice-theme-change'

/** 浏览器 chrome（手机地址栏）跟随主题的底色，与 --bg 保持一致 */
const META_BG: Record<Theme, string> = { dark: '#0b0e14', light: '#f4f1e8' }

/** 读全局 token 的实时值（跟主题走）。Canvas / SVG / antd 这些吃不到 var() 的地方用。 */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** '#rrggbb' + 透明度 → 8 位 hex，给 Canvas 的 fillStyle / strokeStyle 用 */
export function alpha(hex: string, a: number): string {
  return hex + Math.min(255, Math.max(0, Math.round(a * 255))).toString(16).padStart(2, '0')
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

function apply(t: Theme): void {
  document.documentElement.dataset.theme = t
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = META_BG[t]
  window.dispatchEvent(new Event(THEME_EVENT))
}

export function setTheme(t: Theme): void {
  apply(t)
  try { localStorage.setItem(KEY, t) } catch { /* 隐私模式等存储不可用时静默，主题仍当次生效 */ }
}

export function toggleTheme(): void {
  setTheme(currentTheme() === 'dark' ? 'light' : 'dark')
}

let bound = false
function subscribe(fn: () => void): () => void {
  window.addEventListener(THEME_EVENT, fn)
  /* storage 只在「其它标签页」触发：那边切了主题，这边跟着切。监听只挂一次。 */
  if (!bound) {
    bound = true
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) apply(e.newValue === 'light' ? 'light' : 'dark')
    })
  }
  return () => window.removeEventListener(THEME_EVENT, fn)
}

/** React 侧订阅：本页切换或其它标签页切换都会触发重渲染 */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme, () => 'dark')
}
