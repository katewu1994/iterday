import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function verifyHosting(baseUrl, expectedHtml, request = fetch) {
  const origin = new URL(baseUrl);
  if (origin.protocol !== 'https:') throw new Error('Hosting verification requires HTTPS.');
  for (const path of ['/', '/board', '/reviews/daily']) {
    const url = new URL(path, origin);
    url.searchParams.set('verify', process.env.GITHUB_SHA ?? String(Date.now()));
    const response = await request(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
    if (!response.ok || (await response.text()).trim() !== expectedHtml.trim())
      throw new Error(`Hosting verification failed for ${path}: the deployed build differs.`);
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
