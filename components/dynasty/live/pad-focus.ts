// A pad on the live screen's sheets and moments: the D-pad moves focus through the open
// dialog's controls, south presses the one in focus (or the moment's Continue), east or Menu
// backs out the way Escape does. The keyboard and the mouse already work there on their own.
import type { Slot } from '../../../lib/dynasty/live/pad-input';

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select,textarea,a[href]';

/** Left and right adjust a focused list without leaving its row. */
export function stepSelect(focused: HTMLElement | undefined, dir: -1 | 1) {
  if (!(focused instanceof HTMLSelectElement)) return false;
  const next = Math.max(0, Math.min(focused.options.length - 1, focused.selectedIndex + dir));
  if (next !== focused.selectedIndex) {
    focused.selectedIndex = next;
    focused.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}

/** One drawn frame while a sheet or a moment is open; `pressed` is true on a button's press. */
export function padOnLayer(pressed: (k: Slot) => boolean) {
  const all = document.querySelectorAll<HTMLElement>('[role="dialog"],[role="alertdialog"]'),
    d = all[all.length - 1];
  if (!d) return;
  const els = Array.from(d.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    ),
    at = els.indexOf(document.activeElement as HTMLElement);
  if (!els.length) return;
  const sideways = pressed('right') ? 1 : pressed('left') ? -1 : 0;
  if (sideways && d.classList.contains('camera-preview-sheet') && stepSelect(els[at], sideways))
    return;
  const step = pressed('down') || pressed('right') ? 1 : pressed('up') || pressed('left') ? -1 : 0;
  if (step) {
    const i = at < 0 ? (step > 0 ? 0 : els.length - 1) : (at + step + els.length) % els.length;
    els[i].focus();
    return;
  }
  if (pressed('south')) {
    const primary = d.querySelector<HTMLElement>('button.primary:not([disabled])');
    if (at >= 0) els[at].click();
    else if (primary) primary.click();
    else els[0].focus();
    return;
  }
  if (pressed('east') || pressed('menu'))
    (at >= 0 ? els[at] : d).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
}
