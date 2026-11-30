/* NICE.BLOG · 图片拼图人机验证（自包含：CSS 由脚本注入，图片来自 /assets/hc-pics/）
 * ------------------------------------------------------------------
 * 用法：在 <head> 里 <script src="/assets/human-check.js"></script>
 * 行为：
 *   1) 首次访问显示遮罩：从 4 张图中随机取一张，随机位置挖出拼图缺口；
 *      拖动滑块把下方拼图块补进缺口，松手时判定对齐（容差 7px）；
 *   2) 通过后写入 localStorage，7 天内再次访问直接放行；
 *   3) 两站同源（根站 + /2.0/）共享同一份通行凭证与图库；
 *   4) 右上角 ↻ 换一张图；键盘方向键微调、Enter 确认；尊重 prefers-reduced-motion。
 * 说明：纯前端验证只能拦住「不执行 JS 的爬虫」和「一帧跳到目标」的脚本，
 *       无法阻止有人手动写 localStorage。真正防护需服务端签发 token。
 */
(function () {
  'use strict'

  var KEY = 'nice.human.verified.v1'
  var WEEK = 7 * 24 * 60 * 60 * 1000
  var MIN_POINTS = 10      // 拖动采样点下限：挡住瞬移脚本
  var MIN_MS = 350         // 拖动时长下限：挡住 0ms 跳变
  var TOL = 7              // 拼图对齐容差（px）
  var PICS = [
    '/assets/hc-pics/sunflower.jpg',
    '/assets/hc-pics/london-rain.jpg',
    '/assets/hc-pics/snow-village.jpg',
    '/assets/hc-pics/anime-girl.jpg'
  ]
  var SHAPES = [
    { top: 1, right: 0, bottom: -1, left: 0 },
    { top: -1, right: 0, bottom: 1, left: 0 },
    { top: 0, right: 1, bottom: 0, left: -1 },
    { top: 0, right: -1, bottom: 0, left: 1 }
  ]

  /* ---------- 存储：localStorage 优先，隐私模式降级 sessionStorage，都不行则放行 ----------
   * 注意：不在模块初始化时缓存 Storage 对象——某些浏览器在 head 同步阶段访问
   * localStorage 会被临时拦截；读取/写入都即时取用并各自 try/catch，避免误判为 session。 */
  function pickStore() {
    try { var s = window.localStorage; s.setItem('__hc_probe', '1'); s.removeItem('__hc_probe'); return s }
    catch (e) { try { var t = window.sessionStorage; t.setItem('__hc_probe', '1'); t.removeItem('__hc_probe'); return t } catch (e2) { return null } }
  }
  function readTs() {
    var S = pickStore()
    if (!S) return 0
    try { var raw = S.getItem(KEY); if (!raw) return 0; var obj = JSON.parse(raw); return obj && typeof obj.ts === 'number' ? obj.ts : 0 }
    catch (e) { return 0 }
  }
  function writeTs() {
    var S = pickStore()
    if (!S) return
    try { S.setItem(KEY, JSON.stringify({ ts: Date.now(), v: 2 })) } catch (e) { /* 存储满：不影响本次通行 */ }
  }
  var ts = readTs()
  if (ts && Date.now() - ts < WEEK && Date.now() >= ts - 60000) return  // 有效期内直接放行

  /* ---------- 视觉方案：2.0 深色终端 / 根站米白水墨 ---------- */
  var isV2 = location.pathname.indexOf('/2.0/') === 0 ||
    (document.documentElement && document.documentElement.dataset && document.documentElement.dataset.theme === 'dark')
  var scheme = isV2 ? 'dark' : 'light'

  /* ---------- 注入样式 ---------- */
  var css = [
    'html.hc-pending body{visibility:hidden}',
    '.hc-mask{position:fixed;inset:0;z-index:2147483600;display:grid;place-items:center;padding:20px;',
      'background:rgba(8,10,14,.86);backdrop-filter:blur(6px);font-family:ui-monospace,"JetBrains Mono",Consolas,monospace}',
    '.hc-card{--hc-bg:#0b0e14;--hc-elev:#131824;--hc-ink:#f2ede2;--hc-muted:#8a93a6;--hc-line:#2a3242;',
      'width:min(430px,100%);background:var(--hc-bg);color:var(--hc-ink);border:3px solid var(--hc-line);',
      'border-radius:2px;box-shadow:8px 8px 0 rgba(0,0,0,.55);padding:20px;box-sizing:border-box}',
    '.hc-card[data-scheme="light"]{--hc-bg:#faf9f6;--hc-elev:#fff;--hc-ink:#1b1a18;--hc-muted:#857f74;',
      '--hc-line:#1b1a18;box-shadow:8px 8px 0 rgba(154,59,42,.18)}',
    '.hc-head{display:flex;align-items:flex-start;gap:12px;margin-bottom:14px}',
    '.hc-mark{flex:0 0 34px;height:34px;display:grid;place-items:center;background:#f0a832;color:#0b0e14;',
      'font-weight:700;font-size:18px;border:2px solid var(--hc-line)}',
    '.hc-card[data-scheme="light"] .hc-mark{background:#9c3b2a;color:#fff}',
    '.hc-head h2{margin:0 0 4px;font-size:16px;letter-spacing:.02em}',
    '.hc-head p{margin:0;font-size:11.5px;color:var(--hc-muted);line-height:1.6}',
    '.hc-pic-wrap{position:relative;width:100%;aspect-ratio:1.9;background:#0a0d12;border:2px solid var(--hc-line);',
      'overflow:hidden;user-select:none}',
    '.hc-bg{display:block;width:100%;height:100%}',
    '.hc-piece{position:absolute;left:0;top:0;pointer-events:none;filter:drop-shadow(2px 3px 3px rgba(0,0,0,.55))}',
    '.hc-refresh{position:absolute;top:8px;right:8px;width:30px;height:30px;display:grid;place-items:center;',
      'background:rgba(8,10,14,.68);color:#fff;border:1px solid rgba(255,255,255,.6);border-radius:50%;',
      'font-size:17px;line-height:1;cursor:pointer;z-index:3}',
    '.hc-refresh:hover{background:#f0a832;color:#0b0e14;border-color:#f0a832}',
    '.hc-refresh:focus-visible{outline:3px solid #4dd8e6;outline-offset:2px}',
    '.hc-loading{position:absolute;inset:0;display:grid;place-items:center;font-size:12px;color:#fff;',
      'background:rgba(8,10,14,.6);letter-spacing:.1em;z-index:4}',
    '.hc-track{position:relative;height:54px;margin-top:14px;border:2px solid var(--hc-line);background:var(--hc-elev);',
      'overflow:hidden;user-select:none;touch-action:none;cursor:grab}',
    '.hc-track.dragging{cursor:grabbing}',
    '.hc-fill{position:absolute;left:0;top:0;bottom:0;width:0;background:rgba(240,168,50,.22);pointer-events:none}',
    '.hc-card[data-scheme="light"] .hc-fill{background:rgba(156,59,42,.16)}',
    '.hc-hint{position:absolute;inset:0;display:grid;place-items:center;font-size:12px;color:var(--hc-muted);',
      'letter-spacing:.06em;pointer-events:none}',
    '.hc-thumb{position:absolute;left:0;top:0;width:50px;height:50px;display:grid;place-items:center;',
      'background:#f0a832;color:#0b0e14;border:2px solid var(--hc-line);font-size:16px;font-weight:700;',
      'letter-spacing:-2px;cursor:grab;touch-action:none;z-index:2;box-shadow:3px 3px 0 rgba(0,0,0,.35)}',
    '.hc-card[data-scheme="light"] .hc-thumb{background:#9c3b2a;color:#fff}',
    '.hc-thumb:focus-visible{outline:3px solid #4dd8e6;outline-offset:2px}',
    '.hc-foot{margin:14px 0 0;font-size:11px;color:var(--hc-muted);line-height:1.6}',
    '.hc-card.ok .hc-mark{background:#7bc96f;color:#0b0e14}',
    '.hc-card.ok .hc-thumb{background:#7bc96f}',
    '.hc-card.ok .hc-hint{color:#7bc96f;font-weight:700}',
    '.hc-card.err{animation:hc-shake .32s ease}',
    '@keyframes hc-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}',
    '@media (prefers-reduced-motion:reduce){.hc-card.err{animation:none}}',
    '@media (max-width:430px){.hc-card{padding:16px;box-shadow:5px 5px 0 rgba(0,0,0,.5)}.hc-head h2{font-size:15px}}'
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
        '<div><h2>安全验证</h2><p>拖动滑块，把拼图块补进图片缺口完成验证</p></div>',
      '</div>',
      '<div class="hc-pic-wrap">',
        '<canvas class="hc-bg"></canvas>',
        '<canvas class="hc-piece"></canvas>',
        '<button type="button" class="hc-refresh" aria-label="换一张图片" title="换一张图片">↻</button>',
        '<div class="hc-loading">图片加载中…</div>',
      '</div>',
      '<div class="hc-track"><div class="hc-fill"></div><span class="hc-hint">向右拖动滑块对齐拼图 ▶</span>',
        '<div class="hc-thumb" role="slider" tabindex="0" aria-label="拖动滑块移动拼图块" ',
          'aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">▶▶</div>',
      '</div>',
      '<p class="hc-foot">验证状态保存在本机浏览器，7 天内自动通行 · 键盘方向键微调 / Enter 确认</p>',
    '</div>'
  ].join('')
  ;(document.body || document.documentElement).appendChild(mask)

  var card = mask.querySelector('.hc-card')
  var wrap = mask.querySelector('.hc-pic-wrap')
  var bg = mask.querySelector('.hc-bg')
  var piece = mask.querySelector('.hc-piece')
  var refresh = mask.querySelector('.hc-refresh')
  var loading = mask.querySelector('.hc-loading')
  var track = mask.querySelector('.hc-track')
  var fill = mask.querySelector('.hc-fill')
  var thumb = mask.querySelector('.hc-thumb')
  var hint = mask.querySelector('.hc-hint')
  var bctx = bg.getContext('2d')
  var pctx = piece.getContext('2d')

  /* ---------- 拼图几何 ---------- */
  var img = null
  var W = 0, H = 0, S = 0, pad = 0
  var gapX = 0, gapY = 0, dx = 0, dy = 0, dw = 0, dh = 0
  var shape = SHAPES[0]
  var dpr = Math.min(2, window.devicePixelRatio || 1)

  /* 一凸一凹的拼图路径：dir = 1 向外凸起 / -1 向内凹陷 / 0 平直 */
  function puzzlePath(ctx, x, y, w, h, d) {
    var r = w * 0.17
    var k = r * 2.05
    var mx = x + w / 2
    var my = y + h / 2
    ctx.beginPath()
    ctx.moveTo(x, y)
    if (d.top) { ctx.lineTo(mx - r, y); ctx.quadraticCurveTo(mx, y + (d.top > 0 ? -k : k), mx + r, y) }
    ctx.lineTo(x + w, y)
    if (d.right) { ctx.lineTo(x + w, my - r); ctx.quadraticCurveTo(x + w + (d.right > 0 ? k : -k), my, x + w, my + r) }
    ctx.lineTo(x + w, y + h)
    if (d.bottom) { ctx.lineTo(mx + r, y + h); ctx.quadraticCurveTo(mx, y + h + (d.bottom > 0 ? k : -k), mx - r, y + h) }
    ctx.lineTo(x, y + h)
    if (d.left) { ctx.lineTo(x, my + r); ctx.quadraticCurveTo(x + (d.left > 0 ? -k : k), my, x, my - r) }
    ctx.closePath()
  }

  function setupPuzzle() {
    W = wrap.clientWidth
    H = wrap.clientHeight
    if (!W || !H) return
    bg.width = Math.round(W * dpr)
    bg.height = Math.round(H * dpr)
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    S = Math.max(38, Math.round(Math.min(W, H) * 0.30))
    pad = Math.round(S * 0.30)
    piece.width = Math.round((S + pad * 2) * dpr)
    piece.height = Math.round((S + pad * 2) * dpr)
    piece.style.width = (S + pad * 2) + 'px'
    piece.style.height = (S + pad * 2) + 'px'
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    shape = SHAPES[Math.floor(Math.random() * SHAPES.length)]
    /* 缺口留在画面中段，避免贴边导致拼图块无处可放 */
    gapX = Math.round(W * 0.25 + Math.random() * (W * 0.44))
    gapY = Math.round(H * 0.10 + Math.random() * (H * 0.78 - S))
    scale = Math.max(W / img.width, H / img.height)
    dw = img.width * scale
    dh = img.height * scale
    dx = (W - dw) / 2
    dy = (H - dh) / 2
  }
  var scale = 1

  function drawBg() {
    if (!img) return
    bctx.clearRect(0, 0, W, H)
    bctx.drawImage(img, dx, dy, dw, dh)
    bctx.save()
    puzzlePath(bctx, gapX, gapY, S, S, shape)
    bctx.fillStyle = 'rgba(8,10,14,.62)'
    bctx.fill()
    bctx.lineWidth = 2
    bctx.strokeStyle = 'rgba(255,255,255,.92)'
    bctx.stroke()
    bctx.restore()
  }

  function drawPiece(blockX) {
    if (!img) return
    var cw = S + pad * 2
    pctx.clearRect(0, 0, cw, cw)
    pctx.save()
    puzzlePath(pctx, pad, pad, S, S, shape)
    pctx.clip()
    /* 块内坐标 (pad,pad) 恰好对应原图缺口 (gapX,gapY)，补位时像素无缝对齐 */
    pctx.drawImage(img, dx + pad - gapX, dy + pad - gapY, dw, dh)
    pctx.restore()
    pctx.save()
    puzzlePath(pctx, pad, pad, S, S, shape)
    pctx.lineWidth = 2
    pctx.strokeStyle = 'rgba(255,255,255,.96)'
    pctx.stroke()
    pctx.restore()
    piece.style.left = (blockX - pad) + 'px'
    piece.style.top = (gapY - pad) + 'px'
  }

  function loadPic() {
    var idx = Math.floor(Math.random() * PICS.length)
    var im = new Image()
    loading.style.display = 'grid'
    loading.textContent = '图片加载中…'
    im.onload = function () {
      img = im
      setupPuzzle()
      drawBg()
      var px = parseFloat(thumb.dataset.px || '0') || 0
      drawPiece(pieceX(px))
      loading.style.display = 'none'
    }
    im.onerror = function () {
      loading.textContent = '图片加载失败，点 ↻ 重试'
    }
    im.src = PICS[idx]
  }

  /* ---------- 交互 ---------- */
  var dragging = false
  var startX = 0
  var startAt = 0
  var points = 0
  var lastPx = -1
  var done = false

  function maxPx() { return track.clientWidth - thumb.offsetWidth - 4 }
  function pieceX(px) { return maxPx() > 0 ? (px / maxPx()) * (W - S) : 0 }
  function moveTo(px) {
    var mx = Math.max(0, Math.min(maxPx(), px))
    thumb.style.transform = 'translateX(' + mx + 'px)'
    fill.style.width = (mx + thumb.offsetWidth) + 'px'
    thumb.setAttribute('aria-valuenow', String(Math.round(mx / Math.max(1, maxPx()) * 100)))
    drawPiece(pieceX(mx))
    return mx
  }
  function newRound(changePic) {
    dragging = false
    points = 0
    lastPx = -1
    thumb.dataset.px = '0'
    track.classList.remove('dragging')
    thumb.style.transform = 'translateX(0px)'
    fill.style.width = thumb.offsetWidth + 'px'
    thumb.setAttribute('aria-valuenow', '0')
    hint.textContent = '向右拖动滑块对齐拼图 ▶'
    if (changePic) { loadPic(); return }
    shape = SHAPES[Math.floor(Math.random() * SHAPES.length)]
    gapX = Math.round(W * 0.25 + Math.random() * (W * 0.44))
    gapY = Math.round(H * 0.10 + Math.random() * (H * 0.78 - S))
    drawBg()
    drawPiece(0)
  }
  function fail() {
    card.classList.remove('err'); void card.offsetWidth; card.classList.add('err')
    hint.textContent = '没对齐，再试一次 ▶'
    setTimeout(function () { if (!done) newRound(false) }, 420)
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
    var diff = Math.abs(pieceX(px) - gapX)
    if (diff > TOL) { fail(); return }
    /* 一帧跳到目标 / 采样点太少 / 太快 → 判定脚本，重来 */
    if (points < MIN_POINTS || ms < MIN_MS) { fail(); return }
    pass()
  }

  thumb.addEventListener('pointerdown', function (e) {
    if (done || !img) return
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

  /* 键盘兜底：方向键微调拼图块，Enter 在对齐后确认 */
  thumb.addEventListener('keydown', function (e) {
    if (done || !img) return
    var cur = parseFloat(thumb.dataset.px || '0') || 0
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      cur = moveTo(cur + maxPx() / 30); thumb.dataset.px = String(cur)
      points += 2; startAt = startAt || performance.now()
      e.preventDefault()
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      cur = moveTo(cur - maxPx() / 30); thumb.dataset.px = String(cur)
      e.preventDefault()
    } else if (e.key === 'Enter' || e.key === ' ') {
      tryFinish(cur, performance.now() - (startAt || performance.now()))
      e.preventDefault()
    }
  })

  refresh.addEventListener('click', function () {
    if (done) return
    newRound(true)
  })

  /* 初始填充宽度 = 滑块宽，避免开头出现一条突兀空轨 */
  fill.style.width = thumb.offsetWidth + 'px'
  loadPic()
  window.addEventListener('resize', function () {
    if (done || !img) return
    setupPuzzle()
    drawBg()
    drawPiece(pieceX(parseFloat(thumb.dataset.px || '0') || 0))
  })
})()
