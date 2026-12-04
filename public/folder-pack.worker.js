// File handles are cloned to this worker; large buffers and HTML stay off the UI thread.
import {packFolderFiles, packFailure} from './folder-pack.files.js';
self.onmessage = async ({data}) => {
  let stage = 'pack';
  try {
    const outcome = await packFolderFiles(data.entries, {entry: data.entry, maxBytes: data.maxBytes, onStage(value) { stage = value; self.postMessage({type: 'stage', stage}); }});
    // The File already contains the HTML. Do not clone another large string back to the page.
    if (outcome.file) outcome.result.html = '';
    stage = 'transfer';
    self.postMessage({type: 'result', outcome});
  } catch (error) {
    self.postMessage({type: 'result', outcome: packFailure(stage === 'transfer' ? 'WORKER_TRANSFER_FAILED' : 'PACK_FAILED', error, stage)});
  }
};
self.postMessage({type: 'ready'});
