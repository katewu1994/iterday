import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

function signature(index) {
  const fields = index.fields.map((field) => ({
    fieldPath: field.fieldPath,
    ...(field.order ? { order: field.order } : {}),
    ...(field.arrayConfig ? { arrayConfig: field.arrayConfig } : {}),
    ...(field.vectorConfig ? { vectorConfig: field.vectorConfig } : {}),
  }));
  if (fields.at(-1)?.fieldPath !== '__name__')
    fields.push({ fieldPath: '__name__', order: fields.at(-1)?.order ?? 'ASCENDING' });
  return JSON.stringify({
    collectionGroup:
      index.collectionGroup ?? index.name?.split('/collectionGroups/')[1]?.split('/')[0],
    queryScope: index.queryScope,
    fields,
  });
}
export function pendingIndexes(wanted, remote) {
  return wanted.filter(
    (index) =>
      !remote.some(
        (candidate) => candidate.state === 'READY' && signature(candidate) === signature(index),
      ),
  );
}
export async function waitForIndexes({
  wanted,
  list,
  timeoutMs = 10 * 60 * 1000,
  intervalMs = 15000,
  sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = Date.now,
  report = console.log,
}) {
  const deadline = now() + timeoutMs;
  while (true) {
    const remote = await list();
    const pending = pendingIndexes(wanted, remote);
    if (!pending.length) {
      report('All required Firestore indexes are ready.');
      return;
    }
    if (
      pending.some((index) =>
        remote.some(
          (candidate) =>
            signature(index) === signature(candidate) && candidate.state === 'NEEDS_REPAIR',
        ),
      )
    )
      throw new Error('A required Firestore index needs repair. Hosting was not published.');
    if (now() >= deadline)
      throw new Error(
        'Required Firestore indexes are not ready. Hosting was not published; retry after index creation finishes.',
      );
    report(`Waiting for ${pending.length} required Firestore indexes…`);
    await sleep(Math.min(intervalMs, Math.max(1, deadline - now())));
  }
}
export async function listIndexes(project, auth) {
  const indexes = [];
  let pageToken;
  do {
    // The all-collection-groups endpoint rejects explicit nonzero page sizes.
    const response = await auth.request({
      url: `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/collectionGroups/-/indexes`,
      params: pageToken ? { pageToken } : {},
      timeout: 30000,
    });
    indexes.push(...(response.data.indexes ?? []));
    pageToken = response.data.nextPageToken;
  } while (pageToken);
  return indexes;
}
async function main() {
  const project = process.env.FIREBASE_PROJECT_ID?.trim();
  if (!project || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || project.startsWith('demo-'))
    throw new Error('An explicit production FIREBASE_PROJECT_ID is required.');
  const { indexes: wanted } = JSON.parse(await readFile('firestore.indexes.json', 'utf8'));
  if (!wanted.length) return;
  // Reuse the CLI's locked ADC dependency and the existing CI workload identity.
  // No keys or access tokens are printed or persisted by this script.
  const require = createRequire(import.meta.url);
  const requireCli = createRequire(require.resolve('firebase-tools/package.json'));
  const { GoogleAuth } = requireCli('google-auth-library');
  const auth = await new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/datastore'],
  }).getClient();
  await waitForIndexes({
    wanted,
    list: () => listIndexes(project, auth),
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
