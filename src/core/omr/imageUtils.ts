export interface BinaryImage {
  width: number;
  height: number;
  /** 1 = foreground (ink/dark), 0 = background (white) */
  data: Uint8Array;
}

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
  cx: number;
  cy: number;
}

export interface StaffSystem {
  /** Y coordinates of the 5 staff lines from top (line 0) to bottom (line 4) */
  lines: [number, number, number, number, number];
  staffSpace: number;
  lineThickness: number;
  xStart: number;
  xEnd: number;
}

/**
 * Convert an HTMLCanvasElement into a binarized image using Otsu's threshold.
 */
export function binarizeCanvas(canvas: HTMLCanvasElement): BinaryImage {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, width, height).data;

  const gray = new Uint8Array(width * height);
  const hist = new Uint32Array(256);

  for (let i = 0, p = 0; i < imgData.length; i += 4, p++) {
    const lum = Math.round(0.299 * imgData[i] + 0.587 * imgData[i + 1] + 0.114 * imgData[i + 2]);
    gray[p] = lum;
    hist[lum]++;
  }

  // Otsu threshold
  const total = width * height;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 160;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }

  // Clamp threshold to avoid all-black / all-white on low-contrast scans
  const finalThresh = Math.max(90, Math.min(215, threshold));
  const data = new Uint8Array(width * height);
  for (let p = 0; p < gray.length; p++) {
    data[p] = gray[p] < finalThresh ? 1 : 0;
  }

  return { width, height, data };
}

/**
 * Binarize against the local paper brightness, so light-gray staff lines and
 * unevenly lit photos survive (a single global threshold drops them).
 */
export function binarizeAdaptive(canvas: HTMLCanvasElement, ratio = 0.8): BinaryImage {
  const { width, height } = canvas;
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    gray[p] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }

  // Paper level per tile = 85th percentile brightness, bilinearly interpolated
  const tile = 32;
  const tw = Math.ceil(width / tile);
  const th = Math.ceil(height / tile);
  const paper = new Float32Array(tw * th);
  const hist = new Uint32Array(256);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      hist.fill(0);
      let n = 0;
      for (let y = ty * tile; y < Math.min(height, (ty + 1) * tile); y++) {
        for (let x = tx * tile; x < Math.min(width, (tx + 1) * tile); x++) {
          hist[gray[y * width + x]]++;
          n++;
        }
      }
      let acc = 0;
      let v = 255;
      while (v > 0 && acc + hist[v] < n * 0.15) acc += hist[v--];
      paper[ty * tw + tx] = Math.max(70, v);
    }
  }

  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(th - 1, y / tile - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(th - 1, y0 + 1);
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(tw - 1, x / tile - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(tw - 1, x0 + 1);
      const top = paper[y0 * tw + x0] + (paper[y0 * tw + x1] - paper[y0 * tw + x0]) * (fx - x0);
      const bot = paper[y1 * tw + x0] + (paper[y1 * tw + x1] - paper[y1 * tw + x0]) * (fx - x0);
      const level = top + (bot - top) * (fy - y0);
      data[y * width + x] = gray[y * width + x] < level * ratio ? 1 : 0;
    }
  }
  return { width, height, data };
}

/** Small-angle skew (degrees) that makes horizontal row projections sharpest. */
export function estimateSkewDegrees(bin: BinaryImage, maxDeg = 3): number {
  const { width, height, data } = bin;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x += 3) {
      if (data[y * width + x]) {
        xs.push(x);
        ys.push(y);
      }
    }
  }
  if (xs.length < 200) return 0;
  const pad = Math.ceil(width * Math.tan((maxDeg * Math.PI) / 180)) + 2;
  const rows = new Float64Array(height + pad * 2);
  let best = 0;
  let bestScore = -1;
  for (let step = -maxDeg * 10; step <= maxDeg * 10; step++) {
    const t = Math.tan((step / 10) * (Math.PI / 180));
    rows.fill(0);
    for (let i = 0; i < xs.length; i++) rows[Math.round(ys[i] - xs[i] * t) + pad]++;
    let score = 0;
    for (let r = 0; r < rows.length; r++) score += rows[r] * rows[r];
    if (score > bestScore) {
      bestScore = score;
      best = step / 10;
    }
  }
  return best;
}

export function rotateCanvas(canvas: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-out.width / 2, -out.height / 2);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

/**
 * Detect 5-line Western musical staves using horizontal projection peaks.
 */
