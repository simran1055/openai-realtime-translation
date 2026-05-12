import { describe, it, expect } from 'vitest';
import {
  createRoom, roomExists, joinRoom, leaveRoom,
  getRoomParticipants, updateParticipant,
} from './roomManager.ts';

const mkParticipant = (override: Record<string, unknown> = {}) => ({
  userId: 'u1', name: 'Alice', socketId: 's1', language: 'en', muted: false,
  ...override,
});

describe('createRoom', () => {
  it('returns a unique UUID each time', () => {
    const a = createRoom();
    const b = createRoom();
    expect(a).not.toBe(b);
    expect(roomExists(a)).toBe(true);
  });
});

describe('joinRoom', () => {
  it('adds participant and returns it with joinedAt', () => {
    const id = createRoom();
    const p = joinRoom(id, mkParticipant());
    expect(p).not.toBeNull();
    expect(p!.joinedAt).toBeGreaterThan(0);
    expect(getRoomParticipants(id)).toHaveLength(1);
  });

  it('returns null for non-existent room', () => {
    expect(joinRoom('no-such-room', mkParticipant())).toBeNull();
  });
});

describe('leaveRoom', () => {
  it('removes participant', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant({ userId: 'u1' }));
    joinRoom(id, mkParticipant({ userId: 'u2' }));
    leaveRoom(id, 'u1');
    expect(getRoomParticipants(id)).toHaveLength(1);
  });

  it('deletes room when last participant leaves', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant());
    leaveRoom(id, 'u1');
    expect(roomExists(id)).toBe(false);
  });
});

describe('updateParticipant', () => {
  it('patches language and muted', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant({ userId: 'u1', language: 'en' }));
    updateParticipant(id, 'u1', { language: 'es', muted: true });
    const [p] = getRoomParticipants(id);
    expect(p.language).toBe('es');
    expect(p.muted).toBe(true);
  });
});
