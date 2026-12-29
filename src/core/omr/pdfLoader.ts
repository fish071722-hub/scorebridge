import * as pdfjsLib from 'pdfjs-dist';
// Bundle the worker locally with Vite so PDF rendering works 100% offline
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfTextToken {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderedPdfPage {
  pageNumber: number;
  totalPages: number;
  canvas: HTMLCanvasElement;
  dataUrl: string;
  textTokens: PdfTextToken[];
}

export async function loadPdfPageCount(buffer: ArrayBuffer): Promise<number> {
  const copy = buffer.slice(0);
  const pdf = await pdfjsLib.getDocument({ data: copy }).promise;
  return pdf.numPages;
}

export async function renderPdfPage(
  buffer: ArrayBuffer,
  pageNumber = 1,
  scale = 2.0
): Promise<RenderedPdfPage> {
  const copy = buffer.slice(0);
  const pdf = await pdfjsLib.getDocument({ data: copy }).promise;
  const clampedPage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(clampedPage);

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;

  // Extract embedded text items (useful for digital Jianpu PDFs)
  const textContent = await page.getTextContent();
  const textTokens: PdfTextToken[] = [];
  for (const item of textContent.items) {
    if ('str' in item && item.str.trim()) {
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const x = tx[4];
      const y = tx[5];
      const height = Math.hypot(tx[2], tx[3]) || 12;
      const width = (item.width || 6) * scale;
      textTokens.push({
        str: item.str,
        x,
        y: y - height,
        width,
        height
      });
    }
  }

  return {
    pageNumber: clampedPage,
    totalPages: pdf.numPages,
    canvas,
    dataUrl: canvas.toDataURL('image/png'),
    textTokens
  };
}

export async function loadImageToCanvas(file: File | Blob): Promise<{
  canvas: HTMLCanvasElement;
  dataUrl: string;
}> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지 파일을 불러올 수 없습니다.'));
      el.src = url;
    });

    // Normalize very large images to keep local CV fast while preserving detail
    const maxDim = 2200;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return { canvas, dataUrl: canvas.toDataURL('image/png') };
  } finally {
    URL.revokeObjectURL(url);
  }
}
