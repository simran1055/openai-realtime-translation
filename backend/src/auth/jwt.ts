import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import type { TokenPayload } from '../types/index.ts';

function secret(): string {
  return process.env.JWT_SECRET ?? 'dev-insecure-secret-change-in-production';
}

export function issueToken(roomId: string): { token: string; userId: string } {
  const userId = uuidv4();
  const token = jwt.sign({ roomId, userId }, secret(), { expiresIn: '2h' });
  return { token, userId };
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, secret()) as TokenPayload;
  } catch {
    return null;
  }
}
