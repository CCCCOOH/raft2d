/**
 * Procedural SVG icon factory. Every icon is built in code through inline SVG DOM
 * nodes; no external icon font, raster image or icon pack is referenced.
 */

export type ProceduralIconName =
  | 'anchor'
  | 'bell'
  | 'block'
  | 'arrowLeft'
  | 'arrowRight'
  | 'book'
  | 'check'
  | 'chat'
  | 'cloud'
  | 'close'
  | 'compass'
  | 'dusk'
  | 'hammer'
  | 'help'
  | 'home'
  | 'info'
  | 'island'
  | 'key'
  | 'link'
  | 'lock'
  | 'logout'
  | 'mail'
  | 'menu'
  | 'moon'
  | 'note'
  | 'play'
  | 'plus'
  | 'radar'
  | 'refresh'
  | 'save'
  | 'send'
  | 'settings'
  | 'shark'
  | 'shield'
  | 'shieldCheck'
  | 'ship'
  | 'star'
  | 'sun'
  | 'switch'
  | 'unlock'
  | 'user'
  | 'users'
  | 'warning'
  | 'wind';

interface IconShape {
  tag: 'path' | 'circle' | 'rect' | 'line' | 'polyline' | 'ellipse';
  attrs: Record<string, string | number>;
}

export interface ProceduralIconSpec {
  viewBox: string;
  shapes: IconShape[];
}

const stroke = (extra: Record<string, string | number> = {}): Record<string, string | number> => ({
  fill: 'none',
  'stroke-width': 1.8,
  ...extra,
});

