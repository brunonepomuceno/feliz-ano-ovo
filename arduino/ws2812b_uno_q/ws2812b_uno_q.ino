/*
  Controlador de Fita LED WS2812B — Ecos da Virada
  Compativel com Arduino UNO Q (lado MCU) ou qualquer Arduino via Serial (115200
  baud).

  Protocolo Serial simples (1 linha por comando):
    E:<act>,<palette_idx>,<energy_0_255>   -> Atualiza estado/energia (ex:
  E:2,0,180) B:<r>,<g>,<b>                           -> Dispara explosao/flash
  (ex: B:255,209,102)

  IMPORTANTE (Hardware):
    - Alimente a fita WS2812B com fonte externa de 5V (nao puxe energia alta do
  pino 5V da placa).
    - Conecte o GND da fonte 5V junto com o GND do Arduino.
    - Use um resistor de 330~470 ohms entre o pino DATA_PIN e a entrada DIN da
  fita.
*/

#include <Adafruit_NeoPixel.h>

#define DATA_PIN 6
#define NUM_LEDS 36    // Ajuste para a quantidade real da sua fita
#define BRIGHTNESS 255 // 0..255

Adafruit_NeoPixel strip(NUM_LEDS, DATA_PIN, NEO_GRB + NEO_KHZ800);

int currentAct = 1;
int currentPalette = 0; // 0: dourado, 1: neon, 2: aurora, 3: fogo
int currentEnergy = 80;
int kinectPos = 128;    // 0..255 (esquerda -> direita)
int kinectEnergy = 0;   // 0..255
int burstFrames = 0;
uint8_t burstR = 255, burstG = 209, burstB = 102;
String serialBuf = "";
unsigned long lastFrame = 0;

void getPaletteColor(int pal, int idx, uint8_t &r, uint8_t &g, uint8_t &b) {
  if (pal == 0) { // dourado
    uint8_t cols[3][3] = {{255, 209, 102}, {247, 127, 0}, {255, 243, 176}};
    int c = idx % 3;
    r = cols[c][0];
    g = cols[c][1];
    b = cols[c][2];
  } else if (pal == 1) { // neon
    uint8_t cols[3][3] = {{0, 245, 212}, {241, 91, 181}, {155, 93, 229}};
    int c = idx % 3;
    r = cols[c][0];
    g = cols[c][1];
    b = cols[c][2];
  } else if (pal == 2) { // aurora
    uint8_t cols[3][3] = {{100, 223, 223}, {128, 255, 219}, {94, 96, 206}};
    int c = idx % 3;
    r = cols[c][0];
    g = cols[c][1];
    b = cols[c][2];
  } else { // fogo
    uint8_t cols[3][3] = {{255, 77, 109}, {255, 183, 3}, {251, 133, 0}};
    int c = idx % 3;
    r = cols[c][0];
    g = cols[c][1];
    b = cols[c][2];
  }
}

void parseCommand(const String &cmd) {
  if (cmd.startsWith("E:")) {
    int p1 = cmd.indexOf(',');
    int p2 = cmd.indexOf(',', p1 + 1);
    if (p1 > 0 && p2 > p1) {
      currentAct = cmd.substring(2, p1).toInt();
      currentPalette = cmd.substring(p1 + 1, p2).toInt();
      currentEnergy = constrain(cmd.substring(p2 + 1).toInt(), 0, 255);
    }
  } else if (cmd.startsWith("K:")) {
    int p1 = cmd.indexOf(',');
    if (p1 > 0) {
      kinectPos = constrain(cmd.substring(2, p1).toInt(), 0, 255);
      kinectEnergy = constrain(cmd.substring(p1 + 1).toInt(), 0, 255);
    }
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
      if (serialBuf.length() > 0)
        parseCommand(serialBuf);
      serialBuf = "";
    } else {
      serialBuf += c;
    }
  }

  if (millis() - lastFrame < 25)
    return; // ~40 FPS
  lastFrame = millis();

  if (burstFrames > 0) {
    float fade = burstFrames / 95.0;
    for (int i = 0; i < NUM_LEDS; i++) {
      if (burstFrames > 82) {
        strip.setPixelColor(i, strip.Color(255, 255, 255));
      } else if (random(10) < 3) {
        strip.setPixelColor(i, strip.Color(255 * fade, 255 * fade, 255 * fade));
      } else {
        strip.setPixelColor(
            i, strip.Color(burstR * fade * 0.7, burstG * fade * 0.7, burstB * fade * 0.7));
      }
    }
    strip.show();
    burstFrames--;
    return;
  }

  static uint16_t step = 0;
  step++;

  if (currentAct == 2) {
    // Festa: barra de energia reativa ao grave
    int lit = map(currentEnergy, 0, 255, 4, NUM_LEDS);
    for (int i = 0; i < NUM_LEDS; i++) {
      if (i < lit) {
        uint8_t r, g, b;
        getPaletteColor(currentPalette, (i / 6) + (step / 10), r, g, b);
        strip.setPixelColor(i, strip.Color(r, g, b));
      } else {
        strip.setPixelColor(i, 0);
      }
    }
  } else {
    // Atos 1, 3, 4: onda suave + ponto de luz seguindo a pessoa no Kinect
    int targetLed = map(kinectPos, 0, 255, 0, NUM_LEDS - 1);
    for (int i = 0; i < NUM_LEDS; i++) {
      uint8_t r, g, b;
      getPaletteColor(currentPalette, (i / 10), r, g, b);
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
