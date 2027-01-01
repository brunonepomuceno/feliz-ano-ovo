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
  postEffect: 'nenhum',
  faceEffect: 'nenhum',
  ytVideoId: '',
  ytQueue: [],
  ytIndex: 0,
  ytBlend: 0,
  ytMuted: false,
  ytVolume: 80,
  ytPlaying: true,
  ytQuality: 'default',
  ytControls: false,
  ytCaptions: false,
  countdownEnd: null,
  wishes: ['2027', 'Saúde', 'Alegria', 'Luz']
};

// Kinect / Sensor
let kinectGrid = null;
let rawKinectGrid = null;
let kinectCols = 32;
let kinectRows = 24;
let kinectCenter = { x: 0.5, y: 0.5, energy: 0 };
let rawKinectCenter = { x: 0.5, y: 0.5, energy: 0 };
let lastKinectTime = 0;
let kinectImg = null;
let lastKinectVideoTime = 0;

// Webcam Fallback + Real Image
let webcamCapture = null;
let prevCamFrame = null;
let webcamGrid = null;
let webcamCenter = { x: 0.5, y: 0.5, energy: 0 };
let webcamReady = false;
const CAM_W = 320;
const CAM_H = 240;

// Audio
let audioCtx = null;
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
let burstRockets = [];
let shockwaves = [];
let screenFlash = 0;
let shakeAmount = 0;
let midnightTriggered = false;

// Faders suaves (sem corte seco nas trocas)
let smoothIntensity = 0.75;
let smoothWebcamBlend = 0;
let smoothKinectBlend = 0;
let smoothYtBlend = 0;
let currentYtId = '';
let currentYtIndex = -1;
let currentYtMuted = false;
let currentYtVolume = 80;
let currentYtQuality = 'default';
let currentYtCaptions = false;
let ytPlayer = null;
let ytPlayerReady = false;
let ytApiLoading = false;
let lastYtStyleOp = '';
let lastYtStyleBlend = '';
let lastYtStylePtr = '';
let lastYtNextMs = 0;
let prevAct = 1;
let activeAct = 1;
let actFade = 1.0;
let prevBlendOp = 'screen';
let activeBlendOp = 'screen';
let blendFade = 1.0;
let prevPostEffect = 'nenhum';
let activePostEffect = 'nenhum';
let postEffectFade = 1.0;
let smoothPaletteCols = null;
let fxEchoLayer = null;

// Deteccao & Distorcao Facial (MediaPipe FaceMesh)
let faceMesh = null;
let faceMeshInit = false;
let faceBusy = false;
let detectedFaces = [];
let faceSourceIsKinect = false;
let lastFaceDetectMs = 0;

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
      const oldAct = appState.act;
      const oldBlend = resolveCompositeOperation(appState.videoBlendMode);
      appState = { ...appState, ...msg.state };

      if (appState.act !== oldAct) {
        prevAct = activeAct;
        activeAct = appState.act;
        actFade = 0.0;
      }
      const newBlend = resolveCompositeOperation(appState.videoBlendMode);
      if (newBlend !== oldBlend) {
        prevBlendOp = activeBlendOp;
        activeBlendOp = newBlend;
        blendFade = 0.0;
      }
      const newFx = appState.postEffect || 'nenhum';
      if (newFx !== activePostEffect) {
        prevPostEffect = activePostEffect;
        activePostEffect = newFx;
        postEffectFade = 0.0;
      }
      if (appState.countdownEnd && appState.countdownEnd !== prevEnd) {
        midnightTriggered = false;
      }
      syncWishes();
      updateHUD();
    } else if (msg.type === 'kinect_frame') {
      rawKinectGrid = msg.grid || null;
      kinectCols = msg.cols || 32;
      kinectRows = msg.rows || 24;
      rawKinectCenter = msg.center || { x: 0.5, y: 0.5, energy: 0 };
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
    } else if (msg.type === 'yt_control') {
      if (ytPlayer && ytPlayerReady) {
        if (msg.action === 'play') ytPlayer.playVideo();
        else if (msg.action === 'pause') ytPlayer.pauseVideo();
      }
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
  const rgbTag = millis() - lastKinectVideoTime < 2500 ? ' + Kinect RGB' : '';
  const fxTag = activePostEffect && activePostEffect !== 'nenhum' ? ` · FX: ${activePostEffect}` : '';
  const faceTag = appState.faceEffect && appState.faceEffect !== 'nenhum' ? ` · Rosto: ${appState.faceEffect} (${detectedFaces.length})` : '';
  const sensor = millis() - lastKinectTime < 1500 ? 'Kinect' : (webcamReady ? 'Webcam' : 'Sem sensor');
  el.textContent = `${acts[appState.act] || ''} · Paleta: ${appState.palette} · Sensor: ${sensor}${rgbTag}${fxTag}${faceTag}`;
}

