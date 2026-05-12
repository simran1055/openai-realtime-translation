'use client';

import { useRef, useState, useCallback, useEffect } from 'react';
import type { Socket } from 'socket.io-client';

const SAMPLE_RATE = 24_000;

/** Decode base64 PCM16 → Float32Array for Web Audio playback. */
function decodePCM16(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const pcm16 = new Int16Array(bytes.buffer);
  const f32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) f32[i] = pcm16[i] / 32768;
  return f32;
}

/** Encode ArrayBuffer → base64 string for Socket.IO transmission. */
function encodeBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function useAudioStream(
  socket: Socket | null,
  onIncomingAudio: (speakerId: string) => void
) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const muteRef = useRef(false);
  // Always holds the latest socket so the worklet handler reads it dynamically
  const socketLatestRef = useRef<Socket | null>(socket);

  const [muted, setMuted] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);

  // Keep muteRef in sync so the worklet message handler always sees latest value
  useEffect(() => { muteRef.current = muted; }, [muted]);
  // Keep socketLatestRef current so worklet onmessage always sees the live socket
  useEffect(() => { socketLatestRef.current = socket; }, [socket]);

  // Listen for incoming translated audio
  useEffect(() => {
    if (!socket) return;
    const handler = ({ speakerId, audio }: { speakerId: string; audio: string }) => {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();

      onIncomingAudio(speakerId);

      const f32 = decodePCM16(audio) as Float32Array<ArrayBuffer>;
      const buf = ctx.createBuffer(1, f32.length, SAMPLE_RATE);
      buf.copyToChannel(f32, 0);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);

      // Schedule contiguously to avoid gaps between chunks
      const startAt = Math.max(ctx.currentTime + 0.04, nextPlayTimeRef.current);
      src.start(startAt);
      nextPlayTimeRef.current = startAt + buf.duration;
    };

    socket.on('audio:receive', handler);
    return () => { socket.off('audio:receive', handler); };
  }, [socket, onIncomingAudio]);

  const startMic = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      audioCtxRef.current = ctx;
      await ctx.audioWorklet.addModule('/audio-processor.js');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: SAMPLE_RATE,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;
      setHasPermission(true);

      const source = ctx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(ctx, 'audio-processor');
      workletRef.current = worklet;

      worklet.port.onmessage = ({
        data,
      }: MessageEvent<{ type: string; buffer: ArrayBuffer }>) => {
        // Read socketLatestRef.current at call time — not the stale closure value
        if (data.type !== 'chunk' || muteRef.current || !socketLatestRef.current) return;
        socketLatestRef.current.emit('audio:send', { audio: encodeBase64(data.buffer) });
      };

      source.connect(worklet);
      // connect to destination keeps the worklet graph alive in some browsers
      worklet.connect(ctx.destination);
    } catch (err) {
      console.error('[mic]', err);
      setHasPermission(false);
    }
  }, []); // no socket dependency — reads ref at call time

  const stopMic = useCallback(() => {
    workletRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  return { startMic, stopMic, toggleMute, muted, hasPermission };
}
