/* Ecos da Virada — Sketch p5.js
   Edite este arquivo no terminal e use "Recarregar Projeção" no /vj (ou Cmd+R). */

const PALETTES = {
  dourado: ['#ffd166', '#f77f00', '#fcbf49', '#fff3b0'],
  neon: ['#00f5d4', '#f15bb5', '#9b5de5', '#fee440'],
  aurora: ['#64dfdf', '#80ffdb', '#5e60ce', '#7400b8'],
  fogo: ['#ff4d6d', '#ff758f', '#ffb703', '#fb8500']
};

let ws;
let appState = {
  act: 1,
  palette: 'dourado',
  intensity: 0.75,
  audioGain: 1.0,
  countdownEnd: null,
  wishes: ['2027', 'Saúde', 'Alegria', 'Luz']
};

// Kinect / Sensor
let kinectGrid = null; // array 32x24 com valores 0..1
let kinectCols = 32;
let kinectRows = 24;
let kinectCenter = { x: 0.5, y: 0.5, energy: 0 };
let lastKinectTime = 0;

// Webcam Fallback
let webcamCapture = null;
let prevCamFrame = null;
let webcamReady = false;

// Audio
let audioAnalyser = null;
let audioData = null;
let audioLevel = 0;
let bassLevel = 0;
let lastAudioSent = 0;

// Visual Elements
let particles = [];
let floatingWishes = [];
let drawLayer;
let burstParticles = [];
let midnightTriggered = false;

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);

  ws.onopen = () => updateHUD();
  ws.onclose = () => {
    updateHUD('Reconectando...');
    setTimeout(connectWS, 1500);
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'state') {
      const prevEnd = appState.countdownEnd;
      appState = { ...appState, ...msg.state };
      if (appState.countdownEnd && appState.countdownEnd !== prevEnd) {
        midnightTriggered = false;
      }
      syncWishes();
      updateHUD();
    } else if (msg.type === 'kinect_frame') {
      kinectGrid = msg.grid || null;
      kinectCols = msg.cols || 32;
      kinectRows = msg.rows || 24;
      kinectCenter = msg.center || { x: 0.5, y: 0.5, energy: 0 };
      lastKinectTime = millis();
    } else if (msg.type === 'wish') {
      appState.wishes = msg.wishes || appState.wishes;
      spawnWish(msg.text);
    } else if (msg.type === 'draw_stroke') {
      drawRemoteStroke(msg.stroke);
    } else if (msg.type === 'clear_drawing') {
      if (drawLayer) drawLayer.clear();
    } else if (msg.type === 'burst') {
      triggerBurst(msg.color);
    } else if (msg.type === 'reload_projection') {
      location.reload();
    }
  };
}

function updateHUD(custom) {
  const el = document.getElementById('hud');
  if (!el) return;
  if (custom) {
    el.textContent = custom;
    return;
  }
  const acts = ['', 'Ato 1: Constelação', 'Ato 2: Festa', 'Ato 3: O Portal', 'Ato 4: Espelho Líquido'];
  const sensor = millis() - lastKinectTime < 1500 ? 'Kinect' : (webcamReady ? 'Webcam' : 'Sem sensor');
  el.textContent = `${acts[appState.act] || ''} · Paleta: ${appState.palette} · Sensor: ${sensor}`;
}

async function initAudio() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const src = ctx.createMediaStreamSource(stream);
    audioAnalyser = ctx.createAnalyser();
    audioAnalyser.fftSize = 256;
    src.connect(audioAnalyser);
    audioData = new Uint8Array(audioAnalyser.frequencyBinCount);
  } catch (err) {
    console.warn('Áudio indisponível:', err);
  }
}

function initWebcamFallback() {
  try {
    webcamCapture = createCapture(VIDEO, () => {
      webcamReady = true;
      updateHUD();
    });
    webcamCapture.size(32, 24);
    webcamCapture.hide();
  } catch (err) {
    console.warn('Webcam indisponível:', err);
  }
}

