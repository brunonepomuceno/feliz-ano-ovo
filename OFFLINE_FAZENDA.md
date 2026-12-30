# Guia 100% Offline na Fazenda — Ecos da Virada

Este guia garante que toda a instalação visual funcione **sem nenhuma conexão com a internet** (ideal para sítio/fazenda).

---

## 1. Checklist Antes de Sair de Casa (Com Internet)
Antes de ir para a fazenda, garanta que as dependências já estão instaladas localmente na pasta do projeto:

```bash
npm install
.venv/bin/python -m pip install -r kinect/requirements.txt pyserial
```

> **Por que isso importa?** O servidor local já entrega `p5.js`, `@mediapipe/face_mesh` e a geração de QR Codes (`/vendor/` e `/api/qr`) direto do `node_modules/`. **Nenhuma biblioteca externa é baixada da internet durante a festa.**

---

## 2. Como Criar a Rede Wi-Fi Local Sem Internet (Escolha 1 opção)

### Opção A — Roteador Wi-Fi comum sem cabo de internet *(Mais recomendada)*
1. Leve qualquer roteador Wi-Fi e ligue apenas na tomada (não precisa de cabo de internet na porta WAN).
2. Conecte o **MacBook**, o **iPad** e o **Android** no Wi-Fi desse roteador.
3. O roteador distribui IPs locais (`192.168.x.x`) automaticamente.

### Opção B — Hotspot de um celular (mesmo sem sinal 4G/5G)
1. Ative o **Ponto de Acesso / Roteador Wi-Fi** em um celular (mesmo sem torre de operadora na fazenda, o Wi-Fi local funciona).
2. Conecte o **MacBook** e os **tablets** nesse Wi-Fi.

### Opção C — Wi-Fi criado pelo próprio MacBook
1. No macOS, vá em **Ajustes do Sistema → Geral → Compartilhamento → Compartilhamento de Internet**.
2. Marque para compartilhar para **Wi-Fi**, defina nome e senha da rede e ative.
3. Conecte o **iPad** e o **Android** direto no Wi-Fi do MacBook.

---

## 3. Subindo o Sistema no Local
1. Ligue o **Projetor** (HDMI/USB-C), o **Kinect** (em uma porta USB-C exclusiva + fonte 12V na tomada) e o **Arduino UNO** (em outra porta USB do Mac + fonte 5V da fita LED).
2. No terminal, dentro da pasta `feliz-ano-ovo`, rode:
   ```bash
   ./start.sh
   ```
3. Abra no navegador do MacBook:
   * **Projeção (jogar para o projetor):** `http://localhost:3000/` *(clique na tela para liberar áudio/microfone e tela cheia)*.
   * **QR Codes para os amigos:** `http://localhost:3000/qr`

---

## 4. Conectando os Tablets e Celulares dos Amigos
* Abra **`http://localhost:3000/qr`** no MacBook e deixe seus amigos apontarem a câmera do celular/tablet para o QR Code do **Mural dos Amigos (`/arte`)**.
* Use o QR Code do **Painel VJ (`/vj`)** no seu tablet (iPad ou Android) para controlar tudo sem fio.
* *(Dica: Se o IP do Mac mudar depois de trocar de Wi-Fi, basta recarregar `/qr` ou olhar o IP novo impresso no terminal do `./start.sh`.)*

---

## 5. Dicas Rápidas de Emergência na Hora da Festa
* **Reiniciar tudo de uma vez:** `./restart.sh`
* **Parar tudo:** `./stop.sh`
* **Kinect desconectou no meio da festa?** Não precisa parar a festa: a **Webcam** do MacBook mantém a detecção de movimento funcionando automaticamente. Se quiser tentar reconectar o Kinect, rode `./stop.sh`, desplugue/plugue o USB do Kinect e rode `./start.sh`.
* **Botão "Explosão 00:00!" sem som?** Lembre-se de clicar na tela da projeção (`http://localhost:3000/`) pelo menos uma vez ao abrir para o navegador liberar o áudio.
