"use strict";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const W = canvas.width;
const H = canvas.height;
const GROUND = 438;
const mode = document.body.dataset.mode;

// Character selection changes names and powers only.
function getParam(name, fallback) {
  const match = new RegExp("[?&]" + name + "=([^&]*)").exec(window.location.search);
  if (!match) return fallback;
  try {
    return decodeURIComponent(match[1].replace(/\+/g, " "));
  } catch (e) {
    return fallback;
  }
}

const characterData = {
  kazuya: { name: "KAZUYA-X", power: "electric" },
  jin: { name: "JIN-V", power: "shadow" },
  blaze: { name: "BLAZE", power: "fire" },
  frost: { name: "FROST", power: "ice" }
};

function getCharacter(id, fallback) {
  return characterData[String(id || fallback).toLowerCase()] || characterData[fallback];
}

const hp1 = document.getElementById("hp1");
const hp2 = document.getElementById("hp2");
const timerDisplay = document.getElementById("timer");
const roundDisplay = document.getElementById("round");
const statusDisplay = document.getElementById("status");
const announcement = document.getElementById("announcement");

let audio = null;
let soundOn = true;
let running = false;
let paused = false;
let matchOver = false;
let round = 1;
let timeLeft = 60;
let clock = 0;
let lastTime = 0;
let bannerTimer = 0;
let screenShake = 0;
let particles = [];
let keys = new Set();

const p1Keys = {
  left: "KeyA",
  right: "KeyD",
  jump: "KeyW",
  guard: "KeyS",
  punch: "KeyJ",
  kick: "KeyK",
  special: "KeyL"
};

const p2Keys = {
  left: "ArrowLeft",
  right: "ArrowRight",
  jump: "ArrowUp",
  guard: "ArrowDown",
  punch: "Numpad1",
  kick: "Numpad2",
  special: "Numpad3"
};

class Fighter {
  constructor(character, x, color, accent, facing) {
    this.name = character.name;
    this.power = character.power;
    this.startX = x;
    this.color = color;
    this.accent = accent;
    this.wins = 0;
    this.facing = facing;
    this.reset();
  }

  reset() {
    this.x = this.startX;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.hp = 100;
    this.rage = 0;
    this.facing = this.startX < W / 2 ? 1 : -1;
    this.guard = false;
    this.attack = "";
    this.attackAge = 0;
    this.attackHit = false;
    this.stun = 0;
    this.combo = 0;
    this.anim = 0;
    this.hurtFlash = 0;
    this.onGround = true;
  }

  startAttack(type) {
    if (this.hp <= 0 || this.stun > 0 ||
        this.attackAge > 0 || !this.onGround) return;

    this.attack = type;
    this.attackAge = 1;
    this.attackHit = false;

    playSound(
      type === "SPECIAL" ? 550 : type === "KICK" ? 180 : 280,
      type === "SPECIAL" ? "square" : "triangle",
      0.13
    );
  }

  update(dt) {
    const step = dt / 16.667;

    if (this.stun > 0) this.stun -= step;
    if (this.hurtFlash > 0) this.hurtFlash -= step;
    if (this.hp <= 0) return;

    this.x += this.vx * step;
    this.y += this.vy * step;

    if (!this.onGround) {
      this.vy += 0.65 * step;
      if (this.y >= 0) {
        this.y = 0;
        this.vy = 0;
        this.onGround = true;
      }
    }

    this.vx *= Math.pow(0.82, step);
    this.x = Math.max(65, Math.min(W - 65, this.x));
    this.anim += 0.12 * step;

    if (this.attackAge > 0) {
      this.attackAge += step;

      const duration =
        this.attack === "PUNCH" ? 17 :
        this.attack === "KICK" ? 24 : 32;

      const hitFrame =
        this.attack === "PUNCH" ? 8 :
        this.attack === "KICK" ? 12 : 16;

      if (!this.attackHit && this.attackAge >= hitFrame) {
        this.attackHit = true;
        this.tryHit();
      }

      if (this.attackAge >= duration) {
        this.attackAge = 0;
        this.attack = "";
      }
    }
  }