async function initAudio() {
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const src = audioCtx.createMediaStreamSource(stream);
    audioAnalyser = audioCtx.createAnalyser();
    audioAnalyser.fftSize = 256;
    src.connect(audioAnalyser);
    audioData = new Uint8Array(audioAnalyser.frequencyBinCount);
  } catch (err) {
    console.warn('Áudio indisponível:', err);
  }
}

function ensureAudioCtx() {
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => { });
  }
  return audioCtx;
}

function playAudioFile(url, delaySec = 0) {
  setTimeout(() => {
    try {
      const a = new Audio(url);
      a.volume = 1.0;
      a.play().catch(() => {});
    } catch {}
  }, Math.max(0, delaySec * 1000));
}

function playBurstSoundSequence() {
  ensureAudioCtx();
  playAudioFile('/audio/peido1.mp3', 0);
  playAudioFile('/audio/explode-janones.mp3', 0.45);
  playAudioFile('/audio/peido2.mp3', 1.15);
  playAudioFile('/audio/explode-janones.mp3', 1.8);
  playAudioFile('/audio/peido3.mp3', 2.4);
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

  webcamGrid = grid;
  if (count > 3) {
    webcamCenter = {
      x: lerp(webcamCenter.x, sumX / count, 0.25),
      y: lerp(webcamCenter.y, sumY / count, 0.25),
      energy: constrain(count / 120, 0, 1)
    };
  } else {
    webcamCenter.energy *= 0.9;
  }
}

