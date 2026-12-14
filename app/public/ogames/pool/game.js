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
  const WALL_REST = 0.78       // 库边法向恢复系数（真实胶边约 0.6~0.8）
  const CUSH_TANGENT = 0.95    // 库边切向摩擦：沿库边滑动会损失少量速度
  const BALL_REST = 0.94       // 球间恢复系数（酚醛树脂球约 0.92~0.96）
  const SUBSTEPS = 6           // 每帧子步数（高速时不穿透）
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
    level: 2,               // AI 难度索引（默认 中级）
    turn: 0,                // 0 / 1
    names: ['你', '电脑'],
    groups: [null, null],    // 'solid' | 'stripe'
    opened: false,          // 是否已开球定组
    phase: 'aim',           // aim | roll | place | over
    placing: false,         // 自由球拖放中
    winner: null,
    aiming: false,
    aim: { x: 0, y: 0 },     // 指针逻辑坐标
    power: 0,
    lastHitGroup: null,
    prevPocketed: [],        // 击球瞬间已落在袋中的球号（用于区分"本杆新进"）
    shotOpened: false,       // 击球瞬间是否已定组（犯规判定用击球时状态，不能用结算时新组）
    shotMyGroup: null,       // 击球瞬间击球者的球组
    msg: '',
    aiTimer: null,
  }

  const $ = (id) => document.getElementById(id)
  const els = {
    mode: $('mode'), diff: $('diff'), restart: $('restart'), help: $('help'),
    turnDot: $('turnDot'), turnName: $('turnName'), turnGroup: $('turnGroup'),
    msg: $('msg'), powerBar: $('powerBar'), powerTxt: $('powerTxt'), legend: $('legend'),
  }

  function groupName(g) { return g === 'solid' ? '全色 1–7' : g === 'stripe' ? '花色 9–15' : '未定组' }

  function updateHUD() {
    const p = S.turn
    els.turnDot.style.background = p === 0 ? '#f0b64a' : '#5fd3c4'
    els.turnName.textContent = S.names[p] + (S.phase === 'roll' ? ' · 击球中' : S.phase === 'place' ? ' · 放置自由球' : '')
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
    S.prevPocketed = []; S.placing = false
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

  // ---- 自由球放置（犯规后） ----
  function canPlace() { return S.phase === 'place' && !(S.mode === 'pve' && S.turn === 1) }
  function placeAt(ev) {
    const pt = toLogic(ev)
    cue.x = Math.max(L + cue.r, Math.min(RT - cue.r, pt.x))
    cue.y = Math.max(T + cue.r, Math.min(B - cue.r, pt.y))
  }
  function placeOverlap() {
    return balls.some(b => b !== cue && !b.pocketed && Math.hypot(b.x - cue.x, b.y - cue.y) < 2 * cue.r + 0.5)
  }

  function onDown(ev) {
    if (canPlace()) { ev.preventDefault(); S.placing = true; placeAt(ev); updateHUD(); return }
    if (!canAim()) return
    ev.preventDefault()
    S.aiming = true
    onMove(ev)
  }
  function onMove(ev) {
    if (S.placing) { ev.preventDefault(); placeAt(ev); return }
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
    if (S.placing) {
      ev.preventDefault()
      S.placing = false
      if (placeOverlap()) { setMsg('这里放不下（与其他球重叠），换个位置再松手。'); return }
      S.phase = 'aim'
      S.power = 0
      setMsg('自由球已放置，按住向后拖拽瞄准击球。')
      updateHUD()
      return
    }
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
    S.prevPocketed = balls.filter(b => b.pocketed).map(b => b.n)
    S.shotOpened = S.opened
    S.shotMyGroup = S.groups[S.turn]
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

      // 库边反弹：逐边判断，仅在本边袋口附近留缺口（旧版整表判断会让整条库失效）
      const MOUTH = POCKET_R + 4
      if (b.x - b.r < L) {
        const gap = pockets.some(pk => Math.abs(pk.x - L) < 12 && Math.abs(b.y - pk.y) < MOUTH)
        if (!gap) { b.x = L + b.r; b.vx = Math.abs(b.vx) * WALL_REST; b.vy *= CUSH_TANGENT }
      } else if (b.x + b.r > RT) {
        const gap = pockets.some(pk => Math.abs(pk.x - RT) < 12 && Math.abs(b.y - pk.y) < MOUTH)
        if (!gap) { b.x = RT - b.r; b.vx = -Math.abs(b.vx) * WALL_REST; b.vy *= CUSH_TANGENT }
      }
      if (b.y - b.r < T) {
        const gap = pockets.some(pk => Math.abs(pk.y - T) < 14 && Math.abs(b.x - pk.x) < MOUTH)
        if (!gap) { b.y = T + b.r; b.vy = Math.abs(b.vy) * WALL_REST; b.vx *= CUSH_TANGENT }
      } else if (b.y + b.r > B) {
        const gap = pockets.some(pk => Math.abs(pk.y - B) < 14 && Math.abs(b.x - pk.x) < MOUTH)
        if (!gap) { b.y = B - b.r; b.vy = -Math.abs(b.vy) * WALL_REST; b.vx *= CUSH_TANGENT }
      }
      // 兜底：万一穿越库边，强制拉回台面，绝不允许飞出画面
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * WALL_REST }
      else if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * WALL_REST }
      if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy) * WALL_REST }
      else if (b.y > H - b.r) { b.y = H - b.r; b.vy = -Math.abs(b.vy) * WALL_REST }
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
    // 只统计本杆新进的球（pocketed 是累计标记，直接过滤会把历史进球算进来，
    // 导致进过一次球后永远"续杆"——空杆不换人的 bug 根源）
    const made = balls.filter(b => b.pocketed && b.n !== 0 && !S.prevPocketed.includes(b.n))
    const cueScratch = cue.pocketed
    const madeGroups = new Set(made.map(b => b.group))

    // 开球定组：开球后首个合法进球定组（进的球属于哪组，击球者就分到哪组）
    if (!S.opened && made.length && !cueScratch) {
      const first = made[0].group === 'eight' ? null : made[0].group
      if (first) {
        S.groups[p] = first
        S.groups[opp] = first === 'solid' ? 'stripe' : 'solid'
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
      // 白球落袋：犯规，对手获得自由球（可拖动放置白球）
      cue.pocketed = false; cue.vx = cue.vy = 0
      S.turn = opp
      S.phase = 'place'
      setMsg(`<b>${S.names[p]}</b> 白球落袋犯规，${S.names[opp]} 获得自由球：拖动或点击放置白球，松手确认。`)
      updateHUD(); maybeAI(); return
    }

    // 犯规判定（用击球瞬间的组状态快照，避免"未定组进球定组后反判首触犯规"的矛盾）：
    // 没击中任何球 / 首触对方球组 / 未定组期首触 8 号 → 对手自由球
    let foulNote = ''
    if (S.lastHitGroup === null) {
      foulNote = '白球未击中任何球'
    } else if (!S.shotOpened && S.lastHitGroup === 'eight') {
      foulNote = '未定组期首触 8 号'
    } else if (S.shotOpened && S.shotMyGroup) {
      const legal = S.lastHitGroup === S.shotMyGroup || (clearedFor(p) && S.lastHitGroup === 'eight')
      if (!legal) foulNote = '首触对方球组'
    }
    if (foulNote) {
      S.turn = opp
      S.phase = 'place'
      cue.vx = cue.vy = 0
      setMsg(`<b>${S.names[p]}</b> 犯规（${foulNote}），${S.names[opp]} 获得自由球：拖动或点击放置白球，松手确认。`)
      updateHUD(); maybeAI(); return
    }

    // 合法击球：进球才续杆
    if (!S.opened) {
      keep = made.length > 0
    } else if (S.groups[p]) {
      const mine = madeGroups.has(S.groups[p])
      keep = mine
      note = mine ? `打进自己的球，继续击球。` : (made.length ? `打进对方的球，换人。` : `没打进，换人。`)
    } else {
      keep = false
    }
    if (!keep) { S.turn = opp; if (!note) note = `没打进，轮到 <b>${S.names[opp]}</b>。` }

    S.phase = 'aim'
    setMsg(note || (keep ? `好球，<b>${S.names[p]}</b> 继续。` : ''))
    updateHUD()
    maybeAI()
  }

  // ---- AI ----
  // ---- AI 难度 ----
  // jitter: 瞄准角度扰动（弧度）；cutMin: 接受的最小切球余弦（越大越挑）；
  // powErr: 力度随机误差；topN: 从最优前 N 个候选里随机挑（>1 会选次优球路）；
  // checkPath: 是否检查路径遮挡（新手不看遮挡，常打被挡的球）
  const AI_LEVELS = [
    { name: '新手', jitter: 0.20,  cutMin: 0.70, powErr: 0.22,  topN: 4, checkPath: false, delay: [1100, 1900] },
    { name: '初级', jitter: 0.11,  cutMin: 0.60, powErr: 0.16,  topN: 3, checkPath: true,  delay: [900, 1500] },
    { name: '中级', jitter: 0.055, cutMin: 0.50, powErr: 0.10,  topN: 2, checkPath: true,  delay: [800, 1300] },
    { name: '高级', jitter: 0.028, cutMin: 0.42, powErr: 0.06,  topN: 2, checkPath: true,  delay: [700, 1100] },
    { name: '大师', jitter: 0.012, cutMin: 0.34, powErr: 0.035, topN: 1, checkPath: true,  delay: [600, 1000] },
    { name: '地狱', jitter: 0.004, cutMin: 0.26, powErr: 0.015, topN: 1, checkPath: true,  delay: [450, 850] },
  ]

  function maybeAI() {
    clearTimeout(S.aiTimer)
    if (S.mode !== 'pve' || S.turn !== 1 || (S.phase !== 'aim' && S.phase !== 'place')) return
    const LV = AI_LEVELS[S.level]
    const wait = LV.delay[0] + Math.random() * (LV.delay[1] - LV.delay[0])
    S.aiTimer = setTimeout(S.phase === 'place' ? aiPlace : aiMove, wait)
  }

  // AI 放置自由球：围绕目标球后方找一条通路的空位
  function aiPlace() {
    if (S.phase !== 'place' || S.turn !== 1) return
    const okSpot = (x, y) => {
      const cx = Math.max(L + R, Math.min(RT - R, x)), cy = Math.max(T + R, Math.min(B - R, y))
      if (balls.some(b => b !== cue && !b.pocketed && Math.hypot(b.x - cx, b.y - cy) < 2 * R + 1)) return null
      return { x: cx, y: cy }
    }
    const myGroup = S.groups[1]
    const targets = balls.filter(b => !b.pocketed && b.n !== 0 &&
      (S.opened ? (myGroup ? b.group === myGroup || (clearedFor(1) && b.n === 8) : true) : b.n !== 8))
    let spot = null
    for (const t of targets) {
      if (spot) break
      const dx = W / 2 - t.x, dy = H / 2 - t.y, d = Math.hypot(dx, dy) || 1
      for (const dist of [80, 120, 60, 160]) {
        const s = okSpot(t.x + dx / d * dist, t.y + dy / d * dist)
        if (s && pathClear(s, t, cue)) { spot = s; break }
      }
    }
    if (!spot) spot = okSpot(BREAK_X, BREAK_Y) || okSpot(W / 2, H / 2) || { x: BREAK_X, y: BREAK_Y }
    cue.x = spot.x; cue.y = spot.y; cue.vx = cue.vy = 0
    S.phase = 'aim'
    setMsg('电脑已放置自由球，正在瞄准…')
    updateHUD()
    aiMove()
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
    const LV = AI_LEVELS[S.level]
    const myGroup = S.groups[1]
    let targets = balls.filter(b => !b.pocketed && b.n !== 0 &&
      (S.opened ? (myGroup ? b.group === myGroup || (clearedFor(1) && b.n === 8) : true) : b.n !== 8))
    if (!targets.length) targets = balls.filter(b => !b.pocketed && b.n === 8)

    // 枚举「目标球 × 袋口」的 ghost ball 候选
    const cands = []
    for (const ball of targets) {
      for (const pk of pockets) {
        const tx = pk.x - ball.x, ty = pk.y - ball.y
        const tl = Math.hypot(tx, ty) || 1
        const ux = tx / tl, uy = ty / tl
        const ghost = { x: ball.x - ux * 2 * R, y: ball.y - uy * 2 * R }
        const dx = ghost.x - cue.x, dy = ghost.y - cue.y
        const dl = Math.hypot(dx, dy) || 1
        const cut = Math.abs(ux * (dx / dl) + uy * (dy / dl)) // 越接近 1 越是正杆
        if (cut < LV.cutMin) continue
        // 低难度不检查遮挡：会瞄准被挡住的球路（真实失误）
        if (LV.checkPath && (!pathClear(cue, ghost, ball) || !pathClear(ball, pk, cue))) continue
        const score = cut * 120 - tl * 0.12 - dl * 0.05
        cands.push({ ball, pk, dx: dx / dl, dy: dy / dl, dl, score })
      }
    }

    let best
    if (cands.length) {
      cands.sort((a, b) => b.score - a.score)
      // 低难度会从前几个候选里随机挑，可能走次优球路
      best = cands[Math.floor(Math.random() * Math.min(cands.length, LV.topN))]
    } else {
      // 没有合格球路：朝最近目标球轻推（防守思路）
      let nearest = null, nd = 1e9
      for (const ball of targets) {
        const d = Math.hypot(ball.x - cue.x, ball.y - cue.y)
        if (d < nd) { nd = d; nearest = ball }
      }
      if (!nearest) { S.turn = 0; updateHUD(); return }
      const dx = nearest.x - cue.x, dy = nearest.y - cue.y, dl = Math.hypot(dx, dy) || 1
      best = { dx: dx / dl, dy: dy / dl, dl }
    }

    // 难度决定误差量
    const jitter = (Math.random() - 0.5) * LV.jitter
    const ca = Math.cos(jitter), sa = Math.sin(jitter)
    const ex = best.dx * ca - best.dy * sa
    const ey = best.dx * sa + best.dy * ca
    const power = Math.max(0.3, Math.min(0.95, 0.4 + best.dl / 900 + (Math.random() - 0.5) * LV.powErr))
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

  // 预测：在物理副本上积分，白球撞球即止；撞库则按同一恢复系数反射并继续（最多 2 次反弹）
  function simulate(source, dx, dy, speed) {
    const ghost = balls.map(b => ({ ...b }))
    const c = ghost.find(b => b.n === 0)
    c.vx = dx * speed; c.vy = dy * speed
    const path = []
    let hit = null, target = null, tx = 0, ty = 0, rails = 0
    const dt = 1 / SUBSTEPS
    for (let i = 0; i < 620 && rails <= 2; i++) {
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
      // 袋口
      const inPocket = pockets.some(pk => Math.hypot(c.x - pk.x, c.y - pk.y) < POCKET_R)
      if (inPocket) break
      // 撞库：反射并继续（与 physicsStep 同参数）
      let bounced = false
      if (c.x - R < L) { c.x = L + R; c.vx = Math.abs(c.vx) * WALL_REST; c.vy *= CUSH_TANGENT; bounced = true }
      else if (c.x + R > RT) { c.x = RT - R; c.vx = -Math.abs(c.vx) * WALL_REST; c.vy *= CUSH_TANGENT; bounced = true }
      if (c.y - R < T) { c.y = T + R; c.vy = Math.abs(c.vy) * WALL_REST; c.vx *= CUSH_TANGENT; bounced = true }
      else if (c.y + R > B) { c.y = B - R; c.vy = -Math.abs(c.vy) * WALL_REST; c.vx *= CUSH_TANGENT; bounced = true }
      if (bounced) rails++
    }
    return { path, hit, target, tx, ty }
  }

  function draw() {
    drawTable()
    for (const b of balls) drawBall(b)
    drawAim()
    // 自由球放置提示
    if (S.phase === 'place') {
      ctx.save()
      ctx.setLineDash([6, 5]); ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.arc(cue.x, cue.y, cue.r + 9, 0, Math.PI * 2)
      ctx.strokeStyle = placeOverlap() ? 'rgba(210,59,46,.95)' : 'rgba(240,182,74,.9)'
      ctx.stroke(); ctx.setLineDash([])
      if (!(S.mode === 'pve' && S.turn === 1)) {
        ctx.fillStyle = 'rgba(244,236,220,.85)'; ctx.font = '13px system-ui, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText('拖动放置白球，松手确认', cue.x, cue.y - cue.r - 16)
      }
      ctx.restore()
    }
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
  els.diff.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lv]'); if (!btn) return
    S.level = +btn.dataset.lv
    ;[...els.diff.querySelectorAll('button')].forEach(b => b.classList.toggle('on', b === btn))
    setMsg(`电脑难度已切换为 <b>${AI_LEVELS[S.level].name}</b>。`)
  })
  els.mode.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]'); if (!btn) return
    S.mode = btn.dataset.mode
    S.names = S.mode === 'pve' ? ['你', '电脑'] : ['玩家 1', '玩家 2']
    ;[...els.mode.querySelectorAll('button')].forEach(b => b.classList.toggle('on', b === btn))
    els.diff.style.display = S.mode === 'pve' ? '' : 'none'
    els.legend.innerHTML = S.mode === 'pve'
      ? '<b>玩法</b>：全色 1–7 / 花色 9–15，先清空自己一组再打进 <b>8 号黑球</b>获胜。进球续杆，没打进换人；未击中任何球、首触对方球组、白球落袋均判犯规，对手获得可自由放置的白球。'
      : '<b>双人玩法</b>：两人轮流击球，规则同上。把手机/鼠标交给对方即可。'
    resetGame()
  })
  els.restart.addEventListener('click', resetGame)
  els.help.addEventListener('click', () => {
    window.alert('【冲线台球 · 简易 8 球规则】\n\n' +
      '1. 按住球桌向后拖拽：方向为击球方向，拖得越远力量越大，松手击球。虚线为预测轨迹（含库边反弹，最多预览两次反弹）。\n' +
      '2. 开球后第一个进的球决定双方球组（全色 1–7 / 花色 9–15）。\n' +
      '3. 打进自己的球可继续；没打进换人。白球未击中任何球、首触对方球组、白球落袋均为犯规，对手获得自由球（拖动放置白球到任意合法位置）。\n' +
      '4. 先清空自己一组，再打进 8 号黑球即获胜；提前打进 8 号或打 8 号时白球落袋则判负。\n\n' +
      '【电脑难度】新手/初级：瞄不准、常失误；中级/高级：正常水准；大师/地狱：角度力量都极准，慎入。')
  })

  // ---- 启动 ----
  S.names = ['你', '电脑']
  resetGame()
  requestAnimationFrame(frame)

  // 调试与自动化暴露
  window.__pool = { S, balls, shoot, resetGame, aiMove }
})()
