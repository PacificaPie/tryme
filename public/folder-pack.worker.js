// File handles are cloned to this worker; large buffers and HTML stay off the UI thread.
import {packEntries} from './folder-upload.js';
self.onmessage = async ({data}) => {
  try {
    const outcome = await packEntries(data.entries, {entry: data.entry, maxBytes: data.maxBytes, background: false});
    // The File already contains the HTML. Do not clone another large string back to the page.
    if (outcome.file) outcome.result.html = '';
    self.postMessage(outcome);
  } catch {
    self.postMessage({result: {ok: false, errors: [{code: 'READ_FAILED'}], warnings: []}});
  }
};
