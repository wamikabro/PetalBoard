// Which boxes on the left side of the bill are filled in: one checkbox each above the sheet (bill page and
// "print all"). The last choice is remembered on this device and used for every bill, on screen and in print.
// Only the writing is left out; nothing else on the sheet moves.
export const PARTS = {
  advance: { label: 'Advance', ur: 'ایڈوانس', on: false },   // off until asked for
  total: { label: 'Total', ur: 'ٹوٹل رقم', on: true },
  commission: { label: 'Commission', ur: 'کمیشن', on: true },
  net: { label: 'Net', ur: 'رقم', on: true },
  kharcha: { label: 'Kharcha', ur: 'خرچہ', on: true },
  final: { label: 'Final total', ur: 'ٹوٹل', on: true },
  note: { label: 'Paid / carried note', ur: '', on: true },
} as const;
export type Part = keyof typeof PARTS;
export type Shown = Record<Part, boolean>;

const KEY = 'petalboard.bill.show';
const NAMES = Object.keys(PARTS) as Part[];
let memory: Partial<Shown> = {}; // for private windows, where nothing can be stored

export function shownParts(): Shown {
  let saved: Partial<Shown> = memory;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null') || memory; } catch { /* keep memory */ }
  return Object.fromEntries(NAMES.map((k) => [k, typeof saved[k] === 'boolean' ? saved[k] : PARTS[k].on])) as Shown;
}

/** The checkboxes. Call onPartsChange once to react to them. */
export function partsHtml(): string {
  const s = shownParts();
  return `<fieldset class="no-print flex flex-wrap items-center gap-x-4 gap-y-2 text-sm mb-3">
    <legend class="sr-only">Show on the bill</legend>
    <span class="text-muted" aria-hidden="true">Show on the bill:</span>
    ${NAMES.map((k) => `<label class="inline-flex items-center gap-1.5 cursor-pointer"><input type="checkbox" class="w-4 h-4 accent-brand" data-show="${k}" ${s[k] ? 'checked' : ''} />${PARTS[k].label}${PARTS[k].ur ? ` <span class="urdu text-xs text-muted">${PARTS[k].ur}</span>` : ''}</label>`).join('')}
  </fieldset>`;
}

/** Save a ticked or unticked box straight away, then redraw the sheet(s). */
export function onPartsChange(redraw: () => void) {
  document.addEventListener('change', (e) => {
    const box = e.target as HTMLInputElement;
    const k = box.dataset?.show as Part | undefined;
    if (!k || !(k in PARTS)) return;
    memory = { ...shownParts(), [k]: box.checked };
    try { localStorage.setItem(KEY, JSON.stringify(memory)); } catch { /* private window */ }
    redraw();
  });
}
