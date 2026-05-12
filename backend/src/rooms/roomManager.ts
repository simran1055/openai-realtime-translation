import { v4 as uuidv4 } from 'uuid';
import type { Participant, Room } from '../types/index.ts';

const rooms = new Map<string, Room>();

export function createRoom(): string {
  const id = uuidv4();
  rooms.set(id, { id, participants: new Map(), createdAt: Date.now() });
  return id;
}

export function roomExists(roomId: string): boolean {
  return rooms.has(roomId);
}

export function joinRoom(
  roomId: string,
  data: Omit<Participant, 'joinedAt'>
): Participant | null {
  const room = rooms.get(roomId);
  if (!room) return null;
  const participant: Participant = { ...data, joinedAt: Date.now() };
  room.participants.set(data.userId, participant);
  return participant;
}

export function leaveRoom(roomId: string, userId: string): void {
  const room = rooms.get(roomId);
  if (!room) return;
  room.participants.delete(userId);
  if (room.participants.size === 0) rooms.delete(roomId);
}

export function getRoomParticipants(roomId: string): Participant[] {
  return Array.from(rooms.get(roomId)?.participants.values() ?? []);
}

export function updateParticipant(
  roomId: string,
  userId: string,
  updates: Partial<Pick<Participant, 'language' | 'muted' | 'socketId'>>
): void {
  const p = rooms.get(roomId)?.participants.get(userId);
  if (p) Object.assign(p, updates);
}
