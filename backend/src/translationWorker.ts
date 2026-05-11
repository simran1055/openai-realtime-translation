import WebSocket from "ws";

export class TranslationWorker {
  private ws: WebSocket;

  constructor(language: string) {
    this.ws = new WebSocket(
      `wss://api.openai.com/v1/realtime/translations?model=gpt-realtime-translate`,
      {
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
      }
    );

    this.ws.on("open", () => {
      this.ws.send(
        JSON.stringify({
          type: "session.update",
          session: {
            audio: {
              output: {
                language,
              },
            },
          },
        })
      );
    });
  }

  sendAudio(base64Audio: string) {
    this.ws.send(
      JSON.stringify({
        type: "session.input_audio_buffer.append",
        audio: base64Audio,
      })
    );
  }

  onTranslatedAudio(callback: Function) {
    this.ws.on("message", (data) => {
      const event = JSON.parse(data.toString());

      if (event.type === "session.output_audio.delta") {
        callback(event.delta);
      }
    });
  }
}