export interface AuthenticatedPrincipal {
  sub: string;
  programId: string;
  roles: string[];
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedPrincipal;
      requestId?: string;
    }
  }
}