function updateAudio() {
  if (!audioAnalyser || !audioData) return;
  audioAnalyser.getByteFrequencyData(audioData);
  let sum = 0;
  let bass = 0;
  for (let i = 0; i < audioData.length; i++) {
    sum += audioData[i];
    if (i < 10) bass += audioData[i];
  }
  const gain = appState.audioGain || 1.0;
  audioLevel = lerp(audioLevel, constrain((sum / audioData.length / 128) * gain, 0, 1), 0.3);
  bassLevel = lerp(bassLevel, constrain((bass / 10 / 180) * gain, 0, 1), 0.35);

  if (ws && ws.readyState === 1 && millis() - lastAudioSent > 60) {
    lastAudioSent = millis();
    ws.send(JSON.stringify({
      type: 'audio_energy',
      level: Number(audioLevel.toFixed(3)),
      bass: Number(bassLevel.toFixed(3)),
      act: appState.act,
      palette: appState.palette
    }));
  }
}

function sampleWebcamAsGrid() {
  if (!webcamReady || !webcamCapture) return;
  webcamCapture.loadPixels();
  if (!webcamCapture.pixels || webcamCapture.pixels.length === 0) return;

  const w = 32;
  const h = 24;
  const grid = new Array(w * h).fill(0);
  let sumX = 0, sumY = 0, count = 0;

  if (!prevCamFrame || prevCamFrame.length !== w * h) {
    prevCamFrame = new Float32Array(w * h);
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Espelha horizontalmente para parecer um espelho natural
      const mx = w - 1 - x;
      const idx = (y * w + mx) * 4;
      const lum = (webcamCapture.pixels[idx] + webcamCapture.pixels[idx + 1] + webcamCapture.pixels[idx + 2]) / 3;
      const gIdx = y * w + x;
      const diff = Math.abs(lum - prevCamFrame[gIdx]);
      prevCamFrame[gIdx] = prevCamFrame[gIdx] * 0.85 + lum * 0.15;

      const val = diff > 16 ? constrain(diff / 80, 0, 1) : 0;
      grid[gIdx] = val;
      if (val > 0.25) {
        sumX += x / w;
        sumY += y / h;
        count++;
      }
    }
  }

  kinectGrid = grid;
  kinectCols = w;
  kinectRows = h;
  if (count > 3) {
    kinectCenter = {
      x: lerp(kinectCenter.x, sumX / count, 0.25),
      y: lerp(kinectCenter.y, sumY / count, 0.25),
      energy: constrain(count / 120, 0, 1)
    };
  } else {
    kinectCenter.energy *= 0.9;
  }
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  drawLayer = createGraphics(windowWidth, windowHeight);
  drawLayer.clear();

  for (let i = 0; i < 240; i++) {
    particles.push(new Particle());
  }

  syncWishes();
  connectWS();
  initWebcamFallback();

  const overlay = document.getElementById('start-overlay');
  overlay.addEventListener('click', () => {
    overlay.style.display = 'none';
    initAudio();
    fullscreen(true);
  });
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  const old = drawLayer;
  drawLayer = createGraphics(windowWidth, windowHeight);
  drawLayer.image(old, 0, 0, windowWidth, windowHeight);
}

function getPaletteColors() {
  return PALETTES[appState.palette] || PALETTES.dourado;
}

function syncWishes() {
  if (!appState.wishes) return;
  while (floatingWishes.length < min(14, appState.wishes.length)) {
    const txt = appState.wishes[floatingWishes.length % appState.wishes.length];
    spawnWish(txt);
  }
}

function spawnWish(text) {
  floatingWishes.push({
    text,
    x: random(width * 0.12, width * 0.88),
    y: random(height * 0.15, height * 0.85),
    vx: random(-0.4, 0.4),
    vy: random(-0.6, -0.15),
    size: random(20, 38),
    alpha: 0
  });
  if (floatingWishes.length > 18) floatingWishes.shift();
}

function drawRemoteStroke(stroke) {
  if (!stroke || !drawLayer) return;
  const cols = getPaletteColors();
  const c = color(stroke.color || cols[0]);
  drawLayer.stroke(red(c), green(c), blue(c), 210);
  drawLayer.strokeWeight(stroke.size || 8);
  drawLayer.strokeCap(ROUND);
  drawLayer.line(
    stroke.x1 * width,
    stroke.y1 * height,
    stroke.x2 * width,
    stroke.y2 * height
  );
}