export function detectStaffSystems(bin: BinaryImage): StaffSystem[] {
  const { width, height, data } = bin;
  const rowCounts = new Int32Array(height);

  for (let y = 0; y < height; y++) {
    let count = 0;
    const offset = y * width;
    for (let x = 0; x < width; x++) {
      count += data[offset + x];
    }
    rowCounts[y] = count;
  }

  // Staff lines typically span > 35% of page width
  const minLinePixels = Math.max(40, Math.floor(width * 0.32));
  const candidateLines: Array<{ y: number; thickness: number }> = [];

  let y = 0;
  while (y < height) {
    if (rowCounts[y] >= minLinePixels) {
      const start = y;
      while (y < height && rowCounts[y] >= minLinePixels) y++;
      const thickness = y - start;
      if (thickness <= Math.max(8, Math.floor(height * 0.012))) {
        candidateLines.push({
          y: start + (thickness - 1) / 2,
          thickness
        });
      }
    } else {
      y++;
    }
  }

  // Group into 5 equally-spaced lines
  const systems: StaffSystem[] = [];
  let i = 0;
  while (i + 4 < candidateLines.length) {
    const group = candidateLines.slice(i, i + 5);
    const gaps = [
      group[1].y - group[0].y,
      group[2].y - group[1].y,
      group[3].y - group[2].y,
      group[4].y - group[3].y
    ];
    const avgGap = (gaps[0] + gaps[1] + gaps[2] + gaps[3]) / 4;

    const validGap = avgGap >= 4 && avgGap <= Math.max(40, height * 0.045);
    const uniform = gaps.every((g) => Math.abs(g - avgGap) <= Math.max(2.5, avgGap * 0.25));

    if (validGap && uniform) {
      // Extent = the longest unbroken run on any of the five lines, so part names
      // printed left of the staff are not counted as part of it
      let xStart = 0;
      let xEnd = width - 1;
      let longest = 0;
      for (const line of group) {
        const offset = Math.round(line.y) * width;
        let from = -1;
        let last = -1;
        for (let x = 0; x < width; x++) {
          // a thin or slightly tilted line may wander one row
          if (data[offset + x] !== 1 && data[offset - width + x] !== 1 && data[offset + width + x] !== 1) continue;
          if (from < 0 || x - last > 6) from = x;
          last = x;
          if (x - from > longest) {
            longest = x - from;
            xStart = from;
            xEnd = x;
          }
        }
      }

      const avgThickness =
        group.reduce((acc, g) => acc + g.thickness, 0) / 5;

      systems.push({
        lines: [group[0].y, group[1].y, group[2].y, group[3].y, group[4].y],
        staffSpace: avgGap,
        lineThickness: Math.max(1, avgThickness),
        xStart,
        xEnd
      });
      i += 5;
    } else {
      i += 1;
    }
  }

  return systems;
}

/**
 * Automatically classify whether an image/PDF page is Western staff notation or Jianpu.
 */
export function autoDetectScoreType(canvas: HTMLCanvasElement): {
  type: 'staff' | 'jianpu';
  staffCount: number;
} {
  let bin = binarizeAdaptive(canvas);
  const skew = estimateSkewDegrees(bin);
  if (Math.abs(skew) >= 0.15) bin = binarizeAdaptive(rotateCanvas(canvas, -skew));
  const systems = detectStaffSystems(bin);
  return {
    type: systems.length >= 1 ? 'staff' : 'jianpu',
    staffCount: systems.length
  };
}

/**
 * Connected components within a sub-region of a binary image (4-connectivity).
 */
export function findConnectedComponents(
  bin: BinaryImage,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  minArea = 4,
  maxArea = 100000
): BoundingBox[] {
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(bin.width, Math.ceil(rx + rw));
  const y1 = Math.min(bin.height, Math.ceil(ry + rh));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return [];

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const boxes: BoundingBox[] = [];

  for (let ly = 0; ly < h; ly++) {
    for (let lx = 0; lx < w; lx++) {
      const lIdx = ly * w + lx;
      if (visited[lIdx]) continue;
      if (!bin.data[(y0 + ly) * bin.width + (x0 + lx)]) continue;

      let sp = 0;
      stack[sp++] = lIdx;
      visited[lIdx] = 1;

      let minX = lx;
      let maxX = lx;
      let minY = ly;
      let maxY = ly;
      let area = 0;
      let sumX = 0;
      let sumY = 0;

      while (sp > 0) {
        const cur = stack[--sp];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        area++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4 neighbors
        if (cx > 0) {
          const n = cur - 1;
          if (!visited[n] && bin.data[(y0 + cy) * bin.width + (x0 + cx - 1)]) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
        if (cx + 1 < w) {
          const n = cur + 1;
          if (!visited[n] && bin.data[(y0 + cy) * bin.width + (x0 + cx + 1)]) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
        if (cy > 0) {
          const n = cur - w;
          if (!visited[n] && bin.data[(y0 + cy - 1) * bin.width + (x0 + cx)]) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
        if (cy + 1 < h) {
          const n = cur + w;
          if (!visited[n] && bin.data[(y0 + cy + 1) * bin.width + (x0 + cx)]) {
            visited[n] = 1;
            stack[sp++] = n;
          }
        }
      }

      if (area >= minArea && area <= maxArea) {
        boxes.push({
          x: x0 + minX,
          y: y0 + minY,
          w: maxX - minX + 1,
          h: maxY - minY + 1,
          area,
          cx: x0 + sumX / area,
          cy: y0 + sumY / area
        });
      }
    }
  }

  return boxes;
}
