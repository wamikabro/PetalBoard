// The advance (ایڈوانس) dialogs shared by the bill page and the supplier page: give / pay back / correct an
// entry, and the "how much to cut" field (cut from an open bill, or while closing the month).
import { esc, num, rs, today } from './format';
import { save } from './outbox';
import { dialog } from './ui';

type Entry = { id: number; kind: string; amount: number; on_date: string; note: string | null };

/** Add an advance entry, or correct one (`entry`). Returns null when cancelled. */
export async function advanceDialog(supplier: { id: number; name: string }, outstanding: number, entry?: Entry) {
  const kinds = [['given', 'Gave advance to supplier'], ['recovered', 'Supplier paid advance back in cash'], ['opening', 'Advance from before (opening)']];
  const v = await dialog(entry ? 'Correct this advance entry' : 'Advance', `
    <p class="text-sm text-muted">${esc(supplier.name)} · outstanding now <b class="text-ink">${rs(outstanding)}</b></p>
    <div><label class="label">What happened</label><select name="kind" class="input">${kinds.map(([k, t]) => `<option value="${k}" ${entry?.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="grid grid-cols-2 gap-3">
      <div><label class="label">Amount (Rs)</label><input name="amount" type="number" min="1" step="1" class="input" value="${entry ? Math.abs(entry.amount) : ''}" required /></div>
      <div><label class="label">Date</label><input name="on_date" type="date" class="input" value="${entry ? entry.on_date : today()}" required /></div>
    </div>
    <div><label class="label">Note (optional)</label><input name="note" class="input" value="${esc(entry?.note ?? '')}" /></div>`);
  if (!v) return null;
  const body = { kind: v.kind, amount: Number(v.amount), on_date: v.on_date, note: v.note || null };
  return entry
    ? save('PATCH', `/advances/${entry.id}`, body, `${supplier.name}: correct an advance entry (${v.kind} ${v.amount})`)
    : save('POST', `/suppliers/${supplier.id}/advances`, body, `${supplier.name}: advance ${v.kind} ${v.amount}`);
}

/** The most that can be cut from a bill, and why. `outstanding` includes what this bill already cut. */
export function cutLimit(outstanding: number, final: number) {
  const limit = Math.max(0, Math.min(outstanding, final));
  const why = outstanding <= 0 ? 'this supplier has no advance outstanding'
    : final <= 0 ? 'this bill leaves nothing for the supplier'
    : limit === outstanding ? `only ${rs(outstanding)} is outstanding` : `the bill leaves ${rs(final)} for the supplier`;
  return { limit, why };
}

export function cutFieldHtml(outstanding: number, final: number, value = 0) {
  const { limit, why } = cutLimit(outstanding, final);
  const b = (cut: string | number, label: string, off = false) =>
    `<button type="button" class="btn-ghost !py-1.5 !px-2 text-sm justify-center whitespace-nowrap" data-cut="${cut}" ${off ? 'disabled' : ''}>${label}</button>`;
  return `<div>
    <label class="label">Cut from the outstanding advance (Rs) · outstanding ${rs(outstanding)}</label>
    <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 mb-1.5" role="group" aria-label="How much to cut">
      ${b(0, 'None')}${b(Math.floor(limit / 2), `50% · ${num(Math.floor(limit / 2))}`, !limit)}${b(limit, `Full · ${num(limit)}`, !limit)}${b('custom', 'Custom', !limit)}
    </div>
    <input name="cut" type="number" min="0" max="${Math.max(limit, value)}" step="1" class="input" value="${value}" data-calc ${limit || value ? '' : 'readonly'} />
    <p class="text-xs mt-1 text-muted" data-cut-help>Up to ${rs(limit)}: ${why}.</p>
  </div>`;
}

/** Makes the cut field work inside a dialog's form; `onChange` runs now and on every change with the cut. */
export function wireCut(form: HTMLFormElement, outstanding: number, final: number, onChange: (cut: number) => void) {
  const { limit, why } = cutLimit(outstanding, final);
  const box = form.querySelector<HTMLInputElement>('[name=cut]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const help = form.querySelector('[data-cut-help]')!;
  let custom = false;
  const calc = () => {
    const cut = Number(box.value || 0);
    // Over the limit: say why and do not allow saving.
    const bad = cut > limit || cut < 0 || !Number.isInteger(cut);
    help.textContent = cut > limit ? `Too much: no more than ${rs(limit)} can be cut, because ${why}.`
      : bad ? 'Type a whole amount in rupees.' : `Up to ${rs(limit)}: ${why}.`;
    help.classList.toggle('text-bad', bad);
    help.classList.toggle('text-muted', !bad);
    box.classList.toggle('!border-bad', bad);
    submit.disabled = bad;
    form.querySelectorAll<HTMLButtonElement>('[data-cut]').forEach((b) => {
      const on = b.dataset.cut === 'custom' ? custom : !custom && Number(b.dataset.cut) === cut;
      b.classList.toggle('bg-brand-soft', on);
      b.classList.toggle('text-brand', on);
    });
    onChange(cut);
  };
  form.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-cut]');
    if (!b) return;
    custom = b.dataset.cut === 'custom';
    if (!custom) box.value = b.dataset.cut!;
    else { box.focus(); box.select(); }
    calc();
  });
  box.addEventListener('input', () => { custom = true; });
  form.addEventListener('input', calc);
  calc();
}

/** The dialog opened last (dialog() puts it at the end of the page). */
export const openForm = () => document.body.lastElementChild!.querySelector('form') as HTMLFormElement;
