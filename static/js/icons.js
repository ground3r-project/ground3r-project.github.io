// Lightweight crisp inline SVG icons (replaces 1.1 MB FontAwesome bundle).
export const ICONS = {
  play: '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M5 3.2L14.8 9 5 14.8z"/></svg>',
  pause: '<svg viewBox="0 0 18 18" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M4.2 3h3.2v12H4.2zM10.6 3h3.2v12h-3.2z"/></svg>',
  redo: '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 9a5.5 5.5 0 1 1-1.6-3.9L14.5 6.7"/><path d="M14.5 3.3v3.4h-3.4"/></svg>',
  expand: '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7V3.5H7M11 3.5h3.5V7M14.5 11v3.5H11M7 14.5H3.5V11"/></svg>',
  arrowDown: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3.2v9.6M4 9l4 4 4-4"/></svg>',
  pointer: '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 3.2l9.6 4.8-4.2 1.5-1.5 4.2z"/></svg>',
  video: '<svg viewBox="0 0 18 18" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.2" y="4.5" width="9.4" height="9" rx="2"/><path d="M11.6 7.8l4.2-2.4v7.2l-4.2-2.4z"/></svg>',
};

export const icon = (name) => ICONS[name] || '';
