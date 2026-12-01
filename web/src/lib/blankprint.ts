// Printing bills. The default is "numbers only": just the handwriting-style entries, without the form
// picture, at the same places, so they land in the boxes of the shop's already printed blank forms.
// The screen still shows the form. "With design" prints the full form (for a PDF to send).
// Numbers-only pages are full A4 with no margin. Printers and print shops differ, so:
//  - PAPERS: where each batch of blank forms has the design on the sheet (measured from a photo of a printout).
//  - a fine adjustment on top (shift in mm, width and height in %), remembered per paper on this device.
import { dialog } from './ui';

const KEY = 'petalboard.blankPrint';

type Adjust = { dx: number; dy: number; sx: number; sy: number }; // mm, mm, %, %
type Saved = { paper: PaperId; adjust: Partial<Record<PaperId, Adjust>> };
type PaperId = keyof typeof PAPERS;

/** Where the form design sits on each batch of printed blank forms: shift (mm) and size (fraction) of the
 *  1132 x 1600 design laid over a 210 x 297 mm page. */
const PAPERS = {
  // The second batch (Dec 2026) was printed by another shop: the design is 98.3% as wide and 94.5% as tall
  // as the page, and starts 1.4 mm right and 12.6 mm down. Measured from a photo of a printed form.
  new: { label: 'New forms (from Dec 2026)', dx: 1.4, dy: 12.6, sx: 0.983, sy: 0.945 },
  // The first batch: the design fills the page.
  old: { label: 'First forms (design fills the page)', dx: 0, dy: 0, sx: 1, sy: 1 },
} as const;

const NO_ADJUST: Adjust = { dx: 0, dy: 0, sx: 100, sy: 100 };

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    // Saved before there were several papers: { dx, dy, scale } was for the first forms.
    if (raw && !raw.paper && ('dx' in raw || 'dy' in raw || 'scale' in raw)) {
      const s = Number(raw.scale) || 100;
      return { paper: 'new', adjust: { old: { dx: Number(raw.dx) || 0, dy: Number(raw.dy) || 0, sx: s, sy: s } } };
    }
    if (raw && raw.paper in PAPERS) return { paper: raw.paper, adjust: raw.adjust || {} };
  } catch { /* nothing saved or private window */ }
  return { paper: 'new', adjust: {} };
}
function store(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: just don't remember */ }
}
const adjustOf = (s: Saved): Adjust => ({ ...NO_ADJUST, ...(s.adjust[s.paper] || {}) });

/** Put the paper's position and the fine adjustment into the page (also used by Ctrl+P). Call once on load. */
export function applyPrintCalibration(s: Saved = load()) {
  const p = PAPERS[s.paper], a = adjustOf(s);
  const root = document.documentElement;
  root.style.setProperty('--blank-dx', `${(p.dx + a.dx).toFixed(2)}mm`);
  root.style.setProperty('--blank-dy', `${(p.dy + a.dy).toFixed(2)}mm`);
  root.style.setProperty('--blank-sx', String(p.sx * a.sx / 100));
  root.style.setProperty('--blank-sy', String(p.sy * a.sy / 100));
}

/** A page rule for numbers-only printing. The named page in billsheet.css is not understood by every
 *  browser; without it the browser adds margins, a header and footer, and shrinks the page to fit. */
function zeroMargins(on: boolean) {
  let el = document.getElementById('blank-page-rule');
  if (on && !el) {
    el = document.createElement('style');
    el.id = 'blank-page-rule';
    el.textContent = '@page { size: A4 portrait; margin: 0; }';
    document.head.appendChild(el);
  }
  if (!on) el?.remove();
}

/** Print the bill(s): numbers only (default), or the full form with its design.
 *  `boxes` also draws the outline of every box (a test print on plain paper, held against a form). */
export function printBills(withDesign = false, boxes = false) {
  applyPrintCalibration();
  const cls = withDesign ? 'print-full' : boxes ? 'print-boxes' : '';
  if (!withDesign) zeroMargins(true);
  if (cls) document.body.classList.add(cls);
  const done = () => {
    if (cls) document.body.classList.remove(cls);
    zeroMargins(false);
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

/** Note shown above the sheet on screen (never printed). */
export const PRINT_NOTE = `<p class="no-print text-xs text-muted mb-2">🖨 <b>Print</b> sends <b>only the numbers</b> (not the form design) so they land on your printed blank bills. In the print window choose margins “None”, scale 100% (not “Fit to page”) and turn off headers and footers. If a web address or “Page 1 of 1” comes out on the paper, those settings were not used.</p>`;

/** Ask which blank forms are in the printer, and for a fine shift and size of the numbers. */
export async function adjustPrintPosition() {
  const s = load();
  const a = adjustOf(s);
  const opts = (Object.keys(PAPERS) as PaperId[])
    .map((id) => `<option value="${id}" ${id === s.paper ? 'selected' : ''}>${PAPERS[id].label}</option>`).join('');
  const asked = dialog('Print position', `
    <div><label class="label">Blank forms in the printer</label><select name="paper" class="input">${opts}</select></div>
    <p class="text-sm text-muted">Only if the numbers still land a little off the boxes, move them here (for the forms chosen above). This device remembers it.</p>
    <div class="grid grid-cols-2 gap-3">
      <div><label class="label">Move right (mm)</label><input name="dx" class="input" type="number" step="0.5" value="${a.dx}" /></div>
      <div><label class="label">Move down (mm)</label><input name="dy" class="input" type="number" step="0.5" value="${a.dy}" /></div>
      <div><label class="label">Width (%)</label><input name="sx" class="input" type="number" step="0.5" min="70" max="130" value="${a.sx}" /></div>
      <div><label class="label">Height (%)</label><input name="sy" class="input" type="number" step="0.5" min="70" max="130" value="${a.sy}" /></div>
    </div>
    <p class="text-xs text-muted">Negative numbers move left / up. Width or height above 100 spreads the numbers further apart.</p>
    <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="boxes" /> Test print: also draw the box outlines (print on plain paper and hold it against a blank form)</label>`, 'Save and print');
  // Each kind of form keeps its own adjustment: show the chosen one's.
  const select = document.querySelector<HTMLSelectElement>('select[name="paper"]');
  select?.addEventListener('change', () => {
    const form = select.form!;
    const b = adjustOf({ ...s, paper: select.value as PaperId });
    for (const k of ['dx', 'dy', 'sx', 'sy'] as const) (form.elements.namedItem(k) as HTMLInputElement).value = String(b[k]);
  });
  const v = await asked;
  if (!v) return;
  const paper = (v.paper in PAPERS ? v.paper : s.paper) as PaperId;
  const typed: Adjust = { dx: Number(v.dx) || 0, dy: Number(v.dy) || 0, sx: Number(v.sx) || 100, sy: Number(v.sy) || 100 };
  const saved: Saved = { paper, adjust: { ...s.adjust, [paper]: typed } };
  store(saved);
  applyPrintCalibration(saved);
  printBills(false, v.boxes === 'on');
}
