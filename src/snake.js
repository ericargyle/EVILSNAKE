/*
Evil Snake — smooth-turn snake with:
- Wall wrap (Pac-Man)
- Green watermelons grow
- Optional purple evil watermelons shrink to original size
- Self-collision grace: first self-hit gives ONE extra turn to correct

Controls:
- Keyboard: Arrow keys / WASD
- Touch: drag direction on canvas
*/

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v)
    else if (v === true) node.setAttribute(k, '')
    else if (v !== false && v != null) node.setAttribute(k, String(v))
  }
  for (const c of Array.isArray(children) ? children : [children]) {
    if (c == null) continue
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c)
  }
  return node
}

function clamp(n, a, b) {
  return Math.max(a, Math.min(b, n))
}

function rand(a, b) {
  return a + Math.random() * (b - a)
}

function dist2(ax, ay, bx, by) {
  const dx = ax - bx
  const dy = ay - by
  return dx * dx + dy * dy
}

function angleDiff(a, b) {
  // shortest signed difference from a to b
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

function wrap(n, max) {
  // wrap [0,max)
  if (n < 0) return n + max
  if (n >= max) return n - max
  return n
}

function pickSpawn(width, height, margin) {
  return {
    x: rand(margin, width - margin),
    y: rand(margin, height - margin),
  }
}

export function mountEvilSnake(app) {
  // --- Layout
  const state = {
    running: false,
    paused: false,
    evilEnabled: true,
    score: 0,
  }

  const shell = el('div', { class: 'shell' })
  const topbar = el('div', { class: 'topbar' }, [
    el('div', { class: 'brand' }, [
      el('div', { class: 'title' }, 'EVILSNAKE v2'),
      el('div', { class: 'sub' }, 'Designed by: TR Tech Club'),
    ]),
    el('div', { class: 'hud' }, [
      el('div', { class: 'pill', id: 'hudScore' }, 'Score: 0'),
      el('div', { class: 'pill', id: 'hudLen' }, 'Length: 0'),
    ]),
  ])

  const main = el('div', { class: 'main' })
  const card = el('div', { class: 'card' })
  const inner = el('div', { class: 'cardInner' })

  const canvas = el('canvas', { width: 900, height: 520 })
  const ctx = canvas.getContext('2d')

  const controls = el('div', { class: 'controls' }, [])

  const toggle = el('div', { class: 'toggle', role: 'button', tabindex: '0', id: 'evilToggle' }, [
    el('div', {}, [
      'Evil Watermelon',
      el('small', {}, 'Purple melon shrinks you back to original size'),
    ]),
    el('div', { class: 'switch on', id: 'evilSwitch', 'aria-label': 'Toggle evil watermelon' }),
  ])

  const startBtn = el('button', { class: 'primary', id: 'startBtn' }, 'Start')
  const restartBtn = el('button', { id: 'restartBtn', disabled: true }, 'Restart')

  controls.appendChild(toggle)
  controls.appendChild(startBtn)
  controls.appendChild(restartBtn)

  inner.appendChild(canvas)
  inner.appendChild(controls)
  inner.appendChild(
    el('div', { class: 'note' },
      'Controls: Arrow keys / WASD. Touch: drag on the board to steer. Wall wrap is on. If you run into yourself, you get one extra turn to correct.'
    )
  )

  card.appendChild(inner)
  main.appendChild(card)
  shell.appendChild(topbar)
  shell.appendChild(main)
  app.innerHTML = ''
  app.appendChild(shell)

  const hudScore = shell.querySelector('#hudScore')
  const hudLen = shell.querySelector('#hudLen')

  // --- Game parameters
  const W = () => canvas.width
  const H = () => canvas.height

  const snakeColor = '#46a3ff'
  const goodColor = '#46ff93'
  const evilColor = '#b55bff'

  const headRadius = 10
  const bodyRadius = 8
  const speed = 220 // px/s
  const turnRate = 4.6 // rad/s max angular velocity

  const initialLength = 16
  const segmentSpacing = 6 // distance between stored points

  const goodGrowBy = 10

  // Self-collision grace window: once you collide, you have a brief time to turn out.
  const graceSeconds = 0.55

  // --- Game objects
  let snake = null
  let goodMelon = null
  let evilMelon = null

  let lastT = 0
  let acc = 0

  let input = {
    desiredAngle: 0,
    hasDesired: false,
  }

  function setEvilEnabled(v) {
    state.evilEnabled = !!v
    const sw = shell.querySelector('#evilSwitch')
    sw.classList.toggle('on', state.evilEnabled)
  }

  function reset() {
    const cx = W() * 0.5
    const cy = H() * 0.5

    snake = {
      points: [{ x: cx, y: cy }], // head at index 0
      heading: 0,
      targetLength: initialLength,
      selfGraceUsed: false,
      graceActiveUntil: 0,
      dead: false,
    }

    // create initial trailing points
    for (let i = 1; i < initialLength * 2; i++) {
      snake.points.push({ x: cx - i * segmentSpacing, y: cy })
    }

    state.score = 0

    goodMelon = spawnMelon('good')
    evilMelon = null

    if (state.evilEnabled) {
      // spawn evil at start but far enough
      evilMelon = spawnMelon('evil')
    }

    hud()
  }

  function hud() {
    hudScore.textContent = `Score: ${state.score}`
    const len = snake ? snake.targetLength : 0
    hudLen.textContent = `Length: ${len}`
  }

  function spawnMelon(kind) {
    const margin = 30
    let m = null
    for (let tries = 0; tries < 300; tries++) {
      const p = pickSpawn(W(), H(), margin)
      const ok = snake
        ? snake.points.every((pt) => dist2(pt.x, pt.y, p.x, p.y) > 22 * 22)
        : true
      if (!ok) continue

      // keep evil + good away from each other
      if (kind === 'evil' && goodMelon) {
        if (dist2(goodMelon.x, goodMelon.y, p.x, p.y) < 90 * 90) continue
      }
      if (kind === 'good' && evilMelon) {
        if (dist2(evilMelon.x, evilMelon.y, p.x, p.y) < 90 * 90) continue
      }

      m = { x: p.x, y: p.y, r: 12, kind }
      break
    }
    return m || { x: margin, y: margin, r: 12, kind }
  }

  function eatMelon(kind) {
    if (kind === 'good') {
      state.score += 1
      snake.targetLength += goodGrowBy
      goodMelon = spawnMelon('good')
      // chance to spawn evil if enabled and missing
      if (state.evilEnabled && !evilMelon) evilMelon = spawnMelon('evil')
    } else {
      // evil: shrink back to original size
      snake.targetLength = initialLength
      // also trim points immediately if too long
      trimToTarget()
      evilMelon = state.evilEnabled ? spawnMelon('evil') : null
    }
    hud()
  }

  function trimToTarget() {
    if (!snake) return
    const desiredPoints = Math.max(2, Math.floor((snake.targetLength * 2)))
    if (snake.points.length > desiredPoints) {
      snake.points.length = desiredPoints
    }
  }

  function rebuildSnakeAt(x, y) {
    // Clear existing body points (so we don't draw a line across the screen)
    // and rebuild a clean body behind the head.
    const maxPoints = Math.max(10, Math.floor(snake.targetLength * 2))
    const pts = [{ x, y }]
    for (let i = 1; i < maxPoints; i++) {
      pts.push({
        x: wrap(x - Math.cos(snake.heading) * i * segmentSpacing, W()),
        y: wrap(y - Math.sin(snake.heading) * i * segmentSpacing, H()),
      })
    }
    snake.points = pts
    acc = 0
  }

  function update(dt, now) {
    if (!state.running || state.paused || !snake || snake.dead) return

    // apply smooth turning
    if (input.hasDesired) {
      const d = angleDiff(snake.heading, input.desiredAngle)
      const maxTurn = turnRate * dt
      snake.heading += clamp(d, -maxTurn, maxTurn)
    }

    // move head
    const head = snake.points[0]
    const vx = Math.cos(snake.heading) * speed
    const vy = Math.sin(snake.heading) * speed

    const rawx = head.x + vx * dt
    const rawy = head.y + vy * dt
    const nx = wrap(rawx, W())
    const ny = wrap(rawy, H())

    const wrapped = (nx !== rawx) || (ny !== rawy)

    if (wrapped) {
      // When wrapping, clear all existing drawn circles and rebuild body.
      rebuildSnakeAt(nx, ny)
    } else {
      // normal motion: add a new head point
      const last = snake.points[0]
      const dd = Math.hypot(nx - last.x, ny - last.y)

      snake.points.unshift({ x: nx, y: ny })

      // keep the path reasonably sampled
      acc += dd
      if (acc < segmentSpacing) {
        // still keep it (helps smooth), but we can coalesce slightly by trimming a bit later
      } else {
        acc = 0
      }

      // maintain length by trimming tail based on targetLength
      // Use points count as a proxy for length.
      const maxPoints = Math.max(10, Math.floor(snake.targetLength * 2))
      while (snake.points.length > maxPoints) snake.points.pop()
    }

    // keep the path reasonably sampled
    acc += dd
    if (acc < segmentSpacing) {
      // still keep it (helps smooth), but we can coalesce slightly by trimming a bit later
    } else {
      acc = 0
    }

    // maintain length by trimming tail based on targetLength
    // Use points count as a proxy for length.
    const maxPoints = Math.max(10, Math.floor(snake.targetLength * 2))
    while (snake.points.length > maxPoints) snake.points.pop()

    // collisions with melons
    if (goodMelon && dist2(nx, ny, goodMelon.x, goodMelon.y) < (headRadius + goodMelon.r) ** 2) {
      eatMelon('good')
    }
    if (evilMelon && dist2(nx, ny, evilMelon.x, evilMelon.y) < (headRadius + evilMelon.r) ** 2) {
      eatMelon('evil')
    }

    // self-collision detection (skip first few head-adjacent points)
    const minIndex = 10
    let hitSelf = false
    for (let i = minIndex; i < snake.points.length; i++) {
      const pt = snake.points[i]
      if (dist2(nx, ny, pt.x, pt.y) < (bodyRadius + headRadius - 2) ** 2) {
        hitSelf = true
        break
      }
    }

    if (hitSelf) {
      // grace rule: first time -> activate grace; second time during grace -> die
      if (!snake.selfGraceUsed) {
        snake.selfGraceUsed = true
        snake.graceActiveUntil = now + graceSeconds
        // do NOT end game yet; allow one extra turn to correct.
      } else {
        // if already used grace, then if we collide again (or still collide after grace), game over
        snake.dead = true
      }
    }

    // if grace is active, we allow correcting; but if it expires and we are still inside body, die
    if (snake.selfGraceUsed && !snake.dead && snake.graceActiveUntil > 0 && now > snake.graceActiveUntil) {
      // check again
      let stillBad = false
      const hx = snake.points[0].x
      const hy = snake.points[0].y
      for (let i = minIndex; i < snake.points.length; i++) {
        const pt = snake.points[i]
        if (dist2(hx, hy, pt.x, pt.y) < (bodyRadius + headRadius - 2) ** 2) {
          stillBad = true
          break
        }
      }
      if (stillBad) snake.dead = true
      snake.graceActiveUntil = 0
    }

    if (snake.dead) {
      state.running = false
      restartBtn.disabled = false
      startBtn.disabled = false
    }
  }

  function draw(now) {
    ctx.clearRect(0, 0, W(), H())

    // subtle grid
    ctx.save()
    ctx.globalAlpha = 0.12
    ctx.strokeStyle = 'rgba(255,255,255,.08)'
    for (let x = 0; x <= W(); x += 45) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H()); ctx.stroke()
    }
    for (let y = 0; y <= H(); y += 45) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W(), y); ctx.stroke()
    }
    ctx.restore()

    // melons
    if (goodMelon) drawMelon(goodMelon, goodColor)
    if (evilMelon && state.evilEnabled) drawMelon(evilMelon, evilColor)

    if (!snake) return

    // snake body (smoothed polyline)
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = snakeColor

    const graceOn = snake.selfGraceUsed && snake.graceActiveUntil && now < snake.graceActiveUntil
    if (graceOn) {
      ctx.strokeStyle = 'rgba(255, 204, 102, 0.95)'
    }

    ctx.lineWidth = bodyRadius * 2
    ctx.beginPath()
    const pts = snake.points
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y)
    }
    ctx.stroke()
    ctx.restore()

    // head
    const head = snake.points[0]
    ctx.save()
    ctx.fillStyle = snakeColor
    if (snake.dead) ctx.fillStyle = 'rgba(255,107,107,.95)'
    ctx.beginPath()
    ctx.arc(head.x, head.y, headRadius, 0, Math.PI * 2)
    ctx.fill()

    // eye dot
    ctx.translate(head.x, head.y)
    ctx.rotate(snake.heading)
    ctx.fillStyle = 'rgba(0,0,0,.35)'
    ctx.beginPath()
    ctx.arc(5, -3, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // start overlay
    if (!state.running && !snake.dead) {
      // only show overlay before first start
    }

    if (snake.dead) {
      ctx.save()
      ctx.fillStyle = 'rgba(0,0,0,.55)'
      ctx.fillRect(0, 0, W(), H())
      ctx.fillStyle = 'rgba(255,255,255,.95)'
      ctx.font = '900 28px system-ui'
      ctx.fillText('Game Over', 20, 44)
      ctx.font = '600 14px system-ui'
      ctx.fillStyle = 'rgba(255,255,255,.80)'
      ctx.fillText('Press Restart to play again.', 20, 70)
      ctx.restore()
    }
  }

  function drawMelon(m, color) {
    ctx.save()
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2)
    ctx.fill()
    // stripe
    ctx.globalAlpha = 0.25
    ctx.strokeStyle = 'rgba(0,0,0,.35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(m.x, m.y, m.r - 4, 0.2, Math.PI * 1.2)
    ctx.stroke()
    ctx.restore()
  }

  function loop(t) {
    if (!lastT) lastT = t
    const dt = Math.min(0.033, (t - lastT) / 1000)
    lastT = t

    const now = t / 1000
    update(dt, now)
    draw(now)
    requestAnimationFrame(loop)
  }

  function start() {
    if (!snake) reset()
    snake.dead = false
    state.running = true
    restartBtn.disabled = false
    startBtn.disabled = true
    canvas.focus?.()
  }

  function restart() {
    reset()
    snake.dead = false
    state.running = true
    startBtn.disabled = true
  }

  // --- Input
  function setDesiredFromVector(dx, dy) {
    if (dx === 0 && dy === 0) return
    input.desiredAngle = Math.atan2(dy, dx)
    input.hasDesired = true
  }

  function handleKey(e) {
    const k = e.key.toLowerCase()
    // do not allow instant 180 to reduce accidental self-hit
    const dirs = {
      arrowup: [0, -1],
      w: [0, -1],
      arrowdown: [0, 1],
      s: [0, 1],
      arrowleft: [-1, 0],
      a: [-1, 0],
      arrowright: [1, 0],
      d: [1, 0],
    }
    if (!(k in dirs)) return
    e.preventDefault()
    const [dx, dy] = dirs[k]

    // prevent near-180 turns (smooth version)
    if (snake) {
      const desired = Math.atan2(dy, dx)
      const d = Math.abs(angleDiff(snake.heading, desired))
      if (d > Math.PI * 0.9) return
    }

    setDesiredFromVector(dx, dy)
  }

  let touchStart = null
  function onPointerDown(e) {
    const rect = canvas.getBoundingClientRect()
    touchStart = { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function onPointerMove(e) {
    if (!touchStart) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    const dx = x - touchStart.x
    const dy = y - touchStart.y
    if (Math.hypot(dx, dy) < 10) return
    setDesiredFromVector(dx, dy)
  }
  function onPointerUp() {
    touchStart = null
  }

  // --- UI events
  toggle.addEventListener('click', () => setEvilEnabled(!state.evilEnabled))
  toggle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setEvilEnabled(!state.evilEnabled)
    }
  })

  startBtn.addEventListener('click', () => start())
  restartBtn.addEventListener('click', () => restart())

  window.addEventListener('keydown', handleKey, { passive: false })

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerUp)

  // enable GitHub Pages on first push (no error if already enabled)
  // (done outside in assistant, but harmless to just run the game)

  setEvilEnabled(true)
  reset()

  requestAnimationFrame(loop)
}
