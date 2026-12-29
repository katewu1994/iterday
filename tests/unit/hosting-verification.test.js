import { describe, expect, it, vi } from 'vitest';
import { verifyHosting } from '../../scripts/verify-hosting.mjs';

const html = '<!doctype html><div id="root"></div><script src="/assets/app-hash.js"></script>';
const response = (body = html, ok = true, cache = 'no-cache') => ({
  ok,
  headers: new Headers({ 'cache-control': cache }),
  text: async () => body,
});

describe('published build verification', () => {
  it('checks the built page at the root and nested SPA routes', async () => {
    const request = vi.fn().mockResolvedValue(response());
    await verifyHosting('https://hosting.example.test', html, request);
    expect(request.mock.calls.map(([url]) => url.pathname)).toEqual([
      '/',
      '/board',
      '/login',
      '/dashboard',
      '/reviews/daily',
      '/gantt',
      '/baselines',
      '/accounts',
      '/settings',
      '/my-space',
      '/journals',
      '/t/example/members',
      '/t/example/gantt/example',
      '/t/example/baselines/example',
      '/t/example/reviews/weekly',
    ]);
    const dashboard = request.mock.calls.find(([url]) => url.pathname === '/dashboard');
    expect(dashboard[0].searchParams.get('lang')).toBe('ja');
    expect(request.mock.calls.every(([url]) => url.searchParams.has('verify'))).toBe(true);
  });
  it('rejects a stale release even when it returns a successful response', async () => {
    const request = vi.fn().mockResolvedValue(response(html.replace('app-hash', 'old-build')));
    await expect(verifyHosting('https://hosting.example.test', html, request)).rejects.toThrow(
      'deployed build differs',
    );
  });
  it('rejects a page that browsers may keep after the next release', async () => {
    const request = vi.fn().mockResolvedValue(response(html, true, 'max-age=3600'));
    await expect(verifyHosting('https://hosting.example.test', html, request)).rejects.toThrow(
      'old page',
    );
  });
  it('rejects broken nested routes rather than treating the home page as sufficient', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(response())
      .mockResolvedValue(response('', false));
    await expect(verifyHosting('https://hosting.example.test', html, request)).rejects.toThrow(
      '/board',
    );
  });
  it('requires HTTPS before making requests', async () => {
    const request = vi.fn();
    await expect(verifyHosting('http://hosting.example.test', html, request)).rejects.toThrow(
      'HTTPS',
    );
    expect(request).not.toHaveBeenCalled();
  });
});