function combineSensors() {
  const kinectOnline = millis() - lastKinectTime < 1500 && rawKinectGrid;
  if (!kinectOnline) {
    kinectGrid = webcamGrid;
    kinectCenter = webcamCenter;
    return;
  }
  if (!webcamGrid || webcamGrid.length !== rawKinectGrid.length) {
    kinectGrid = rawKinectGrid;
    kinectCenter = rawKinectCenter;
    return;
  }
  const merged = new Array(rawKinectGrid.length);
  for (let i = 0; i < rawKinectGrid.length; i++) {
    merged[i] = max(rawKinectGrid[i], webcamGrid[i]);
  }
  kinectGrid = merged;
  if (webcamCenter.energy > rawKinectCenter.energy) {
    kinectCenter = webcamCenter;
  } else {
    kinectCenter = rawKinectCenter;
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
  setTimeout(initWebcam, 3500); // Inicia Webcam apos o Kinect estabilizar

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
  const target = PALETTES[appState.palette] || PALETTES.dourado;
  if (!smoothPaletteCols) {
    smoothPaletteCols = target.map(hex => color(hex));
    return target;
  }
  const out = [];
  for (let i = 0; i < target.length; i++) {
    smoothPaletteCols[i] = lerpColor(smoothPaletteCols[i], color(target[i]), 0.06);
    out.push(smoothPaletteCols[i].toString('#rrggbb'));
  }
  return out;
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

function spawnFireworkDetonation(cx, cy, hexColor, count = 140, power = 1.0) {
  const cols = getPaletteColors();
  screenFlash = max(screenFlash, 0.55 * power);
  shakeAmount = max(shakeAmount, 14 * power);

  shockwaves.push({
    x: cx,
    y: cy,
    r: 10,
    maxR: max(width, height) * (0.45 + 0.35 * power),
    life: 1.0,
    col: hexColor || random(cols)
  });

  for (let i = 0; i < count; i++) {
    const angle = random(TWO_PI);
    const speed = pow(random(), 0.55) * (14 * power) + 1.5;
    const isSpark = i % 4 === 0;
    burstParticles.push({
      x: cx,
      y: cy,
      px: cx,
      py: cy,
      vx: cos(angle) * speed,
      vy: sin(angle) * speed,
      life: 1.0,
      decay: random(0.008, 0.018),
      size: isSpark ? random(2.5, 5.5) : random(1.5, 3.5),
      col: isSpark ? '#ffffff' : (hexColor && i % 3 === 0 ? hexColor : random(cols)),
      twinkle: random() < 0.35
    });
  }
}

function triggerBurst(hexColor) {
  const cols = getPaletteColors();
  spawnFireworkDetonation(width * 0.5, height * 0.44, hexColor || cols[0], 220, 1.35);
  playBurstSoundSequence();

  const salvos = [
    { delay: 220, nx: 0.25, ny: 0.34, pan: -0.6, pwr: 0.85 },
    { delay: 480, nx: 0.75, ny: 0.32, pan: 0.6, pwr: 0.9 },
    { delay: 780, nx: 0.38, ny: 0.26, pan: -0.3, pwr: 0.95 },
    { delay: 1120, nx: 0.64, ny: 0.28, pan: 0.35, pwr: 0.95 },
    { delay: 1480, nx: 0.2, ny: 0.42, pan: -0.75, pwr: 0.8 },
    { delay: 1850, nx: 0.8, ny: 0.4, pan: 0.75, pwr: 0.85 },
    { delay: 2250, nx: 0.5, ny: 0.3, pan: 0, pwr: 1.25 }
  ];

  for (const s of salvos) {
    burstRockets.push({
      x: width * s.nx + random(-40, 40),
      y: height,
      targetY: height * s.ny,
      triggerAt: millis() + s.delay,
      pan: s.pan,
      pwr: s.pwr,
      col: random(cols),
      launched: false
    });
  }
}

function resolveCompositeOperation(modeOverride) {
  const m = modeOverride || appState.videoBlendMode;
  if (m === 'normal') return 'source-over';
  if (m === 'add') return 'lighter';
  const valid = new Set([
    'source-over', 'darken', 'multiply', 'color-burn',
    'lighten', 'screen', 'color-dodge', 'lighter',
    'overlay', 'soft-light', 'hard-light',
    'difference', 'exclusion',
    'hue', 'saturation', 'color', 'luminosity'
  ]);
  return valid.has(m) ? m : 'screen';
}

function drawVideoPass(compositeOp, webcamAlpha, kinectAlpha, hasWebcam, hasKinect) {
  push();
  const prevOp = drawingContext.globalCompositeOperation;
  drawingContext.globalCompositeOperation = compositeOp;

  if (hasWebcam && webcamAlpha > 0.005) {
    push();
    translate(width, 0);
    scale(-1, 1);
    tint(255, webcamAlpha * 255);
    image(webcamCapture, 0, 0, width, height);
    pop();
  }

  if (hasKinect && kinectAlpha > 0.005) {
    tint(255, kinectAlpha * 255);
    image(kinectImg, 0, 0, width, height);
  }

  noTint();
  drawingContext.globalCompositeOperation = prevOp;
  pop();
}

function drawRealVideoLayers() {
  const hasWebcam = webcamReady && webcamCapture && smoothWebcamBlend > 0.01;
  const hasKinect = kinectImg && smoothKinectBlend > 0.01 && (millis() - lastKinectVideoTime < 2500);
  if (!hasWebcam && !hasKinect) return;

  if (blendFade < 1.0 && prevBlendOp !== activeBlendOp) {
    drawVideoPass(prevBlendOp, smoothWebcamBlend * (1 - blendFade), smoothKinectBlend * (1 - blendFade), hasWebcam, hasKinect);
    drawVideoPass(activeBlendOp, smoothWebcamBlend * blendFade, smoothKinectBlend * blendFade, hasWebcam, hasKinect);
  } else {
    drawVideoPass(activeBlendOp, smoothWebcamBlend, smoothKinectBlend, hasWebcam, hasKinect);
  }
}

function ensureFaceMesh() {
  if (faceMeshInit || typeof FaceMesh === 'undefined') return;
  faceMeshInit = true;
  try {
    faceMesh = new FaceMesh({
      locateFile: (file) => `/vendor/face_mesh/${file}`
    });
    faceMesh.setOptions({
      maxNumFaces: 3,
      refineLandmarks: false,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });
    faceMesh.onResults((results) => {
      detectedFaces = results.multiFaceLandmarks || [];
      faceBusy = false;
    });
  } catch (err) {
    console.warn('FaceMesh indisponível:', err);
  }
}

function getActiveFaceSource() {
  const kinectOnline = kinectImg && (millis() - lastKinectVideoTime < 2500) && appState.kinectBlend > appState.webcamBlend;
  if (kinectOnline && kinectImg.canvas) {
    faceSourceIsKinect = true;
    return kinectImg.canvas;
  }
  if (webcamReady && webcamCapture && webcamCapture.elt) {
    faceSourceIsKinect = false;
    return webcamCapture.elt;
  }
  return null;
}

function updateAndDrawFaceEffects() {
  const mode = appState.faceEffect || 'nenhum';
  if (mode === 'nenhum') {
    detectedFaces = [];
    return;
  }

  ensureFaceMesh();
  const srcEl = getActiveFaceSource();
  if (!srcEl) return;

  if (faceMesh && !faceBusy && millis() - lastFaceDetectMs > 45) {
    faceBusy = true;
    lastFaceDetectMs = millis();
    faceMesh.send({ image: srcEl }).catch(() => { faceBusy = false; });
  }

  if (!detectedFaces || detectedFaces.length === 0) return;

  const cols = getPaletteColors();
  if (typeof renderFaceMeshEffect === 'function') {
    renderFaceMeshEffect(detectedFaces, mode, srcEl, cols, bassLevel);
  }
}

function lmScreen(lm, idx) {
  const p = lm[idx];
  const sx = faceSourceIsKinect ? p.x * width : (1 - p.x) * width;
  const sy = p.y * height;
  return { x: sx, y: sy, nx: p.x, ny: p.y };
}

function drawMagnifiedPatch(srcEl, srcW, srcH, lm, centerIdx, radiusScreen, scaleFactor, stretchX = 1, stretchY = 1) {
  const p = lm[centerIdx];
  const dstX = (faceSourceIsKinect ? p.x : (1 - p.x)) * width;
  const dstY = p.y * height;

  const srcX = p.x * srcW;
  const srcY = p.y * srcH;
  const radSrcX = (radiusScreen / width) * srcW / scaleFactor;
  const radSrcY = (radiusScreen / height) * srcH / scaleFactor;

  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(dstX, dstY, radiusScreen * stretchX, radiusScreen * stretchY, 0, 0, TWO_PI);
  ctx.clip();

  if (!faceSourceIsKinect) {
    ctx.translate(dstX, dstY);
    ctx.scale(-1, 1);
    ctx.drawImage(
      srcEl,
      srcX - radSrcX, srcY - radSrcY, radSrcX * 2, radSrcY * 2,
      -radiusScreen * stretchX, -radiusScreen * stretchY,
      radiusScreen * 2 * stretchX, radiusScreen * 2 * stretchY
    );
  } else {
    ctx.drawImage(
      srcEl,
      srcX - radSrcX, srcY - radSrcY, radSrcX * 2, radSrcY * 2,
      dstX - radiusScreen * stretchX, dstY - radiusScreen * stretchY,
      radiusScreen * 2 * stretchX, radiusScreen * 2 * stretchY
    );
  }
  ctx.restore();
}

function drawSingleFaceEffect(lm, mode, srcEl, cols) {
  const srcW = srcEl.videoWidth || srcEl.width || CAM_W;
  const srcH = srcEl.videoHeight || srcEl.height || CAM_H;

  const leftEye = lmScreen(lm, 33);
  const rightEye = lmScreen(lm, 263);
  const eyeDist = max(24, dist(leftEye.x, leftEye.y, rightEye.x, rightEye.y));

  if (mode === 'olho_gigante') {
    const rad = eyeDist * (0.48 + bassLevel * 0.25);
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 159, rad, 2.2 + bassLevel * 0.6);
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 386, rad, 2.2 + bassLevel * 0.6);
  } else if (mode === 'boca_monstro') {
    const upperLip = lmScreen(lm, 13);
    const lowerLip = lmScreen(lm, 14);
    const mouthOpen = dist(upperLip.x, upperLip.y, lowerLip.x, lowerLip.y);
    const rad = eyeDist * 0.68 + mouthOpen * 0.9 + bassLevel * 20;
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 13, rad, 2.3, 1.35, 1.15);
  } else if (mode === 'cabeca_balao') {
    const rad = eyeDist * (1.55 + bassLevel * 0.35);
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 4, rad, 1.65, 1.05, 1.12);
  } else if (mode === 'espelho_alien') {
    // Olhos esticados para cima + boca pequena pinçada
    const eyeRad = eyeDist * 0.44;
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 159, eyeRad, 2.0, 0.85, 1.65);
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 386, eyeRad, 2.0, 0.85, 1.65);
    drawMagnifiedPatch(srcEl, srcW, srcH, lm, 13, eyeDist * 0.35, 0.65, 0.7, 0.85);
  } else if (mode === 'mascara_cyber') {
    const c1 = color(cols[1] || '#00f5d4');
    const c2 = color(cols[2] || '#f15bb5');
    // Contorno do rosto (oval MediaPipe)
    const ovalIdx = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
    noFill();
    stroke(red(c1), green(c1), blue(c1), 210);
    strokeWeight(2);
    beginShape();
    for (const idx of ovalIdx) {
      const pt = lmScreen(lm, idx);
      vertex(pt.x, pt.y);
    }
    endShape(CLOSE);

    // Miras ciberneticas nos olhos + linha de conexao
    const lCenter = lmScreen(lm, 159);
    const rCenter = lmScreen(lm, 386);
    stroke(red(c2), green(c2), blue(c2), 230);
    strokeWeight(1.5 + bassLevel * 2);
    circle(lCenter.x, lCenter.y, eyeDist * (0.45 + bassLevel * 0.25));
    circle(rCenter.x, rCenter.y, eyeDist * (0.45 + bassLevel * 0.25));
    line(lCenter.x, lCenter.y, rCenter.x, rCenter.y);

    // Pontos de malha facial
    noStroke();
    fill(242, 242, 242, 180);
    for (let i = 0; i < lm.length; i += 6) {
      const pt = lmScreen(lm, i);
      rect(pt.x - 1, pt.y - 1, 2, 2);
    }
  } else if (mode === 'glitch_facial') {
    const nose = lmScreen(lm, 4);
    const boxW = eyeDist * 2.2;
    const boxH = eyeDist * 2.6;
    const strips = 10;
    const stripH = boxH / strips;
    const ctx = drawingContext;

    for (let i = 0; i < strips; i++) {
      const syScreen = nose.y - boxH / 2 + i * stripH;
      const sxScreen = nose.x - boxW / 2;
      const offset = random(-1, 1) * (12 + bassLevel * 38);
      const srcY = (syScreen / height) * srcH;
      const srcX = faceSourceIsKinect
        ? (sxScreen / width) * srcW
        : ((width - sxScreen - boxW) / width) * srcW;
      const sW = (boxW / width) * srcW;
      const sH = (stripH / height) * srcH;

      ctx.save();
      if (!faceSourceIsKinect) {
        ctx.translate(sxScreen + offset + boxW, syScreen);
        ctx.scale(-1, 1);
        ctx.drawImage(srcEl, srcX, srcY, sW, sH, 0, 0, boxW, stripH);
      } else {
        ctx.drawImage(srcEl, srcX, srcY, sW, sH, sxScreen + offset, syScreen, boxW, stripH);
      }
      ctx.restore();
    }
  }
}

