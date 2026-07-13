(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d", { alpha: false });
  const hud = {
    score: document.getElementById("score"),
    health: document.getElementById("health"),
    speed: document.getElementById("speed"),
    message: document.getElementById("statusMessage"),
  };

  const TAU = Math.PI * 2;
  const NEAR = 5;
  const MAX_DPR = 2;
  const input = Object.create(null);
  const keys = new Map([
    ["ArrowUp", "up"], ["KeyW", "up"],
    ["ArrowDown", "down"], ["KeyS", "down"],
    ["ArrowLeft", "left"], ["KeyA", "left"],
    ["ArrowRight", "right"], ["KeyD", "right"],
    ["ShiftLeft", "accelerate"], ["ShiftRight", "accelerate"],
    ["KeyE", "accelerate"], ["KeyQ", "decelerate"],
    ["Space", "fire"], ["Enter", "restart"],
  ]);

  let width = 1;
  let height = 1;
  let focal = 500;
  let lastTime = performance.now();
  let elapsed = 0;
  let game;

  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const rand = (min, max) => min + Math.random() * (max - min);
  const length3 = (x, y, z) => Math.hypot(x, y, z);

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    width = Math.max(1, rect.width || innerWidth);
    height = Math.max(1, rect.height || innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    focal = Math.min(width, height) * 0.9;
  }

  function makeObjectAhead(minZ, maxZ, spreadX, spreadY) {
    const distance = rand(minZ, maxZ);
    return {
      x: game.player.x + Math.sin(game.player.yaw) * distance + rand(-spreadX, spreadX),
      y: game.player.y + rand(-spreadY, spreadY),
      z: game.player.z + Math.cos(game.player.yaw) * distance + rand(-spreadX, spreadX),
    };
  }

  function resetGame() {
    game = {
      state: "playing",
      player: { x: 0, y: 180, z: 0, yaw: 0, pitch: 0, speed: 90, hp: 100 },
      score: 0,
      starsCollected: 0,
      starsTotal: 15,
      enemiesDestroyed: 0,
      enemiesTotal: 7,
      fireCooldown: 0,
      hitFlash: 0,
      messageTimer: 2.8,
      message: "スターを集め、敵編隊を撃破せよ！",
      stars: [], enemies: [], shots: [], enemyShots: [], clouds: [], particles: [],
    };

    for (let i = 0; i < game.starsTotal; i++) {
      game.stars.push({ ...makeObjectAhead(180 + i * 70, 430 + i * 95, 330, 120), spin: rand(0, TAU), alive: true });
    }
    for (let i = 0; i < game.enemiesTotal; i++) {
      const p = makeObjectAhead(420 + i * 150, 760 + i * 230, 460, 150);
      game.enemies.push({ ...p, heading: rand(-0.45, 0.45), hp: 3, cooldown: rand(1.3, 3.2), alive: true, phase: rand(0, TAU) });
    }
    for (let i = 0; i < 28; i++) {
      game.clouds.push({ ...makeObjectAhead(100, 2200, 850, 260), size: rand(35, 100), shade: rand(0.75, 1) });
    }
    updateHud();
  }

  function cameraPoint(point) {
    const p = game.player;
    const dx = point.x - p.x;
    const dy = point.y - p.y;
    const dz = point.z - p.z;
    const cy = Math.cos(p.yaw);
    const sy = Math.sin(p.yaw);
    const cp = Math.cos(p.pitch);
    const sp = Math.sin(p.pitch);
    const x = dx * cy - dz * sy;
    const forward = dx * sy + dz * cy;
    return { x, y: dy * cp - forward * sp, z: dy * sp + forward * cp };
  }

  function project(point) {
    const c = cameraPoint(point);
    if (c.z <= NEAR) return null;
    return { x: width / 2 + c.x * focal / c.z, y: height / 2 - c.y * focal / c.z, z: c.z, scale: focal / c.z };
  }

  function setMessage(text, seconds = 1.6) {
    game.message = text;
    game.messageTimer = seconds;
  }

  function spawnBurst(point, color, amount = 9) {
    for (let i = 0; i < amount; i++) {
      game.particles.push({ x: point.x, y: point.y, z: point.z, vx: rand(-28, 28), vy: rand(-28, 28), vz: rand(-28, 28), life: rand(0.35, 0.8), color });
    }
  }

  function fire() {
    if (game.fireCooldown > 0 || game.state !== "playing") return;
    const p = game.player;
    const cp = Math.cos(p.pitch);
    const dir = { x: Math.sin(p.yaw) * cp, y: Math.sin(p.pitch), z: Math.cos(p.yaw) * cp };
    game.shots.push({
      x: p.x, y: p.y - 2, z: p.z,
      px: p.x, py: p.y - 2, pz: p.z,
      vx: dir.x, vy: dir.y, vz: dir.z,
      life: 1.45,
    });
    game.fireCooldown = 0.16;
  }

  function update(dt) {
    elapsed += dt;
    if (game.state !== "playing") {
      if (input.fire || input.restart) {
        input.fire = false;
        input.restart = false;
        resetGame();
      }
      return;
    }

    const p = game.player;
    const turn = 1.08 * dt;
    p.yaw += ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * turn;
    p.pitch += ((input.up ? 1 : 0) - (input.down ? 1 : 0)) * turn * 0.72;
    p.pitch = clamp(p.pitch, -0.58, 0.58);
    if (!input.up && !input.down) p.pitch *= Math.pow(0.84, dt);
    p.speed += ((input.accelerate ? 1 : 0) - (input.decelerate ? 1 : 0)) * 62 * dt;
    p.speed = clamp(p.speed, 45, 190);
    const cp = Math.cos(p.pitch);
    p.x += Math.sin(p.yaw) * cp * p.speed * dt;
    p.y += Math.sin(p.pitch) * p.speed * dt;
    p.z += Math.cos(p.yaw) * cp * p.speed * dt;
    p.y = clamp(p.y, 25, 650);

    game.fireCooldown -= dt;
    game.hitFlash = Math.max(0, game.hitFlash - dt);
    game.messageTimer = Math.max(0, game.messageTimer - dt);
    if (input.fire) fire();

    for (const star of game.stars) {
      if (!star.alive) continue;
      star.spin += dt * 2.4;
      if (length3(star.x - p.x, star.y - p.y, star.z - p.z) < 34) {
        star.alive = false;
        game.starsCollected++;
        game.score += 100;
        spawnBurst(star, "#ffe66d", 15);
        setMessage(`STAR ${game.starsCollected} / ${game.starsTotal}`);
      }
    }

    updateProjectiles(dt);
    updateEnemies(dt);
    updateParticles(dt);
    recycleWorld();
    checkEnd();
    updateHud();
  }

  function updateProjectiles(dt) {
    for (const shot of game.shots) {
      shot.px = shot.x; shot.py = shot.y; shot.pz = shot.z;
      const speed = 690 * dt;
      shot.x += shot.vx * speed;
      shot.y += shot.vy * speed;
      shot.z += shot.vz * speed;
      shot.life -= dt;
      for (const enemy of game.enemies) {
        if (enemy.alive && length3(shot.x - enemy.x, shot.y - enemy.y, shot.z - enemy.z) < 30) {
          shot.life = 0;
          enemy.hp--;
          spawnBurst(enemy, "#ff8a5b", 7);
          if (enemy.hp <= 0) {
            enemy.alive = false;
            game.enemiesDestroyed++;
            game.score += 300;
            spawnBurst(enemy, "#ff5d5d", 24);
            setMessage(`ENEMY DOWN ${game.enemiesDestroyed} / ${game.enemiesTotal}`);
          }
          break;
        }
      }
    }
    game.shots = game.shots.filter((s) => s.life > 0);

    for (const shot of game.enemyShots) {
      shot.px = shot.x; shot.py = shot.y; shot.pz = shot.z;
      shot.x += shot.vx * dt; shot.y += shot.vy * dt; shot.z += shot.vz * dt;
      shot.life -= dt;
      if (length3(shot.x - game.player.x, shot.y - game.player.y, shot.z - game.player.z) < 18) {
        shot.life = 0;
        game.player.hp -= 12;
        game.hitFlash = 0.24;
        setMessage("被弾！ 回避せよ", 1.1);
      }
    }
    game.enemyShots = game.enemyShots.filter((s) => s.life > 0);
  }

  function updateEnemies(dt) {
    const p = game.player;
    for (const enemy of game.enemies) {
      if (!enemy.alive) continue;
      enemy.phase += dt;
      const dx = p.x - enemy.x;
      const dz = p.z - enemy.z;
      const targetHeading = Math.atan2(dx, dz);
      let delta = ((targetHeading - enemy.heading + Math.PI * 3) % TAU) - Math.PI;
      enemy.heading += clamp(delta, -0.55 * dt, 0.55 * dt);
      const distance = Math.hypot(dx, p.y - enemy.y, dz);
      const enemySpeed = distance < 220 ? 68 : 105;
      enemy.x += Math.sin(enemy.heading) * enemySpeed * dt;
      enemy.z += Math.cos(enemy.heading) * enemySpeed * dt;
      enemy.y += clamp((p.y + Math.sin(enemy.phase * 1.7) * 35 - enemy.y) * 0.35, -25, 25) * dt;
      enemy.cooldown -= dt;
      if (enemy.cooldown <= 0 && distance < 760) {
        const inv = 1 / Math.max(distance, 1);
        game.enemyShots.push({ x: enemy.x, y: enemy.y, z: enemy.z, px: enemy.x, py: enemy.y, pz: enemy.z, vx: dx * inv * 245, vy: (p.y - enemy.y) * inv * 245, vz: dz * inv * 245, life: 4 });
        enemy.cooldown = rand(1.4, 2.7);
      }
    }
  }

  function updateParticles(dt) {
    for (const q of game.particles) {
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      q.life -= dt;
    }
    game.particles = game.particles.filter((q) => q.life > 0);
  }

  function recycleWorld() {
    const p = game.player;
    for (const cloud of game.clouds) {
      if (cameraPoint(cloud).z < -250) Object.assign(cloud, makeObjectAhead(1400, 2400, 900, 280));
    }
    for (const star of game.stars) {
      if (star.alive && cameraPoint(star).z < -180) Object.assign(star, makeObjectAhead(900, 1800, 420, 140));
    }
    for (const enemy of game.enemies) {
      if (enemy.alive && length3(enemy.x - p.x, enemy.y - p.y, enemy.z - p.z) > 2500) Object.assign(enemy, makeObjectAhead(900, 1500, 480, 160));
    }
  }

  function checkEnd() {
    if (game.player.hp <= 0) {
      game.player.hp = 0;
      game.state = "lost";
      setMessage("MISSION FAILED — 攻撃またはEnterで再挑戦", Infinity);
    } else if (game.starsCollected === game.starsTotal && game.enemiesDestroyed === game.enemiesTotal) {
      game.state = "won";
      game.score += Math.round(game.player.hp * 10);
      setMessage("MISSION COMPLETE — 攻撃またはEnterで再出撃", Infinity);
    }
  }

  function updateHud() {
    if (hud.score) hud.score.textContent = String(game.score).padStart(5, "0");
    if (hud.health) hud.health.textContent = String(Math.ceil(game.player.hp));
    if (hud.speed) hud.speed.textContent = String(Math.round(game.player.speed));
    if (hud.message) {
      hud.message.textContent = game.messageTimer > 0 ? game.message : "";
      hud.message.classList.toggle("is-visible", game.messageTimer > 0);
    }
  }

  function drawBackground() {
    const horizon = height / 2 + game.player.pitch * height * 0.72;
    const sky = ctx.createLinearGradient(0, 0, 0, Math.max(horizon, 1));
    sky.addColorStop(0, "#1764ae"); sky.addColorStop(0.65, "#54b7e8"); sky.addColorStop(1, "#d9f5ff");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, width, height);
    const ground = ctx.createLinearGradient(0, horizon, 0, height);
    ground.addColorStop(0, "#86b5a1"); ground.addColorStop(1, "#315c55");
    ctx.fillStyle = ground; ctx.fillRect(0, horizon, width, height - horizon);
    ctx.strokeStyle = "rgba(255,255,255,.72)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, horizon); ctx.lineTo(width, horizon); ctx.stroke();
  }

  function drawCloud(cloud) {
    const s = project(cloud);
    if (!s || s.x < -180 || s.x > width + 180 || s.y < -120 || s.y > height + 120) return;
    const size = clamp(cloud.size * s.scale, 4, 90);
    ctx.fillStyle = `rgba(255,255,255,${0.3 + cloud.shade * 0.42})`;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, size, size * 0.3, 0, 0, TAU);
    ctx.ellipse(s.x - size * .35, s.y - size * .12, size * .42, size * .3, 0, 0, TAU);
    ctx.ellipse(s.x + size * .25, s.y - size * .18, size * .5, size * .36, 0, 0, TAU);
    ctx.fill();
  }

  function starVertices(star) {
    const points = [];
    for (let i = 0; i < 10; i++) {
      const a = star.spin + i * Math.PI / 5;
      const r = i % 2 ? 10 : 23;
      points.push({ x: star.x + Math.cos(a) * r, y: star.y + Math.sin(a) * r, z: star.z });
    }
    return points.map(project);
  }

  function drawStar(star) {
    const points = starVertices(star);
    if (points.some((p) => !p)) return;
    ctx.save();
    ctx.shadowColor = "#ffe65b"; ctx.shadowBlur = 18;
    ctx.fillStyle = "#fff06a"; ctx.strokeStyle = "#fff8c4"; ctx.lineWidth = 1.5;
    ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function enemyWorldPoint(enemy, x, y, z) {
    const c = Math.cos(enemy.heading), s = Math.sin(enemy.heading);
    return { x: enemy.x + x * c + z * s, y: enemy.y + y, z: enemy.z - x * s + z * c };
  }

  function drawEnemy(enemy) {
    const model = [[0,0,22],[-8,0,-12],[-28,0,-18],[-4,0,-9],[0,7,-15],[4,0,-9],[28,0,-18],[8,0,-12]];
    const pts = model.map(([x,y,z]) => project(enemyWorldPoint(enemy, x, y, z)));
    if (pts.some((p) => !p)) return;
    ctx.fillStyle = "#c73f4d"; ctx.strokeStyle = "#ffe1d8"; ctx.lineWidth = 1.4;
    ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill(); ctx.stroke();
    const center = project(enemy);
    if (center && center.z < 650) {
      const w = clamp(45 * center.scale, 18, 55);
      ctx.fillStyle = "rgba(20,20,30,.65)"; ctx.fillRect(center.x - w / 2, center.y - 22 * center.scale - 8, w, 4);
      ctx.fillStyle = "#ff5c6c"; ctx.fillRect(center.x - w / 2, center.y - 22 * center.scale - 8, w * enemy.hp / 3, 4);
    }
  }

  function drawProjectile(shot, color, lineWidth) {
    const a = project({ x: shot.px, y: shot.py, z: shot.pz });
    const b = project(shot);
    if (!a || !b) return;
    ctx.save(); ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 10; ctx.lineWidth = lineWidth;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.restore();
  }

  function drawCockpit() {
    const cx = width / 2, cy = height / 2;
    ctx.strokeStyle = "rgba(120,255,242,.85)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx, cy, 38, 0, TAU); ctx.moveTo(cx - 54, cy); ctx.lineTo(cx - 16, cy); ctx.moveTo(cx + 16, cy); ctx.lineTo(cx + 54, cy); ctx.moveTo(cx, cy - 54); ctx.lineTo(cx, cy - 16); ctx.moveTo(cx, cy + 16); ctx.lineTo(cx, cy + 54); ctx.stroke();
    const panelY = height * .82;
    ctx.fillStyle = "#172532";
    ctx.beginPath(); ctx.moveTo(0, height); ctx.lineTo(0, panelY); ctx.lineTo(width * .22, panelY - 34); ctx.lineTo(width * .39, panelY); ctx.lineTo(width * .61, panelY); ctx.lineTo(width * .78, panelY - 34); ctx.lineTo(width, panelY); ctx.lineTo(width, height); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#496174"; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(width * .14, height); ctx.lineTo(width * .28, 0); ctx.moveTo(width * .86, height); ctx.lineTo(width * .72, 0); ctx.stroke();
  }

  function render() {
    drawBackground();
    const drawables = [];
    for (const cloud of game.clouds) { const c = cameraPoint(cloud); if (c.z > NEAR) drawables.push({ z: c.z, draw: () => drawCloud(cloud) }); }
    for (const star of game.stars) if (star.alive) { const c = cameraPoint(star); if (c.z > NEAR) drawables.push({ z: c.z, draw: () => drawStar(star) }); }
    for (const enemy of game.enemies) if (enemy.alive) { const c = cameraPoint(enemy); if (c.z > NEAR) drawables.push({ z: c.z, draw: () => drawEnemy(enemy) }); }
    drawables.sort((a, b) => b.z - a.z).forEach((item) => item.draw());
    game.shots.forEach((s) => drawProjectile(s, "#80f7ff", 3));
    game.enemyShots.forEach((s) => drawProjectile(s, "#ff5a47", 4));
    for (const q of game.particles) {
      const s = project(q); if (!s) continue;
      ctx.globalAlpha = clamp(q.life * 2, 0, 1); ctx.fillStyle = q.color; ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    drawCockpit();
    if (game.hitFlash > 0) { ctx.fillStyle = `rgba(255,40,40,${game.hitFlash})`; ctx.fillRect(0, 0, width, height); }
  }

  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  function setAction(action, active) {
    if (action === "restart" && active && game.state !== "playing") resetGame();
    else input[action] = active;
  }

  addEventListener("keydown", (event) => {
    const action = keys.get(event.code);
    if (!action) return;
    event.preventDefault();
    setAction(action, true);
  });
  addEventListener("keyup", (event) => {
    const action = keys.get(event.code);
    if (!action) return;
    event.preventDefault();
    setAction(action, false);
  });
  addEventListener("blur", () => Object.keys(input).forEach((key) => { input[key] = false; }));
  addEventListener("resize", resize);

  document.querySelectorAll("[data-action]").forEach((button) => {
    const action = button.dataset.action;
    const press = (event) => {
      event.preventDefault();
      button.setPointerCapture?.(event.pointerId);
      button.classList.add("is-active");
      setAction(action, true);
    };
    const release = (event) => {
      event.preventDefault();
      button.classList.remove("is-active");
      setAction(action, false);
    };
    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("contextmenu", (event) => event.preventDefault());
  });

  resize();
  resetGame();
  requestAnimationFrame(loop);
})();
