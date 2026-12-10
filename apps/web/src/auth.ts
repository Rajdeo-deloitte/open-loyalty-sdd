import NextAuth, { type NextAuthConfig } from 'next-auth';
import Keycloak from 'next-auth/providers/keycloak';
import { decodeJwt } from 'jose';

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required web configuration: ${name}`);
  return value;
}

const authConfig: NextAuthConfig = {
  providers: [
    Keycloak({
      issuer: requiredEnv('AUTH_KEYCLOAK_ISSUER'),
      clientId: requiredEnv('AUTH_KEYCLOAK_ID'),
      clientSecret: requiredEnv('AUTH_KEYCLOAK_SECRET'),
    }),
  ],
  session: { strategy: 'jwt' },
  callbacks: {
    async jwt({ token, account }) {
      if (account?.access_token) {
        const claims = decodeJwt(account.access_token);
        const realmAccess = claims.realm_access;
        const roles = typeof realmAccess === 'object' && realmAccess !== null && 'roles' in realmAccess
          ? realmAccess.roles
          : [];
        token.apiAccessToken = account.access_token;
        token.roles = Array.isArray(roles) ? roles.filter((role): role is string => typeof role === 'string') : [];
        token.programId = typeof claims.program_id === 'string' ? claims.program_id : '';
      }
      return token;
    },
    async session({ session, token }) {
      session.user.roles = Array.isArray(token.roles) ? token.roles.filter((role): role is string => typeof role === 'string') : [];
      session.user.programId = typeof token.programId === 'string' ? token.programId : '';
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(authConfig);
