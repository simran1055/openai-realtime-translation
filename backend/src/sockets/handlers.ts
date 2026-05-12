import type { Server, Socket } from 'socket.io';
import { issueToken, verifyToken } from '../auth/jwt.ts';
import {
  createRoom,
  roomExists,
  joinRoom,
  leaveRoom,
  getRoomParticipants,
  updateParticipant,
} from '../rooms/roomManager.ts';
import {
  handleSpeakerAudio,
  cleanupSpeaker,
} from '../translation/languageGroupManager.ts';

type CB<T> = (res: T) => void;

export function registerHandlers(io: Server, socket: Socket): void {
  // room:create — open to anyone; issues a token for the new room
  socket.on(
    'room:create',
    (
      _data: { name: string; language: string },
      cb: CB<{ roomId: string; token: string; userId: string }>
    ) => {
      const roomId = createRoom();
      const { token, userId } = issueToken(roomId);
      cb({ roomId, token, userId });
    }
  );

  // room:request_token — lets joiners get a token without creating a room
  socket.on(
    'room:request_token',
    (
      { roomId }: { roomId: string },
      cb: CB<{ token: string; userId: string } | { error: string }>
    ) => {
      if (!roomExists(roomId)) return cb({ error: 'room not found' });
      cb(issueToken(roomId));
    }
  );

  // room:join — attach to room after obtaining token
  socket.on(
    'room:join',
    (
      {
        roomId,
        name,
        language,
        token,
      }: { roomId: string; name: string; language: string; token: string },
      cb: CB<{ ok: boolean; error?: string; userId?: string }>
    ) => {
      const payload = verifyToken(token);
      if (!payload || payload.roomId !== roomId)
        return cb({ ok: false, error: 'invalid token' });
      if (!roomExists(roomId)) return cb({ ok: false, error: 'room not found' });

      const participant = joinRoom(roomId, {
        userId: payload.userId,
        name,
        socketId: socket.id,
        language,
        muted: false,
      });
      if (!participant) return cb({ ok: false, error: 'join failed' });

      socket.join(roomId);
      socket.data.userId = payload.userId;
      socket.data.roomId = roomId;

      io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
      cb({ ok: true, userId: payload.userId });
    }
  );

  // audio:send — PCM16 base64 chunk from a speaking client
  socket.on('audio:send', ({ audio }: { audio: string }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;

    const participants = getRoomParticipants(roomId);
    const speaker = participants.find((p) => p.userId === userId);
    if (!speaker || speaker.muted) return;

    handleSpeakerAudio(
      userId,
      speaker.language,
      audio,
      participants,
      (targetLang, translatedAudio) => {
        const listeners = participants.filter(
          (p) => p.language === targetLang && p.userId !== userId
        );
        for (const listener of listeners) {
          io.to(listener.socketId).emit('audio:receive', {
            speakerId: userId,
            audio: translatedAudio,
          });
        }
      }
    );
  });

  socket.on('language:change', ({ language }: { language: string }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;
    updateParticipant(roomId, userId, { language });
    io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
  });

  socket.on('mute:toggle', ({ muted }: { muted: boolean }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;
    updateParticipant(roomId, userId, { muted });
    io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
  });

  socket.on('disconnect', () => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (userId && roomId) {
      leaveRoom(roomId, userId);
      cleanupSpeaker(userId);
      io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
    }
  });
}