  tryHit() {
    const enemy = this === player1 ? player2 : player1;
    if (enemy.hp <= 0) return;

    const reach =
      this.attack === "PUNCH" ? 105 :
      this.attack === "KICK" ? 135 : 165;

    const distance = Math.abs(enemy.x - this.x);

    if (distance > reach || Math.abs(enemy.y - this.y) > 95) {
      this.combo = 0;
      return;
    }

    const blocked = enemy.guard && enemy.onGround;

    let damage =
      this.attack === "PUNCH" ? 9 :
      this.attack === "KICK" ? 14 : 23;

    if (this.attack === "SPECIAL") {
      if (this.power === "fire") damage += 5;
      if (this.power === "ice") damage += 2;
      if (this.power === "shadow") damage += 1;
    }

    if (this.rage >= 100) damage *= 1.3;

    if (blocked && this.attack !== "SPECIAL") {
      damage *= 0.2;
      enemy.stun = 3;
    } else {
      enemy.stun = this.attack === "SPECIAL" ? 25 : 13;
      enemy.vx = this.facing * (this.attack === "SPECIAL" ? 11 : 6);

      if (this.attack === "SPECIAL") {
        enemy.vy = -7;
        enemy.onGround = false;

        if (this.power === "ice") {
          enemy.vx *= 0.55;
          enemy.stun += 9;
        } else if (this.power === "shadow") {
          enemy.stun += 7;
          this.vx = this.facing * 5;
        }
      }
    }

    damage = Math.max(1, Math.round(damage));
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.hurtFlash = 9;

    this.rage = Math.min(100, this.rage + damage);
    enemy.rage = Math.min(100, enemy.rage + damage * 0.7);

    if (!blocked) {
      this.combo++;
      screenShake = this.attack === "SPECIAL" ? 13 : 6;
      playSound(95, "sawtooth", 0.22);
      burst(enemy.x, GROUND - 95 + enemy.y, this.accent, 15);
    } else {
      burst(enemy.x, GROUND - 75, "#38bdf8", 6);
      playSound(420, "sine", 0.1);
    }
  }

