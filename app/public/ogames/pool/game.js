/* 冲线台球 · 8 Ball — 纯前端 Canvas 2D 台球
 * 物理：球-球弹性碰撞 / 库边反弹 / 滚动摩擦 / 袋口吸附；预测轨迹复用同一套物理积分。 */
(() => {
  'use strict'

  const cv = document.getElementById('table')
  const ctx = cv.getContext('2d')
  const W = cv.width, H = cv.height

  // ---- 物理常量 ----
  const R = 13                 // 球半径
  const FRICTION = 0.988       // 每子步速度衰减（滚动摩擦）
  const STOP = 0.06            // 停止速度阈值
  const WALL_REST = 0.82       // 库边恢复系数
  const BALL_REST = 0.94       // 球间恢复系数
  const SUBSTEPS = 4           // 每帧子步数（碰撞稳定性）
  const POCKET_R = 22          // 袋口半径
  const BREAK_X = 280, BREAK_Y = H / 2   // 白球固定开球点

  // 台面可打区域（库边内沿）
  const L = 34, RT = W - 34, T = 34, B = H - 34
  const pockets = [
    { x: L, y: T }, { x: W / 2, y: T - 6 }, { x: RT, y: T },
    { x: L, y: B }, { x: W / 2, y: B + 6 }, { x: RT, y: B },
  ]

  // ---- 球 ----
  const SOLID = ['#f2c21e', '#1d5fbf', '#d23b2e', '#7a3ea8', '#e8801f', '#1f8a4c', '#8c2f22']
  const balls = []
  let cue = null

  function makeBall(n, x, y) {
    const isCue = n === 0
    const group = isCue ? 'cue' : n === 8 ? 'eight' : n < 8 ? 'solid' : 'stripe'
    return {
      n, x, y, vx: 0, vy: 0, r: R, group,
      color: isCue ? '#f7f4ec' : n === 8 ? '#141414' : SOLID[(n > 8 ? n - 8 : n) - 1],
      pocketed: false,
    }
  }

  function rack() {
    balls.length = 0
    cue = makeBall(0, BREAK_X, BREAK_Y)
    balls.push(cue)
    // 标准 8 球三角：顶点朝左，8 号在第三排正中，角一花一交错
    const apexX = 660, gap = 2 * R + 0.6
    const order = [1, 9, 2, 10, 3, 8, 4, 11, 5, 12, 6, 13, 7, 14, 15]
    // 保证 8 号落在第三排中间：标准摆法索引 5 即第三排中间
    let k = 0
    for (let row = 0; row < 5; row++) {
      for (let c = 0; c <= row; c++) {
        const x = apexX + row * (gap * Math.sqrt(3) / 2)
        const y = BREAK_Y + (c - row / 2) * gap
        balls.push(makeBall(order[k++], x, y))
      }
    }
  }

  // ---- 游戏状态 ----
  const S = {
    mode: 'pve',            // pve | pvp
    turn: 0,                // 0 / 1
    names: ['你', '电脑'],
    groups: [null, null],    // 'solid' | 'stripe'
    opened: false,          // 是否已开球定组
    phase: 'aim',           // aim | roll | over
    winner: null,
    aiming: false,
    aim: { x: 0, y: 0 },     // 指针逻辑坐标
    power: 0,
    lastHitGroup: null,
    msg: '',
    aiTimer: null,
  }

  const $ = (id) => document.getElementById(id)
  const els = {
    mode: $('mode'), restart: $('restart'), help: $('help'),
    turnDot: $('turnDot'), turnName: $('turnName'), turnGroup: $('turnGroup'),
    msg: $('msg'), powerBar: $('powerBar'), powerTxt: $('powerTxt'), legend: $('legend'),
  }

  function groupName(g) { return g === 'solid' ? '全色 1–7' : g === 'stripe' ? '花色 9–15' : '未定组' }

  function updateHUD() {
    const p = S.turn
    els.turnDot.style.background = p === 0 ? '#f0b64a' : '#5fd3c4'
    els.turnName.textContent = S.names[p] + (S.phase === 'roll' ? ' · 击球中' : '')
    els.turnGroup.textContent = S.phase === 'over'
      ? (S.winner === p ? '获胜者' : '本局结束')
      : groupName(S.groups[p])
    els.msg.innerHTML = '<span>' + S.msg + '</span>'
    els.powerBar.style.width = Math.round(S.power * 100) + '%'
    els.powerTxt.textContent = Math.round(S.power * 100) + '%'
  }

  function setMsg(html) { S.msg = html; updateHUD() }

  function resetGame() {
    rack()
    S.turn = 0; S.groups = [null, null]; S.opened = false
    S.phase = 'aim'; S.winner = null; S.aiming = false; S.power = 0
    setMsg('按住并<b>向后拖拽</b>瞄准蓄力，松手击球。虚线是预测轨迹。')
    updateHUD()
  }

  // ---- 坐标换算 ----
  function toLogic(ev) {
    const r = cv.getBoundingClientRect()
    const t = ev.touches ? ev.touches[0] : ev
    return { x: (t.clientX - r.left) / r.width * W, y: (t.clientY - r.top) / r.height * H }
  }

  // ---- 输入：弹弓式瞄准（从白球向后拉，方向相反，距离=力量） ----
  function canAim() { return S.phase === 'aim' && !(S.mode === 'pve' && S.turn === 1) }

  function onDown(ev) {
    if (!canAim()) return
    ev.preventDefault()
    S.aiming = true
    onMove(ev)
  }
  function onMove(ev) {
    if (!S.aiming) return
    ev.preventDefault()
    const p = toLogic(ev)
    S.aim = p
    let dx = cue.x - p.x, dy = cue.y - p.y
    const d = Math.hypot(dx, dy)
    S.power = Math.max(0, Math.min(1, (d - 8) / 240))
    updateHUD()
  }
  function onUp(ev) {
    if (!S.aiming) return
    ev.preventDefault()
    S.aiming = false
    if (S.power < 0.04) { S.power = 0; updateHUD(); return }
    let dx = cue.x - S.aim.x, dy = cue.y - S.aim.y
    const d = Math.hypot(dx, dy) || 1
    shoot(dx / d, dy / d, S.power)
  }

  cv.addEventListener('mousedown', onDown)
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  cv.addEventListener('touchstart', onDown, { passive: false })
  window.addEventListener('touchmove', onMove, { passive: false })
  window.addEventListener('touchend', onUp, { passive: false })

  function shoot(dx, dy, power) {
    if (S.phase !== 'aim') return
    const speed = 3 + power * 46
    cue.vx = dx * speed; cue.vy = dy * speed
    S.phase = 'roll'
    S.lastHitGroup = null
    S.power = 0
    setMsg('球在滚动…')
    updateHUD()
  }

  // ---- 物理积分（预测与实际共用） ----
  function physicsStep(list, dt) {
    let active = false
    for (const b of list) {
      if (b.pocketed) continue
      b.x += b.vx * dt; b.y += b.vy * dt
      b.vx *= Math.pow(FRICTION, dt); b.vy *= Math.pow(FRICTION, dt)
      if (Math.hypot(b.vx, b.vy) < STOP) { b.vx = 0; b.vy = 0 }

      // 袋口吸附
      for (const pk of pockets) {
        if (Math.hypot(b.x - pk.x, b.y - pk.y) < POCKET_R) {
          b.pocketed = true; b.vx = b.vy = 0; break
        }
      }
      if (b.pocketed) { active = true; continue }

      // 库边反弹（袋口附近留缺口，避免贴袋反弹）
      let nearPocket = pockets.some(pk => Math.abs(b.x - pk.x) < POCKET_R + 2 || Math.abs(b.y - pk.y) < POCKET_R + 2)
      if (!nearPocket) {
        if (b.x - b.r < L) { b.x = L + b.r; b.vx = Math.abs(b.vx) * WALL_REST }
        else if (b.x + b.r > RT) { b.x = RT - b.r; b.vx = -Math.abs(b.vx) * WALL_REST }
        if (b.y - b.r < T) { b.y = T + b.r; b.vy = Math.abs(b.vy) * WALL_REST }
        else if (b.y + b.r > B) { b.y = B - b.r; b.vy = -Math.abs(b.vy) * WALL_REST }
      }
      if (b.vx || b.vy) active = true
    }

    // 球-球碰撞
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a.pocketed) continue
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]; if (b.pocketed) continue
        let dx = b.x - a.x, dy = b.y - a.y
        let dist = Math.hypot(dx, dy)
        const min = a.r + b.r
        if (dist < min && dist > 0.0001) {
          const nx = dx / dist, ny = dy / dist
          const overlap = min - dist
          a.x -= nx * overlap / 2; a.y -= ny * overlap / 2
          b.x += nx * overlap / 2; b.y += ny * overlap / 2
          const rvx = b.vx - a.vx, rvy = b.vy - a.vy
          const vel = rvx * nx + rvy * ny
          if (vel < 0) {
            const imp = -(1 + BALL_REST) * vel / 2
            a.vx -= imp * nx; a.vy -= imp * ny
            b.vx += imp * nx; b.vy += imp * ny
            if (a === cue) S.lastHitGroup = b.group
            if (b === cue) S.lastHitGroup = a.group
            active = true
          }
        }
      }
    }
    return active
  }

  function allStopped() { return balls.every(b => b.pocketed || (b.vx === 0 && b.vy === 0)) }

  // ---- 主循环 ----
  function frame() {
    if (S.phase === 'roll') {
      for (let s = 0; s < SUBSTEPS; s++) physicsStep(balls, 1 / SUBSTEPS)
      if (allStopped()) settle()
    }
    draw()
    requestAnimationFrame(frame)
  }

  // ---- 一杆结算 ----
  function settle() {
    const p = S.turn
    const opp = 1 - p
    const made = balls.filter(b => b.pocketed && b.n !== 0)
    const cueScratch = cue.pocketed
    const madeGroups = new Set(made.map(b => b.group))

    // 开球定组：开球后首个合法进球定组
    if (!S.opened && made.length && !cueScratch) {
      const first = made[0].group === 'eight' ? null : made[0].group
      if (first) {
        const flip = Math.random() < 0.5
        S.groups[p] = flip ? first : (first === 'solid' ? 'stripe' : 'solid')
        S.groups[opp] = S.groups[p] === 'solid' ? 'stripe' : 'solid'
        S.opened = true
      }
    }

    // 8 号球结算
    const eightMade = made.some(b => b.n === 8)
    if (eightMade) {
      const cleared = S.opened && balls.filter(b => b.group === S.groups[p]).every(b => b.pocketed)
      if (cueScratch || !cleared || !S.opened) {
        S.winner = opp
        setMsg(`<b>${S.names[p]}</b> 违规打进 8 号，${S.names[opp]} 获胜。`)
      } else {
        S.winner = p
        setMsg(`<b>${S.names[p]}</b> 清台并打进 8 号，获胜！`)
      }
      S.phase = 'over'; updateHUD(); return
    }

    let keep = false
    let note = ''
    if (cueScratch) {
      // 白球落袋：犯规，放回开球点
      cue.pocketed = false; cue.x = BREAK_X; cue.y = BREAK_Y; cue.vx = cue.vy = 0
      S.turn = opp
      note = `<b>${S.names[p]}</b> 白球落袋犯规，${S.names[opp]} 自由球。`
    } else {
      const myGroup = S.groups[p]
      if (!S.opened) {
        keep = made.length > 0
      } else if (myGroup) {
        const mine = madeGroups.has(myGroup)
        keep = mine
        note = mine ? `打进自己的球，继续击球。` : (made.length ? `打进对方的球，换人。` : `空杆，换人。`)
      } else {
        keep = false
      }
      if (!keep) { S.turn = opp; if (!note) note = `空杆，轮到 <b>${S.names[opp]}</b>。` }
    }

    S.phase = 'aim'
    setMsg(note || (keep ? `好球，<b>${S.names[p]}</b> 继续。` : ''))
    updateHUD()
    maybeAI()
  }

  // ---- AI ----
  function maybeAI() {
    clearTimeout(S.aiTimer)
    if (S.mode !== 'pve' || S.turn !== 1 || S.phase !== 'aim') return
    S.aiTimer = setTimeout(aiMove, 650)
  }

  function pathClear(a, b, ignore) {
    const dx = b.x - a.x, dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len < 1) return true
    const ux = dx / len, uy = dy / len
    for (const o of balls) {
      if (o === ignore || o.pocketed) continue
      const t = (o.x - a.x) * ux + (o.y - a.y) * uy
      if (t <= 0 || t >= len) continue
      const px = a.x + ux * t, py = a.y + uy * t
      if (Math.hypot(o.x - px, o.y - py) < 2 * R + 1) return false
    }
    return true
  }

  function aiMove() {
    if (S.phase !== 'aim' || S.turn !== 1) return
    const myGroup = S.groups[1]
    let targets = balls.filter(b => !b.pocketed && b.n !== 0 &&
      (S.opened ? (myGroup ? b.group === myGroup || (clearedFor(1) && b.n === 8) : true) : true))
    if (!targets.length) targets = balls.filter(b => !b.pocketed && b.n === 8)

    let best = null
    for (const ball of targets) {
      for (const pk of pockets) {
        const tx = pk.x - ball.x, ty = pk.y - ball.y
        const tl = Math.hypot(tx, ty) || 1
        const ux = tx / tl, uy = ty / tl
        const ghost = { x: ball.x - ux * 2 * R, y: ball.y - uy * 2 * R }
        const dx = ghost.x - cue.x, dy = ghost.y - cue.y
        const dl = Math.hypot(dx, dy) || 1
        if (!pathClear(cue, ghost, ball) || !pathClear(ball, pk, cue)) continue
        const cut = Math.abs(ux * (dx / dl) + uy * (dy / dl)) // 越接近1越正
        const score = cut * 120 - tl * 0.12 - dl * 0.05
        if (cut < 0.45) continue
        if (!best || score > best.score) best = { ball, pk, dx: dx / dl, dy: dy / dl, dl, score }
      }
    }

    if (!best) {
      // 没把握就朝最近的目标球轻推
      let nearest = null, nd = 1e9
      for (const ball of targets) {
        const d = Math.hypot(ball.x - cue.x, ball.y - cue.y)
        if (d < nd) { nd = d; nearest = ball }
      }
      if (!nearest) { S.turn = 0; updateHUD(); return }
      const dx = nearest.x - cue.x, dy = nearest.y - cue.y, dl = Math.hypot(dx, dy) || 1
      best = { dx: dx / dl, dy: dy / dl, dl }
    }

    // 难度：方向加小扰动，力量按距离计算并带随机
    const jitter = (Math.random() - 0.5) * 0.06
    const ca = Math.cos(jitter), sa = Math.sin(jitter)
    const ex = best.dx * ca - best.dy * sa
    const ey = best.dx * sa + best.dy * ca
    const power = Math.max(0.35, Math.min(0.95, 0.4 + best.dl / 900 + (Math.random() - 0.5) * 0.12))
    shoot(ex, ey, power)
  }

  function clearedFor(idx) {
    const g = S.groups[idx]
    return g ? balls.filter(b => b.group === g).every(b => b.pocketed) : false
  }

  // ---- 绘制 ----
  function feltTexture() {
    ctx.fillStyle = '#0b6b4f'; ctx.fillRect(0, 0, W, H)
    const g = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62)
    g.addColorStop(0, 'rgba(255,255,255,.06)'); g.addColorStop(1, 'rgba(0,0,0,.28)')
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
  }

  function drawTable() {
    feltTexture()
    // 库边内沿高光/阴影
    ctx.lineWidth = 2
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.strokeRect(L - 4, T - 4, RT - L + 8, B - T + 8)
    ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.strokeRect(L - 2, T - 2, RT - L + 4, B - T + 4)
    // 钻石标记
    ctx.fillStyle = 'rgba(244,236,220,.55)'
    for (let i = 1; i < 8; i++) {
      const x = L + (RT - L) * i / 8
      diamond(x, T - 14, 3); diamond(x, B + 14, 3)
    }
    for (let i = 1; i < 4; i++) {
      const y = T + (B - T) * i / 4
      diamond(L - 14, y, 3); diamond(RT + 14, y, 3)
    }
    // 袋口
    for (const pk of pockets) {
      ctx.beginPath(); ctx.arc(pk.x, pk.y, POCKET_R + 2, 0, Math.PI * 2)
      ctx.fillStyle = '#07100c'; ctx.fill()
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.stroke()
    }
    // 开球点标记
    ctx.beginPath(); ctx.arc(BREAK_X, BREAK_Y, 3, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fill()
  }
  function diamond(x, y, r) {
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath(); ctx.fill()
  }

  function drawBall(b) {
    if (b.pocketed) return
    ctx.save()
    ctx.translate(b.x, b.y)
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 3
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2)
    if (b.n === 0) {
      ctx.fillStyle = '#f7f4ec'; ctx.fill()
    } else if (b.group === 'stripe') {
      ctx.fillStyle = '#f7f4ec'; ctx.fill()
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, b.r - 0.5, 0, Math.PI * 2); ctx.clip()
      ctx.fillStyle = b.color; ctx.fillRect(-b.r, -b.r * 0.5, b.r * 2, b.r)
      ctx.restore()
    } else {
      ctx.fillStyle = b.color; ctx.fill()
    }
    ctx.shadowColor = 'transparent'
    // 数字圆
    if (b.n !== 0) {
      ctx.beginPath(); ctx.arc(0, 0, b.r * 0.5, 0, Math.PI * 2)
      ctx.fillStyle = '#fbf7ee'; ctx.fill()
      ctx.fillStyle = '#111'; ctx.font = `bold ${Math.round(b.r * 0.66)}px system-ui, sans-serif`
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(String(b.n), 0, 1)
    }
    // 高光
    const hg = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.4, 1, -b.r * 0.35, -b.r * 0.4, b.r)
    hg.addColorStop(0, 'rgba(255,255,255,.55)'); hg.addColorStop(0.5, 'rgba(255,255,255,.06)'); hg.addColorStop(1, 'rgba(0,0,0,.16)')
    ctx.beginPath(); ctx.arc(0, 0, b.r - 0.5, 0, Math.PI * 2); ctx.fillStyle = hg; ctx.fill()
    ctx.restore()
  }

  function drawAim() {
    if (S.phase !== 'aim' || S.power <= 0.01) return
    let dx = cue.x - S.aim.x, dy = cue.y - S.aim.y
    const d = Math.hypot(dx, dy) || 1
    dx /= d; dy /= d
    const sim = simulate(cue, dx, dy, 3 + S.power * 46)
    // 白球预测路径
    ctx.save()
    ctx.setLineDash([9, 8]); ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(244,236,220,.92)'
    ctx.beginPath(); ctx.moveTo(cue.x, cue.y)
    for (const p of sim.path) ctx.lineTo(p.x, p.y)
    ctx.stroke(); ctx.setLineDash([])
    // 碰撞点标记
    if (sim.hit) {
      ctx.beginPath(); ctx.arc(sim.hit.x, sim.hit.y, R + 2, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(240,182,74,.9)'; ctx.lineWidth = 2; ctx.stroke()
      // 目标球方向
      if (sim.target) {
        ctx.beginPath(); ctx.moveTo(sim.target.x, sim.target.y)
        ctx.lineTo(sim.target.x + sim.tx * 70, sim.target.y + sim.ty * 70)
        ctx.strokeStyle = 'rgba(95,211,154,.95)'; ctx.lineWidth = 3; ctx.stroke()
      }
    }
    // 球杆
    const back = Math.min(60, 20 + S.power * 44)
    ctx.beginPath()
    ctx.moveTo(cue.x - dx * (R + 6), cue.y - dy * (R + 6))
    ctx.lineTo(cue.x - dx * (R + back), cue.y - dy * (R + back))
    ctx.strokeStyle = '#d9b98a'; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke()
    ctx.strokeStyle = '#5a2f18'; ctx.lineWidth = 3; ctx.stroke()
    ctx.restore()
  }

  // 预测：在物理副本上积分，直到首次撞球或撞库
  function simulate(source, dx, dy, speed) {
    const ghost = balls.map(b => ({ ...b }))
    const c = ghost.find(b => b.n === 0)
    c.vx = dx * speed; c.vy = dy * speed
    const path = []
    let hit = null, target = null, tx = 0, ty = 0
    const dt = 1 / SUBSTEPS
    for (let i = 0; i < 420; i++) {
      // 只推进白球
      c.x += c.vx * dt; c.y += c.vy * dt
      c.vx *= Math.pow(FRICTION, dt); c.vy *= Math.pow(FRICTION, dt)
      path.push({ x: c.x, y: c.y })
      if (Math.hypot(c.vx, c.vy) < STOP) break
      // 撞球
      for (const b of ghost) {
        if (b.n === 0 || b.pocketed) continue
        const dd = Math.hypot(b.x - c.x, b.y - c.y)
        if (dd < 2 * R) {
          hit = { x: c.x, y: c.y }
          const nx = (b.x - c.x) / (dd || 1), ny = (b.y - c.y) / (dd || 1)
          target = b; tx = nx; ty = ny
          break
        }
      }
      if (hit) break
      // 撞库/袋
      const inPocket = pockets.some(pk => Math.hypot(c.x - pk.x, c.y - pk.y) < POCKET_R)
      if (inPocket) break
      if (c.x - R < L || c.x + R > RT || c.y - R < T || c.y + R > B) break
    }
    return { path, hit, target, tx, ty }
  }

  function draw() {
    drawTable()
    for (const b of balls) drawBall(b)
    drawAim()
    if (S.phase === 'over') {
      ctx.fillStyle = 'rgba(6,10,8,.7)'; ctx.fillRect(0, 0, W, H)
      ctx.fillStyle = '#f0b64a'; ctx.font = 'bold 46px system-ui, sans-serif'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(`${S.names[S.winner]} 获胜`, W / 2, H / 2 - 10)
      ctx.fillStyle = '#b9c9bf'; ctx.font = '16px system-ui, sans-serif'
      ctx.fillText('点击「重新开球」再来一局', W / 2, H / 2 + 32)
    }
  }

  // ---- UI 事件 ----
  els.mode.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]'); if (!btn) return
    S.mode = btn.dataset.mode
    S.names = S.mode === 'pve' ? ['你', '电脑'] : ['玩家 1', '玩家 2']
    ;[...els.mode.querySelectorAll('button')].forEach(b => b.classList.toggle('on', b === btn))
    els.legend.innerHTML = S.mode === 'pve'
      ? '<b>玩法</b>：全色 1–7 / 花色 9–15，先清空自己一组再打进 <b>8 号黑球</b>获胜。进球续杆，空杆换人；白球落袋判犯规，对手自由球。'
      : '<b>双人玩法</b>：两人轮流击球，规则同上。把手机/鼠标交给对方即可。'
    resetGame()
  })
  els.restart.addEventListener('click', resetGame)
  els.help.addEventListener('click', () => {
    window.alert('【冲线台球 · 简易 8 球规则】\n\n' +
      '1. 按住球桌向后拖拽：方向为击球方向，拖得越远力量越大，松手击球。虚线为预测轨迹。\n' +
      '2. 开球后第一个进的球决定双方球组（全色 1–7 / 花色 9–15）。\n' +
      '3. 打进自己的球可继续；空杆或打进对方的球则换人。\n' +
      '4. 白球落袋为犯规，对手从开球点打自由球。\n' +
      '5. 先清空自己一组，再打进 8 号黑球即获胜；提前打进 8 号或打 8 号时白球落袋则判负。')
  })

  // ---- 启动 ----
  S.names = ['你', '电脑']
  resetGame()
  requestAnimationFrame(frame)

  // 调试与自动化暴露
  window.__pool = { S, balls, shoot, resetGame, aiMove }
})()
