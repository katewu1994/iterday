for (const [service, url] of Object.entries({
  auth: 'http://127.0.0.1:9099/',
  firestore: 'http://127.0.0.1:8080/',
  hosting: 'http://127.0.0.1:5005/reviews/daily',
})) {
  const response = await fetch(url);
  if (
    service === 'hosting' &&
    (!response.ok || !(await response.text()).includes('<div id="root">'))
  )
    throw new Error('Hosting SPA rewrite failed');
  console.log(`${service}: reachable (${response.status})`);
}