function applySinglePostEffect(fx, amt) {
  if (!fx || fx === 'nenhum' || amt <= 0.01) return;
  const ctx = drawingContext;
  const t = frameCount * 0.04;

  if (fx === 'psicodelico') {
    const hue = (frameCount * 5) % 360;
    const sat = 100 + 220 * amt;
    const con = 100 + 60 * amt;
    ctx.save();
    ctx.globalAlpha = amt;
    ctx.filter = `hue-rotate(${hue}deg) saturate(${sat}%) contrast(${con}%)`;
    ctx.drawImage(canvas, 0, 0, width, height);
    ctx.restore();
  } else if (fx === 'acido') {
    const hue = (sin(t * 1.6) * 140 + 180) % 360;
    const inv = (bassLevel > 0.55 ? 85 : 25) * amt;
    ctx.save();
    ctx.globalAlpha = amt;
    ctx.filter = `contrast(${100 + 180 * amt}%) saturate(${100 + 280 * amt}%) hue-rotate(${hue}deg) invert(${inv}%)`;
    ctx.drawImage(canvas, 0, 0, width, height);
    ctx.restore();
  } else if (fx === 'derretido') {
    const strips = 28;
    const stripW = ceil(width / strips);
    for (let i = 0; i < strips; i++) {
      const sx = i * stripW;
      const drop = (sin(t + i * 0.42) * 0.5 + 0.5) * (42 + bassLevel * 45) * amt;
      ctx.drawImage(canvas, sx, 0, stripW, height, sx, drop, stripW, height);
    }
  } else if (fx === 'keyzado') {
    // Alto contraste + recorte luminoso neon (estilo chroma/luma key pop)
    ctx.save();
    ctx.globalAlpha = amt;
    ctx.filter = `contrast(${100 + 320 * amt}%) brightness(${100 + 25 * amt}%) saturate(${100 + 200 * amt}%)`;
    ctx.drawImage(canvas, 0, 0, width, height);
    ctx.restore();
  } else if (fx === 'delirios') {
    if (!fxEchoLayer || fxEchoLayer.width !== width || fxEchoLayer.height !== height) {
      fxEchoLayer = createGraphics(width, height);
    }
    fxEchoLayer.clear();
    fxEchoLayer.image(get(), 0, 0, width, height);
    push();
    blendMode(SCREEN);
    tint(255, 135 * amt);
    const zoom = (1.03 + sin(t) * 0.02 + bassLevel * 0.04);
    translate(width / 2, height / 2);
    rotate(sin(t * 0.5) * 0.03 * amt);
    scale(zoom);
    image(fxEchoLayer, -width / 2, -height / 2, width, height);
    pop();
  } else if (fx === 'surrealismo') {
    // Espelhamento Rorschach + deslocamento onirico
    const halfW = floor(width / 2);
    ctx.save();
    ctx.globalAlpha = 0.72 * amt;
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.filter = `hue-rotate(${floor(sin(t * 0.4) * 60)}deg) contrast(125%)`;
    ctx.drawImage(canvas, 0, 0, halfW, height, 0, 0, halfW, height);
    ctx.restore();
  }
}

