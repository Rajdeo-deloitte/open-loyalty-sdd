import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Request } from 'express';
import { AuthenticatedPrincipal } from './principal';

interface KeycloakClaims {
  sub?: unknown;
  program_id?: unknown;
  realm_access?: { roles?: unknown };
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  private readonly issuer: string;
  private readonly audience: string;
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(config: ConfigService) {
    this.issuer = config.getOrThrow<string>('OIDC_ISSUER');
    this.audience = config.getOrThrow<string>('OIDC_AUDIENCE');
    this.jwks = createRemoteJWKSet(
      new URL(`${this.issuer.replace(/\/$/, '')}/protocol/openid-connect/certs`),
    );
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'A bearer token is required' });
    }

    try {
      const { payload } = await jwtVerify(authorization.slice(7), this.jwks, {
        issuer: this.issuer,
        audience: this.audience,
      });
      const claims = payload as KeycloakClaims;
      const roles = claims.realm_access?.roles;
      if (typeof claims.sub !== 'string' || typeof claims.program_id !== 'string' || !Array.isArray(roles)) {
        throw new UnauthorizedException({ code: 'INVALID_TOKEN_CLAIMS', message: 'Token is missing required claims' });
      }
      request.user = {
        sub: claims.sub,
        programId: claims.program_id,
        roles: roles.filter((role): role is string => typeof role === 'string'),
      };
      return true;
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException({ code: 'INVALID_TOKEN', message: 'Bearer token is invalid or expired' });
    }
  }
}
