// Renders a bill on the shop's own printed form (web/public/bill/empty-bill.jpg), writing the entries
// into its boxes the way they were written by hand. Used by the bill page and "print all bills".
// Styles: src/styles/billsheet.css. The form image is the whole sheet at 1240 x 1655 px, 5.905 px/mm both ways
// (210 x 280 mm: the forms are torn from a pad, so a sheet is shorter than A4), made by
// data/forms/rectify_form.py from the owner's phone scan of a blank form ("New Bill Design.pdf", Dec 2026,
// maroon design with a printed نمبر). The script straightens the bent scan (rows evenly spaced, paper edges
// straight), takes the top edge below the scan's white strip and the height at the same scale as the width,
// then measures every line below on the result. Where the printer really puts them: lib/blankprint.ts PAPERS.
import { shownParts, type Shown } from './billprefs';
import { esc, kg, num } from './format';

export const FORM_IMAGE = '/bill/empty-bill.jpg';
const W = 1240;
const H = 1655;

/** Day cells are written plain on paper: 1105, not 1,105. */
const plain = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));

export type Settings = {
  name_ur: string; name_en: string; tagline_ur: string; address_ur: string; proprietor_label_ur: string;
  proprietor1_name_ur: string; proprietor1_phone: string; proprietor2_name_ur: string; proprietor2_phone: string;
};

