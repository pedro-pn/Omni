// Ponte PCM 16 kHz / s16le. O servidor e o codec usam quadros de 60 ms (960 amostras a 16 kHz).
// O contexto de áudio pode rodar em outra taxa (o iPhone usa a do aparelho, em geral 48 kHz; 02/12/2026):
// o microfone é reduzido para 16 kHz (média de cada intervalo) e a voz recebida é esticada até a taxa
// do contexto (interpolação). Com o contexto a 16 kHz, o passo é 1 e nada muda.
const TAXA_DA_LINHA = 16000;

class OmniAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.muted = false;
    // Amostras do contexto por amostra da linha (`sampleRate` é a taxa do contexto).
    this.passo = sampleRate / TAXA_DA_LINHA;
    this.capture = new Int16Array(960);
    this.captureIndex = 0;
    this.soma = 0;
    this.contadas = 0;
    this.acumulado = 0;
    this.queue = new Float32Array(16000);
    this.writeIndex = 0;
    this.readIndex = 0;
    this.available = 0;
    this.posicao = 0; // entre readIndex e o seguinte, de 0 a 1
    this.playing = false;
    this.gain = 0;
    // Dois quadros absorvem pequenas variações na chegada dos pacotes.
    this.prebuffer = 1920;
    this.fadeSamples = 80; // 5 ms a 16 kHz para evitar estalos nas bordas.
    this.port.onmessage = ({data}) => {
      if (data.type === 'mute') { this.muted = data.value; return; }
      if (data.type === 'reset') {
        this.available = this.readIndex = this.writeIndex = this.captureIndex = 0;
        this.soma = this.contadas = this.acumulado = this.posicao = 0;
        this.playing = false; this.gain = 0;
        return;
      }
      if (data.type !== 'audio') return;
      const view = new DataView(data.buffer);
      for (let i = 0; i < view.byteLength / 2; i++) {
        if (this.available === this.queue.length) { this.readIndex = (this.readIndex + 1) % this.queue.length; this.available--; }
        this.queue[this.writeIndex] = view.getInt16(2 * i, true) / 32768;
        this.writeIndex = (this.writeIndex + 1) % this.queue.length;
        this.available++;
      }
    };
  }

  /** Uma amostra a 16 kHz pronta: entra no quadro e, com 960, vai para o servidor. */
  capturar(sample) {
    this.capture[this.captureIndex++] = sample * 32768;
    if (this.captureIndex === 960) {
      const buffer = new ArrayBuffer(1920);
      const view = new DataView(buffer);
      for (let j = 0; j < 960; j++) view.setInt16(2*j, this.capture[j], true);
      this.port.postMessage(buffer, [buffer]); this.captureIndex = 0;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    const output = outputs[0]?.[0];
    if (!output) return true;
    if (!this.playing && this.available >= this.prebuffer) this.playing = true;
    for (let i = 0; i < output.length; i++) {
      // Microfone: média das amostras do contexto que cabem em uma da linha.
      this.soma += this.muted ? 0 : Math.max(-1, Math.min(input?.[i] ?? 0, 32767 / 32768));
      this.contadas++;
      this.acumulado++;
      if (this.acumulado >= this.passo) {
        this.capturar(this.soma / this.contadas);
        this.acumulado -= this.passo;
        this.soma = 0;
        this.contadas = 0;
      }
      // Voz recebida: interpolação entre a amostra atual da linha e a seguinte.
      output[i] = 0;
      if (this.playing && this.available) {
        const target = Math.min(1, this.available / this.fadeSamples);
        this.gain = Math.min(target, this.gain + 1 / (this.fadeSamples * this.passo));
        const atual = this.queue[this.readIndex];
        const seguinte = this.available > 1 ? this.queue[(this.readIndex + 1) % this.queue.length] : atual;
        output[i] = (atual + (seguinte - atual) * this.posicao) * this.gain;
        this.posicao += 1 / this.passo;
        while (this.posicao >= 1 && this.available) {
          this.posicao -= 1;
          this.readIndex = (this.readIndex + 1) % this.queue.length; this.available--;
        }
      }
      if (!this.available) { this.playing = false; this.gain = 0; this.posicao = 0; }
    }
    return true;
  }
}
registerProcessor('omni-audio', OmniAudio);
