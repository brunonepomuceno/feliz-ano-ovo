/* Motor de Distorcao Facial por Malha Triangular (estilo Snapchat / MSQRD / Face-Replace)
   Usa os 468 landmarks do MediaPipe FaceMesh com mapeamento afim de triangulos em Canvas 2D. */

// Subconjunto chave de landmarks MediaPipe (contorno, sobrancelhas, olhos, nariz, boca, bochechas)
// e topologia fixa de triangulos para deformacao continua sem costuras.
const FACE_TRIS = [
  // Testa & Centro
  [10, 109, 107], [10, 107, 168], [10, 168, 336], [10, 336, 338],
  [109, 67, 105], [109, 105, 107], [67, 103, 70], [67, 70, 105],
  [338, 336, 334], [338, 334, 297], [297, 334, 300], [297, 300, 332],
  // Sobrancelhas -> Olhos
  [70, 33, 159], [70, 159, 105], [105, 159, 133], [105, 133, 107],
  [107, 133, 168], [336, 168, 362], [336, 362, 334], [334, 362, 386],
  [334, 386, 300], [300, 386, 263],
  // Olhos (internos para evitar buracos)
  [33, 159, 145], [159, 133, 145],
  [362, 386, 374], [386, 263, 374],
  // Nariz
  [168, 133, 6], [168, 6, 362],
  [133, 145, 98], [133, 98, 6], [6, 98, 4],
  [362, 6, 327], [362, 327, 374], [6, 4, 327],
  // Bochechas Esquerda
  [103, 54, 21], [103, 21, 70], [21, 162, 127], [21, 127, 33], [21, 33, 70],
  [127, 234, 50], [127, 50, 33], [33, 50, 145], [145, 50, 98],
  [234, 93, 132], [234, 132, 50], [50, 132, 205], [50, 205, 98],
  [132, 58, 172], [132, 172, 205], [205, 172, 61], [205, 61, 98],
  // Bochechas Direita
  [332, 284, 251], [332, 251, 300], [251, 389, 356], [251, 356, 263], [251, 263, 300],
  [356, 454, 280], [356, 280, 263], [263, 280, 374], [374, 280, 327],
  [454, 323, 361], [454, 361, 280], [280, 361, 425], [280, 425, 327],
  [361, 288, 397], [361, 397, 425], [425, 397, 291], [425, 291, 327],
  // Boca & Queixo
  [98, 61, 0], [98, 0, 4], [4, 0, 327], [327, 0, 291],
  [61, 13, 0], [0, 13, 291], [61, 14, 13], [13, 14, 291],
  [61, 17, 14], [14, 17, 291],
  [172, 136, 150], [172, 150, 61], [61, 150, 17],
  [150, 149, 176], [150, 176, 17], [176, 148, 152], [176, 152, 17],
  [397, 365, 379], [397, 379, 291], [291, 379, 17],
  [379, 378, 400], [379, 400, 17], [400, 377, 152], [400, 152, 17]
];

