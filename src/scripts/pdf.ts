// pdf.js, set up for exam papers. Most official papers are scans, and scans use
// picture formats (JPEG 2000, JBIG2, fax) that need the decoders below; without
// them the pages come out blank. The "legacy" build also runs on older phones.
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

export { RenderingCancelledException } from 'pdfjs-dist/legacy/build/pdf.mjs';

GlobalWorkerOptions.workerSrc = workerUrl;

// Each file is fetched only when a paper needs it, and then kept by the browser.
const files = {
  ...import.meta.glob<string>('/node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm', { query: '?url', import: 'default', eager: true }),
  ...import.meta.glob<string>('/node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url', import: 'default', eager: true }),
};
const urls = new Map(Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]));

class Helpers {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = urls.get(filename);
    if (!url) throw new Error(`${filename} is not part of the site`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${filename}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
}

export function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  return getDocument({ data, BinaryDataFactory: Helpers, useWorkerFetch: false, disableWorkerRendering: true, verbosity: 0 }).promise;
}