function triggerBurst(hexColor) {
  const cols = getPaletteColors();
  for (let i = 0; i < 180; i++) {
    const angle = random(TWO_PI);
    const speed = random(2, 16);
    burstParticles.push({
      x: width / 2,
      y: height / 2,
      vx: cos(angle) * speed,
      vy: sin(angle) * speed,
      life: 1.0,
      size: random(3, 10),
      col: hexColor && i % 2 === 0 ? hexColor : random(cols)
    });
  }
}

function draw() {
  updateAudio();

  // Se Kinect nao enviou dados nos ultimos 1.5s, usa a Webcam como sensor
  if (millis() - lastKinectTime > 1500) {
    sampleWebcamAsGrid();
  }

  // Fundo com rastro suave dependendo do ato
  const fadeAlpha = appState.act === 4 ? 18 : (appState.act === 2 ? 40 : 28);
  background(0, 0, 0, fadeAlpha);

  if (appState.act === 1) drawAct1Constellation();
  else if (appState.act === 2) drawAct2Party();
  else if (appState.act === 3) drawAct3Portal();
  else if (appState.act === 4) drawAct4Liquid();

  // Camada de desenho dos amigos (vai se dissolvendo suavemente)
  if (frameCount % 3 === 0) {
    drawLayer.erase(4, 4);
    drawLayer.rect(0, 0, width, height);
    drawLayer.noErase();
  }
  image(drawLayer, 0, 0);

  // Particulas de explosao (00:00 ou botao manual)
  updateBurstParticles();

  if (frameCount % 60 === 0) updateHUD();
}

function drawSilhouettePoints(cols, scaleBoost = 1) {
  if (!kinectGrid) return;
  const cellW = width / kinectCols;
  const cellH = height / kinectRows;
  noStroke();

  for (let y = 0; y < kinectRows; y++) {
    for (let x = 0; x < kinectCols; x++) {
      const val = kinectGrid[y * kinectCols + x];
      if (val > 0.18) {
        const c = color(cols[(x + y) % cols.length]);
        fill(red(c), green(c), blue(c), val * 180 * appState.intensity);
        const r = map(val, 0.18, 1, 4, cellW * 0.9) * scaleBoost;
        circle(x * cellW + cellW / 2, y * cellH + cellH / 2, r);
      }
    }
  }
}

function drawAct1Constellation() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 0.85);

  for (const p of particles) {
    p.update(kinectCenter.x * width, kinectCenter.y * height, kinectCenter.energy);
    p.show(cols);
  }

  // Palavras flutuantes dos amigos
  textAlign(CENTER, CENTER);
  noStroke();
  for (const w of floatingWishes) {
    w.x += w.vx;
    w.y += w.vy;
    w.alpha = min(200, w.alpha + 2);
    if (w.y < -40) {
      w.y = height + 40;
      w.x = random(width * 0.15, width * 0.85);
    }
    fill(255, 255, 255, w.alpha * 0.75);
    textSize(w.size);
    text(w.text, w.x, w.y);
  }
}

function drawAct2Party() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 1.1 + bassLevel * 0.9);

  // Aneis reativos ao grave no centro da silhueta
  const cx = kinectCenter.x * width;
  const cy = kinectCenter.y * height;
  noFill();
  for (let i = 0; i < 4; i++) {
    const c = color(cols[i % cols.length]);
    stroke(red(c), green(c), blue(c), 160);
    strokeWeight(2 + bassLevel * 6);
    const radius = (80 + i * 70) * (1 + bassLevel * 0.8 * appState.intensity);
    circle(cx, cy, radius * 2);
  }

  for (const p of particles) {
    p.update(cx, cy, 0.5 + bassLevel * 1.8);
    p.show(cols, 1.3 + bassLevel);
  }
}