function applyPostEffects() {
  if (postEffectFade < 1.0 && prevPostEffect !== activePostEffect) {
    applySinglePostEffect(prevPostEffect, 1.0 - postEffectFade);
    applySinglePostEffect(activePostEffect, postEffectFade);
  } else {
    applySinglePostEffect(activePostEffect, 1.0);
  }
}

function toCssBlendMode(op) {
  if (op === 'source-over') return 'normal';
  if (op === 'lighter') return 'plus-lighter';
  return op || 'screen';
}

function createYtPlayerInstance(videoId) {
  if (typeof YT === 'undefined' || !YT.Player) return;
  const targetMuted = Boolean(appState.ytMuted);
  const targetVol = typeof appState.ytVolume === 'number' ? appState.ytVolume : 80;
  const showCaptions = Boolean(appState.ytCaptions);

  ytPlayerReady = false;
  ytPlayer = new YT.Player('yt-player', {
    width: '100%',
    height: '100%',
    videoId,
    playerVars: {
      autoplay: 1,
      controls: 1,
      rel: 0,
      playsinline: 1,
      cc_load_policy: showCaptions ? 1 : 0,
      iv_load_policy: 3,
      origin: location.origin
    },
    events: {
      onReady: (ev) => {
        ytPlayerReady = true;
        if (targetMuted) ev.target.mute();
        else ev.target.unMute();
        ev.target.setVolume(targetVol);
        ev.target.playVideo();
      },
      onStateChange: (ev) => {
        if (ev.data === 0) { // ENDED
          if (Array.isArray(appState.ytQueue) && appState.ytQueue.length > 1) {
            if (millis() - lastYtNextMs > 2000) {
              lastYtNextMs = millis();
              if (ws && ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'yt_next' }));
              }
            }
          } else if (currentYtId) {
            ev.target.seekTo(0);
            ev.target.playVideo();
          }
        }
      }
    }
  });
}

