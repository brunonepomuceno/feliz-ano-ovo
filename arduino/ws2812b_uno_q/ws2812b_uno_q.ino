/*
  Controlador de Fita LED WS2812B — Ecos da Virada
  Compativel com Arduino UNO via USB Serial (115200 baud).
  Inclui fader suave na troca de paleta de cores e efeitos estilo NONOTAK (_DUAL).

  Protocolo Serial (1 linha por comando):
    E:<act>,<palette_idx>,<energy_0_255>   -> Atualiza ato, paleta e energia do grave
    K:<pos_0_255>,<energy_0_255>           -> Posicao horizontal e energia do Kinect
    L:<led_effect_0_5>                     -> Efeito exclusivo dos LEDs (0: Padrao, 1..5: NONOTAK)
    B:<r>,<g>,<b>                           -> Dispara explosao/flash
*/

#include <Adafruit_NeoPixel.h>

#define DATA_PIN 6
#define NUM_LEDS 60
#define BRIGHTNESS 45 // Limitado para rodar seguro direto na USB do Mac sem fonte externa

Adafruit_NeoPixel strip(NUM_LEDS, DATA_PIN, NEO_GRB + NEO_KHZ800);

int currentAct = 1;
int currentPalette = 0; // 0: dourado, 1: neon, 2: aurora, 3: fogo
int currentEnergy = 80;
int kinectPos = 128;
int kinectEnergy = 0;
int ledEffect = 0; // 0: Padrao, 1: DUAL Sweep, 2: Strobe Cinetico, 3: Scanner, 4: Pulso Central, 5: Flicker Industrial
int burstFrames = 0;
uint8_t burstR = 255, burstG = 209, burstB = 102;
String serialBuf = "";
unsigned long lastFrame = 0;

// Paletas alvo e cores interpoladas para fader suave
const uint8_t PALETTES[4][3][3] = {
  {{255, 209, 102}, {247, 127, 0}, {255, 243, 176}}, // 0: dourado
  {{0, 245, 212},   {241, 91, 181}, {155, 93, 229}}, // 1: neon
  {{100, 223, 223}, {128, 255, 219}, {94, 96, 206}}, // 2: aurora
  {{255, 77, 109},  {255, 183, 3},   {251, 133, 0}}  // 3: fogo
};

float currR[3] = {255, 247, 255};
float currG[3] = {209, 127, 243};
float currB[3] = {102, 0,   176};

void updatePaletteFade() {
  int p = constrain(currentPalette, 0, 3);
  const float speed = 0.08; // Fader suave a cada frame (~0.6s)
  for (int c = 0; c < 3; c++) {
    currR[c] += (PALETTES[p][c][0] - currR[c]) * speed;
    currG[c] += (PALETTES[p][c][1] - currG[c]) * speed;
    currB[c] += (PALETTES[p][c][2] - currB[c]) * speed;
  }
}

void getFadedColor(int idx, uint8_t &r, uint8_t &g, uint8_t &b) {
  int c = abs(idx) % 3;
  r = (uint8_t)constrain(currR[c], 0, 255);
  g = (uint8_t)constrain(currG[c], 0, 255);
  b = (uint8_t)constrain(currB[c], 0, 255);
}

void parseCommand(const String &cmd) {
  if (cmd.startsWith("E:")) {
    int p1 = cmd.indexOf(',');
    int p2 = cmd.indexOf(',', p1 + 1);
    if (p1 > 0 && p2 > p1) {
      currentAct = cmd.substring(2, p1).toInt();
      currentPalette = constrain(cmd.substring(p1 + 1, p2).toInt(), 0, 3);
      currentEnergy = constrain(cmd.substring(p2 + 1).toInt(), 0, 255);
    }
  } else if (cmd.startsWith("K:")) {
    int p1 = cmd.indexOf(',');
    if (p1 > 0) {
      kinectPos = constrain(cmd.substring(2, p1).toInt(), 0, 255);
      kinectEnergy = constrain(cmd.substring(p1 + 1).toInt(), 0, 255);
    }
  } else if (cmd.startsWith("L:")) {
    ledEffect = constrain(cmd.substring(2).toInt(), 0, 5);
  } else if (cmd.startsWith("B:")) {
    int p1 = cmd.indexOf(',');
    int p2 = cmd.indexOf(',', p1 + 1);
    if (p1 > 0 && p2 > p1) {
      burstR = cmd.substring(2, p1).toInt();
      burstG = cmd.substring(p1 + 1, p2).toInt();
      burstB = cmd.substring(p2 + 1).toInt();
      burstFrames = 95;
    }
  }
}

void setup() {
  Serial.begin(115200);
  strip.begin();
  strip.setBrightness(BRIGHTNESS);
  strip.show();
}

