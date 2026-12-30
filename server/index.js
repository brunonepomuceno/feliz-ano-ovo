const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const QRCode = require('qrcode');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/vendor/p5.min.js', express.static(path.join(__dirname, '..', 'node_modules', 'p5', 'lib', 'p5.min.js')));
app.use('/vendor/face_mesh', express.static(path.join(__dirname, '..', 'node_modules', '@mediapipe', 'face_mesh')));

app.get('/vj', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'vj.html'));
});

app.get('/arte', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'arte.html'));
});

app.get('/qr', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'qr.html'));
});

app.get('/api/qr', async (_req, res) => {
  try {
    const ips = getLocalIPs();
    const primaryHost = ips[0] || `${os.hostname().replace(/\.local$/, '')}.local`;
    const targets = [
      { title: 'Mural dos Amigos (/arte)', desc: 'Para os convidados mandarem desejos e desenharem', url: `http://${primaryHost}:${PORT}/arte` },
      { title: 'Painel VJ (/vj)', desc: 'Seu controle remoto da festa', url: `http://${primaryHost}:${PORT}/vj` }
    ];
    const items = await Promise.all(targets.map(async (t) => ({
      ...t,
      qrDataUrl: await QRCode.toDataURL(t.url, { width: 320, margin: 2, color: { dark: '#000000', light: '#ffffff' } })
    })));
    res.json({ ips, hostname: os.hostname(), items });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const state = {
  act: 1, // 1: Constelacao, 2: Festa, 3: Portal, 4: Espelho, 5: Tunel Cosmico, 6: Matriz Glitch
  palette: 'dourado', // dourado | neon | aurora | fogo
  intensity: 0.75,
  audioGain: 1.0,
  webcamBlend: 0, // 0..1 opacidade da imagem real da webcam
  kinectBlend: 0, // 0..1 opacidade da imagem real do kinect
  kinectCutout: true, // recorta o fundo usando profundidade do kinect
  kinectAutoTilt: true, // motor do kinect acompanha verticalmente a pessoa
  kinectTilt: 0, // angulo atual do motor (-25 a +25)
  videoBlendMode: 'screen', // 'screen' | 'add' | 'normal' | 'difference' ...
  postEffect: 'nenhum', // nenhum | psicodelico | acido | derretido | keyzado | delirios | surrealismo
  faceEffect: 'nenhum', // nenhum | olho_gigante | boca_monstro | cabeca_balao | espelho_alien | mascara_cyber | glitch_facial
  ledEffect: 0, // 0: Sincronizado, 1: DUAL Sweep, 2: Strobe Cinetico, 3: Scanner, 4: Pulso Central, 5: Flicker Industrial
  countdownEnd: null, // timestamp ms
  wishes: ['2027', 'Saúde', 'Alegria', 'Luz'],
  kinectActive: false,
  kinectSource: 'none' // 'kinect' | 'webcam' | 'none'
};

function broadcast(payload, excludeWs = null) {
  const raw = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client !== excludeWs && client.readyState === 1) {
      client.send(raw);
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'state', state }));

  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'set_state': {
        Object.assign(state, msg.patch || {});
        broadcast({ type: 'state', state });
        break;
      }
      case 'start_countdown': {
        const seconds = Number(msg.seconds) || 60;
        state.act = 3;
        state.countdownEnd = Date.now() + seconds * 1000;
        broadcast({ type: 'state', state });
        break;
      }
      case 'trigger_burst': {
        broadcast({ type: 'burst', color: msg.color || '#ffd166' });
        break;
      }
      case 'add_wish': {
        const text = String(msg.text || '').trim().slice(0, 32);
        if (text) {
          state.wishes.push(text);
          if (state.wishes.length > 40) state.wishes.shift();
          broadcast({ type: 'wish', text, wishes: state.wishes });
        }
        break;
      }
      case 'draw_stroke': {
        broadcast({ type: 'draw_stroke', stroke: msg.stroke }, ws);
        break;
      }
      case 'clear_drawing': {
        broadcast({ type: 'clear_drawing' });
        break;
      }
      case 'reload_projection': {
        broadcast({ type: 'reload_projection' });
        break;
      }
      case 'kinect_frame': {
        state.kinectActive = true;
        state.kinectSource = msg.source || 'kinect';
        broadcast(msg, ws);
        break;
      }
      case 'kinect_video': {
        broadcast(msg, ws);
        break;
      }
      case 'kinect_reset_tilt': {
        state.kinectTilt = 0;
        broadcast({ type: 'kinect_reset_tilt' }, ws);
        broadcast({ type: 'kinect_tilt_update', angle: 0 });
        break;
      }
      case 'kinect_set_tilt': {
        const angle = Math.max(-25, Math.min(25, Math.round(Number(msg.angle) || 0)));
        state.kinectTilt = angle;
        state.kinectAutoTilt = false;
        broadcast({ type: 'state', state });
        broadcast({ type: 'kinect_set_tilt', angle }, ws);
        break;
      }
      case 'kinect_tilt_update': {
        state.kinectTilt = Math.max(-25, Math.min(25, Math.round(Number(msg.angle) || 0)));
        broadcast({ type: 'kinect_tilt_update', angle: state.kinectTilt }, ws);
        break;
      }
      case 'audio_energy': {
        broadcast(msg, ws);
        break;
      }
      default:
        break;
    }
  });
});

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log('\n========================================');
  console.log('  ECOS DA VIRADA — Servidor Ativo');
  console.log('========================================');
  console.log(`  Projeção (Mac): http://localhost:${PORT}/`);
  console.log(`  QR Codes:       http://localhost:${PORT}/qr`);
  for (const ip of ips) {
    console.log(`  Painel VJ:      http://${ip}:${PORT}/vj`);
    console.log(`  Tablet Amigos:  http://${ip}:${PORT}/arte`);
    console.log(`  WebSocket:      ws://${ip}:${PORT}`);
  }
  console.log('========================================\n');
});
