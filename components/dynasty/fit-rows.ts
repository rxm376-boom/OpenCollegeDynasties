/**
 * A graphic's lists show only the whole rows that fit (docs/design/big-moments.md). CSS wraps
 * the rows that don't fit into a column off each card's edge; this ends every list in the moment on
 * the last row that did, without its divider, so each card closes on a whole row with no empty
 * band. All lists are measured in one layout and then set together, so fixing one can't squeeze
 * another.
 */
export function fitRows(moment: HTMLElement) {
  const lists = [...moment.querySelectorAll<HTMLElement>('.graphic-list')];
  for (const list of lists) {
    list.classList.remove('is-fitted');
    list.querySelector('ul')?.style.removeProperty('height');
    for (const row of list.querySelectorAll('li.is-last-shown'))
      row.classList.remove('is-last-shown');
  }
  const fits = lists.flatMap((list) => {
    const ul = list.querySelector('ul');
    if (!ul) return [];
    // a row shows when it lies whole inside its list: one column of rows wraps the rest off the
    // card's edge, a list in columns (a vote's side) cuts them off under its last whole row, and
    // a card cut shorter than its list ends the rows where the card does
    // measured on screen, so a zoomed graphic reads the same; the list's height is set back in
    // its own (unzoomed) pixels
    const box = ul.getBoundingClientRect(),
      zoom = (ul as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1,
      end = Math.min(
        box.bottom,
        list.getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(list).paddingBottom) * zoom,
        // the band the card sits in (a vote's sides) may cut it shorter still
        list.parentElement?.getBoundingClientRect().bottom ?? Infinity,
      ),
      rows = [...ul.children] as HTMLElement[],
      // a row's bottom inside the list, unrounded (offsetTop and offsetHeight round to whole
      // pixels, which cut the last row by a hair)
      bottom = (r: HTMLElement) => (r.getBoundingClientRect().bottom - box.top) / zoom,
      shown = rows.filter((r) => {
        const x = r.getBoundingClientRect();
        return x.right <= box.right + 1 && x.bottom <= end + 1;
      });
    if (!shown.length || shown.length === rows.length) return [];
    const height = Math.max(...shown.map(bottom));
    return [{ list, last: shown.filter((r) => bottom(r) > height - 1), height }];
  });
  for (const { list, last, height } of fits) {
    for (const row of last) row.classList.add('is-last-shown');
    list.querySelector('ul')!.style.height = `${height}px`;
    list.classList.add('is-fitted');
  }
}
