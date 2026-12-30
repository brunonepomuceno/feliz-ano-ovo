# Ecos da Virada — Intervenção Visual Interativa

Projeto 100% software livre e editável pelo terminal para projeção interativa de Ano Novo.

## Estrutura
- `server/index.js`: Servidor Node.js (Express + WebSockets) para projeção, tablets e LEDs.
- `public/index.html` e `public/sketch.js`: Projeção em `p5.js` (4 atos + fallback automático de Webcam).
- `public/vj.html`: Painel de controle VJ (acesse `/vj` no Android ou iPad).
- `public/arte.html`: Mural de desejos e desenho ao vivo (acesse `/arte` no outro tablet).
- `kinect/bridge.py`: Ponte Python para Kinect v1 (somente Depth / Stream 80, com auto-reconexão).
- `arduino/ws2812b_uno_q/ws2812b_uno_q.ino`: Sketch para a fita LED WS2812B.
- `arduino/uno_ws_bridge.py`: Ponte WebSocket → Serial para o Arduino UNO no Mac.

## Como rodar pelo terminal

### 1. Instalar dependências e subir o servidor
```bash
npm install
npm run dev
```
O terminal vai mostrar os links exatos da sua rede local (ex: `http://192.168.1.50:3000/vj` e `/arte`) para abrir nos tablets Android e iPadOS.

### 2. Abrir a projeção
Abra `http://localhost:3000/` no navegador do MacBook, jogue para a tela do projetor e clique para ativar o áudio e tela cheia.

### 3. Ligar o Kinect (em outro terminal)
```bash
pip3 install -r kinect/requirements.txt
python3 kinect/bridge.py
```
*(Se o Kinect desconectar ou não estiver plugado, a projeção usa a Webcam automaticamente como plano B.)*

### 4. LEDs WS2812B no Arduino UNO
1. Suba o sketch para o Arduino UNO (requer biblioteca `Adafruit_NeoPixel`).
2. Rode `.venv/bin/python arduino/uno_ws_bridge.py` (já configurado para `ws://localhost:3000` e `/dev/cu.usbmodem1401`).
