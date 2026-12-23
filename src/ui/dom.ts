export type Child = Node | string | number | null | undefined | false | readonly Child[];

/** Ajoute des enfants (nœuds, texte ou tableaux imbriqués) à un élément. */
export function append(parent: Node, ...children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      append(parent, ...(child as readonly Child[]));
    } else if (child instanceof Node) {
      parent.appendChild(child);
    } else if (typeof child === 'string') {
      parent.appendChild(document.createTextNode(child));
    } else if (typeof child === 'number') {
      parent.appendChild(document.createTextNode(`${child}`));
    }
  }
}

/** Crée un élément avec une classe et des enfants. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  append(node, ...children);
  return node;
}

export function div(className = '', ...children: Child[]): HTMLDivElement {
  return h('div', className, ...children);
}

export function span(className = '', ...children: Child[]): HTMLSpanElement {
  return h('span', className, ...children);
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function setText(node: Element, text: string): void {
  node.textContent = text;
}

export function button(
  className: string,
  content: Child | Child[] = '',
  onClick?: (event: MouseEvent) => void,
): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  if (className) el.className = className;
  if (Array.isArray(content)) append(el, ...content);
  else append(el, content);
  if (onClick) el.addEventListener('click', onClick);
  return el;
}

/* -------------------------------------------------------------------------- */
/*                                  Icônes                                    */
/* -------------------------------------------------------------------------- */

const ICON_PATHS = {
  soundOn:
    '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/>',
  soundOff: '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  leave: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4"/><path d="M18 12H9"/>',
  share:
    '<circle cx="6" cy="12" r="2.5"/><circle cx="17" cy="5" r="2.5"/><circle cx="17" cy="19" r="2.5"/><path d="M8.2 10.8l6.6-4.6M8.2 13.2l6.6 4.6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15H4V4h11v1"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  smile:
    '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.5 2.2 2.2 3.5 2.2s2.5-.7 3.5-2.2"/><path d="M9 9.5h.01M15 9.5h.01"/>',
  crown: '<path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5L3 7z"/>',
  play: '<path d="M7 4.5v15l12-7.5-12-7.5z" fill="currentColor" stroke="none"/>',
  users:
    '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 6"/><path d="M17.5 14.8c2.1.6 3.5 2.4 3.5 5.2"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-6h4v6"/>',
  link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 4v5h-5"/>',
  trophy:
    '<path d="M8 4h8v4a4 4 0 0 1-8 0V4z"/><path d="M8 6H4.5c0 3 1.5 4.5 4 5M16 6h3.5c0 3-1.5 4.5-4 5"/><path d="M12 12v4M8.5 20h7M10 16h4l.5 4h-5l.5-4z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  bolt: '<path d="M13 2L5 13h6l-1 9 9-12h-6l0-8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  door: '<path d="M5 21V4a1 1 0 0 1 1-1h12v18"/><path d="M3 21h18"/><path d="M15 12h.01"/>',
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function icon(name: IconName, size = 18): HTMLSpanElement {
  const wrapper = document.createElement('span');
  wrapper.className = 'ico';
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name]}</svg>`;
  return wrapper;
}

/* -------------------------------------------------------------------------- */
/*                                  Toasts                                    */
/* -------------------------------------------------------------------------- */

let toastContainer: HTMLDivElement | null = null;

function ensureToastContainer(): HTMLDivElement {
  if (!toastContainer) {
    toastContainer = div('toast-stack');
    toastContainer.setAttribute('aria-live', 'polite');
    toastContainer.setAttribute('aria-atomic', 'false');
    document.body.appendChild(toastContainer);
  }
  return toastContainer;
}

export function toast(
  message: string,
  tone: 'info' | 'success' | 'error' = 'info',
  duration = 3200,
): void {
  const container = ensureToastContainer();
  const item = div(`toast toast--${tone}`, message);
  container.appendChild(item);
  window.setTimeout(() => {
    item.classList.add('toast--out');
    window.setTimeout(() => item.remove(), 260);
  }, duration);
}

/* -------------------------------------------------------------------------- */
/*                               Copie / partage                              */
/* -------------------------------------------------------------------------- */

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // On tente la méthode de secours ci-dessous.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
