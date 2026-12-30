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
  webcamBlend: 0,
  kinectBlend: 0,
  kinectCutout: true,
  videoBlendMode: 'screen',
  countdownEnd: null,
  wishes: ['2027', 'Saúde', 'Alegria', 'Luz']
};

// Kinect / Sensor
let kinectGrid = null;
let kinectCols = 32;
let kinectRows = 24;
let kinectCenter = { x: 0.5, y: 0.5, energy: 0 };
let lastKinectTime = 0;
let kinectImg = null;
let lastKinectVideoTime = 0;

// Webcam Fallback + Real Image
let webcamCapture = null;
let prevCamFrame = null;
let webcamReady = false;
const CAM_W = 320;
const CAM_H = 240;

// Audio
let audioAnalyser = null;
let audioData = null;
let audioLevel = 0;
let bassLevel = 0;
let lastAudioSent = 0;

// Visual Elements
let particles = [];
let floatingWishes = [];
let rainDrops = [];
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
    } else if (msg.type === 'kinect_video') {
      decodeKinectVideo(msg);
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

function decodeKinectVideo(msg) {
  if (!msg || !msg.rgba) return;
  const w = msg.w || 120;
  const h = msg.h || 90;
  if (!kinectImg || kinectImg.width !== w || kinectImg.height !== h) {
    kinectImg = createImage(w, h);
  }
  const binStr = atob(msg.rgba);
  kinectImg.loadPixels();
  const len = min(binStr.length, kinectImg.pixels.length);
  for (let i = 0; i < len; i++) {
    kinectImg.pixels[i] = binStr.charCodeAt(i);
  }
  kinectImg.updatePixels();
  lastKinectVideoTime = millis();
}

function updateHUD(custom) {
  const el = document.getElementById('hud');
  if (!el) return;
  if (custom) {
    el.textContent = custom;
    return;
  }
  const acts = [
    '',
    'Ato 1: Constelação',
    'Ato 2: Festa',
    'Ato 3: O Portal',
    'Ato 4: Espelho Líquido',
    'Ato 5: Túnel Cósmico',
    'Ato 6: Matriz Glitch'
  ];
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

function initWebcam() {
  try {
    webcamCapture = createCapture(VIDEO, () => {
      webcamReady = true;
      updateHUD();
    });
    webcamCapture.size(CAM_W, CAM_H);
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
  const stepX = floor(CAM_W / w);
  const stepY = floor(CAM_H / h);
  const grid = new Array(w * h).fill(0);
  let sumX = 0, sumY = 0, count = 0;

  if (!prevCamFrame || prevCamFrame.length !== w * h) {
    prevCamFrame = new Float32Array(w * h);
  }

  for (let y = 0; y < h; y++) {
    const sy = y * stepY;
    for (let x = 0; x < w; x++) {
      const sx = (w - 1 - x) * stepX;
      const idx = (sy * CAM_W + sx) * 4;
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

  for (let i = 0; i < 200; i++) {
    particles.push(new Particle());
  }
  for (let i = 0; i < 65; i++) {
    rainDrops.push({ x: random(width), y: random(height), speed: random(4, 12), len: random(25, 90) });
  }

  syncWishes();
  connectWS();
  initWebcam();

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

function resolveBlendMode() {
  const m = appState.videoBlendMode;
  if (m === 'add') return ADD;
  if (m === 'difference') return DIFFERENCE;
  if (m === 'normal') return BLEND;
  return SCREEN;
}

function drawRealVideoLayers() {
  const hasWebcam = webcamReady && webcamCapture && appState.webcamBlend > 0.02;
  const hasKinect = kinectImg && appState.kinectBlend > 0.02 && (millis() - lastKinectVideoTime < 2500);
  if (!hasWebcam && !hasKinect) return;

  push();
  blendMode(resolveBlendMode());

  if (hasWebcam) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, appState.webcamBlend * 255);
    image(webcamCapture, 0, 0, width, height);
    pop();
  }

  if (hasKinect) {
    tint(255, appState.kinectBlend * 255);
    image(kinectImg, 0, 0, width, height);
  }

  noTint();
  pop();
}

function draw() {
  updateAudio();

  if (millis() - lastKinectTime > 1500) {
    sampleWebcamAsGrid();
  }

  const fadeAlpha = appState.act === 4 ? 18 : (appState.act === 2 || appState.act === 5 ? 36 : 26);
  background(0, 0, 0, fadeAlpha);

  if (appState.act === 1) drawAct1Constellation();
  else if (appState.act === 2) drawAct2Party();
  else if (appState.act === 3) drawAct3Portal();
  else if (appState.act === 4) drawAct4Liquid();
  else if (appState.act === 5) drawAct5Tunnel();
  else if (appState.act === 6) drawAct6Glitch();

  // Mescla imagem real da Webcam e/ou Kinect com os efeitos visuais
  drawRealVideoLayers();

  // Camada de desenho dos amigos
  if (frameCount % 3 === 0) {
    drawLayer.erase(4, 4);
    drawLayer.rect(0, 0, width, height);
    drawLayer.noErase();
  }
  image(drawLayer, 0, 0);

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
        fill(red(c), green(c), blue(c), val * 185 * appState.intensity);
        const r = map(val, 0.18, 1, 4, cellW * 0.9) * scaleBoost;
        circle(x * cellW + cellW / 2, y * cellH + cellH / 2, r);
      }
    }
  }
}

function drawAct1Constellation() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 0.85);

  const tx = kinectCenter.x * width;
  const ty = kinectCenter.y * height;

  // Conexoes de constelacao entre particulas proximas
  strokeWeight(1);
  for (let i = 0; i < particles.length; i++) {
    const p1 = particles[i];
    p1.update(tx, ty, kinectCenter.energy);
    p1.show(cols);
    for (let j = i + 1; j < min(i + 12, particles.length); j++) {
      const p2 = particles[j];
      const d = dist(p1.x, p1.y, p2.x, p2.y);
      if (d < 95) {
        const c = color(cols[i % cols.length]);
        stroke(red(c), green(c), blue(c), map(d, 0, 95, 110, 0) * appState.intensity);
        line(p1.x, p1.y, p2.x, p2.y);
      }
    }
  }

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
    fill(255, 255, 255, w.alpha * 0.78);
    textSize(w.size);
    text(w.text, w.x, w.y);
  }
}

