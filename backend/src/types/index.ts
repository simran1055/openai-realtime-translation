export interface Participant {
  userId: string;
  name: string;
  socketId: string;
  language: string;
  muted: boolean;
  joinedAt: number;
}

export interface Room {
  id: string;
  participants: Map<string, Participant>;
  createdAt: number;
}

export interface TokenPayload {
  roomId: string;
  userId: string;
  iat: number;
  exp: number;
}