  draw() {
    const groundY = GROUND + this.y;
    const facing = this.facing;

    ctx.save();
    ctx.translate(this.x, groundY);
    ctx.scale(facing, 1);

    // Shadow
    ctx.fillStyle = "rgba(0,0,0,.45)";
    ctx.beginPath();
    ctx.ellipse(0, -2, 45, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rage aura
    if (this.rage >= 100 && this.hp > 0) {
      ctx.strokeStyle = this.accent;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.6 + Math.sin(this.anim * 5) * 0.3;
      ctx.beginPath();
      ctx.ellipse(0, -88, 49, 92, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Defeated pose
    if (this.hp <= 0) {
      ctx.rotate(-Math.PI / 2);
      ctx.translate(0, 20);
    }

    const moving = Math.abs(this.vx) > 1;
    const swing = moving ? Math.sin(this.anim * 3) * 13 : 0;
    const attacking = this.attackAge > 0;
    const punch = this.attack === "PUNCH" && attacking;
    const kick = this.attack === "KICK" && attacking;
    const special = this.attack === "SPECIAL" && attacking;

    const bodyColor = this.hurtFlash > 0 ? "#ffffff" : this.color;

    // Legs
    ctx.lineCap = "round";
    ctx.lineWidth = 18;
    ctx.strokeStyle = "#090d18";
    ctx.beginPath();
    ctx.moveTo(-9, -48);
    ctx.lineTo(-16 + swing, -5);
    ctx.stroke();

    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-9, -48);
    ctx.lineTo(-16 + swing, -5);
    ctx.stroke();

    ctx.strokeStyle = "#090d18";
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(9, -48);
    ctx.lineTo(kick ? 100 : 20 - swing, kick ? -68 : -5);
    ctx.stroke();

    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(9, -48);
    ctx.lineTo(kick ? 100 : 20 - swing, kick ? -68 : -5);
    ctx.stroke();

    // Boots
    ctx.fillStyle = "#080c15";
    ctx.fillRect(-26 + swing, -10, 22, 9);
    ctx.fillRect(kick ? 88 : 10 - swing, -10, 26, 9);

    // Torso
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.moveTo(-19, -105);
    ctx.lineTo(17, -105);
    ctx.lineTo(23, -50);
    ctx.lineTo(-23, -50);
    ctx.closePath();
    ctx.fill();

    // 3D shading
    ctx.fillStyle = "rgba(0,0,0,.24)";
    ctx.fillRect(5, -102, 18, 50);

    // Chest highlight
    ctx.strokeStyle = this.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-10, -99);
    ctx.lineTo(11, -99);
    ctx.stroke();

    // Belt
    ctx.fillStyle = "#facc15";
    ctx.fillRect(-21, -55, 42, 6);

    // Neck
    ctx.fillStyle = "#c58a61";
    ctx.fillRect(-7, -116, 14, 15);

    // Head
    ctx.fillStyle = "#e6b68b";
    ctx.beginPath();
    ctx.ellipse(0, -128, 16, 19, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hair/headband
    ctx.fillStyle = this.accent;
    ctx.beginPath();
    ctx.moveTo(-17, -133);
    ctx.lineTo(-11, -148);
    ctx.lineTo(2, -151);
    ctx.lineTo(15, -140);
    ctx.lineTo(17, -132);
    ctx.fill();

    // Eye
    ctx.fillStyle = "#111827";
    ctx.fillRect(7, -130, 4, 3);

    // Arms
    ctx.strokeStyle = "#c58a61";
    ctx.lineWidth = 12;
    ctx.lineCap = "round";

    // Back arm
    ctx.beginPath();
    ctx.moveTo(-15, -95);
    ctx.lineTo(-29, -73);
    ctx.stroke();

    // Front arm
    ctx.beginPath();
    ctx.moveTo(15, -94);

    if (punch) {
      ctx.lineTo(65, -92);
    } else if (special) {
      ctx.lineTo(50, -139);
    } else if (this.guard) {
      ctx.lineTo(27, -125);
    } else {
      ctx.lineTo(30, -73);
    }

    ctx.stroke();

    // Glove
    ctx.fillStyle = this.accent;

    if (punch) {
      ctx.beginPath();
      ctx.arc(68, -92, 11, 0, Math.PI * 2);
      ctx.fill();
    } else if (special) {
      ctx.beginPath();
      ctx.arc(50, -139, 12, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(
        this.guard ? 27 : 30,
        this.guard ? -125 : -73,
        9, 0, Math.PI * 2
      );
      ctx.fill();
    }

    // Character-specific special effect. Artwork stays unchanged.
    if (special) {
      const powerColor =
        this.power === "fire" ? "#ff6b22" :
        this.power === "ice" ? "#7dd3fc" :
        this.power === "shadow" ? "#a78bfa" : "#67e8f9";

      ctx.strokeStyle = powerColor;
      ctx.fillStyle = powerColor;
      ctx.lineWidth = 4;
      ctx.shadowBlur = 18;
      ctx.shadowColor = powerColor;
      ctx.globalAlpha = 0.95;

      if (this.power === "fire") {
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.arc(52 + i * 12, -145 - (i % 2) * 10, 8 + i * 2, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (this.power === "ice") {
        ctx.beginPath();
        ctx.moveTo(48, -139);
        ctx.lineTo(72, -165);
        ctx.lineTo(60, -165);
        ctx.lineTo(82, -188);
        ctx.moveTo(65, -157);
        ctx.lineTo(85, -153);
        ctx.stroke();
      } else if (this.power === "shadow") {
        ctx.beginPath();
        ctx.ellipse(62, -148, 25, 35, -0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(45, -130);
        ctx.lineTo(82, -175);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(48, -139);
        ctx.lineTo(67, -157);
        ctx.lineTo(54, -166);
        ctx.lineTo(82, -188);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    }

    // Guard shield
    if (this.guard) {
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(15, -94, 36, -1.4, 1.4);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // Character name
    ctx.save();
    ctx.font = "bold 13px Arial";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = 5;
    ctx.fillText(this.name, this.x, groundY - 205);
    ctx.restore();
  }
}

const selectedP1 = getCharacter(getParam("p1", "kazuya"), "kazuya");
const selectedP2 = getCharacter(getParam("p2", "jin"), "jin");

// Original red/blue fighter artwork is preserved.
const player1 = new Fighter(
  selectedP1, 275, "#c51e46", "#38bdf8", 1
);

const player2 = new Fighter(
  selectedP2, 725, "#1456bd", "#facc15", -1
);

function playSound(freq, type, duration) {
  if (!soundOn) return;

  try {
    if (!audio) {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      audio = new AudioContextClass();
    }

    if (audio.state === "suspended") audio.resume();

    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, audio.currentTime);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(35, freq * 0.25),
      audio.currentTime + duration
    );

    gain.gain.setValueAtTime(0.13, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001, audio.currentTime + duration
    );

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + duration);
  } catch (error) {
    console.warn("Audio unavailable:", error);
  }
}

function burst(x, y, color, amount) {
  for (let i = 0; i < amount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 2 + Math.random() * 7;

    particles.push({
      x: x,
      y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 20 + Math.random() * 15,
      color: color,
      size: 2 + Math.random() * 5
    });
  }
}

function drawArena() {
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, "#080d20");
  sky.addColorStop(0.55, "#26213e");
  sky.addColorStop(1, "#81334b");

  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Moon
  const moon = ctx.createRadialGradient(500, 120, 5, 500, 120, 100);
  moon.addColorStop(0, "#fff4d0");
  moon.addColorStop(0.2, "#facc78");
  moon.addColorStop(1, "#facc7800");

  ctx.fillStyle = moon;
  ctx.fillRect(390, 10, 220, 220);

  // City skyline
  for (let i = 0; i < 22; i++) {
    const x = i * 50;
    const height = 65 + ((i * 47) % 120);

    ctx.fillStyle = i % 2 ? "#101a32" : "#18213b";
    ctx.fillRect(x, GROUND - height, 44, height);

    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = "#fbbf2466";
      ctx.fillRect(x + 8 + j * 12, GROUND - height + 15, 5, 7);
    }
  }

  // Arena platform
  ctx.fillStyle = "#171b2c";
  ctx.beginPath();
  ctx.moveTo(0, GROUND - 5);
  ctx.lineTo(W, GROUND - 5);
  ctx.lineTo(W + 100, H);
  ctx.lineTo(-100, H);
  ctx.closePath();
  ctx.fill();

  // Floor glow
  ctx.strokeStyle = "#d9467c";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, GROUND);
  ctx.lineTo(W, GROUND);
  ctx.stroke();

  // Floor grid
  ctx.strokeStyle = "#a3446966";
  ctx.lineWidth = 1;

  for (let i = -10; i <= 10; i++) {
    ctx.beginPath();
    ctx.moveTo(500 + i * 45, GROUND);
    ctx.lineTo(500 + i * 95, H);
    ctx.stroke();
  }

  for (let i = 1; i <= 7; i++) {
    const y = GROUND + i * i * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Side pillars
  for (let x of [55, 895]) {
    ctx.fillStyle = "#151b32";
    ctx.fillRect(x, 125, 35, GROUND - 125);

    ctx.fillStyle = "#fb315e";
    ctx.fillRect(x + 12, 140, 4, GROUND - 155);

    ctx.shadowColor = "#fb315e";
    ctx.shadowBlur = 12;
    ctx.fillRect(x + 8, 125, 12, 3);
    ctx.shadowBlur = 0;
  }

  // Lighting
  const light = ctx.createRadialGradient(500, 350, 20, 500, 350, 480);
  light.addColorStop(0, "#ffffff0a");
  light.addColorStop(1, "#00000066");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);
}

function drawParticles(dt) {
  const step = dt / 16.667;

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];

    p.x += p.vx * step;
    p.y += p.vy * step;
    p.vy += 0.18 * step;
    p.life -= step;

    ctx.globalAlpha = Math.max(0, p.life / 30);
    ctx.fillStyle = p.color;
    ctx.shadowBlur = 10;
    ctx.shadowColor = p.color;
    ctx.fillRect(p.x, p.y, p.size, p.size);

    if (p.life <= 0) particles.splice(i, 1);
  }

  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
}

