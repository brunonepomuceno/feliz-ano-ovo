# Ecos da Virada — Intervenção Visual Interativa

Projeto 100% software livre e editável pelo terminal para projeção interativa de Ano Novo com **Kinect v1**, **Webcam**, **Arduino UNO (WS2812B)** e **Tablets (Android e iPadOS)**.

## Estrutura
- `server/index.js`: Servidor Node.js (Express + WebSockets) para projeção, tablets, fila do YouTube e LEDs.
- `public/index.html` e `public/sketch.js`: Projeção em `p5.js` (6 atos + explosão `00:00!` com áudios offline em `public/audio/` + 17 modos de mesclagem estilo Photoshop + 6 efeitos de pós-processamento + camada de vídeo YouTube via `YT.Player` + faders suaves + fusão simultânea de Kinect e Webcam).
- `public/face_fx.js`: Motor de distorção facial por malha triangular (`88` triângulos sobre MediaPipe FaceMesh) e máscaras AR.
- `public/vj.html`: Painel de controle VJ (`/vj`) com interface Bento Grid estilo Nothing OS (atos, paletas, câmeras reais, mesclagem, efeitos visuais/faciais, motor do Kinect, playlist/controles do YouTube, **Resetar Tudo** e ajustes finos até `255%` e `6.0x`).
- `public/arte.html`: Mural de desejos e lousa de desenho ao vivo (`/arte`) com botão **Limpar Lousa**.
- `public/qr.html`: Gerador local de QR Codes (`/qr`) para acesso rápido na rede sem internet.
- `kinect/bridge.py`: Ponte Python para Kinect v1 via `libfreenect_sync.dylib` (Depth + Depth-Cam fallback + motor auto-seguir vertical + auto-reconexão).
- `arduino/ws2812b_uno_q/ws2812b_uno_q.ino`: Sketch para fita LED `WS2812B` no **Arduino UNO** (com `BRIGHTNESS 45` seguro para USB, fader de paleta e 5 efeitos estilo NONOTAK).
- `arduino/uno_ws_bridge.py`: Ponte WebSocket → Serial para o Arduino UNO no Mac (com reabertura automática da porta serial).
- `start.sh` / `restart.sh` / `stop.sh`: Scripts para subir (incluindo `--sem-kinect`), reiniciar e encerrar todos os serviços juntos.

---

## Como rodar pelo terminal

### 1. Instalar dependências (primeira vez)
```bash
npm install
.venv/bin/python -m pip install -r kinect/requirements.txt pyserial
```

### 2. Iniciar tudo com um comando
```bash
./start.sh
```
O `start.sh` sobe o servidor Node, inicia o **Kinect primeiro**, aguarda 3 segundos e conecta o **Arduino UNO** detectando automaticamente a porta `/dev/cu.usbmodem*`.
- Para reiniciar tudo: `./restart.sh`
- Para parar tudo: `./stop.sh` (a aba do navegador continua rodando o cache local até ser fechada ou recarregada com `Cmd+R`).

### 3. Abrir nas telas
- **Projeção (MacBook / Projetor):** `http://localhost:3000/` (clique na tela para liberar áudio/microfone e tela cheia).
- **QR Codes locais (Offline):** `http://localhost:3000/qr` (gera QR Codes locais para `/arte` e `/vj`).
- **Painel VJ (Tablet 1):** `http://<IP-DO-MAC>:3000/vj`
- **Mural dos Amigos (Tablet 2):** `http://<IP-DO-MAC>:3000/arte`

### 4. Modo 100% Offline (Fazenda / Sem Internet)
Todas as bibliotecas (`p5.js`, `@mediapipe/face_mesh` e `qrcode`) são servidas localmente em `/vendor/` e `/api/qr`, sem depender de CDNs externos.
Veja o passo a passo completo de rede local sem internet em [OFFLINE_FAZENDA.md](file:///Users/bl4k.code/Developer/feliz-ano-ovo/OFFLINE_FAZENDA.md).

---

## Aprendizados & Troubleshooting (Kinect v1 no macOS)

### 1. Erro de firmware `audios.bin` (`upload_firmware failed: -2`)
Alguns modelos de Kinect v1 exigem o arquivo `audios.bin` em `~/.libfreenect/`. Para baixar usando o script oficial do `libfreenect`:
```bash
mkdir -p ~/.libfreenect && cd /tmp && python3 /opt/homebrew/Cellar/libfreenect/0.7.5/share/fwfetcher.py ~/.libfreenect/audios.bin
```

### 2. `Isochronous transfer error: 1`, `LIBUSB_ERROR_OTHER` ou `LIBUSB_ERROR_NO_DEVICE`
- **Portas USB separadas:** Nunca ligue o Kinect no mesmo hub USB-C que o Arduino UNO ou outros periféricos. O Kinect consome banda isócrona contínua e cai se dividir o barramento. Use-o **sozinho** em uma porta USB-C do MacBook (de preferência com adaptador USB-C → USB-A direto).
- **Alívio de tensão no cabo:** O cabo do Kinect é pesado e qualquer toque no hub USB-C derruba a conexão (`USB camera marked dead`). Apoie o adaptador na mesa e prenda o cabo com fita para não fazer alavanca.
- **Fonte 12V obrigatória:** O USB alimenta só o acelerômetro; os sensores de câmera e o motor só funcionam com a fonte 12V na tomada (LED verde aceso na frente do Kinect).
- **Como recuperar se cair:** Rode `./stop.sh`, desplugue e plugue o cabo USB do Kinect e rode `./start.sh`.

### 3. Câmera RGB do Kinect (`Stream 70`) no macOS
- Se o hub USB-C não aguentar `RGB + Depth` simultaneamente, o `kinect/bridge.py` gera automaticamente a imagem da própria câmera de profundidade (**Depth-Cam**) em `120x90`, mantendo o slider **Kinect Real**, o **Recorte de Fundo** e os **17 modos de mesclagem** funcionando.
- A projeção combina **Kinect + Webcam** ao mesmo tempo: mesmo se o Kinect desconectar, a Webcam mantém a detecção de movimento ativa sem travar a festa.

### 4. Motor do Kinect
- O motor do Kinect v1 inclina apenas na **vertical** (`-25°` a `+25°`).
- O `bridge.py` aplica zona morta e intervalo mínimo de `0,65s` entre comandos para proteger as engrenagens. Pelo `/vj`, é possível ligar/desligar o **Auto-Seguir**, ajustar o ângulo manualmente no slider ou clicar em **`0°`** para centralizar.