export type Kharcha = { id: number; amount: number; tag: string | null; note: string | null };
export type Day = {
  day: number; weight: number | null; rate: number | null; amount: number | null; note: string | null;
  kharcha: Kharcha[]; kharcha_total: number; mismatch?: number;
};
export type Bill = {
  id: number; month: string; status: 'open' | 'closed'; commission_pct: number; opening_due: number; note: string | null;
  supplier: { id: number; name: string; name_ur: string | null; phone: string | null };
  flower: { id: number; name: string; name_ur: string | null } | null;
  days: Day[];
  totals: { total: number; commission: number; net: number; kharcha: number; opening_due: number; final: number;
            weight: number; days_supplied: number; avg_rate: number | null };
  settlement: { paid_cash: number | null; advance_cut: number | null; carried: number | null; closed_at: string | null };
  advance_balance: number;      // at the end of the bill's month: what the ایڈوانس box says
  advance_outstanding: number;  // now
  warnings: string[];
  paper_totals: Record<string, number> | null;
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- measured on the form image (pixels; data/forms/rectify_form.py prints them) ----
// Day rows: row k runs from ROW_LINES[k-1] to ROW_LINES[k]. Rows 2-30 are evenly spaced; row 1 (under the header)
// and row 31 (on the table's bottom border) are a little taller on the paper too.
const ROW_LINES = [449, 486, 521, 556, 591, 625, 660, 694, 728, 762, 796, 830, 864, 898, 934, 968, 1002, 1037, 1071, 1106,
  1140, 1175, 1210, 1244, 1278, 1312, 1346, 1380, 1414, 1449, 1485, 1524];
// Columns left to right: kharcha | amount | rate | weight | (printed day number, up to 1163)
const COLS = { kharcha: [423, 561], amount: [561, 704], rate: [704, 857], weight: [857, 1002] } as const;
const BOX = {
  name: [462, 315, 1090, 361],        // on the line after نام (the line is at y 363)
  month: [800, 233, 1062, 278],       // on the line after تاریخ (top right, line at y 280)
  // نمبر (left of نام) is the form's own printed serial number: nothing is written there.
  advance: [64, 776, 298, 832],       // ایڈوانس box, left of the label
  total: [62, 843, 298, 905],         // ٹوٹل رقم
  commission: [62, 907, 298, 959],    // کمیشن
  net: [62, 960, 298, 1011],          // رقم
  kharcha: [62, 1013, 298, 1066],     // خرچہ
  final: [64, 1450, 296, 1523],       // white part of the ٹوٹل box
  settle: [44, 1529, 420, 1565],      // under the ٹوٹل box (closed bills), above the دستخط label and line (y 1592)
} as const;

const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;

/** What is written on the sheet, independent of how it is drawn: the screen (HTML) and the print PDF
 *  (lib/pdfprint.ts) both draw these cells. Positions are form-image pixels. */
export type Seg = { t: string; sup?: boolean };
export type InkKind = '' | 'bs-ur' | 'bs-small' | 'bs-tiny' | 'bs-big';
export type Ink = { segs: Seg[]; kind: InkKind };
export type Cell = { box: readonly number[]; inks: Ink[]; cls: '' | 'bs-line' | 'bs-off' | 'bs-flag' };
export const SHEET = { W, H, ROW_LINES, COLS, BOX };

const ink = (t: string, kind: InkKind = ''): Ink[] => (t ? [{ segs: [{ t }], kind }] : []);
const cell = (box: readonly number[], inks: Ink[], cls: Cell['cls'] = ''): Cell => ({ box, inks, cls });

function kharchaSegs(d: Day, opening: number): Seg[] {
  const segs: Seg[] = [];
  const add = (t: string) => { if (segs.length) segs.push({ t: '+' }); segs.push({ t }); };
  if (d.day === 1 && opening > 0) add(plain(opening));
  for (const k of d.kharcha) {
    add(plain(k.amount));
    if (k.tag) segs.push({ t: k.tag, sup: true });
  }
  return segs;
}

/** Final total written the way the shop writes it: "2641/=" or "-23931". */
const finalText = (v: number) => (v < 0 ? `-${num(-v)}` : `${num(v)}/=`);

/** What happened to the final. The advance is only mentioned when it is chosen to be on the bill. */
function settlementNote(bill: Bill, showAdvance: boolean): string {
  const st = bill.settlement;
  const bits: string[] = [];
  if (st.paid_cash) bits.push(st.paid_cash > 0 ? `Paid ${num(st.paid_cash)}` : `Received ${num(-st.paid_cash)}`);
  if (st.advance_cut && showAdvance) bits.push(st.advance_cut > 0 ? `Advance cut ${num(st.advance_cut)}` : `To advance ${num(-st.advance_cut)}`);
  if (st.carried) bits.push(`Carried ${st.carried < 0 ? '-' : ''}${num(Math.abs(st.carried))}`);
  return bits.join(' · ') || (bill.status === 'closed' ? 'Settled' : '');
}

export function billCells(bill: Bill, show: Shown = shownParts()): Cell[] {
  const [y, m] = bill.month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const t = bill.totals;
  const cells: Cell[] = [];

  // "Ajaz (Genda)" is written on paper as "Ajaz" with the flower beside it.
  const paperName = bill.flower?.name_ur ? bill.supplier.name.replace(/\s*\([^)]*\)\s*$/, '') : bill.supplier.name;
  cells.push(cell(BOX.name, [...ink(paperName), ...ink(bill.flower?.name_ur || '', 'bs-ur')], 'bs-line'));
  cells.push(cell(BOX.month, ink(`${MONTH_SHORT[m - 1]} ${y}`), 'bs-line'));

  for (let day = 1; day <= 31; day++) {
    const top = ROW_LINES[day - 1], bottom = ROW_LINES[day];
    if (day > daysInMonth) {
      cells.push(cell([COLS.kharcha[0], top, COLS.weight[1], bottom], [], 'bs-off'));
      continue;
    }
    const d = bill.days[day - 1];
    if (!d) continue;
    const supplied = d.weight !== null || d.amount !== null;
    if (supplied) {
      cells.push(cell([COLS.weight[0], top, COLS.weight[1], bottom], ink(kg(d.weight))));
      cells.push(cell([COLS.rate[0], top, COLS.rate[1], bottom], ink(plain(d.rate))));
      cells.push(cell([COLS.amount[0], top, COLS.amount[1], bottom], ink(plain(d.amount)), d.mismatch !== undefined ? 'bs-flag' : ''));
    }
    const kh = kharchaSegs(d, bill.opening_due);
    if (kh.length) {
      const len = kh.map((g) => g.t).join('').length;
      cells.push(cell([COLS.kharcha[0], top, COLS.kharcha[1], bottom], [{ segs: kh, kind: len > 11 ? 'bs-tiny' : len > 7 ? 'bs-small' : '' }]));
    }
  }

  const commission = bill.commission_pct > 0;
  if (show.advance && bill.advance_balance) cells.push(cell(BOX.advance, ink(num(bill.advance_balance))));
  if (show.total) cells.push(cell(BOX.total, ink(num(t.total))));
  if (show.commission && commission) cells.push(cell(BOX.commission, ink(num(t.commission))));
  if (show.net && commission) cells.push(cell(BOX.net, ink(num(t.net))));
  const kharchaAll = t.kharcha + Math.max(t.opening_due, 0);
  if (show.kharcha && kharchaAll) cells.push(cell(BOX.kharcha, ink(num(kharchaAll))));
  if (show.final) cells.push(cell(BOX.final, ink(finalText(t.final), 'bs-big')));
  const note = show.note ? settlementNote(bill, show.advance) : '';
  if (note) cells.push(cell(BOX.settle, ink(note, 'bs-small')));
  return cells;
}

const inkHtml = (k: Ink) =>
  `<span class="bs-ink ${k.kind}">${k.segs.map((g) => (g.sup ? `<sup>${esc(g.t)}</sup>` : esc(g.t))).join('')}</span>`;

export function billSheetHtml(bill: Bill, _s?: Settings): string {
  const [y, m] = bill.month.split('-').map(Number);
  const parts = billCells(bill).map(({ box: [x0, y0, x1, y1], inks, cls }) =>
    `<div class="bs-at ${cls}" style="left:${pct(x0, W)};top:${pct(y0, H)};width:${pct(x1 - x0, W)};height:${pct(y1 - y0, H)}">${inks.map(inkHtml).join('')}</div>`);
  return `
<article class="bs-sheet" aria-label="Bill for ${esc(bill.supplier.name)}, ${MONTH_SHORT[m - 1]} ${y}">
  <img class="bs-form" src="${FORM_IMAGE}" alt="" />
  ${parts.join('\n  ')}
</article>`;
}
