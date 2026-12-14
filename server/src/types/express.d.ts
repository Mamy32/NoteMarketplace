import type { Role, UserStatus } from '../generated/prisma/client.js';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  status: UserStatus;
  emailVerifiedAt: Date | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: { user: AuthUser; sessionId: string };
    }
  }
}

export {};
