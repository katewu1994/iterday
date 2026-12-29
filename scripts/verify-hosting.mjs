import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Static SPA rewrites must also work for direct team and planning links.
export const workspaceRoutes = [
  '/',
  '/board',
  '/login',
  '/dashboard?lang=ja',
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
];

export async function verifyHosting(baseUrl, expectedHtml, request = fetch) {
  const origin = new URL(baseUrl);
  if (origin.protocol !== 'https:') throw new Error('Hosting verification requires HTTPS.');
  for (const path of workspaceRoutes) {
    const url = new URL(path, origin);
    url.searchParams.set('verify', process.env.GITHUB_SHA ?? String(Date.now()));
    const response = await request(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!response.ok || (await response.text()).trim() !== expectedHtml.trim())
      throw new Error(`Hosting verification failed for ${path}: the deployed build differs.`);
    // A cached page keeps running the previous release until it expires.
    if (response.headers.get('cache-control') !== 'no-cache')
      throw new Error(`Hosting verification failed for ${path}: browsers may keep an old page.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (!process.env.HOSTING_URL) throw new Error('Missing HOSTING_URL.');
    await verifyHosting(process.env.HOSTING_URL, await readFile('dist/index.html', 'utf8'));
    console.log('Published build and SPA routes verified.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