function drawAct3Portal() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 0.7);

  let remainingSec = 0;
  if (appState.countdownEnd) {
    remainingSec = max(0, (appState.countdownEnd - Date.now()) / 1000);
  }

  const cx = width / 2;
  const cy = height / 2;
  const pulse = 1 + sin(frameCount * 0.08) * 0.05 + bassLevel * 0.15;

  // Portal circular
  push();
  translate(cx, cy);
  noFill();
  for (let i = 0; i < 3; i++) {
    const c = color(cols[i % cols.length]);
    stroke(red(c), green(c), blue(c), 190);
    strokeWeight(3);
    const r = (180 + i * 45) * pulse;
    arc(0, 0, r * 2, r * 2, frameCount * 0.02 * (i + 1), frameCount * 0.02 * (i + 1) + PI * 1.4);
  }

  // Palavras girando em espiral
  textAlign(CENTER, CENTER);
  noStroke();
  for (let i = 0; i < floatingWishes.length; i++) {
    const ang = frameCount * 0.015 + (i * TWO_PI) / floatingWishes.length;
    const rad = 260 + sin(frameCount * 0.03 + i) * 30;
    fill(255, 255, 255, 160);
    textSize(18);
    text(floatingWishes[i].text, cos(ang) * rad, sin(ang) * rad);
  }

  // Relogio / Contagem
  fill(255);
  textSize(remainingSec <= 10 && remainingSec > 0 ? 150 : 96);
  if (appState.countdownEnd) {
    if (remainingSec > 0) {
      const mins = floor(remainingSec / 60);
      const secs = floor(remainingSec % 60);
      const label = remainingSec <= 10
        ? String(ceil(remainingSec))
        : `${nf(mins, 2)}:${nf(secs, 2)}`;
      text(label, 0, 0);
    } else {
      fill(cols[0]);
      textSize(110);
      text('FELIZ 2027!', 0, 0);
      if (!midnightTriggered) {
        midnightTriggered = true;
        triggerBurst('#ffd166');
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: 'trigger_burst', color: '#ffd166' }));
        }
      }
    }
  } else {
    textSize(42);
    fill(255, 200);
    text('Aguardando contagem no /vj...', 0, 0);
  }
  pop();
}

function drawAct4Liquid() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 1.3);

  noFill();
  for (let y = 0; y < height; y += 28) {
    const c = color(cols[(y / 28) % cols.length]);
    stroke(red(c), green(c), blue(c), 110);
    strokeWeight(2);
    beginShape();
    for (let x = 0; x <= width; x += 40) {
      const d = dist(x, y, kinectCenter.x * width, kinectCenter.y * height);
      const wave = sin(x * 0.01 + frameCount * 0.04 + y * 0.02) * 20;
      const push = d < 220 ? map(d, 0, 220, 60 * kinectCenter.energy, 0) : 0;
      vertex(x, y + wave + push);
    }
    endShape();
  }
}

function updateBurstParticles() {
  noStroke();
  for (let i = burstParticles.length - 1; i >= 0; i--) {
    const b = burstParticles[i];
    b.x += b.vx;
    b.y += b.vy;
    b.vx *= 0.97;
    b.vy *= 0.97;
    b.life -= 0.012;
    if (b.life <= 0) {
      burstParticles.splice(i, 1);
      continue;
    }
    const c = color(b.col);
    fill(red(c), green(c), blue(c), b.life * 255);
    circle(b.x, b.y, b.size * b.life * 2);
  }
}

class Particle {
  constructor() {
    this.reset();
  }
  reset() {
    this.x = random(width);
    this.y = random(height);
    this.vx = random(-1, 1);
    this.vy = random(-1, 1);
    this.size = random(2, 5);
    this.colorIdx = floor(random(4));
  }
  update(tx, ty, energy) {
    const dx = tx - this.x;
    const dy = ty - this.y;
    const d = max(30, sqrt(dx * dx + dy * dy));
    if (d < 340 && energy > 0.05) {
      const force = (energy * 0.8 * appState.intensity) / (d * 0.04);
      this.vx += (dx / d) * force;
      this.vy += (dy / d) * force;
    }
    this.vx += random(-0.08, 0.08);
    this.vy += random(-0.08, 0.08);
    this.vx *= 0.95;
    this.vy *= 0.95;
    this.x = (this.x + this.vx + width) % width;
    this.y = (this.y + this.vy + height) % height;
  }
  show(cols, mult = 1) {
    const c = color(cols[this.colorIdx % cols.length]);
    noStroke();
    fill(red(c), green(c), blue(c), 185 * appState.intensity);
    circle(this.x, this.y, this.size * mult);
  }
}

function keyPressed() {
  if (['1', '2', '3', '4'].includes(key)) {
    const act = Number(key);
    appState.act = act;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'set_state', patch: { act } }));
    }
  } else if (key === 'f' || key === 'F') {
    fullscreen(!fullscreen());
  } else if (key === 'b' || key === 'B') {
    triggerBurst('#ffd166');
  } else if (key === 'c' || key === 'C') {
    drawLayer.clear();
  }
}