void loop() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      serialBuf.trim();
      if (serialBuf.length() > 0) parseCommand(serialBuf);
      serialBuf = "";
    } else {
      serialBuf += c;
    }
  }

  if (millis() - lastFrame < 25) return; // ~40 FPS
  lastFrame = millis();

  updatePaletteFade();

  if (burstFrames > 0) {
    float fade = burstFrames / 95.0;
    for (int i = 0; i < NUM_LEDS; i++) {
      if (burstFrames > 82) {
        strip.setPixelColor(i, strip.Color(255, 255, 255));
      } else if (random(10) < 3) {
        strip.setPixelColor(i, strip.Color(255 * fade, 255 * fade, 255 * fade));
      } else {
        strip.setPixelColor(i, strip.Color(burstR * fade * 0.7, burstG * fade * 0.7, burstB * fade * 0.7));
      }
    }
    strip.show();
    burstFrames--;
    return;
  }

  static uint16_t step = 0;
  static float scanPos = 0;
  static int scanDir = 1;
  step++;

  if (ledEffect == 1) {
    // NONOTAK 1: DUAL Laser Sweep (dois feixes opostos cortando o escuro)
    float speed = 0.8 + (currentEnergy / 110.0);
    float p1 = fmod(step * speed, (float)NUM_LEDS);
    float p2 = (NUM_LEDS - 1) - p1;
    for (int i = 0; i < NUM_LEDS; i++) {
      float d1 = fabs(i - p1);
      float d2 = fabs(i - p2);
      if (d1 < 3.0 || d2 < 3.0) {
        float inten = max(d1 < 3.0 ? (1.0 - d1 / 3.0) : 0.0, d2 < 3.0 ? (1.0 - d2 / 3.0) : 0.0);
        uint8_t r, g, b;
        getFadedColor((d1 < d2) ? 0 : 1, r, g, b);
        if (d1 < 1.0 || d2 < 1.0) { r = 255; g = 255; b = 255; }
        strip.setPixelColor(i, strip.Color(r * inten, g * inten, b * inten));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
  } else if (ledEffect == 2) {
    // NONOTAK 2: Strobe Cinetico (blocos geometricos alternando no grave)
    bool flashOn = (step % (currentEnergy > 140 ? 2 : 4)) == 0;
    int block = (step / 4) % 4;
    int segSize = max(1, NUM_LEDS / 4);
    for (int i = 0; i < NUM_LEDS; i++) {
      int seg = i / segSize;
      if (flashOn && (seg == block || currentEnergy > 190)) {
        uint8_t r, g, b;
        getFadedColor(seg, r, g, b);
        if (currentEnergy > 200) { r = 255; g = 255; b = 255; }
        strip.setPixelColor(i, strip.Color(r, g, b));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
  } else if (ledEffect == 3) {
    // NONOTAK 3: Scanner / Radar (feixe mecanico com rastro exponencial)
    float speed = 0.7 + (currentEnergy / 120.0);
    scanPos += scanDir * speed;
    if (scanPos >= NUM_LEDS - 1) { scanPos = NUM_LEDS - 1; scanDir = -1; }
    if (scanPos <= 0) { scanPos = 0; scanDir = 1; }
    for (int i = 0; i < NUM_LEDS; i++) {
      uint32_t prev = strip.getPixelColor(i);
      uint8_t pr = ((prev >> 16) & 0xFF) * 0.72;
      uint8_t pg = ((prev >> 8) & 0xFF) * 0.72;
      uint8_t pb = (prev & 0xFF) * 0.72;
      if (fabs(i - scanPos) < 1.8) {
        uint8_t r, g, b;
        getFadedColor(0, r, g, b);
        pr = max(pr, (uint8_t)255); pg = max(pg, (uint8_t)255); pb = max(pb, (uint8_t)255);
      }
      strip.setPixelColor(i, strip.Color(pr, pg, pb));
    }
  } else if (ledEffect == 4) {
    // NONOTAK 4: Pulso Central Split (ondas simetricas do centro para fora)
    int half = NUM_LEDS / 2;
    float wavePos = fmod(step * (0.6 + currentEnergy / 150.0), (float)half);
    for (int i = 0; i < NUM_LEDS; i++) {
      float dCenter = fabs(i - half);
      float dWave = fabs(dCenter - wavePos);
      if (dWave < 4.0) {
        float inten = 1.0 - (dWave / 4.0);
        uint8_t r, g, b;
        getFadedColor((int)(dCenter / 6), r, g, b);
        strip.setPixelColor(i, strip.Color(r * inten, g * inten, b * inten));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
  } else if (ledEffect == 5) {
    // NONOTAK 5: Flicker Industrial (cintilacao de arco eletrico em segmentos)
    int segSize = max(2, NUM_LEDS / 8);
    for (int s = 0; s < NUM_LEDS; s += segSize) {
      bool lit = random(100) < (15 + currentEnergy / 4);
      uint8_t r = 0, g = 0, b = 0;
      if (lit) {
        if (random(10) < 4) { r = 255; g = 255; b = 255; }
        else { getFadedColor(s / segSize, r, g, b); }
      }
      for (int i = s; i < min(NUM_LEDS, s + segSize); i++) {
        strip.setPixelColor(i, strip.Color(r, g, b));
      }
    }
  } else if (currentAct == 2) {
    // Padrao Festa: medidor de grave com paleta suavizada
    int lit = map(currentEnergy, 0, 255, 4, NUM_LEDS);
    for (int i = 0; i < NUM_LEDS; i++) {
      if (i < lit) {
        uint8_t r, g, b;
        getFadedColor((i / 6) + (step / 10), r, g, b);
        strip.setPixelColor(i, strip.Color(r, g, b));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
  } else {
    // Padrao Atos 1, 3, 4..: onda suave com fader de paleta + ponto Kinect
    int targetLed = map(kinectPos, 0, 255, 0, NUM_LEDS - 1);
    for (int i = 0; i < NUM_LEDS; i++) {
      uint8_t r, g, b;
      getFadedColor(i / 10, r, g, b);
      float wave = (sin((i * 0.25) + (step * 0.08)) + 1.0) * 0.5;
      float scale = 0.18 + 0.72 * wave * (0.4 + currentEnergy / 420.0);

      if (kinectEnergy > 15) {
        int dist = abs(i - targetLed);
        if (dist < 6) {
          float boost = (1.0 - dist / 6.0) * (kinectEnergy / 255.0);
          scale = min(1.0f, scale + boost);
        }
      }
      strip.setPixelColor(i, strip.Color(r * scale, g * scale, b * scale));
    }
  }

  strip.show();
}