function drawAct2Party() {
  const cols = getPaletteColors();
  drawSilhouettePoints(cols, 1.1 + bassLevel * 0.9);

  const cx = kinectCenter.x * width;
  const cy = kinectCenter.y * height;

  // Espectro radial ao redor do centro
  push();
  translate(cx, cy);
  if (audioData) {
    const bars = 48;
    for (let i = 0; i < bars; i++) {
      const ang = (i * TWO_PI) / bars + frameCount * 0.01;
      const amp = audioData[i % audioData.length] / 255.0;
      const r1 = 75 + bassLevel * 50;
      const r2 = r1 + amp * 190 * appState.intensity;
      const c = color(cols[i % cols.length]);
      stroke(red(c), green(c), blue(c), 200);
      strokeWeight(3);
      line(cos(ang) * r1, sin(ang) * r1, cos(ang) * r2, sin(ang) * r2);
    }
  }
  noFill();
  for (let i = 0; i < 4; i++) {
    const c = color(cols[i % cols.length]);
    stroke(red(c), green(c), blue(c), 160);
    strokeWeight(2 + bassLevel * 6);
    const radius = (80 + i * 70) * (1 + bassLevel * 0.8 * appState.intensity);
    circle(0, 0, radius * 2);
  }
  pop();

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

  textAlign(CENTER, CENTER);
  noStroke();
  for (let i = 0; i < floatingWishes.length; i++) {
    const ang = frameCount * 0.015 + (i * TWO_PI) / floatingWishes.length;
    const rad = 260 + sin(frameCount * 0.03 + i) * 30;
    fill(255, 255, 255, 160);
    textSize(18);
    text(floatingWishes[i].text, cos(ang) * rad, sin(ang) * rad);
  }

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
    stroke(red(c), green(c), blue(c), 115);
    strokeWeight(2);
    beginShape();
    for (let x = 0; x <= width; x += 40) {
      const d = dist(x, y, kinectCenter.x * width, kinectCenter.y * height);
      const wave = sin(x * 0.01 + frameCount * 0.04 + y * 0.02) * 20;
      const push = d < 220 ? map(d, 0, 220, 65 * kinectCenter.energy, 0) : 0;
      vertex(x, y + wave + push);
    }
    endShape();
  }
}

