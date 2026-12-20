// Printing bills. The default is "numbers only": just the handwriting-style entries, without the form
// picture, so they land in the boxes of the shop's already printed blank forms. That goes through a PDF
// that lib/pdfprint.ts draws (exact A4; the browser's own printing shrinks the page by an unknown amount).
// "With design" still uses the browser's printing (the full form, e.g. to save a PDF to send).
//
// Where the numbers go on the PDF page comes from two measurements, each made once with a ruler:
//  - the blank forms: where the print shop put the design on the sheet (PAPERS, or measured: FORM_MARKS);
//  - this device + printer: how it places a PDF page on paper (measuring page with lines A-D, CAL_LINES).
//    A printer that shrinks the page to fit its printable area is undone exactly by this.
// Plus an optional small shift. All remembered on this device.
import { dialog, toast } from './ui';
import { SHEET, type Bill } from './billsheet';
import { billsPdf, calibrationPdf, offerPdf, CAL_LINES, MM_W, type Placement } from './pdfprint';

// v2: the form image changed to the maroon forms (Dec 2026). Shifts saved for the older forms are dropped
// (they were making up for that form); the printer measurement A-D still holds and is kept.
const KEY = 'petalboard.print.v2';
const PREV_KEY = 'petalboard.print';

/** Where the form design lands on each batch of printed blank forms: PDF mm of a form-image px is
 *  d + s * px * 210/1240 (the image is 5.905 px/mm both ways), per axis. */
const PAPERS = {
  // The maroon forms with a printed نمبر (Dec 2026, second order): the form image is made from one of them.
  // Measured on photos of real prints (data/forms/fit_print_photo.py: printed days against the form's own row
  // lines): across, 100% (numbers ~1 mm right of centre); down, the rows are 5.52 mm apart in the PDF, 5.2% less
  // than on the straightened scan. 2026-12-20: sy 0.9523 (image stretched to 297 mm before: day 1 in row 3, day 30
  // below the table). 2026-12-21: with that, days landed 0.1-0.4 row low, most at days 27-30; refit to dy 0.71,
  // sy 0.9484. The printer feeds the lower page slightly unevenly, so about +-0.2 row (1 mm) is left.
  v3: { label: 'Maroon forms with نمبر (newest)', dx: -1, dy: 0.71, sx: 1, sy: 0.9484 },
  // The pink forms (first Dec 2026 order). Fitted from an older form image's lines, which came from a bent scan,
  // so rows can be ~1 mm off in the middle: fine-tune with Move / Height if needed. (Same print as before the
  // Dec 20 image: re-expressed on the new image's rows.)
  v2: { label: 'Pink forms (early Dec 2026)', dx: -0.97, dy: 8.42, sx: 1.0241, sy: 1.0332 },
  // The first batch (older design, filling the page): the pink forms' preset applied on top of its own.
  v1: { label: 'First forms (oldest design)', dx: -4.17, dy: -10.94, sx: 1.0493, sy: 1.1004 },
  measured: { label: 'Measured with a ruler (below)', dx: 0, dy: 0, sx: 1, sy: 1 },
} as const;
type PaperId = keyof typeof PAPERS;

const PX_MM_X = MM_W / SHEET.W, PX_MM_Y = PX_MM_X; // form image px -> mm (the image is to scale both ways)
// Lines of the blank form to measure (image px): the top line of row 1, the bottom line of row 31,
// the left line of the خرچہ column and the line between وزن and تاریخ.
const FORM_MARKS = { top: SHEET.ROW_LINES[0], bottom: SHEET.ROW_LINES[31], left: SHEET.COLS.kharcha[0], right: SHEET.COLS.weight[1] };
const FORM_SPAN = { y: Math.round((FORM_MARKS.bottom - FORM_MARKS.top) * PX_MM_Y), x: Math.round((FORM_MARKS.right - FORM_MARKS.left) * PX_MM_X) };

