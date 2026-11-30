/* NICE.BLOG · 滑块人机验证（自包含：CSS 由脚本注入，零外部请求）
 * ------------------------------------------------------------------
 * 用法：在 <head> 里 <script src="/assets/human-check.js"></script>
 * 行为：
 *   1) 首次访问显示全屏遮罩，拖滑块到最右即通过；
 *   2) 通过后写入 localStorage，7 天内再次访问直接放行；
 *   3) 两站同源（根站 + /2.0/）共享同一份通行凭证；
 *   4) 无障碍：滑块可用方向键 / Enter 操作；尊重 prefers-reduced-motion。
 * 说明：纯前端验证只能拦住「不执行 JS 的爬虫」和「一帧拖到底」的脚本，
 *       无法阻止有人手动写 localStorage。真正防护需服务端签发 token。
 */
(function () {
  'use strict'

  var KEY = 'nice.human.verified.v1'
  var WEEK = 7 * 24 * 60 * 60 * 1000
  var MIN_POINTS = 10      // 拖动采样点下限：挡住瞬移脚本
  var MIN_MS = 350         // 拖动时长下限：挡住 0ms 跳变
  var END_RATIO = 0.97     // 终点阈值

  /* ---------- 存储：隐私模式降级到 sessionStorage，再不行就放行 ---------- */
  function store() {
    try { localStorage.setItem('__hc_probe', '1'); localStorage.removeItem('__hc_probe'); return localStorage }
    catch (e) { try { return sessionStorage } catch (e2) { return null } }
  }
  var S = store()
  function readTs() {
    if (!S) return 0
    try { var raw = S.getItem(KEY); if (!raw) return 0; var obj = JSON.parse(raw); return obj && typeof obj.ts === 'number' ? obj.ts : 0 }
    catch (e) { return 0 }
  }
  function writeTs() {
    if (!S) return
    try { S.setItem(KEY, JSON.stringify({ ts: Date.now(), v: 1 })) } catch (e) { /* 存储满：不影响本次通行 */ }
  }
  var ts = readTs()
  if (ts && Date.now() - ts < WEEK && Date.now() >= ts - 60000) return  // 有效期内直接放行

  /* ---------- 判定视觉方案：2.0 深色终端 / 根站米白水墨 ---------- */
  var isV2 = location.pathname.indexOf('/2.0/') === 0 ||
    (document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === 'dark')
  var scheme = isV2 ? 'dark' : 'light'

  /* ---------- 注入样式 ---------- */
  var css = [
    'html.hc-pending body{visibility:hidden}',
    '.hc-mask{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:20px;',
      'background:rgba(8,10,14,.86);backdrop-filter:blur(6px);font-family:ui-monospace,"JetBrains Mono",Consolas,monospace}',
    '.hc-card{--hc-bg:#0b0e14;--hc-elev:#131824;--hc-ink:#f2ede2;--hc-muted:#8a93a6;--hc-line:#2a3242;',
      'width:min(420px,100%);background:var(--hc-bg);color:var(--hc-ink);border:3px solid var(--hc-line);',
      'border-radius:2px;box-shadow:8px 8px 0 rgba(0,0,0,.55);padding:24px;box-sizing:border-box}',
    '.hc-card[data-scheme="light"]{--hc-bg:#faf9f6;--hc-elev:#fff;--hc-ink:#1b1a18;--hc-muted:#857f74;',
      '--hc-line:#1b1a18;box-shadow:8px 8px 0 rgba(154,59,42,.18)}',
    '.hc-head{display:flex;align-items:flex-start;gap:12px;margin-bottom:20px}',
    '.hc-mark{flex:0 0 34px;height:34px;display:grid;place-items:center;background:#f0a832;color:#0b0e14;',
      'font-weight:700;font-size:18px;border:2px solid var(--hc-line)}',
    '.hc-card[data-scheme="light"] .hc-mark{background:#9c3b2a;color:#fff}',
    '.hc-head h2{margin:0 0 4px;font-size:16px;letter-spacing:.02em}',
    '.hc-head p{margin:0;font-size:11.5px;color:var(--hc-muted);line-height:1.6}',
    '.hc-track{position:relative;height:54px;border:2px solid var(--hc-line);background:var(--hc-elev);',
      'overflow:hidden;user-select:none;touch-action:none;cursor:grab}',
    '.hc-track.dragging{cursor:grabbing}',
    '.hc-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:rgba(240,168,50,.22);pointer-events:none}',
    '.hc-card[data-scheme="light"] .hc-fill{background:rgba(156,59,42,.16)}',
    '.hc-hint{position:absolute;inset:0;display:grid;place-items:center;font-size:12px;color:var(--hc-muted);',
      'letter-spacing:.08em;pointer-events:none}',
    '.hc-thumb{position:absolute;left:0;top:0;width:50px;height:50px;display:grid;place-items:center;',
      'background:#f0a832;color:#0b0e14;border:2px solid var(--hc-line);font-size:16px;font-weight:700;',
      'letter-spacing:-2px;cursor:grab;touch-action:none;z-index:2;box-shadow:3px 3px 0 rgba(0,0,0,.35)}',
    '.hc-card[data-scheme="light"] .hc-thumb{background:#9c3b2a;color:#fff}',
    '.hc-thumb:focus-visible{outline:3px solid #4dd8e6;outline-offset:2px}',
    '.hc-foot{margin:16px 0 0;font-size:11px;color:var(--hc-muted);line-height:1.6}',
    '.hc-card.ok .hc-mark{background:#7bc96f;color:#0b0e14}',
    '.hc-card.ok .hc-thumb{background:#7bc96f}',
    '.hc-card.ok .hc-hint{color:#7bc96f;font-weight:700}',
    '.hc-card.err{animation:hc-shake .32s ease}',
    '@keyframes hc-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}',
    '@media (prefers-reduced-motion:reduce){.hc-card.err{animation:none}}',
    '@media (max-width:420px){.hc-card{padding:18px;box-shadow:5px 5px 0 rgba(0,0,0,.5)}.hc-head h2{font-size:15px}}'
  ].join('')
  var st = document.createElement('style')
  st.id = 'hc-style'
  st.textContent = css
  ;(document.head || document.documentElement).appendChild(st)

  /* 验证完成前隐藏正文，避免闪现内容 */
  document.documentElement.classList.add('hc-pending')

  /* ---------- 构建 DOM ---------- */
  var mask = document.createElement('div')
  mask.className = 'hc-mask'
  mask.setAttribute('role', 'dialog')
  mask.setAttribute('aria-modal', 'true')
  mask.setAttribute('aria-label', '人机验证')
  mask.innerHTML = [
    '<div class="hc-card" data-scheme="' + scheme + '">',
      '<div class="hc-head">',
        '<span class="hc-mark" aria-hidden="true">✓</span>',
        '<div><h2>人机验证</h2><p>拖动滑块到最右侧，确认你不是机器人</p></div>',
      '</div>',
      '<div class="hc-track"><div class="hc-fill"></div><span class="hc-hint">向右拖动 ▶</span>',
        '<div class="hc-thumb" role="slider" tabindex="0" aria-label="拖动滑块完成人机验证" ',
          'aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">▶▶</div>',
      '</div>',
      '<p class="hc-foot">验证状态保存在本机浏览器，7 天内自动通行 · 键盘可用方向键操作</p>',
    '</div>'
  ].join('')
  ;(document.body || document.documentElement).appendChild(mask)

  var card = mask.querySelector('.hc-card')
  var track = mask.querySelector('.hc-track')
  var fill = mask.querySelector('.hc-fill')
  var thumb = mask.querySelector('.hc-thumb')
  var hint = mask.querySelector('.hc-hint')

  /* ---------- 交互 ---------- */
  var dragging = false
  var startX = 0
  var startAt = 0
  var points = 0
  var lastPx = -1
  var done = false

  function maxPx() { return track.clientWidth - thumb.offsetWidth - 4 }
  function moveTo(px) {
    var mx = Math.max(0, Math.min(maxPx(), px))
    thumb.style.transform = 'translateX(' + mx + 'px)'
    fill.style.width = (mx + thumb.offsetWidth) + 'px'
   thumb.setAttribute('aria-valuenow', String(Math.round(mx / Math.max(1, maxPx()) * 100)))
    return mx
  }
  function fail() {
    card.classList.remove('err'); void card.offsetWidth; card.classList.add('err')
    hint.textContent = '再试一次，慢慢拖到底 ▶'
    setTimeout(function () { reset() }, 420)
  }
  function reset() {
    dragging = false; points = 0; lastPx = -1
    thumb.dataset.px = '0'
    thumb.style.transform = 'translateX(0px)'
    fill.style.width = thumb.offsetWidth + 'px'
    thumb.setAttribute('aria-valuenow', '0')
  }
  function pass() {
    if (done) return
    done = true
    writeTs()
    card.classList.add('ok')
    hint.textContent = '✓ 验证通过，正在进入…'
    thumb.setAttribute('aria-valuenow', '100')
    setTimeout(function () {
      document.documentElement.classList.remove('hc-pending')
      mask.style.transition = 'opacity .28s ease'
      mask.style.opacity = '0'
      setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask) }, 300)
    }, 420)
  }
  function tryFinish(px, ms) {
    var ratio = maxPx() > 0 ? px / maxPx() : 0
    if (ratio < END_RATIO) return
    /* 一帧拉到底 / 采样点太少 / 太快 → 判定脚本，重来 */
    if (points < MIN_POINTS || ms < MIN_MS) { fail(); return }
    pass()
  }

  thumb.addEventListener('pointerdown', function (e) {
    if (done) return
    dragging = true
    startX = e.clientX
    startAt = performance.now()
    points = 1
    lastPx = 0
    thumb.dataset.px = String(parseFloat(thumb.dataset.px || '0') || 0)
    track.classList.add('dragging')
    try { thumb.setPointerCapture(e.pointerId) } catch (err) { /* older browser */ }
    e.preventDefault()
  })
  thumb.addEventListener('pointermove', function (e) {
    if (!dragging || done) return
    var px = moveTo((parseFloat(thumb.dataset.px || '0') || 0) + (e.clientX - startX))
    thumb.dataset.px = String(px)
    startX = e.clientX
    /* 只统计有效位移采样，避免原地抖动刷点数 */
    if (lastPx < 0 || Math.abs(px - lastPx) > 1) { points++; lastPx = px }
    e.preventDefault()
  })
  function endDrag(e) {
    if (!dragging || done) return
    dragging = false
    track.classList.remove('dragging')
    var px = parseFloat(thumb.dataset.px || '0') || 0
    tryFinish(px, performance.now() - startAt)
    if (e) e.preventDefault()
  }
  thumb.addEventListener('pointerup', endDrag)
  thumb.addEventListener('pointercancel', endDrag)

  /* 键盘兜底：方向键推进，Enter 在终点确认 */
  thumb.addEventListener('keydown', function (e) {
    if (done) return
    var cur = parseFloat(thumb.dataset.px || '0') || 0
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      cur = moveTo(cur + maxPx() / 10); thumb.dataset.px = String(cur)
      points += 2; startAt = startAt || performance.now()
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      cur = moveTo(cur - maxPx() / 10); thumb.dataset.px = String(cur)
      e.preventDefault()
    } else if (e.key === 'Enter' || e.key === ' ') {
      tryFinish(cur, performance.now() - (startAt || performance.now()))
      e.preventDefault()
    }
  })

  /* 初始填充宽度 = 滑块宽，避免开头出现一条突兀空轨 */
  fill.style.width = thumb.offsetWidth + 'px'
  window.addEventListener('resize', function () {
    if (!done) moveTo(parseFloat(thumb.dataset.px || '0') || 0)
  })
})()