function drawAct5Tunnel() {
  const cols = getPaletteColors();
  const cx = lerp(width / 2, kinectCenter.x * width, 0.45);
  const cy = lerp(height / 2, kinectCenter.y * height, 0.45);

  drawSilhouettePoints(cols, 0.9 + bassLevel * 0.6);

  push();
  translate(cx, cy);
  noFill();
  const rings = 14;
  const sides = 6;
  const speed = 0.03 + bassLevel * 0.04;

  for (let i = 0; i < rings; i++) {
    const progress = ((i / rings) + (frameCount * speed * 0.25)) % 1.0;
    const radius = pow(progress, 2.1) * max(width, height) * 0.85;
    const c = color(cols[i % cols.length]);
    stroke(red(c), green(c), blue(c), map(progress, 0, 1, 20, 230) * appState.intensity);
    strokeWeight(1.5 + progress * 4 + bassLevel * 4);

    push();
    rotate(frameCount * 0.01 * (i % 2 === 0 ? 1 : -1) + progress * 1.2);
    beginShape();
    for (let s = 0; s < sides; s++) {
      const a = (s * TWO_PI) / sides;
      vertex(cos(a) * radius, sin(a) * radius);
    }
    endShape(CLOSE);
    pop();
  }
  pop();
}

function drawAct6Glitch() {
  const cols = getPaletteColors();

  // Chuva digital de fundo
  strokeWeight(2);
  for (const drop of rainDrops) {
    const c = color(cols[floor(drop.x) % cols.length]);
    stroke(red(c), green(c), blue(c), 110 * appState.intensity);
    line(drop.x, drop.y, drop.x, drop.y + drop.len);
    drop.y += drop.speed * (1 + bassLevel * 1.5);
    if (drop.y > height) {
      drop.y = -drop.len;
      drop.x = random(width);
    }
  }

  // Silhueta em blocos glitch com deslocamento cromatico
  if (kinectGrid) {
    const cellW = width / kinectCols;
    const cellH = height / kinectRows;
    const shift = (bassLevel * 22 + kinectCenter.energy * 14) * appState.intensity;
    noStroke();
    for (let y = 0; y < kinectRows; y++) {
      const rowJitter = random() < 0.08 + bassLevel * 0.15 ? random(-shift, shift) : 0;
      for (let x = 0; x < kinectCols; x++) {
        const val = kinectGrid[y * kinectCols + x];
        if (val > 0.22) {
          const px = x * cellW + rowJitter;
          const py = y * cellH;
          fill(255, 40, 90, val * 140);
          rect(px - shift * 0.4, py, cellW * 0.9, cellH * 0.75);
          fill(0, 245, 212, val * 140);
          rect(px + shift * 0.4, py, cellW * 0.9, cellH * 0.75);
          fill(255, 255, 255, val * 180);
          rect(px, py, cellW * 0.7, cellH * 0.65);
        }
      }
    }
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
  if (['1', '2', '3', '4', '5', '6'].includes(key)) {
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
