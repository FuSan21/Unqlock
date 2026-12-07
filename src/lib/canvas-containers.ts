// Collapsing and expanding every container on the canvas through Unqork's own chevrons.
// A container's row is its collapsible trigger, with `aria-expanded`; its `svg.lucide-chevron-down` toggles it
// without selecting the component. Unqork keeps each container's state by key while the module is open, so a
// container collapsed inside a collapsed one stays collapsed when the outer one opens again; a collapsed
// container unmounts its children.
export const rowSelector = '[data-component-key][data-slot="collapsible-trigger"]';

export const rows = (root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(rowSelector)];
export const isExpanded = (row: Element) => row.getAttribute('aria-expanded') === 'true';
export const isCollapsed = (row: Element) => row.getAttribute('aria-expanded') === 'false';

function toggle(row: Element) {
  const chevron = row.querySelector('svg.lucide-chevron-down');
  if (!chevron) return false;
  chevron.dispatchEvent(new MouseEvent('click', { bubbles:true, cancelable:true, view:window }));
  return true;
}

// The state the canvas toolbar button offers: collapse while any rendered container is open, otherwise expand
// while one is collapsed, or nothing without containers.
export function next(root: ParentNode = document): 'collapse' | 'expand' | null {
  const all = rows(root);
  return all.some(isExpanded) ? 'collapse' : all.some(isCollapsed) ? 'expand' : null;
}

// Innermost first, in reverse document order, so every rendered container keeps its collapsed state before the
// one around it unmounts it. Returns how many it collapsed.
export function collapseAll(root: ParentNode = document) {
  let count = 0;
  for (const row of rows(root).reverse()) if (isExpanded(row) && row.isConnected && toggle(row)) count++;
  return count;
}

// Opens every rendered collapsed container, outermost first. Their children mount a few frames later, so
// expanding a whole module repeats this until nothing is left collapsed. Returns how many it opened.
export function expandRendered(root: ParentNode = document) {
  let count = 0;
  for (const row of rows(root)) if (isCollapsed(row) && row.isConnected && toggle(row)) count++;
  return count;
}

const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

// Expands containers level by level, waiting for each level's children to mount, for at most `rounds` levels.
export async function expandAll(root: ParentNode = document, rounds = 30) {
  for (let round = 0; round < rounds; round++) {
    if (!expandRendered(root)) {
      // Nothing collapsed is rendered yet; give the last level's children a few frames before deciding.
      let more = false;
      for (let wait = 0; wait < 6 && !more; wait++) { await frame(); more = rows(root).some(isCollapsed); }
      if (!more) return;
      continue;
    }
    await frame();
    await frame();
  }
}
