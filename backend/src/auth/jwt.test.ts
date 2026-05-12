import { describe, it, expect } from 'vitest';
import { issueToken, verifyToken } from './jwt.ts';

describe('issueToken', () => {
  it('returns a three-part JWT and a UUID userId', () => {
    const { token, userId } = issueToken('room-abc');
    expect(token.split('.')).toHaveLength(3);
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('embeds roomId in the payload', () => {
    const { token } = issueToken('room-xyz');
    expect(verifyToken(token)?.roomId).toBe('room-xyz');
  });
});

describe('verifyToken', () => {
  it('returns full payload for a valid token', () => {
    const { token, userId } = issueToken('room-1');
    const payload = verifyToken(token);
    expect(payload?.userId).toBe(userId);
    expect(payload?.roomId).toBe('room-1');
  });

  it('returns null for a tampered token', () => {
    const { token } = issueToken('room-1');
    expect(verifyToken(token.slice(0, -3) + 'xxx')).toBeNull();
  });

  it('returns null for garbage input', () => {
    expect(verifyToken('not.a.token')).toBeNull();
    expect(verifyToken('')).toBeNull();
  });
});
