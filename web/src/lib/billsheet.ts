// Renders a bill on the shop's own printed form (web/public/bill/empty-bill.jpg), writing the entries
// into its boxes the way they were written by hand. Used by the bill page and "print all bills".
// Styles: src/styles/billsheet.css. The form image is the whole A4 sheet at 1240 x 1754 px (5.905 px/mm), made
// by data/forms/rectify_form.py from the owner's phone scan of a blank form ("New Bill Design.pdf", Dec 2026,
// maroon design with a printed نمبر). The scan was bent and squashed; the script straightens it so the table rows
// are evenly spaced and the paper edges straight, then measures every line below on the straightened image.
import { esc, kg, num } from './format';

export const FORM_IMAGE = '/bill/empty-bill.jpg';
const W = 1240;
const H = 1754;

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
  advance_balance: number;
  warnings: string[];
  paper_totals: Record<string, number> | null;
};

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- measured on the form image (pixels; data/forms/rectify_form.py prints them) ----
// Day rows: row k runs from ROW_LINES[k-1] to ROW_LINES[k]. Rows 2-30 are 6.1 mm; row 1 (under the header) and
// row 31 (on the table's bottom border) are a little taller on the paper too.
const ROW_LINES = [490, 529, 565, 602, 638, 675, 711, 747, 783, 818, 854, 889, 925, 961, 998, 1034, 1070, 1106, 1142, 1178,
  1215, 1251, 1287, 1323, 1359, 1394, 1430, 1465, 1502, 1538, 1576, 1617];
// Columns left to right: kharcha | amount | rate | weight | (printed day number, up to 1163)
const COLS = { kharcha: [423, 561], amount: [561, 704], rate: [704, 857], weight: [857, 1002] } as const;
const BOX = {
  name: [462, 350, 1090, 398],        // on the line after نام (the line is at y 400)
  month: [800, 264, 1062, 311],       // on the line after تاریخ (top right, line at y 313)
  // نمبر (left of نام) is the form's own printed serial number: nothing is written there.
  advance: [64, 833, 298, 891],       // ایڈوانس box, left of the label
  total: [62, 903, 298, 968],         // ٹوٹل رقم
  commission: [62, 970, 298, 1024],   // کمیشن
  net: [62, 1026, 298, 1079],         // رقم
  kharcha: [62, 1081, 298, 1137],     // خرچہ
  final: [64, 1539, 296, 1616],       // white part of the ٹوٹل box
  settle: [44, 1622, 420, 1660],      // under the ٹوٹل box (closed bills), above the دستخط label and line (y 1688)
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

function settlementNote(bill: Bill): string {
  const st = bill.settlement;
  const bits: string[] = [];
  if (st.paid_cash) bits.push(st.paid_cash > 0 ? `Paid ${num(st.paid_cash)}` : `Received ${num(-st.paid_cash)}`);
  if (st.advance_cut) bits.push(st.advance_cut > 0 ? `Advance cut ${num(st.advance_cut)}` : `To advance ${num(-st.advance_cut)}`);
  if (st.carried) bits.push(`Carried ${st.carried < 0 ? '-' : ''}${num(Math.abs(st.carried))}`);
  return bits.join(' · ') || 'Settled';
}

export function billCells(bill: Bill): Cell[] {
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
  if (bill.advance_balance) cells.push(cell(BOX.advance, ink(num(bill.advance_balance))));
  cells.push(cell(BOX.total, ink(num(t.total))));
  if (commission) {
    cells.push(cell(BOX.commission, ink(num(t.commission))));
    cells.push(cell(BOX.net, ink(num(t.net))));
  }
  const kharchaAll = t.kharcha + Math.max(t.opening_due, 0);
  if (kharchaAll) cells.push(cell(BOX.kharcha, ink(num(kharchaAll))));
  cells.push(cell(BOX.final, ink(finalText(t.final), 'bs-big')));
  if (bill.status === 'closed') cells.push(cell(BOX.settle, ink(settlementNote(bill), 'bs-small')));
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