const ICONS: Record<ProceduralIconName, ProceduralIconSpec> = {
  anchor: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 5, r: 2.2 }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 7.2, x2: 12, y2: 20 }) },
      { tag: 'line', attrs: stroke({ x1: 8, y1: 10.5, x2: 16, y2: 10.5 }) },
      { tag: 'path', attrs: stroke({ d: 'M4 14c0 4 3.6 6 8 6s8-2 8-6' }) },
      { tag: 'path', attrs: stroke({ d: 'M4 14l-1.8-2.2M4 14l2.6-1.2M20 14l1.8-2.2M20 14l-2.6-1.2' }) },
    ],
  },
  bell: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.6 2.1H4.9z' }) },
      { tag: 'path', attrs: stroke({ d: 'M10 19.2a2.2 2.2 0 0 0 4 0' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 3.6, x2: 12, y2: 5.6 }) },
    ],
  },
  block: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 8.5 }) },
      { tag: 'line', attrs: stroke({ x1: 6.2, y1: 6.2, x2: 17.8, y2: 17.8 }) },
    ],
  },
  arrowLeft: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'line', attrs: stroke({ x1: 19, y1: 12, x2: 5, y2: 12 }) },
      { tag: 'polyline', attrs: stroke({ points: '11,6 5,12 11,18' }) },
    ],
  },
  arrowRight: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'line', attrs: stroke({ x1: 5, y1: 12, x2: 19, y2: 12 }) },
      { tag: 'polyline', attrs: stroke({ points: '13,6 19,12 13,18' }) },
    ],
  },
  book: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M5 5.2c2.6-.8 5-.5 7 .9 2-1.4 4.4-1.7 7-.9v12.6c-2.6-.8-5-.5-7 .9-2-1.4-4.4-1.7-7-.9z' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 6.1, x2: 12, y2: 18.7 }) },
    ],
  },
  check: {
    viewBox: '0 0 24 24',
    shapes: [{ tag: 'polyline', attrs: stroke({ points: '4.5,12.5 9.5,17.5 19.5,6.5' }) }],
  },
  chat: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M4.5 6.5h15v10H10l-4.5 3.5v-3.5h-1z' }) },
      { tag: 'line', attrs: stroke({ x1: 8.5, y1: 10.2, x2: 15.5, y2: 10.2 }) },
      { tag: 'line', attrs: stroke({ x1: 8.5, y1: 13.2, x2: 13, y2: 13.2 }) },
    ],
  },
  cloud: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M7 18.5h10.2a3.8 3.8 0 0 0 .5-7.6A5.6 5.6 0 0 0 7 9.7 4.4 4.4 0 0 0 7 18.5z' }) },
    ],
  },
  close: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'line', attrs: stroke({ x1: 6, y1: 6, x2: 18, y2: 18 }) },
      { tag: 'line', attrs: stroke({ x1: 18, y1: 6, x2: 6, y2: 18 }) },
    ],
  },
  compass: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 8.5 }) },
      { tag: 'polyline', attrs: stroke({ points: '15.5,8.5 13.2,13.2 8.5,15.5 10.8,10.8 15.5,8.5' }) },
    ],
  },
  dusk: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M4 17h16' }) },
      { tag: 'path', attrs: stroke({ d: 'M7 17a5 5 0 0 1 10 0' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 5, x2: 12, y2: 8 }) },
      { tag: 'line', attrs: stroke({ x1: 5.5, y1: 9, x2: 7.5, y2: 11 }) },
      { tag: 'line', attrs: stroke({ x1: 18.5, y1: 9, x2: 16.5, y2: 11 }) },
    ],
  },
  hammer: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M13.5 6.5l4 4-2.2 2.2-4-4z' }) },
      { tag: 'line', attrs: stroke({ x1: 11.5, y1: 9.5, x2: 5, y2: 16 }) },
    ],
  },
  help: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 8.6 }) },
      { tag: 'path', attrs: stroke({ d: 'M9.4 9.4a2.7 2.7 0 1 1 4.2 2.2c-.9.6-1.6 1.1-1.6 2.2' }) },
      { tag: 'circle', attrs: { cx: 12, cy: 16.8, r: 1, fill: 'currentColor' } },
    ],
  },
  home: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'polyline', attrs: stroke({ points: '4,11.5 12,4.5 20,11.5' }) },
      { tag: 'path', attrs: stroke({ d: 'M6.5 10.5V19h11v-8.5' }) },
      { tag: 'path', attrs: stroke({ d: 'M10 19v-4.5h4V19' }) },
    ],
  },
  info: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 8.5 }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 11, x2: 12, y2: 16 }) },
      { tag: 'circle', attrs: { cx: 12, cy: 8, r: 1, fill: 'currentColor' } },
    ],
  },
  island: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M3 17c3-1.4 6-1.4 9 0s6 1.4 9 0' }) },
      { tag: 'path', attrs: stroke({ d: 'M7 14c1.5-3 3.3-4.5 5-4.5s3.5 1.5 5 4.5' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 9.5, x2: 12, y2: 5 }) },
      { tag: 'path', attrs: stroke({ d: 'M12 5c2.2.2 3 1.3 3.2 2.6-1.8.3-2.8-.5-3.2-2.6z' }) },
    ],
  },
  key: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 8, cy: 12, r: 3.2 }) },
      { tag: 'line', attrs: stroke({ x1: 11.2, y1: 12, x2: 20, y2: 12 }) },
      { tag: 'line', attrs: stroke({ x1: 17, y1: 12, x2: 17, y2: 15 }) },
      { tag: 'line', attrs: stroke({ x1: 19.5, y1: 12, x2: 19.5, y2: 14.5 }) },
    ],
  },
  link: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M10.2 13.8a4 4 0 0 0 5.7 0l2.4-2.4a4 4 0 0 0-5.7-5.7l-1.3 1.3' }) },
      { tag: 'path', attrs: stroke({ d: 'M13.8 10.2a4 4 0 0 0-5.7 0l-2.4 2.4a4 4 0 0 0 5.7 5.7l1.3-1.3' }) },
    ],
  },
  lock: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'rect', attrs: stroke({ x: 5.5, y: 10.5, width: 13, height: 9, rx: 1.6 }) },
      { tag: 'path', attrs: stroke({ d: 'M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5' }) },
      { tag: 'circle', attrs: { cx: 12, cy: 15, r: 1.2, fill: 'currentColor' } },
    ],
  },
  logout: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M10 5H6.5v14H10' }) },
      { tag: 'line', attrs: stroke({ x1: 10, y1: 12, x2: 19, y2: 12 }) },
      { tag: 'polyline', attrs: stroke({ points: '15.5,8.5 19,12 15.5,15.5' }) },
    ],
  },
  mail: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'rect', attrs: stroke({ x: 3.5, y: 5.5, width: 17, height: 13, rx: 1.5 }) },
      { tag: 'polyline', attrs: stroke({ points: '4.5,7 12,13 19.5,7' }) },
    ],
  },
  menu: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'line', attrs: stroke({ x1: 4.5, y1: 7, x2: 19.5, y2: 7 }) },
      { tag: 'line', attrs: stroke({ x1: 4.5, y1: 12, x2: 19.5, y2: 12 }) },
      { tag: 'line', attrs: stroke({ x1: 4.5, y1: 17, x2: 19.5, y2: 17 }) },
    ],
  },
  moon: {
    viewBox: '0 0 24 24',
    shapes: [{ tag: 'path', attrs: stroke({ d: 'M16.5 14.8A6.8 6.8 0 0 1 9.2 7.5a6.8 6.8 0 1 0 7.3 7.3z' }) }],
  },
  note: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M6 4.5h9.5L19 8v11.5H6z' }) },
      { tag: 'polyline', attrs: stroke({ points: '15.2,4.5 15.2,8.3 19,8.3' }) },
      { tag: 'line', attrs: stroke({ x1: 8.5, y1: 12, x2: 16, y2: 12 }) },
      { tag: 'line', attrs: stroke({ x1: 8.5, y1: 15.4, x2: 14.2, y2: 15.4 }) },
    ],
  },
  play: {
    viewBox: '0 0 24 24',
    shapes: [{ tag: 'path', attrs: stroke({ d: 'M8 5.5l10 6.5-10 6.5z' }) }],
  },
  plus: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'line', attrs: stroke({ x1: 12, y1: 5, x2: 12, y2: 19 }) },
      { tag: 'line', attrs: stroke({ x1: 5, y1: 12, x2: 19, y2: 12 }) },
    ],
  },
  radar: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 8.5 }) },
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 4.5 }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 12, x2: 18, y2: 6.5 }) },
      { tag: 'circle', attrs: { cx: 14.5, cy: 14.5, r: 1.2, fill: 'currentColor' } },
    ],
  },
  refresh: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M19 12a7 7 0 1 1-2.1-5' }) },
      { tag: 'polyline', attrs: stroke({ points: '17,3.5 17.5,8 13,8.5' }) },
    ],
  },
  save: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M5 4.5h11l3 3V19.5H5z' }) },
      { tag: 'rect', attrs: stroke({ x: 8, y: 4.5, width: 7, height: 4.5 }) },
      { tag: 'rect', attrs: stroke({ x: 8, y: 13, width: 8, height: 6.5 }) },
    ],
  },
  send: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M4 11.5L20 4.5l-6.5 15-2.8-6.2z' }) },
      { tag: 'line', attrs: stroke({ x1: 20, y1: 4.5, x2: 10.7, y2: 13.3 }) },
    ],
  },
  settings: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 3.2 }) },
      { tag: 'path', attrs: stroke({ d: 'M12 3.5v2.4M12 18.1v2.4M3.5 12h2.4M18.1 12h2.4M6 6l1.7 1.7M16.3 16.3L18 18M18 6l-1.7 1.7M7.7 16.3L6 18' }) },
    ],
  },
  shark: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M3 13c2.5-3 5.5-4 8.5-3l3-3.5v4.2c2.2.8 4 2.2 6.5 2.3-2.2 2.8-5.2 4.3-9 4.3-3.2 0-6-1.5-9-4.3z' }) },
      { tag: 'circle', attrs: { cx: 17.4, cy: 12.2, r: 0.9, fill: 'currentColor' } },
    ],
  },
  shield: {
    viewBox: '0 0 24 24',
    shapes: [{ tag: 'path', attrs: stroke({ d: 'M12 3.5l7 2.7v5.4c0 4.2-2.8 7.4-7 8.9-4.2-1.5-7-4.7-7-8.9V6.2z' }) }],
  },
  shieldCheck: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M12 3.5l7 2.7v5.4c0 4.2-2.8 7.4-7 8.9-4.2-1.5-7-4.7-7-8.9V6.2z' }) },
      { tag: 'polyline', attrs: stroke({ points: '8.6,12.2 11.1,14.7 15.6,9.6' }) },
    ],
  },
  ship: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M4 14h16l-2.5 5h-11z' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 5, x2: 12, y2: 14 }) },
      { tag: 'path', attrs: stroke({ d: 'M12.8 6.5L18 12h-5.2z' }) },
    ],
  },
  star: {
    viewBox: '0 0 24 24',
    shapes: [{ tag: 'polyline', attrs: stroke({ points: '12,4 14.4,9.2 20,10 15.8,14 16.9,19.6 12,16.8 7.1,19.6 8.2,14 4,10 9.6,9.2 12,4' }) }],
  },
  sun: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 12, r: 4 }) },
      { tag: 'path', attrs: stroke({ d: 'M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6' }) },
    ],
  },
  switch: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'polyline', attrs: stroke({ points: '4,8 8,4 12,8' }) },
      { tag: 'line', attrs: stroke({ x1: 8, y1: 4.5, x2: 8, y2: 19 }) },
      { tag: 'polyline', attrs: stroke({ points: '12,16 16,20 20,16' }) },
      { tag: 'line', attrs: stroke({ x1: 16, y1: 19.5, x2: 16, y2: 5 }) },
    ],
  },
  unlock: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'rect', attrs: stroke({ x: 5.5, y: 10.5, width: 13, height: 9, rx: 1.6 }) },
      { tag: 'path', attrs: stroke({ d: 'M8.5 10.5V8a3.5 3.5 0 0 1 6.6-1.6' }) },
    ],
  },
  user: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 12, cy: 8.5, r: 3.3 }) },
      { tag: 'path', attrs: stroke({ d: 'M5 19.5c1.2-3.6 3.7-5.2 7-5.2s5.8 1.6 7 5.2' }) },
    ],
  },
  users: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'circle', attrs: stroke({ cx: 9, cy: 8.5, r: 2.9 }) },
      { tag: 'path', attrs: stroke({ d: 'M3.5 19c1-3.1 2.9-4.5 5.5-4.5s4.5 1.4 5.5 4.5' }) },
      { tag: 'circle', attrs: stroke({ cx: 16.5, cy: 9.5, r: 2.3 }) },
      { tag: 'path', attrs: stroke({ d: 'M15.8 14.8c2 .2 3.7 1.4 4.7 4.2' }) },
    ],
  },
  warning: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M12 4.5l8.5 15h-17z' }) },
      { tag: 'line', attrs: stroke({ x1: 12, y1: 10, x2: 12, y2: 14.2 }) },
      { tag: 'circle', attrs: { cx: 12, cy: 16.8, r: 1, fill: 'currentColor' } },
    ],
  },
  wind: {
    viewBox: '0 0 24 24',
    shapes: [
      { tag: 'path', attrs: stroke({ d: 'M3 9h10.5a2.5 2.5 0 1 0-2.5-2.5' }) },
      { tag: 'path', attrs: stroke({ d: 'M3 13h14a2.5 2.5 0 1 1-2.5 2.5' }) },
      { tag: 'path', attrs: stroke({ d: 'M3 17h7' }) },
    ],
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

export function listProceduralIconNames(): ProceduralIconName[] {
  return Object.keys(ICONS) as ProceduralIconName[];
}

export function getProceduralIconSpec(name: ProceduralIconName): ProceduralIconSpec {
  return ICONS[name] ?? ICONS.info;
}

export interface ProceduralIconOptions {
  size?: number;
  strokeWidth?: number;
  className?: string;
  title?: string;
}

export function createProceduralIcon(
  name: ProceduralIconName,
  opts: ProceduralIconOptions = {}
): SVGSVGElement {
  const spec = getProceduralIconSpec(name);
  const size = Math.max(8, Math.round(opts.size ?? 18));
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', spec.viewBox);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', opts.title ? 'false' : 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('proc-icon');
  if (opts.className) svg.classList.add(opts.className);
  if (opts.title) {
    const titleEl = document.createElementNS(SVG_NS, 'title');
    titleEl.textContent = opts.title;
    svg.appendChild(titleEl);
  }
  for (const shape of spec.shapes) {
    const el = document.createElementNS(SVG_NS, shape.tag);
    const attrs: Record<string, string | number> = { ...shape.attrs };
    if (attrs['stroke-width'] !== undefined) {
      attrs['stroke-width'] = opts.strokeWidth ?? attrs['stroke-width'];
    }
    if (attrs.fill === 'none' || attrs.stroke) {
      attrs['stroke'] = 'currentColor';
      attrs['stroke-linecap'] = 'round';
      attrs['stroke-linejoin'] = 'round';
    }
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, String(value));
    }
    svg.appendChild(el);
  }
  return svg;
}

/** Replace an element's children with one procedural icon plus optional text. */
export function setIconLabel(
  host: HTMLElement,
  icon: ProceduralIconName,
  label: string,
  size = 16
): void {
  host.textContent = '';
  const iconEl = createProceduralIcon(icon, { size });
  const text = document.createElement('span');
  text.textContent = label;
  host.append(iconEl, text);
}
