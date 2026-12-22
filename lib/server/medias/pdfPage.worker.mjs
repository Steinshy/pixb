// Draws a PDF's first page. Runs in its own thread, started by pdfPage.ts, because a page can take
// seconds to draw and anyone can upload a broken one.
import { readFile } from 'node:fs/promises';
import { parentPort, workerData } from 'node:worker_threads';
import { PDFiumLibrary } from '@hyzyla/pdfium';

const { sourcePath, width, maxHeight } = workerData;
// Only what the PDF itself causes is reported as unreadable; the rest ends the thread as an error.
const bytes = await readFile(sourcePath);
const library = await PDFiumLibrary.init();
let page = null;
try {
  const document = await library.loadDocument(bytes);
  const first = document.getPage(0);
  const { originalWidth, originalHeight } = first.getOriginalSize();
  const scale = Math.min(width / originalWidth, maxHeight / originalHeight);
  const drawn = await first.render({ scale, render: 'bitmap', renderFormFields: true });
  page = { width: drawn.width, height: drawn.height, data: drawn.data };
} catch {
  // Locked, damaged or not a PDF at all.
}
parentPort.postMessage(page);
