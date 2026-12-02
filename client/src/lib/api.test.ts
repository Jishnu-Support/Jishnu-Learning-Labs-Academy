import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, ensureFreshAccessToken } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api errors', () => {
  it('explains when a request is rate limited', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Too many requests, please try again later.', {
      status: 429,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })));

    const error = await api('/auth/students/login', { method: 'POST' }).then(
      () => null,
      (cause: unknown) => cause,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toHaveProperty('message', 'Too many requests. Please try again later.');
    expect(error).toHaveProperty('status', 429);
  });

  it('shares one refresh request for concurrent unauthorized requests and retries both', async () => {
    let refreshCalls = 0;
    let protectedCalls = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCalls += 1;
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 5));
        return Response.json({ data: { accessTokenExpiresAt: Date.now() + 15 * 60_000 } });
      }
      protectedCalls += 1;
      if (protectedCalls <= 2) {
        return Response.json({ error: { message: 'Invalid or expired access token' } }, { status: 401 });
      }
      return Response.json({ data: { ok: true } });
    }));

    const [first, second] = await Promise.all([
      api<{ ok: boolean }>('/protected/one'),
      api<{ ok: boolean }>('/protected/two'),
    ]);

    expect(first).toEqual({ ok: true });
    expect(second).toEqual({ ok: true });
    expect(refreshCalls).toBe(1);
    expect(protectedCalls).toBe(4);
  });

  it('proactively refreshes when the tracked access token has less than two minutes left', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/auth/refresh')) {
        return Response.json({ data: { accessTokenExpiresAt: Date.now() + 15 * 60_000 } });
      }
      return Response.json({ data: { accessTokenExpiresAt: Date.now() + 60_000, user: { id: 'user-1' } } });
    }));

    await api('/auth/students/login', { method: 'POST' });
    expect(await ensureFreshAccessToken()).toBe(true);
    expect(calls.filter((url) => url.endsWith('/auth/refresh'))).toHaveLength(1);
  });
});
