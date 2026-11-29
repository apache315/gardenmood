// ARIA tabs for the composer: click or arrow keys switch panels.

export type TabName = 'link' | 'file' | 'thought';

const tabs = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="tab"][data-tab]'));

export function selectTab(name: TabName, focus = false): void {
  for (const tab of tabs()) {
    const selected = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '');
    if (panel) panel.hidden = !selected;
    if (selected && focus) tab.focus();
  }
}

export function initTabs(): void {
  const list = tabs();
  list.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab as TabName));
    tab.addEventListener('keydown', (event) => {
      const next =
        event.key === 'ArrowRight' ? (i + 1) % list.length
        : event.key === 'ArrowLeft' ? (i - 1 + list.length) % list.length
        : event.key === 'Home' ? 0
        : event.key === 'End' ? list.length - 1
        : -1;
      if (next < 0) return;
      event.preventDefault();
      selectTab(list[next].dataset.tab as TabName, true);
    });
  });
}