type Four = [number, number, number, number];
type Saved = {
  paper: PaperId;
  form: Four | null;    // measured on a blank form: top, bottom, left, right (mm from the paper's top / left edge)
  printer: Four | null; // measured on the measuring page: A, B, C, D (mm)
  dx: number; dy: number; // move right / down (mm)
  sx: number; sy: number; // width / height (%), from the page's top-left corner
};

function load(): Saved {
  const empty: Saved = { paper: 'v3', form: null, printer: null, dx: 0, dy: 0, sx: 100, sy: 100 };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && raw.paper in PAPERS) return { ...empty, ...raw };
    const prev = JSON.parse(localStorage.getItem(PREV_KEY) || 'null');
    if (prev && Array.isArray(prev.printer)) return { ...empty, printer: prev.printer };
  } catch { /* nothing saved or private window */ }
  return empty;
}
function store(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: just don't remember */ }
}

/** Design position on the paper as offset (mm) + scale (fraction of a full-page design), per axis. */
function paperFit(s: Saved) {
  if (s.paper === 'measured' && s.form) {
    const [top, bottom, left, right] = s.form;
    const sy = (bottom - top) / ((FORM_MARKS.bottom - FORM_MARKS.top) * PX_MM_Y);
    const sx = (right - left) / ((FORM_MARKS.right - FORM_MARKS.left) * PX_MM_X);
    return { dx: left - sx * FORM_MARKS.left * PX_MM_X, dy: top - sy * FORM_MARKS.top * PX_MM_Y, sx, sy };
  }
  const p = PAPERS[s.paper === 'measured' ? 'v3' : s.paper];
  return { dx: p.dx, dy: p.dy, sx: p.sx, sy: p.sy };
}

/** How this device + printer puts a PDF page on paper: printed mm = o + k * pdf mm. */
function printerFit(s: Saved) {
  if (!s.printer) return { ox: 0, kx: 1, oy: 0, ky: 1 };
  const [a, b, c, d] = s.printer;
  const kx = (b - a) / (CAL_LINES.b - CAL_LINES.a), ky = (d - c) / (CAL_LINES.d - CAL_LINES.c);
  return { ox: a - kx * CAL_LINES.a, kx, oy: c - ky * CAL_LINES.c, ky };
}

export function placement(s: Saved = load()): Placement {
  const f = paperFit(s), pr = printerFit(s);
  // wanted on paper: f.d + f.s * px * mm/px + shift; the PDF point that the printer puts there:
  return {
    ax: (f.dx + s.dx - pr.ox) / pr.kx, kx: (f.sx * (s.sx / 100) * PX_MM_X) / pr.kx,
    ay: (f.dy + s.dy - pr.oy) / pr.ky, ky: (f.sy * (s.sy / 100) * PX_MM_Y) / pr.ky,
  };
}

/** Ctrl+P on the page (not the Print button) still prints numbers only through the browser; put the paper's
 *  position into the page for that. The browser may shrink it; the Print button's PDF does not. */
export function applyPrintCalibration(s: Saved = load()) {
  const f = paperFit(s);
  const root = document.documentElement;
  root.style.setProperty('--blank-dx', `${(f.dx + s.dx).toFixed(2)}mm`);
  root.style.setProperty('--blank-dy', `${(f.dy + s.dy).toFixed(2)}mm`);
  root.style.setProperty('--blank-sx', String(f.sx * s.sx / 100));
  root.style.setProperty('--blank-sy', String(f.sy * s.sy / 100));
}

const phone = () => matchMedia('(pointer: coarse)').matches;
const PRINT_HINT = () => phone()
  ? 'Tap <b>Print / share</b>, then <b>Print</b>. If the numbers miss the boxes, move them in <b>Print position</b>.'
  : 'Open it and print at <b>Actual size</b> (scale 100%), not “Fit”. If the numbers miss the boxes, move them in <b>Print position</b>.';

