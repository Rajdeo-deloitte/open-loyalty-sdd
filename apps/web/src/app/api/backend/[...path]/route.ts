import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';

type RouteContext = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: RouteContext): Promise<NextResponse> {
  const { path } = await context.params;
  if (path.length === 0 || path.some((part) => part === '.' || part === '..')) {
    return NextResponse.json({ error: { code: 'INVALID_PATH', message: 'Invalid API path' } }, { status: 400 });
  }
  const method = request.method.toUpperCase();
  if (!['GET', 'POST', 'PATCH'].includes(method)) {
    return NextResponse.json({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Method is not supported' } }, { status: 405 });
  }
  if (method !== 'GET') {
    const origin = request.headers.get('origin');
    const trustedOrigin = new URL(process.env.AUTH_URL ?? 'http://localhost:3000').origin;
    if (origin !== trustedOrigin) {
      return NextResponse.json({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not allowed' } }, { status: 403 });
    }
  }

  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    return NextResponse.json({ error: { code: 'CONFIGURATION_ERROR', message: 'Authentication is not configured' } }, { status: 500 });
  }
  const token = await getToken({ req: request, secret });
  const accessToken = token?.apiAccessToken;
  if (typeof accessToken !== 'string') {
    return NextResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue' } }, { status: 401 });
  }

  const apiBase = process.env.LOYALTY_API_URL ?? 'http://localhost:4000/api/v1';
  const target = new URL(`${apiBase.replace(/\/$/, '')}/${path.map(encodeURIComponent).join('/')}`);
  target.search = request.nextUrl.search;
  const headers = new Headers({
    authorization: `Bearer ${accessToken}`,
    'x-request-id': request.headers.get('x-request-id') ?? crypto.randomUUID(),
  });
  const idempotencyKey = request.headers.get('idempotency-key');
  if (idempotencyKey) headers.set('idempotency-key', idempotencyKey);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const body = method === 'GET' ? undefined : await request.text();
  if (body && new TextEncoder().encode(body).byteLength > 1_048_576) {
    return NextResponse.json({ error: { code: 'REQUEST_TOO_LARGE', message: 'Request body exceeds 1 MiB' } }, { status: 413 });
  }

  try {
    const upstream = await fetch(target, {
      method,
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
      ...(body === undefined ? {} : { body }),
    });
    const responseHeaders = new Headers();
    const upstreamType = upstream.headers.get('content-type');
    const requestId = upstream.headers.get('x-request-id');
    if (upstreamType) responseHeaders.set('content-type', upstreamType);
    if (requestId) responseHeaders.set('x-request-id', requestId);
    return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
  } catch (error) {
    console.error('Loyalty API proxy request failed', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: { code: 'API_UNAVAILABLE', message: 'The loyalty API is unavailable' } }, { status: 503 });
  }
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
