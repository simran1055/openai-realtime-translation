import WebSocket from 'ws';

type AudioCallback = (base64PCM16: string) => void;

const MAX_PENDING = 50;
const BACKOFF_CAP_MS = 30_000;

export class TranslationWorker {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private audioCallback: AudioCallback | null = null;
  private pending: string[] = [];

  constructor(private readonly targetLanguage: string) {
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;

    this.ws = new WebSocket(
      'wss://api.openai.com/v1/realtime/translations?model=gpt-realtime-translate',
      { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } }
    );

    this.ws.once('open', () => {
      this.reconnectAttempts = 0;
      this.ws!.send(
        JSON.stringify({
          type: 'session.update',
          session: { audio: { output: { language: this.targetLanguage } } },
        })
      );
      for (const chunk of this.pending) this.sendNow(chunk);
      this.pending = [];
    });

    this.ws.on('message', (data) => {
      try {
        const event = JSON.parse(data.toString()) as {
          type: string;
          delta?: string;
        };
        if (event.type === 'session.output_audio.delta' && event.delta) {
          this.audioCallback?.(event.delta);
        }
      } catch { /* ignore malformed frames */ }
    });

    this.ws.on('close', () => {
      if (!this.closed) this.scheduleReconnect();
    });

    this.ws.on('error', (err) => {
      console.error(`[TranslationWorker:${this.targetLanguage}]`, err.message);
      this.ws?.terminate();
    });
  }

  private scheduleReconnect(): void {
    const delay = Math.min(500 * 2 ** this.reconnectAttempts, BACKOFF_CAP_MS);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private sendNow(base64PCM16: string): void {
    this.ws?.send(
      JSON.stringify({
        type: 'session.input_audio_buffer.append',
        audio: base64PCM16,
      })
    );
  }

  sendAudio(base64PCM16: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendNow(base64PCM16);
    } else if (this.pending.length < MAX_PENDING) {
      this.pending.push(base64PCM16);
    }
  }

  onTranslatedAudio(callback: AudioCallback): void {
    this.audioCallback = callback;
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