const fileName = (bills: Bill[]) => {
  const months = [...new Set(bills.map((b) => b.month))].join(', ');
  return (bills.length === 1 ? `Bill ${bills[0].supplier.name} ${months}` : `Bills ${months}`).replace(/[\\/:*?"<>|]+/g, ' ') + '.pdf';
};

/** Print the bill(s): numbers only as a PDF (default), or the full form with its design (browser printing).
 *  `boxes` also draws the outline of every box (a test print on plain paper, held against a form). */
export async function printBills(bills: Bill[], withDesign = false, boxes = false) {
  if (withDesign) {
    document.body.classList.add('print-full');
    const done = () => { document.body.classList.remove('print-full'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    return;
  }
  if (!bills.length) { toast('No bills to print', 'error'); return; }
  toast(bills.length > 3 ? `Making the PDF (${bills.length} pages)…` : 'Making the PDF…');
  try {
    offerPdf(await billsPdf(bills, placement(), boxes), fileName(bills), PRINT_HINT());
  } catch (e: any) {
    toast(e?.message || 'Could not make the PDF', 'error');
  }
}

/** Note shown above the sheet on screen (never printed). */
export const PRINT_NOTE = `<p class="no-print text-xs text-muted mb-2">🖨 <b>Print</b> makes a PDF with <b>only the numbers</b> (not the form design), to print on your blank bills. If they land off the boxes, move them in <b>Print position</b>.</p>`;

/** The shift typed for the older forms, shown once the form image changed (it may have been partly the printer's). */
function prevShiftNote() {
  try {
    const p = JSON.parse(localStorage.getItem(PREV_KEY) || 'null');
    if (!p || (!p.dx && !p.dy && (p.sx ?? 100) === 100 && (p.sy ?? 100) === 100)) return '';
    return `<p class="text-xs text-muted">Before the new maroon forms, this device used: move right ${p.dx || 0}, down ${p.dy || 0}, width ${p.sx ?? 100}%, height ${p.sy ?? 100}%. They were reset for the new forms; type them again only if the new forms print off the same way.</p>`;
  } catch { return ''; }
}

const numInput = (name: string, label: string, v: number | undefined) =>
  `<div><label class="label">${label}</label><input name="${name}" class="input" type="number" inputmode="decimal" step="0.5" min="0" max="300" value="${v ?? ''}" /></div>`;

/** Ruler measurements of the printer and the forms, a small shift, then print. */
export async function adjustPrintPosition(bills: Bill[]) {
  const s = load();
  const opts = (Object.keys(PAPERS) as PaperId[])
    .map((id) => `<option value="${id}" ${id === s.paper ? 'selected' : ''}>${PAPERS[id].label}</option>`).join('');
  const [A, B, C, D] = s.printer || [];
  const [T, Bo, L, R] = s.form || [];
  const asked = dialog('Print position', `
    <div><label class="label">Blank forms in the printer</label><select name="paper" class="input">${opts}</select></div>
    ${prevShiftNote()}
    <p class="text-sm text-muted">If the numbers land off the boxes, move them here. One row is about 5.5 mm: numbers one row too low → Move down −5.5. This device remembers it.</p>
    <div class="grid grid-cols-2 gap-3">
      <div><label class="label">Move right (mm)</label><input name="dx" class="input" type="number" step="0.5" value="${s.dx}" /></div>
      <div><label class="label">Move down (mm)</label><input name="dy" class="input" type="number" step="0.5" value="${s.dy}" /></div>
      <div><label class="label">Width (%)</label><input name="sx" class="input" type="number" step="0.5" min="70" max="130" value="${s.sx}" /></div>
      <div><label class="label">Height (%)</label><input name="sy" class="input" type="number" step="0.5" min="70" max="130" value="${s.sy}" /></div>
    </div>
    <p class="text-xs text-muted">Negative numbers move left / up. Width or height above 100 spreads the numbers further apart.</p>
    <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="boxes" /> Test print: also draw the box outlines (print on plain paper and hold it against a blank form)</label>

    <details class="border-t border-line pt-3" ${s.printer || s.form ? 'open' : ''}>
      <summary class="text-sm font-semibold cursor-pointer">Measure with a ruler instead (optional)</summary>
      <div class="space-y-3 pt-2">
        <p class="text-sm font-semibold">This phone/computer and printer</p>
        <p class="text-sm text-muted"><button type="button" class="btn-ghost !py-1" data-cal>Print the measuring page</button> on plain paper. With a ruler, measure in mm from the paper's <b>left edge</b> to lines A and B, and from the <b>top edge</b> to lines C and D. Leave empty if not measured.</p>
        <div class="grid grid-cols-4 gap-2">${numInput('a', 'A', A)}${numInput('b', 'B', B)}${numInput('c', 'C', C)}${numInput('d', 'D', D)}</div>
        <p class="text-sm font-semibold">The blank forms (for “Measured with a ruler” above)</p>
        <p class="text-sm text-muted">On a blank form, in mm: from the <b>top edge</b> of the paper to the line above row 1 and to the line under row 31; from the <b>left edge</b> to the left line of the خرچہ column and to the line on the right of the وزن column.</p>
        <div class="grid grid-cols-2 gap-2">${numInput('ft', 'Top → above row 1', T)}${numInput('fb', 'Top → under row 31', Bo)}${numInput('fl', 'Left → خرچہ left line', L)}${numInput('fr', 'Left → line right of وزن', R)}</div>
      </div>
    </details>`, 'Save and print');
  document.querySelector<HTMLButtonElement>('[data-cal]')?.addEventListener('click', async () => {
    try { offerPdf(await calibrationPdf(), 'Printer measuring page.pdf', `${PRINT_HINT().split('. If')[0]}. Print it the same way as the bills.`); }
    catch (e: any) { toast(e?.message || 'Could not make the PDF', 'error'); }
  });
  const v = await asked;
  if (!v) return;
  const four = (keys: string[]): Four | null | 'bad' => {
    const n = keys.map((k) => Number(v[k]));
    if (keys.every((k) => (v[k] ?? '') === '')) return null;
    if (n.some((x, i) => !(x > 0) || (v[keys[i]] ?? '') === '')) return 'bad';
    return n as Four;
  };
  const printer = four(['a', 'b', 'c', 'd']);
  const form = four(['ft', 'fb', 'fl', 'fr']);
  const next: Saved = { ...s, paper: (v.paper in PAPERS ? v.paper : s.paper) as PaperId, dx: Number(v.dx) || 0, dy: Number(v.dy) || 0,
    sx: Math.min(130, Math.max(70, Number(v.sx) || 100)), sy: Math.min(130, Math.max(70, Number(v.sy) || 100)) };
  // A measurement that would mean the printer or form is more than 15% off is a misread ruler or a swapped box.
  const sane = (k: number) => k > 0.85 && k < 1.15;
  if (printer === 'bad') return toast('Fill all four of A, B, C and D (or none).', 'error');
  if (printer) {
    const [a, b, c, d] = printer;
    if (!sane((b - a) / (CAL_LINES.b - CAL_LINES.a)) || !sane((d - c) / (CAL_LINES.d - CAL_LINES.c)))
      return toast('A, B, C, D look wrong: B should be about 170 mm more than A, and D about 257 mm more than C.', 'error');
  }
  next.printer = printer;
  if (form === 'bad') return toast('Fill all four form measurements (or none).', 'error');
  if (form) {
    const [t, b, l, r] = form;
    if (!sane((b - t) / ((FORM_MARKS.bottom - FORM_MARKS.top) * PX_MM_Y)) || !sane((r - l) / ((FORM_MARKS.right - FORM_MARKS.left) * PX_MM_X)))
      return toast(`The form measurements look wrong: row 1 to row 31 is about ${FORM_SPAN.y} mm, خرچہ to تاریخ about ${FORM_SPAN.x} mm.`, 'error');
  }
  next.form = form;
  if (next.paper === 'measured' && !next.form) return toast('For “Measured with a ruler”, fill the four form measurements.', 'error');
  store(next);
  applyPrintCalibration(next);
  await printBills(bills, false, v.boxes === 'on');
}
