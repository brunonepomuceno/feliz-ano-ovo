# Como transformei um Kinect velho, um Arduino e dois tablets em uma instalação visual offline para o Ano Novo

**A arquitetura, os perrengues reais de hardware e as decisões práticas para fazer projeção, som e luz conversarem em uma fazenda sem sinal.**

Faltavam menos de 36 horas para a virada do ano quando olhei para a mesa e vi um Kinect de Xbox 360, um Arduino UNO, uma fita de LED WS2812B e dois tablets (um Android e um iPad). A ideia parecia simples: fazer uma intervenção visual com projeção para os amigos.

O detalhe é que a festa seria em uma fazenda sem internet, e eu ainda não sabia que o cabo do Kinect derrubaria o barramento USB do MacBook ao menor esbarrão.

Se você já tentou juntar hardware antigo, código em tempo real e festa com amigos, sabe que a teoria do laboratório dura até o primeiro cabo soltar. Aqui vai o relato real do que funcionou, do que quebrou às 22h da véspera e de como a arquitetura sobreviveu à virada.

---

## Por que fugi de ferramentas fechadas e montei uma stack web local

A primeira tentação para projeção interativa é abrir o TouchDesigner. Ele tem versão gratuita (Non-Commercial, limitada a 1280x1280), mas é código fechado e visual por nós, e eu queria software livre que desse para editar direto no terminal entre uma música e outra.

A saída foi montar um núcleo bem simples:
* **Servidor central em Node.js** (Express + WebSockets) rodando no MacBook [1].
* **Projeção em p5.js** em tela cheia no navegador, recebendo comandos em tempo real.
* **Tablets via navegador puro**: um virou meu painel de VJ (`/vj`, estilizado no esquema visual do Nothing OS) e o outro virou lousa de desejos e desenho ao vivo para os amigos (`/arte`).

*Tá, mas por que WebSocket e navegador em vez de instalar um app nos tablets?* Porque eu tinha um iPad e um Android na mesa. Com WebSocket na rede local, ninguém instala nada, basta apontar a câmera para um QR Code e desenhar com o dedo direto na parede.

*(Sugestão de imagem 1: Diagrama simples mostrando o MacBook no centro ligado ao Projetor, Kinect e Arduino UNO via USB, e os dois tablets conectados ao servidor via Wi-Fi local.)*

---

## O perrengue do Kinect v1 no macOS (e por que a Webcam salvou a noite)

O Kinect antigo (Xbox 360) é ótimo para festas no escuro porque o sensor de profundidade usa infravermelho, então ele enxerga silhuetas mesmo com a luz apagada. Na teoria, parecia perfeito.

Na prática, o `libfreenect` (driver open-source) travou logo na largada pedindo o firmware `audios.bin` (`upload_firmware failed: -2`) [2]. Só depois de extrair o arquivo com o script `fwfetcher.py` do próprio pacote é que o sensor abriu.

Aí veio o segundo golpe: `Isochronous transfer error: 1` e `LIBUSB_ERROR_OTHER`.

*Mas Bruno, o que é transferência isócrona?* É o modo USB que reserva banda contínua para vídeo em tempo real sem esperar confirmação de pacote. O Kinect v1 tenta mandar câmera RGB (`Stream 70`) e profundidade (`Stream 80`) ao mesmo tempo, e um hub USB-C barato (ou compartilhado com outro dispositivo) simplesmente engasga e derruba a conexão.

A solução teve três camadas:
1. **Separar as portas físicas:** deixar o Kinect sozinho em uma porta USB-C do MacBook e prender o cabo na mesa com fita para não fazer alavanca.
2. **Cortar o tráfego pela metade:** o script em Python (`kinect/bridge.py`) lê apenas o mapa de profundidade (`32x24`) por padrão, e quando a câmera RGB falha na USB, gera uma imagem de visão de profundidade (`120x90`) a partir do próprio sensor IR.
3. **Fusão simultânea com a Webcam:** em vez de depender só do Kinect, a projeção combina os dados do Kinect e da Webcam ao mesmo tempo. Se o Kinect cair no meio da festa (e ele caiu algumas vezes), a Webcam segura a detecção de movimento sem congelar a tela.

Para fechar, aproveitei o motor interno do Kinect v1 (`freenect_sync_set_tilt_degs`) para inclinar o sensor automaticamente na vertical conforme as pessoas se mexiam. Como o motor só vai de `-27°` a `+27°` (ele não gira para os lados) e chamar o comando rápido demais desgasta as engrenagens, travei o movimento em passos de no máximo `5°` com intervalo mínimo de `0,65s` e adicionei um slider manual no painel `/vj`.

---

## Tirando a luz da parede com Arduino UNO e WS2812B

A ideia original era usar um Arduino UNO Q (a placa híbrida com Linux Debian e microcontrolador), mas na correria não consegui subir o código nele. Troquei para um **Arduino UNO** clássico e liguei na USB do MacBook.

