// Every line icon in the panel, drawn once. The stylesheet gives them their stroke.
const svg = (box: number, size: number, d: string) => `<svg class="ic" viewBox="0 0 ${box} ${box}" width="${size}" height="${size}" aria-hidden="true">${d}</svg>`;

export const ICON = {
  close: svg(20, 16, `<path d="M5 5l10 10M15 5L5 15"/>`),
  x: svg(20, 14, `<path d="M6 6l8 8M14 6l-8 8"/>`),
  share: svg(20, 16, `<path d="M10 13V3M6.5 6.5 10 3l3.5 3.5M4 11v5h12v-5"/>`),
  heart: svg(20, 16, `<path d="M10 16.5s-6.5-3.9-6.5-8.4A3.6 3.6 0 0 1 10 6.1a3.6 3.6 0 0 1 6.5 2c0 4.5-6.5 8.4-6.5 8.4z"/>`),
  bookmark: svg(20, 16, `<path d="M6 3.5h8a.5.5 0 0 1 .5.5v12.5L10 13.4l-4.5 3.1V4a.5.5 0 0 1 .5-.5z"/>`),
  up: svg(16, 14, `<path d="M8 12V4M4.5 7.5 8 4l3.5 3.5"/>`),
  down: svg(16, 14, `<path d="M8 4v8M4.5 8.5 8 12l3.5-3.5"/>`),
  search: svg(20, 16, `<circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4.5 4.5"/>`),
  plus: svg(20, 16, `<path d="M10 4v12M4 10h12"/>`),
  plan: svg(20, 20, `<circle cx="5" cy="5" r="2"/><circle cx="15" cy="15" r="2"/><path d="M7 5h5.5a2.5 2.5 0 0 1 0 5h-5a2.5 2.5 0 0 0 0 5H13"/>`),
  again: svg(16, 14, `<path d="M3 8a5 5 0 1 0 1.5-3.5M3 3v2.5h2.5"/>`),
  sun: svg(20, 15, `<circle cx="10" cy="10" r="3.5"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/>`),
  dice: svg(20, 15, `<rect x="3.5" y="3.5" width="13" height="13" rx="3"/><circle cx="7.5" cy="7.5" r=".6"/><circle cx="12.5" cy="12.5" r=".6"/><circle cx="12.5" cy="7.5" r=".6"/><circle cx="7.5" cy="12.5" r=".6"/>`),
  train: svg(16, 13, `<rect x="3" y="2" width="10" height="9" rx="2.5"/><path d="M3 7h10M5.5 14l1-3M10.5 14l-1-3"/>`),
  car: svg(16, 13, `<path d="M3 10V8l1.5-3.5h7L13 8v2M2.5 10h11v2.5h-11zM4.5 12.5v1M11.5 12.5v1"/>`),
  pin: svg(16, 13, `<path d="M8 14s-4.5-4.2-4.5-7.5a4.5 4.5 0 0 1 9 0C12.5 9.8 8 14 8 14z"/><circle cx="8" cy="6.5" r="1.6"/>`),
  tune: svg(20, 15, `<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>`),
};