function readControls(fighter, controls) {
  fighter.guard = false;

  if (fighter.hp <= 0 || fighter.stun > 0) return;

  if (keys.has(controls.guard)) {
    fighter.guard = true;
    return;
  }

  if (fighter.attackAge > 0) return;

  if (keys.has(controls.left)) fighter.vx = -5;
  if (keys.has(controls.right)) fighter.vx = 5;

  if (keys.has(controls.jump) && fighter.onGround) {
    fighter.vy = -14;
    fighter.onGround = false;
    playSound(240, "sine", 0.1);
  }

  if (keys.has(controls.punch)) fighter.startAttack("PUNCH");
  else if (keys.has(controls.kick)) fighter.startAttack("KICK");
  else if (keys.has(controls.special)) fighter.startAttack("SPECIAL");
}

let aiCooldown = 0;

function updateAI(dt) {
  if (mode !== "bot" || player2.hp <= 0 || player1.hp <= 0) return;

  aiCooldown -= dt;
  const distance = Math.abs(player1.x - player2.x);

  player2.guard = false;

  if (player2.stun > 0 || player2.attackAge > 0) return;

  if (aiCooldown <= 0) {
    if (distance > 135) {
      player2.vx = player2.x > player1.x ? -3.8 : 3.8;
    } else {
      const choice = Math.random();

      if (player1.attackAge > 5 && choice < 0.42) {
        player2.guard = true;
      } else if (choice < 0.65) {
        player2.startAttack("PUNCH");
      } else if (choice < 0.9) {
        player2.startAttack("KICK");
      } else {
        player2.startAttack("SPECIAL");
      }
    }

    aiCooldown = 250 + Math.random() * 500;
  }
}