E aí aprendi uma lição elétrica às 21h47 do dia 31 de dezembro: `60 LEDs` endereçáveis **WS2812B** no brilho alto (`195`) tentam puxar cerca de `2,7A` no branco máximo, enquanto a porta USB do Mac entrega perto de `500mA` [3]. Resultado: o Mac desarmou a porta USB por proteção de corrente e derrubou o Arduino (`[Errno 6] Device not configured`) junto com o Kinect.

Como eu estava sem fonte externa de 5V na fazenda, a saída de emergência foi baixar o brilho no firmware para `BRIGHTNESS 45`. No escuro da sala, o brilho reduzido ainda ilumina bem a parede e cabe com folga na corrente da USB.

Nos efeitos, além do fader suave na troca de paletas (interpolando os canais RGB a cada frame), coloquei 5 coreografias exclusivas para a fita inspiradas na instalação *DUAL* do estúdio NONOTAK [4]: feixes opostos se cruzando, strobe cinético em blocos, scanner com rastro exponencial, pulso simétrico central e flicker industrial.

---

## Mesclagem de Photoshop e deformação facial a 60 FPS

Eu não queria que a imagem da câmera ficasse jogada de qualquer jeito por cima das partículas. Em Canvas 2D no navegador, a propriedade `drawingContext.globalCompositeOperation` já implementa na GPU 17 modos de mesclagem idênticos aos do Photoshop (Normal, Multiplicação, Divisão, Sobrepor, Luz Indireta, Diferença, Exclusão, Matiz e Luminosidade) [5].

Para evitar cortes secos quando eu trocava de efeito no tablet, coloquei faders suaves (`lerp`) em tudo: na opacidade das câmeras, na troca de paletas, na transição entre atos e até entre dois modos de mesclagem diferentes.

*(Sugestão de imagem 2: Print do painel `/vj` em Bento Grid mostrando os controles de Mesclagem, Efeitos Faciais e LEDs NONOTAK.)*

Já para distorcer o rosto das pessoas na pista (estilo Snapchat e *face-replace*), usar só círculos ampliados em 2D ficou artificial. A solução foi usar os 468 pontos do **MediaPipe FaceMesh** [6] ligados por uma malha fixa de 88 triângulos (`public/face_fx.js`). Com mapeamento afim de textura em cada triângulo, a pele e os traços esticam juntos sem costuras: dá para inflar olhos e boca no ritmo do grave, transformar em malha low-poly ou trocar o rosto entre duas pessoas na frente da câmera.

---

## Modo 100% offline na fazenda (e o detalhe que quase quebrou tudo)

Quando você programa em casa com Wi-Fi rápido, esquece que colocou `<script src="https://cdn.jsdelivr.net/...">` no HTML. Na fazenda sem internet, a tela ia abrir vazia porque nem o `p5.js` nem os arquivos `.wasm` do MediaPipe iriam carregar.

Antes de viajar, movi todas as dependências (`p5.js`, `@mediapipe/face_mesh` e o gerador `qrcode`) para serem servidas localmente pelo próprio Express na rota `/vendor/`, e baixei até os áudios da contagem de `00:00!` para `public/audio/`.

Na fazenda, bastou ligar os aparelhos na mesma rede Wi-Fi local (usando o roteador sem cabo de internet ou o hotspot de um celular) e abrir `http://localhost:3000/qr` no MacBook. Os convidados só apontaram a câmera do celular para o QR Code e começaram a mandar desejos e rabiscar a projeção.

*(Nota honesta: a única peça que ainda pede internet é a camada extra de vídeos do YouTube que adicionamos depois, controlada pela API oficial `YT.Player` [7] com fader de opacidade e fila sequencial. Sem sinal, ela simplesmente fica oculta e todo o resto roda liso.)*

---

## O que fica de lição para a próxima

Se você quiser montar algo parecido em casa ou em uma festa, três cuidados economizam horas de dor de cabeça:
1. **Nunca divida o barramento USB do Kinect** com outro periférico e sempre tenha uma Webcam de backup combinada no código.
2. **Calcule a corrente dos LEDs antes:** se não tiver fonte externa de 5V, limite o `BRIGHTNESS` no código do Arduino para não desarmar a USB do notebook.
3. **Teste o projeto com o Wi-Fi desligado** antes de sair de casa. Se abrir sem erros no `localhost`, ele sobrevive a qualquer fazenda.

No fim das contas, a arquitetura mais confiável não é a mais complexa, é a que sabe falhar sem apagar a pista.

---

### Referências
1. Node.js & WebSockets (`ws`): https://github.com/websockets/ws
2. OpenKinect `libfreenect` (driver open-source para Kinect v1): https://github.com/OpenKinect/libfreenect
3. Adafruit NeoPixel Überguide (consumo de corrente em LEDs WS2812B): https://learn.adafruit.com/adafruit-neopixel-uberguide/powering-neopixels
4. NONOTAK Studio (*DUAL* installation): https://www.nonotak.com/_DUAL
5. MDN Web Docs (`CanvasRenderingContext2D.globalCompositeOperation`): https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation
6. Google MediaPipe Face Mesh: https://developers.google.com/mediapipe/solutions/vision/face_landmarker
7. YouTube IFrame Player API: https://developers.google.com/youtube/iframe_api_reference