function ensureYtApiAndPlay(videoId) {
  if (typeof YT !== 'undefined' && YT.Player) {
    if (!ytPlayer) createYtPlayerInstance(videoId);
    return;
  }
  if (ytApiLoading) return;
  ytApiLoading = true;
  window.onYouTubeIframeAPIReady = () => {
    if (currentYtId) createYtPlayerInstance(currentYtId);
  };
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

function updateYouTubeLayer() {
  const layer = document.getElementById('yt-layer');
  if (!layer) return;

  const targetId = appState.ytVideoId || '';
  const targetIndex = appState.ytIndex || 0;
  const showControls = Boolean(appState.ytControls);
  const showCaptions = Boolean(appState.ytCaptions);
  const targetMuted = Boolean(appState.ytMuted);
  const targetVol = typeof appState.ytVolume === 'number' ? appState.ytVolume : 80;
  const targetQual = appState.ytQuality || 'default';

  // Troca de video apenas quando o ID ou indice da fila muda
  if (targetId !== currentYtId || targetIndex !== currentYtIndex) {
    currentYtId = targetId;
    currentYtIndex = targetIndex;
    if (targetId) {
      if (ytPlayer && ytPlayerReady) {
        ytPlayer.loadVideoById(targetId);
      } else {
        ensureYtApiAndPlay(targetId);
      }
    } else if (ytPlayer && ytPlayerReady) {
      ytPlayer.stopVideo();
    }
  }

  // Aplica volume, mudo, qualidade e legendas sem reiniciar o video
  if (targetId && ytPlayer && ytPlayerReady) {
    if (targetMuted !== currentYtMuted) {
      currentYtMuted = targetMuted;
      if (targetMuted) ytPlayer.mute();
      else ytPlayer.unMute();
    }
    if (targetVol !== currentYtVolume) {
      currentYtVolume = targetVol;
      ytPlayer.setVolume(targetVol);
      if (targetVol > 0 && !targetMuted) ytPlayer.unMute();
    }
    if (targetQual !== currentYtQuality) {
      currentYtQuality = targetQual;
      if (typeof ytPlayer.setPlaybackQuality === 'function') {
        ytPlayer.setPlaybackQuality(targetQual);
      }
    }
    if (showCaptions !== currentYtCaptions) {
      currentYtCaptions = showCaptions;
      try {
        if (showCaptions) ytPlayer.loadModule('captions');
        else ytPlayer.unloadModule('captions');
      } catch {}
    }
  }

  if (!targetId || smoothYtBlend <= 0.005) {
    if (lastYtStyleOp !== '0') {
      layer.style.display = 'none';
      layer.style.opacity = '0';
      layer.style.pointerEvents = 'none';
      lastYtStyleOp = '0';
      lastYtStylePtr = 'none';
    }
    return;
  }

  const opStr = smoothYtBlend.toFixed(2);
  const blendStr = toCssBlendMode(activeBlendOp);
  const ptrStr = showControls ? 'auto' : 'none';

  if (lastYtStyleOp === '0' || lastYtStyleOp === '') {
    layer.style.display = 'block';
  }
  if (opStr !== lastYtStyleOp) {
    layer.style.opacity = opStr;
    lastYtStyleOp = opStr;
  }
  if (blendStr !== lastYtStyleBlend) {
    layer.style.mixBlendMode = blendStr;
    lastYtStyleBlend = blendStr;
  }
  if (ptrStr !== lastYtStylePtr) {
    layer.style.pointerEvents = ptrStr;
    lastYtStylePtr = ptrStr;
  }
}

function renderActById(actId) {
  if (actId === 1) drawAct1Constellation();
  else if (actId === 2) drawAct2Party();
  else if (actId === 3) drawAct3Portal();
  else if (actId === 4) drawAct4Liquid();
  else if (actId === 5) drawAct5Tunnel();
  else if (actId === 6) drawAct6Glitch();
}

function draw() {
  updateAudio();
  sampleWebcamAsGrid();
  combineSensors();

  // Atualiza faders suaves
  smoothIntensity = lerp(smoothIntensity, appState.intensity, 0.08);
  smoothWebcamBlend = lerp(smoothWebcamBlend, appState.webcamBlend || 0, 0.08);
  smoothKinectBlend = lerp(smoothKinectBlend, appState.kinectBlend || 0, 0.08);
  smoothYtBlend = lerp(smoothYtBlend, appState.ytBlend || 0, 0.08);
  updateYouTubeLayer();
  if (actFade < 1.0) actFade = min(1.0, actFade + 0.035);
  if (blendFade < 1.0) blendFade = min(1.0, blendFade + 0.035);
  if (postEffectFade < 1.0) postEffectFade = min(1.0, postEffectFade + 0.04);

  const fadeAlpha = activeAct === 4 ? 18 : (activeAct === 2 || activeAct === 5 ? 36 : 26);
  background(0, 0, 0, fadeAlpha);

  push();
  if (shakeAmount > 0.2) {
    translate(random(-shakeAmount, shakeAmount), random(-shakeAmount, shakeAmount));
    shakeAmount *= 0.86;
  } else {
    shakeAmount = 0;
  }

  const savedIntensity = appState.intensity;
  if (actFade < 1.0 && prevAct !== activeAct) {
    appState.intensity = smoothIntensity * (1.0 - actFade);
    renderActById(prevAct);
    appState.intensity = smoothIntensity * actFade;
    renderActById(activeAct);
  } else {
    appState.intensity = smoothIntensity;
    renderActById(activeAct);
  }
  appState.intensity = savedIntensity;

  // Mescla imagem real da Webcam e/ou Kinect com os efeitos visuais
  drawRealVideoLayers();
  updateAndDrawFaceEffects();

  // Camada de desenho dos amigos
  if (frameCount % 3 === 0) {
    drawLayer.erase(4, 4);
    drawLayer.rect(0, 0, width, height);
    drawLayer.noErase();
  }
  image(drawLayer, 0, 0);

  updateBurstParticles();
  applyPostEffects();
  pop();

  if (screenFlash > 0.01) {
    noStroke();
    fill(255, 255, 255, screenFlash * 150);
    rect(0, 0, width, height);
    screenFlash *= 0.82;
  }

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
  const nowMs = millis();

  for (let i = burstRockets.length - 1; i >= 0; i--) {
    const rk = burstRockets[i];
    if (nowMs >= rk.triggerAt) {
      if (!rk.launched) {
        rk.launched = true;
      }
      const prevY = rk.y;
      rk.y = lerp(rk.y, rk.targetY, 0.22);
      const c = color(rk.col);
      stroke(255, 255, 255, 220);
      strokeWeight(2);
      line(rk.x, prevY, rk.x, rk.y);
      stroke(red(c), green(c), blue(c), 120);
      strokeWeight(5);
      line(rk.x, prevY, rk.x, rk.y);

      if (abs(rk.y - rk.targetY) < 14) {
        spawnFireworkDetonation(rk.x, rk.targetY, rk.col, floor(150 * rk.pwr), rk.pwr);
        burstRockets.splice(i, 1);
      }
    }
  }

  noFill();
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    const sw = shockwaves[i];
    sw.r = lerp(sw.r, sw.maxR, 0.14);
    sw.life -= 0.032;
    if (sw.life <= 0) {
      shockwaves.splice(i, 1);
      continue;
    }
    const c = color(sw.col);
    stroke(red(c), green(c), blue(c), sw.life * 200);
    strokeWeight(1.5 + sw.life * 2);
    circle(sw.x, sw.y, sw.r * 2);
  }

  for (let i = burstParticles.length - 1; i >= 0; i--) {
    const b = burstParticles[i];
    b.px = b.x;
    b.py = b.y;
    b.x += b.vx;
    b.y += b.vy;
    b.vx *= 0.955;
    b.vy = b.vy * 0.955 + 0.11;
    b.life -= b.decay;
    if (b.life <= 0) {
      burstParticles.splice(i, 1);
      continue;
    }
    if (b.twinkle && random() < 0.35) continue;
    const c = color(b.col);
    stroke(red(c), green(c), blue(c), b.life * 255);
    strokeWeight(b.size * b.life);
    line(b.px, b.py, b.x, b.y);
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
    prevAct = activeAct;
    activeAct = act;
    actFade = 0.0;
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