function updateFacing() {
  if (player1.x < player2.x) {
    player1.facing = 1;
    player2.facing = -1;
  } else {
    player1.facing = -1;
    player2.facing = 1;
  }
}

function updateHUD() {
  hp1.style.width = player1.hp + "%";
  hp2.style.width = player2.hp + "%";

  timerDisplay.textContent = Math.ceil(timeLeft);
  roundDisplay.textContent = "ROUND " + round;

  timerDisplay.style.color = timeLeft <= 10 ? "#fb315e" : "#fff";
}

function resetRound() {
  player1.reset();
  player2.reset();
  particles = [];
  timeLeft = 60;
  clock = 0;
  aiCooldown = 500;
  updateHUD();
}

function showAnnouncement(title, message, buttonText, callback) {
  announcement.innerHTML = `
    <h2>${title}</h2>
    <p>${message}</p>
    <button id="next-action" class="start-button">${buttonText}</button>
  `;

  announcement.style.display = "flex";
  document.getElementById("next-action").onclick = callback;
}

function startMatch() {
  player1.wins = 0;
  player2.wins = 0;
  round = 1;
  matchOver = false;
  paused = false;
  resetRound();
  beginRound();
}

function beginRound() {
  resetRound();
  running = true;
  bannerTimer = 110;
  announcement.style.display = "none";
  statusDisplay.textContent = "FIGHT!";
  playSound(520, "square", 0.2);
}

function finishRound() {
  running = false;

  let winner;

  if (player1.hp > player2.hp) {
    player1.wins++;
    winner = player1.name + " WINS!";
  } else if (player2.hp > player1.hp) {
    player2.wins++;
    winner = player2.name + " WINS!";
  } else {
    winner = "DRAW ROUND!";
  }

  const finished = player1.wins >= 2 || player2.wins >= 2;

  if (finished) {
    matchOver = true;

    const finalTitle = player1.wins >= 2 ? "VICTORY!" : "GAME OVER!";

    const finalMessage = player1.wins >= 2
      ? player1.name + " WINS THE TOURNAMENT!"
      : player2.name + " WINS THE TOURNAMENT!";

    statusDisplay.textContent = "MATCH OVER";

    showAnnouncement(
      finalTitle,
      finalMessage,
      "PLAY AGAIN",
      startMatch
    );
  } else {
    statusDisplay.textContent = winner;

    showAnnouncement(
      winner,
      "ROUND " + round + " COMPLETE",
      "NEXT ROUND",
      function() {
        round++;
        beginRound();
      }
    );
  }

  playSound(100, "sawtooth", 0.5);
}

