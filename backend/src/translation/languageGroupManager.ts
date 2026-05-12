import { TranslationWorker } from './translationWorker.ts';
import type { Participant } from '../types/index.ts';

// RMS energy threshold below which audio is considered silent.
// Prevents sending silent frames to OpenAI.
const RMS_THRESHOLD = 150;

interface WorkerEntry {
  worker: TranslationWorker;
  lastUsed: number;
}

const workerMap = new Map<string, WorkerEntry>();

function key(roomId: string, speakerId: string, targetLanguage: string): string {
  return `${roomId}::${speakerId}::${targetLanguage}`;
}

function isSilent(base64PCM16: string): boolean {
  const buf = Buffer.from(base64PCM16, 'base64');
  if (buf.length < 4) return true;
  const samples = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength >> 1);
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length) < RMS_THRESHOLD;
}

/**
 * Route one audio chunk from a speaker to all relevant TranslationWorkers.
 * Creates workers on demand; one per (speakerId, targetLanguage) pair.
 */
export function handleSpeakerAudio(
  roomId: string,
  speakerId: string,
  base64PCM16: string,
  roomParticipants: Participant[],
  onTranslated: (targetLanguage: string, base64PCM16: string) => void
): void {
  if (isSilent(base64PCM16)) return;

  const targetLanguages = new Set(
    roomParticipants
      .filter((p) => p.userId !== speakerId && !p.muted)
      .map((p) => p.language)
  );

  for (const targetLang of targetLanguages) {
    const k = key(roomId, speakerId, targetLang);
    if (!workerMap.has(k)) {
      const worker = new TranslationWorker(targetLang);
      worker.onTranslatedAudio((audio) => onTranslated(targetLang, audio));
      workerMap.set(k, { worker, lastUsed: Date.now() });
    }
    const entry = workerMap.get(k)!;
    entry.lastUsed = Date.now();
    entry.worker.sendAudio(base64PCM16);
  }
}

/** Close all workers belonging to a speaker in a room (call on disconnect). */
export function cleanupSpeaker(roomId: string, speakerId: string): void {
  const prefix = `${roomId}::${speakerId}::`;
  for (const [k, entry] of workerMap) {
    if (k.startsWith(prefix)) {
      entry.worker.close();
      workerMap.delete(k);
    }
  }
}

/** Close workers idle for more than `idleMs` ms (called on a 30 s interval). */
export function pruneIdleWorkers(idleMs = 30_000): void {
  const now = Date.now();
  for (const [k, entry] of workerMap) {
    if (now - entry.lastUsed > idleMs) {
      entry.worker.close();
      workerMap.delete(k);
    }
  }
}
