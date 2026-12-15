// A navigation or file re-selection can close a capture's HTTP connection.
// Keep the already admitted capture alive within the provider's bounded
// waitUntil window so that the same attempt ID can recover its result.
// Authentication still runs before this wrapper is invoked.
export function retainPublishCapture(request, context, response) {
  if (request.method === 'POST' && /^\/api\/publish-drafts\/[\w-]+\/capture$/.test(new URL(request.url).pathname)) {
    context.waitUntil(Promise.resolve(response).then(() => {}, () => {}));
  }
  return response;
}

// An Agent's upload of a large file is stored as it arrives, under a reservation of the creator's upload
// budget. Its connection can close part-way (the Agent's command runner gives up on a long upload), and a
// Worker whose client has gone is stopped where it stands unless something holds it. Held like this, the
// handler sees its read fail, aborts what it stored and gives the reservation back. The window is bounded
// (about 30 seconds); a write it does not reach is settled by the storage cleanup instead.
export function retainAgentUpload(request, context, response) {
  if (request.method === 'POST' && new URL(request.url).pathname === '/api/agent/upload') {
    context.waitUntil(Promise.resolve(response).then(() => {}, () => {}));
  }
  return response;
}
