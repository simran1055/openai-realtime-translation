'use client';

import { useState, useEffect, useCallback } from 'react';
import type { Socket } from 'socket.io-client';

export interface RoomParticipant {
  userId: string;
  name: string;
  language: string;
  muted: boolean;
  socketId: string;
  joinedAt: number;
}

export function useRoom(socket: Socket | null, roomId: string) {
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!socket) return;
    const handler = (list: RoomParticipant[]) => setParticipants(list);
    socket.on('room:participants', handler);
    return () => { socket.off('room:participants', handler); };
  }, [socket]);

  const joinRoom = useCallback(
    (name: string, language: string, token: string) => {
      if (!socket) return;
      socket.emit(
        'room:join',
        { roomId, name, language, token },
        (res: { ok: boolean; error?: string }) => {
          if (res.ok) setJoined(true);
          else console.error('[room:join]', res.error);
        }
      );
    },
    [socket, roomId]
  );

  const markSpeaking = useCallback((speakerId: string) => {
    setActiveSpeakerId(speakerId);
    // Clear the indicator after 1.5 s of silence
    setTimeout(() => setActiveSpeakerId((cur) => (cur === speakerId ? null : cur)), 1500);
  }, []);

  return { participants, activeSpeakerId, joined, joinRoom, markSpeaking };
}