function drawTexturedTriangle(ctx, img, x0, y0, x1, y1, x2, y2, u0, v0, u1, v1, u2, v2) {
  // Expande levemente (0.6px) para evitar linhas pretas entre triangulos
  const cx = (x0 + x1 + x2) / 3;
  const cy = (y0 + y1 + y2) / 3;
  const pad = 0.7;
  const px0 = x0 + (x0 > cx ? pad : -pad);
  const py0 = y0 + (y0 > cy ? pad : -pad);
  const px1 = x1 + (x1 > cx ? pad : -pad);
  const py1 = y1 + (y1 > cy ? pad : -pad);
  const px2 = x2 + (x2 > cx ? pad : -pad);
  const py2 = y2 + (y2 > cy ? pad : -pad);

  const denom = u0 * (v1 - v2) - v0 * (u1 - u2) + (u1 * v2 - u2 * v1);
  if (Math.abs(denom) < 0.0001) return;

  const a = (x0 * (v1 - v2) - v0 * (x1 - x2) + (x1 * v2 - x2 * v1)) / denom;
  const b = (y0 * (v1 - v2) - v0 * (y1 - y2) + (y1 * v2 - y2 * v1)) / denom;
  const c = (u0 * (x1 - x2) - x0 * (u1 - u2) + (u1 * x2 - u2 * x1)) / denom;
  const d = (u0 * (y1 - y2) - y0 * (u1 - u2) + (u1 * y2 - u2 * y1)) / denom;
  const e = (u0 * (v1 * x2 - v2 * x1) - v0 * (u1 * x2 - u2 * x1) + x0 * (u1 * v2 - u2 * v1)) / denom;
  const f = (u0 * (v1 * y2 - v2 * y1) - v0 * (u1 * y2 - u2 * y1) + y0 * (u1 * v2 - u2 * v1)) / denom;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(px0, py0);
  ctx.lineTo(px1, py1);
  ctx.lineTo(px2, py2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

function warpPointsRadial(pts, cx, cy, radius, strength, stretchX = 1, stretchY = 1) {
  for (const idx in pts) {
    const p = pts[idx];
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d = Math.hypot(dx, dy);
    if (d < radius && d > 0.001) {
      const norm = d / radius;
      const factor = Math.pow(norm, strength);
      p.x = cx + dx * (factor / norm) * stretchX;
      p.y = cy + dy * (factor / norm) * stretchY;
    }
  }
}

function buildScreenPoints(lm, w, h, isMirroredSrc) {
  const pts = {};
  for (const tri of FACE_TRIS) {
    for (const idx of tri) {
      if (!pts[idx]) {
        const p = lm[idx];
        pts[idx] = {
          x: (isMirroredSrc ? p.x : (1 - p.x)) * w,
          y: p.y * h
        };
      }
    }
  }
  return pts;
}

function renderFaceMeshEffect(faces, mode, srcEl, cols, bass) {
  if (!faces || faces.length === 0) return;

  const ctx = drawingContext;
  const srcW = srcEl.videoWidth || srcEl.width || CAM_W;
  const srcH = srcEl.videoHeight || srcEl.height || CAM_H;
  const isKinect = faceSourceIsKinect;

  for (let fIdx = 0; fIdx < faces.length; fIdx++) {
    const lm = faces[fIdx];

    if (mode === 'mascara_cyber') {
      drawCyberARMask(lm, cols, bass, isKinect);
      continue;
    }

    // Coordenadas de origem (UV na imagem da camera) e destino (tela)
    const dstPts = buildScreenPoints(lm, width, height, isKinect);

    // Para face_swap, pega UV do outro rosto (se houver 2+ rostos), senao espelha
    let srcLm = lm;
    let flipSwap = false;
    if (mode === 'face_swap') {
      if (faces.length > 1) {
        srcLm = faces[(fIdx + 1) % faces.length];
      } else {
        flipSwap = true;
      }
    }

    const leftEye = dstPts[159];
    const rightEye = dstPts[386];
    const eyeDist = Math.max(24, Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y));
    const nose = dstPts[4];
    const mouth = dstPts[13];

    if (mode === 'olho_gigante') {
      const r = eyeDist * (0.62 + bass * 0.2);
      warpPointsRadial(dstPts, leftEye.x, leftEye.y, r, 0.45 - bass * 0.15);
      warpPointsRadial(dstPts, rightEye.x, rightEye.y, r, 0.45 - bass * 0.15);
    } else if (mode === 'boca_monstro') {
      const r = eyeDist * (1.15 + bass * 0.3);
      warpPointsRadial(dstPts, mouth.x, mouth.y, r, 0.42, 1.25, 1.15);
    } else if (mode === 'espelho_alien') {
      // Testa larga, olhos esticados e queixo fino
      warpPointsRadial(dstPts, leftEye.x, leftEye.y, eyeDist * 0.6, 0.55, 0.9, 1.45);
      warpPointsRadial(dstPts, rightEye.x, rightEye.y, eyeDist * 0.6, 0.55, 0.9, 1.45);
      warpPointsRadial(dstPts, nose.x, nose.y + eyeDist * 0.9, eyeDist * 1.1, 1.65, 0.72, 1.05);
    }

    if (mode === 'low_poly') {
      drawLowPolyFace(ctx, dstPts, cols, bass);
      continue;
    }

    // Desenha os triangulos texturizados da camera deformada
    for (const [i0, i1, i2] of FACE_TRIS) {
      const d0 = dstPts[i0], d1 = dstPts[i1], d2 = dstPts[i2];
      const s0 = srcLm[i0], s1 = srcLm[i1], s2 = srcLm[i2];
      const u0 = (flipSwap ? (1 - s0.x) : s0.x) * srcW;
      const u1 = (flipSwap ? (1 - s1.x) : s1.x) * srcW;
      const u2 = (flipSwap ? (1 - s2.x) : s2.x) * srcW;
      drawTexturedTriangle(
        ctx, srcEl,
        d0.x, d0.y, d1.x, d1.y, d2.x, d2.y,
        u0, s0.y * srcH, u1, s1.y * srcH, u2, s2.y * srcH
      );
    }
  }
}

function drawLowPolyFace(ctx, pts, cols, bass) {
  const c0 = color(cols[0] || '#f2f2f2');
  const c1 = color(cols[1] || '#5a7cff');
  const c2 = color(cols[2] || '#ff7a4d');

  for (let i = 0; i < FACE_TRIS.length; i++) {
    const [i0, i1, i2] = FACE_TRIS[i];
    const p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
    const mixAmt = (i % 7) / 6;
    const baseC = i % 2 === 0 ? lerpColor(c1, c0, mixAmt) : lerpColor(c2, c1, mixAmt);
    const j = bass * 8;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x + (i % 3 === 0 ? j : 0), p0.y);
    ctx.lineTo(p1.x, p1.y + (i % 2 === 0 ? j : 0));
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.fillStyle = `rgba(${red(baseC)}, ${green(baseC)}, ${blue(baseC)}, 0.55)`;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.4 + bass * 0.4})`;
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function drawCyberARMask(lm, cols, bass, isMirroredSrc) {
  const pts = buildScreenPoints(lm, width, height, isMirroredSrc);
  const c1 = color(cols[1] || '#00f5d4');
  const c2 = color(cols[2] || '#f15bb5');

  // Malha facial em wireframe sutil
  stroke(red(c1), green(c1), blue(c1), 95 + bass * 110);
  strokeWeight(1);
  noFill();
  for (const [i0, i1, i2] of FACE_TRIS) {
    const p0 = pts[i0], p1 = pts[i1], p2 = pts[i2];
    triangle(p0.x, p0.y, p1.x, p1.y, p2.x, p2.y);
  }

  // Visor cyber nos olhos + equalizador na boca
  const lEye = pts[159];
  const rEye = pts[386];
  const eyeDist = Math.max(24, Math.hypot(rEye.x - lEye.x, rEye.y - lEye.y));
  const angle = Math.atan2(rEye.y - lEye.y, rEye.x - lEye.x);

  push();
  translate((lEye.x + rEye.x) / 2, (lEye.y + rEye.y) / 2);
  rotate(angle);
  fill(red(c2), green(c2), blue(c2), 110 + bass * 110);
  stroke(255, 255, 255, 220);
  strokeWeight(2);
  rectMode(CENTER);
  rect(0, 0, eyeDist * 1.9, eyeDist * (0.46 + bass * 0.14), 4);
  pop();

  // Equalizador na boca
  const mL = pts[61], mR = pts[291];
  const mW = Math.hypot(mR.x - mL.x, mR.y - mL.y);
  push();
  translate((mL.x + mR.x) / 2, (mL.y + mR.y) / 2);
  rotate(angle);
  stroke(red(c1), green(c1), blue(c1), 230);
  strokeWeight(3);
  for (let i = -3; i <= 3; i++) {
    const bx = (i / 3.5) * (mW * 0.5);
    const bh = 4 + bass * 24 * (1 - Math.abs(i) * 0.18);
    line(bx, -bh / 2, bx, bh / 2);
  }
  pop();
}
