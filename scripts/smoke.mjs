import { workspaceRoutes } from './verify-hosting.mjs';

for (const [service, url] of Object.entries({
  auth: 'http://127.0.0.1:9099/',
  firestore: 'http://127.0.0.1:8080/',
})) {
  const response = await fetch(url);
  console.log(`${service}: reachable (${response.status})`);
}

for (const path of workspaceRoutes) {
  const response = await fetch(new URL(path, 'http://127.0.0.1:5005'));
  if (!response.ok || !(await response.text()).includes('<div id="root">'))
    throw new Error('Hosting SPA rewrite failed for ' + path);
  if (response.headers.get('cache-control') !== 'no-cache')
    throw new Error('Hosting page must not be cached: ' + path);
  console.log(`Hosting ${path}: SPA rewrite OK`);
}
