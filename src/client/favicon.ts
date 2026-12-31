/**
 * Procedural pixel-art raft + anchor favicon generated purely in code.
 * No external image asset is imported; the SVG is inlined as a data URI.
 */

export const RAFT_FAVICON_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" shape-rendering="crispEdges">',
  '<rect width="32" height="32" rx="6" fill="#17262c"/>',
  '<rect x="2" y="24" width="28" height="4" rx="1" fill="#21414c"/>',
  '<rect x="4" y="20" width="24" height="4" fill="#9c7444"/>',
  '<rect x="4" y="20" width="24" height="1" fill="#c79a5e"/>',
  '<rect x="8" y="20" width="2" height="4" fill="#6f5231"/>',
  '<rect x="15" y="20" width="2" height="4" fill="#6f5231"/>',
  '<rect x="22" y="20" width="2" height="4" fill="#6f5231"/>',
  '<rect x="15" y="6" width="2" height="14" fill="#e8dcc0"/>',
  '<rect x="11" y="9" width="10" height="2" fill="#e8dcc0"/>',
  '<rect x="12" y="4" width="8" height="3" rx="1" fill="none" stroke="#e8dcc0" stroke-width="2"/>',
  '<rect x="8" y="16" width="3" height="2" fill="#e0b85e"/>',
  '<rect x="21" y="16" width="3" height="2" fill="#e0b85e"/>',
  '<rect x="9" y="18" width="14" height="2" fill="#e8dcc0"/>',
  '<rect x="15" y="17" width="2" height="3" fill="#e0b85e"/>',
  '</svg>',
].join('');

export function getProceduralFaviconDataUri(): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(RAFT_FAVICON_SVG)}`;
}

export function installProceduralFavicon(doc: Document = document): void {
  const href = getProceduralFaviconDataUri();
  let link = doc.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) {
    link = doc.createElement('link');
    link.rel = 'icon';
    doc.head.appendChild(link);
  }
  link.setAttribute('rel', 'icon');
  link.setAttribute('type', 'image/svg+xml');
  link.setAttribute('href', href);
  // Keep any legacy shortcut icon link in sync with the same crafted SVG.
  const shortcuts = doc.querySelectorAll<HTMLLinkElement>('link[rel="shortcut icon"]');
  shortcuts.forEach((el) => {
    el.setAttribute('type', 'image/svg+xml');
    el.setAttribute('href', href);
  });
}
