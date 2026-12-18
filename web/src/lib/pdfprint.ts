// Numbers-only printing as a PDF that this page draws itself, instead of the browser's own printing.
//
// Why: printing a web page lets the browser decide the page geometry. Safari on iPhone always adds margins
// plus a header/footer and then shrinks the page to fit, by an amount that depends on the page's content,
// so the numbers came out about 90% size and drifted up row by row. A PDF page is exactly A4: whatever the
// printer then does to it (at most a fixed shrink and shift to fit its printable area) is the same every
// time, so it can be measured once with a ruler (lib/blankprint.ts) and undone here.
//
// Each page is drawn on a canvas at 200 dpi (same handwriting fonts as the screen) and stored as a JPEG
// in a small hand-written PDF. No PDF library: the app works offline and the server has little memory.
import { billCells, SHEET, type Bill, type Ink } from './billsheet';

export const MM_W = 210, MM_H = 297;
const DPI = 200;
const PX_PER_MM = DPI / 25.4;
const CW = Math.round(MM_W * PX_PER_MM), CH = Math.round(MM_H * PX_PER_MM);
const INK = '#1f3fa6';

/** Where a point of the form image ends up on the PDF page, in mm, both axes: pdf = a + k * imagePx. */
export type Placement = { ax: number; kx: number; ay: number; ky: number };

// Font sizes of billsheet.css, in form-image pixels (1cqw = 1% of the form image's width).
const CQW = SHEET.W / 100;
const SIZE: Record<string, number> = { '': 2.35 * CQW, line: 2.9 * CQW, 'bs-ur': 2.3 * CQW, 'bs-small': 1.85 * CQW, 'bs-tiny': 1.5 * CQW, 'bs-big': 3.6 * CQW };
const fontOf = (kind: string, px: number) =>
  kind === 'bs-ur' ? `${px}px "Noto Nastaliq Urdu", serif` : `${px}px Kalam, "Segoe Print", cursive`;

async function fontsReady() {
  try {
    await Promise.all([document.fonts.load('40px Kalam'), document.fonts.load('40px "Noto Nastaliq Urdu"', 'گلاب')]);
    await document.fonts.ready;
  } catch { /* offline without the fonts: the fallback handwriting font is used */ }
}

function newPage() {
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, CW, CH);
  return { c, g };
}

/** Baseline for text vertically centred like CSS (line box of `lineH` x size, centred on `cy`). */
function baseline(g: CanvasRenderingContext2D, cy: number, sample: string) {
  const m = g.measureText(sample);
  const asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
  if (asc === undefined || desc === undefined) { g.textBaseline = 'middle'; return cy; }
  g.textBaseline = 'alphabetic';
  return cy + (asc - desc) / 2;
}

function drawBill(g: CanvasRenderingContext2D, bill: Bill, p: Placement, outlines: boolean) {
  const X = (u: number) => (p.ax + p.kx * u) * PX_PER_MM;
  const Y = (v: number) => (p.ay + p.ky * v) * PX_PER_MM;
  const f = p.ky * PX_PER_MM; // image px -> canvas px for font sizes (height decides whether text fits a row)

  if (outlines) {
    g.strokeStyle = '#000';
    g.lineWidth = 0.2 * PX_PER_MM;
    const rect = ([x0, y0, x1, y1]: readonly number[]) => g.strokeRect(X(x0), Y(y0), X(x1) - X(x0), Y(y1) - Y(y0));
    const { ROW_LINES: R, COLS, BOX } = SHEET;
    for (let d = 0; d < 31; d++) for (const [a, b] of Object.values(COLS)) rect([a, R[d], b, R[d + 1]]);
    for (const [k, b] of Object.entries(BOX)) if (k !== 'settle') rect(b);
  }

  g.fillStyle = INK;
  for (const c of billCells(bill)) {
    if (!c.inks.length) continue;
    const [x0, y0, x1, y1] = c.box;
    // measure every piece first, then centre the row of pieces in the box (CSS: flex, centred, gap 2cqw)
    type Piece = { text: string; font: string; size: number; dx: number; w: number; rise: number; rtl: boolean };
    const pieces: Piece[] = [];
    let width = 0;
    let lineH = 0, mainSize = 0, mainFont = '';
    c.inks.forEach((ink: Ink, i) => {
      if (i) width += 2 * CQW * f;
      const size = (ink.kind === '' && c.cls === 'bs-line' ? SIZE.line : SIZE[ink.kind]) * f;
      const lh = ink.kind === 'bs-ur' ? 2 : 1;
      if (size * lh > lineH) { lineH = size * lh; }
      if (!mainSize) { mainSize = size; mainFont = fontOf(ink.kind, size); }
      for (const s of ink.segs) {
        const ps = s.sup ? size * 0.65 : size;
        const font = fontOf(ink.kind, ps);
        g.font = font;
        const w = g.measureText(s.t).width;
        pieces.push({ text: s.t, font, size: ps, dx: width, w, rise: s.sup ? size * 0.35 : 0, rtl: ink.kind === 'bs-ur' });
        width += w;
      }
    });
    const cx = (X(x0) + X(x1)) / 2;
    const cy = c.cls === 'bs-line' ? Y(y1) - 0.5 * CQW * f - lineH / 2 : (Y(y0) + Y(y1)) / 2;
    g.font = mainFont;
    const base = baseline(g, cy, '0123456789');
    const left = cx - width / 2;
    for (const pc of pieces) {
      g.font = pc.font;
      g.direction = pc.rtl ? 'rtl' : 'ltr';
      g.textAlign = 'left';
      g.fillText(pc.text, left + pc.dx, base - pc.rise);
    }
    g.direction = 'ltr';
  }
}