function update(dt) {
  if (!running || paused) return;

  const step = Math.min(dt, 40);

  if (bannerTimer > 0) {
    bannerTimer -= step;
    if (bannerTimer <= 0) statusDisplay.textContent = "FIGHT!";
  }

  readControls(player1, p1Keys);

  if (mode === "versus") {
    readControls(player2, p2Keys);
  } else {
    updateAI(step);
  }

  updateFacing();

  player1.update(step);
  player2.update(step);

  // Prevent fighters from overlapping.
  const distance = Math.abs(player1.x - player2.x);

  if (distance < 45 && Math.abs(player1.y - player2.y) < 40) {
    const push = (45 - distance) / 2;

    if (player1.x < player2.x) {
      player1.x -= push;
      player2.x += push;
    } else {
      player1.x += push;
      player2.x -= push;
    }
  }

  if (player1.hp <= 0 || player2.hp <= 0) {
    finishRound();
  } else {
    clock += step;

    if (clock >= 1000) {
      timeLeft--;
      clock -= 1000;

      if (timeLeft <= 0) {
        timeLeft = 0;
        finishRound();
      }
    }
  }

  updateHUD();
}

function draw(dt) {
  ctx.save();

  if (screenShake > 0) {
    ctx.translate(
      (Math.random() - 0.5) * screenShake,
      (Math.random() - 0.5) * screenShake
    );
    screenShake *= 0.86;
  }

  drawArena();

  const first = player1.x < player2.x ? player1 : player2;
  const second = first === player1 ? player2 : player1;

  first.draw();
  second.draw();

  drawParticles(dt);
  ctx.restore();
}

function loop(timestamp) {
  const dt = lastTime ? Math.min(timestamp - lastTime, 40) : 16.667;
  lastTime = timestamp;

  update(dt);
  draw(dt);

  requestAnimationFrame(loop);
}

// Keyboard controls
window.addEventListener("keydown", function(event) {
  const code = event.code;

  if ([
    "ArrowLeft", "ArrowRight", "ArrowUp",
    "ArrowDown", "Space"
  ].includes(code)) {
    event.preventDefault();
  }

  if (code === "Escape" && running) {
    paused = !paused;
    statusDisplay.textContent = paused ? "PAUSED" : "FIGHT!";
  }

  if (!event.repeat) keys.add(code);
});

window.addEventListener("keyup", function(event) {
  keys.delete(event.code);
});

window.addEventListener("blur", function() {
  keys.clear();

  if (running && !paused) {
    paused = true;
    statusDisplay.textContent = "PAUSED";
  }
});

// Touch and mouse controls
document.querySelectorAll("[data-key]").forEach(function(button) {
  const code = button.dataset.key;

  button.addEventListener("pointerdown", function(event) {
    event.preventDefault();
    keys.add(code);

    if (button.setPointerCapture) {
      button.setPointerCapture(event.pointerId);
    }
  });

  const release = function(event) {
    event.preventDefault();
    keys.delete(code);
  };

  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);

  button.addEventListener("lostpointercapture", function() {
    keys.delete(code);
  });
});

// Game buttons
document.getElementById("start").addEventListener("click", function() {
  startMatch();
});

document.getElementById("restart").addEventListener("click", function() {
  startMatch();
});

document.getElementById("pause").addEventListener("click", function() {
  if (!running) return;

  paused = !paused;
  statusDisplay.textContent = paused ? "PAUSED" : "FIGHT!";
});

document.getElementById("sound").addEventListener("click", function(event) {
  soundOn = !soundOn;

  event.currentTarget.textContent =
    soundOn ? "♫ SOUND ON" : "♫ SOUND OFF";

  if (soundOn) playSound(400, "sine", 0.1);
});

updateHUD();
requestAnimationFrame(loop);