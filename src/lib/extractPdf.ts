import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { groupItemsIntoLines, type ExtractedPage, type TextItemLike } from './pdfLines';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function extractPdf(data: ArrayBuffer): Promise<ExtractedPage[]> {
  const pdf = await getDocument({ data: new Uint8Array(data), verbosity: 0 }).promise;
  const pages: ExtractedPage[] = [];

  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItemLike[] = [];
    for (const raw of content.items) {
      if ('str' in raw) items.push(raw as unknown as TextItemLike);
    }
    pages.push({
      page: n,
      width: viewport.width,
      height: viewport.height,
      lines: groupItemsIntoLines(items, viewport.width, viewport.height),
    });
  }

  return pages;
}