/** The ruler page: lines at known places, to measure how this device and printer place a PDF page. */
export const CAL_LINES = { a: 20, b: 190, c: 20, d: 277 } as const;
function drawCalibration(g: CanvasRenderingContext2D) {
  const mm = PX_PER_MM;
  g.strokeStyle = '#000';
  g.lineWidth = 0.3 * mm;
  const line = (x0: number, y0: number, x1: number, y1: number) => { g.beginPath(); g.moveTo(x0 * mm, y0 * mm); g.lineTo(x1 * mm, y1 * mm); g.stroke(); };
  line(CAL_LINES.a, 8, CAL_LINES.a, 289);
  line(CAL_LINES.b, 8, CAL_LINES.b, 289);
  line(8, CAL_LINES.c, 202, CAL_LINES.c);
  line(8, CAL_LINES.d, 202, CAL_LINES.d);
  g.fillStyle = '#000';
  g.font = `bold ${7 * mm}px Inter, Arial, sans-serif`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText('A', (CAL_LINES.a + 2) * mm, 150 * mm);
  g.fillText('B', (CAL_LINES.b + 2) * mm, 150 * mm);
  g.fillText('C', 100 * mm, (CAL_LINES.c + 5) * mm);
  g.fillText('D', 100 * mm, (CAL_LINES.d - 5) * mm);
  g.font = `${4.2 * mm}px Inter, Arial, sans-serif`;
  const lines = [
    'PetalBoard: printer measuring page',
    '',
    'With a ruler, measure in millimetres:',
    '  A and B: from the LEFT edge of the paper to the line',
    '  C and D: from the TOP edge of the paper to the line',
    '',
    'Type the four numbers in Print position.',
  ];
  lines.forEach((t, i) => g.fillText(t, 32 * mm, (70 + i * 8) * mm));
}

// ---- the PDF file ----

const enc = new TextEncoder();
function buildPdf(jpegs: Uint8Array[]): Blob {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const offsets: number[] = [];
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); size += b.length; };
  const obj = (n: number, body: string) => { offsets[n] = size; put(`${n} 0 obj\n${body}\nendobj\n`); };

  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const pageW = (MM_W / 25.4 * 72).toFixed(3), pageH = (MM_H / 25.4 * 72).toFixed(3);
  const n = jpegs.length;
  // 1 catalog, 2 pages, then page / content / image for each page. PrintScaling None asks PDF viewers to
  // print at actual size instead of "fit".
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>');
  obj(2, `<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${3 + 3 * i} 0 R`).join(' ')}] >>`);
  jpegs.forEach((jpg, i) => {
    const pg = 3 + 3 * i;
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im ${pg + 2} 0 R >> >> /Contents ${pg + 1} 0 R >>`);
    const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im Do Q`;
    obj(pg + 1, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    offsets[pg + 2] = size;
    put(`${pg + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${CW} /Height ${CH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
    put(jpg);
    put('\nendstream\nendobj\n');
  });
  const count = 3 + 3 * n;
  const xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

const toJpeg = (c: HTMLCanvasElement) =>
  new Promise<Uint8Array>((ok, fail) =>
    c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a)), fail) : fail(new Error('Could not draw the page'))), 'image/jpeg', 0.92));

/** One A4 page per bill, numbers only, placed with `p`. */
export async function billsPdf(bills: Bill[], p: Placement, outlines = false): Promise<Blob> {
  await fontsReady();
  const pages: Uint8Array[] = [];
  for (const b of bills) {
    const { c, g } = newPage();
    drawBill(g, b, p, outlines);
    pages.push(await toJpeg(c));
    c.width = c.height = 0; // free the memory before the next page (phones)
  }
  return buildPdf(pages);
}

export async function calibrationPdf(): Promise<Blob> {
  await fontsReady();
  const { c, g } = newPage();
  drawCalibration(g);
  return buildPdf([await toJpeg(c)]);
}

/** Hand the PDF to the person: share it (phones: the share sheet has Print), open it, or download it. */
export function offerPdf(blob: Blob, name: string, hint: string) {
  const file = new File([blob], name, { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const canShare = !!navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches;
  const wrap = document.createElement('div');
  wrap.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4';
  wrap.innerHTML = `
    <div class="card w-full sm:max-w-md rounded-b-none sm:rounded-xl p-5 space-y-4 shadow-2xl">
      <h2 class="text-lg font-semibold">PDF ready</h2>
      <p class="text-sm text-muted">${hint}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <button type="button" data-close class="btn-ghost">Close</button>
        <a class="btn-ghost" href="${url}" download="${name}">Download</a>
        ${canShare ? '<button type="button" data-share class="btn-primary">Print / share</button>' : '<button type="button" data-open class="btn-primary">Open to print</button>'}
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  wrap.querySelector('[data-close]')!.addEventListener('click', close);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('[data-share]')?.addEventListener('click', () => {
    navigator.share({ files: [file], title: name }).catch(() => { /* closed the share sheet */ });
  });
  wrap.querySelector('[data-open]')?.addEventListener('click', () => { window.open(url, '_blank'); });
}
