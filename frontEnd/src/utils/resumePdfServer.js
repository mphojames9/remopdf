// Builds the resume PDF on the backend (Chromium print engine) instead of from a screenshot.
//
// Why: a page screenshot (utils/resumePdf.js) is a blurry JPEG with an invisible word-by-word text layer, so
// the PDF editor sees loose words instead of sentences and ATS scanners only get approximated text.
// Chromium's own PDF export keeps real vector text with embedded fonts, one text run per line.
//
// The browser sends the preview's A4 pages plus the app's CSS as ONE self-contained HTML document to
// POST /api/resume/download (backEnd/routers/resume_pdf.py). ResumeBuilder tries this first and falls back to
// buildResumePdf() (the in-browser export) whenever this throws: backend asleep, offline, busy, page-count
// mismatch, anything.

import { API_URL } from '../api/client';

const REQUEST_TIMEOUT_MS = 25000;      // server known to be awake; past this the caller falls back
const COLD_REQUEST_TIMEOUT_MS = 40000; // not heard from the server lately: Render may still be waking it up
const SERVER_AWAKE_MS = 8 * 60 * 1000; // how long "the server answered" counts as awake
const WARM_PING_EVERY_MS = 20000;      // never ping the warm-up endpoint more often than this
const MAX_TRACKING_EM = 0.1;           // wider letter-spacing makes PDF text extraction read "P R O F I L E"

let lastServerOkAt = 0;
let lastWarmPingAt = 0;
let gzipRefused = false; // set once the server or a proxy in front of it turned a compressed upload away

/**
 * Wakes the backend and starts its PDF engine (Chromium) in the background. Call it when the person is about to
 * download (the preview opens, Download is pressed): the engine then starts while the pages are being prepared
 * here, instead of the Download waiting for it. Never throws and never waits.
 */
export function warmResumePdfServer() {
  const now = Date.now();
  if (now - lastWarmPingAt < WARM_PING_EVERY_MS) return;
  lastWarmPingAt = now;
  try {
    fetch(`${API_URL}/resume/warm`)
      .then((res) => { if (res.ok) lastServerOkAt = Date.now(); })
      .catch(() => { /* offline or asleep: the download itself still tries, then falls back */ });
  } catch {
    /* fetch unavailable: nothing to warm */
  }
}

// The page HTML is mostly repeated markup and CSS, so gzip makes the upload several times smaller (the upload is
// what is slow on a phone connection). Returns null where the browser cannot compress; the caller then sends it plain.
async function gzipText(text) {
  if (gzipRefused || typeof CompressionStream === 'undefined' || typeof Blob === 'undefined' || !Blob.prototype.stream) return null;
  try {
    return await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  } catch {
    return null;
  }
}

// A server that has not been updated to read compressed uploads answers 400 / 415, or 422 with a list of parse
// errors. A real "the page count did not match" answer is 422 with a plain-text detail and must not be retried.
async function refusedGzip(res) {
  if (res.ok) return false;
  if (res.status === 400 || res.status === 415) return true;
  if (res.status !== 422) return false;
  try {
    const body = await res.clone().json();
    return typeof body?.detail !== 'string';
  } catch {
    return true;
  }
}

async function postResumeHtml(json, signal) {
  const url = `${API_URL}/resume/download`;
  const plain = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, signal });

  const packed = await gzipText(json);
  if (!packed) return plain();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' },
      body: packed,
      signal,
    });
    if (!(await refusedGzip(res))) return res;
  } catch (err) {
    if (signal.aborted) throw err;
  }
  // The compressed upload was turned away (or could not be sent): send it plain, and stop compressing if that works.
  const res = await plain();
  if (res.ok) gzipRefused = true;
  return res;
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// All CSS the pages need. Same-origin sheets (Tailwind, App.css) are copied as text; cross-origin sheets
// (Google Fonts, Font Awesome) cannot be read, so they are passed on as <link>s for the server to fetch.
function collectCss() {
  const css = [];
  const links = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      css.push(Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n'));
    } catch {
      if (sheet.href && /^https:\/\//i.test(sheet.href)) links.push(sheet.href);
    }
  }
  return { css: css.join('\n').replace(/<\/style/gi, '<\\/style'), links };
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => resolve(reader.result);
  reader.onerror = reject;
  reader.readAsDataURL(blob);
});

// The server cannot see blob: or same-origin image URLs, so every <img> is embedded in the HTML itself.
// Images are fetched side by side, and one that appears on several pages (a logo, a photo) is fetched once.
async function inlineImages(root, cache) {
  const images = Array.from(root.querySelectorAll('img')).filter((img) => {
    const src = img.getAttribute('src') || '';
    return src && !src.startsWith('data:');
  });
  await Promise.all(images.map(async (img) => {
    const url = img.src;
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then(async (res) => {
        if (!res.ok) throw new Error('Could not embed an image for the PDF');
        return blobToDataUrl(await res.blob());
      }));
    }
    img.src = await cache.get(url);
    img.removeAttribute('srcset');
    img.removeAttribute('loading');
  }));
}

// Very wide letter-spacing (tracking-[0.2em], letterSpacing: '0.3em') is exported as separately placed
// letters, which ATS parsers read as "P R O F E S S I O N A L". Cap it at 0.1em, which reads as one word.
// `original` is in the document (so it has computed styles); `clone` has the same structure.
function capLetterSpacing(original, clone) {
  const from = original.querySelectorAll('*');
  const to = clone.querySelectorAll('*');
  const n = Math.min(from.length, to.length);
  for (let i = 0; i < n; i += 1) {
    const cs = window.getComputedStyle(from[i]);
    const spacing = parseFloat(cs.letterSpacing);
    const size = parseFloat(cs.fontSize);
    if (spacing > 0 && size && spacing > size * MAX_TRACKING_EM) to[i].style.letterSpacing = `${MAX_TRACKING_EM}em`;
  }
}

// The free-plan label is drawn as a small picture, not text, so it never appears in the PDF's text (ATS
// scanners, copy/paste, the PDF editor) and matches the look of the in-browser export.
async function watermarkImage(text) {
  const scale = 4;
  const font = '500 10px Inter, system-ui, Arial, sans-serif';
  try { await document.fonts.load(font); } catch { /* fall back to whatever is available */ }
  const probe = document.createElement('canvas').getContext('2d');
  probe.font = font;
  const width = Math.ceil(probe.measureText(text).width) + 2;
  const height = 14;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = font;
  ctx.fillStyle = '#64748b';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 1, height / 2 + 0.5);
  return { url: canvas.toDataURL('image/png'), width, height };
}

function applyWatermark(pageEl, mark) {
  pageEl.querySelectorAll('[data-watermark]').forEach((node) => node.remove());
  if (!mark) return;
  const wrap = document.createElement('div');
  wrap.setAttribute('data-watermark', '');
  wrap.style.cssText = 'position:absolute;left:0;right:0;bottom:8px;text-align:center;pointer-events:none;z-index:50;';
  const img = document.createElement('img');
  img.src = mark.url;
  img.alt = '';
  img.style.cssText = `width:${mark.width}px;height:${mark.height}px;display:inline-block;`;
  wrap.appendChild(img);
  pageEl.appendChild(wrap);
}

/**
 * @param {HTMLElement[]} pageNodes  the `.a4-page` elements of the preview, in order
 * @param {{ pageWidthPx: number, title?: string, watermark?: string | null | Promise<string | null> }} options
 *   watermark may be a promise: the Premium check can still be running while the pages are prepared, and is only
 *   needed at the end, when the label is added to each page.
 * @returns {Promise<Uint8Array>} the PDF bytes (same contract as buildResumePdf)
 */
export async function buildResumePdfOnServer(pageNodes, { pageWidthPx, title = 'Resume', watermark = null, onProgress = () => {} }) {
  if (!pageNodes.length) throw new Error('No pages to export');
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2000))]);
  }

  const pageHeightPx = Math.floor((pageWidthPx * 297) / 210); // A4; rounded down so no blank extra page appears
  const markPromise = Promise.resolve(watermark).then((text) => (text ? watermarkImage(text) : null));
  markPromise.catch(() => {}); // reported where it is awaited below, not as an unhandled rejection meanwhile

  const clones = [];
  const imageCache = new Map();
  for (const node of pageNodes) {
    await onProgress(clones.length, pageNodes.length);
    const clone = node.cloneNode(true);
    capLetterSpacing(node, clone);                      // before anything is removed: needs matching structure
    clone.querySelectorAll('.edit-ui, [data-watermark]').forEach((el) => el.remove()); // edit-mode controls (bin icons), preview's own label
    await inlineImages(clone, imageCache);
    clones.push(clone);
  }

  const mark = await markPromise;
  const pagesHtml = clones.map((clone) => {
    applyWatermark(clone, mark);
    return clone.outerHTML;
  });

  await onProgress(pageNodes.length, pageNodes.length); // pages ready, the server takes over
  const { css, links } = collectCss();
  const pageCss = `
    @page { size: A4; margin: 0; }
    html, body { margin: 0 !important; padding: 0 !important; background: #fff; }
    .a4-page {
      width: ${pageWidthPx}px !important; height: ${pageHeightPx}px !important;
      min-height: 0 !important; max-height: ${pageHeightPx}px !important;
      margin: 0 !important; box-shadow: none !important; transform: none !important;
      overflow: hidden !important; break-inside: avoid;
      break-after: page; page-break-after: always;
    }
    .a4-page:last-child { break-after: auto; page-break-after: auto; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  `;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>`
    + links.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('')
    + `<style>${css}</style><style>${pageCss}</style></head><body>${pagesHtml.join('')}</body></html>`;

  const awake = Date.now() - lastServerOkAt < SERVER_AWAKE_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), awake ? REQUEST_TIMEOUT_MS : COLD_REQUEST_TIMEOUT_MS);
  try {
    const res = await postResumeHtml(JSON.stringify({ html_content: html, expected_pages: pageNodes.length }), controller.signal);
    if (!res.ok) throw new Error(`PDF server answered ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const magic = String.fromCharCode(...bytes.slice(0, 4));
    if (magic !== '%PDF') throw new Error('PDF server did not return a PDF');
    lastServerOkAt = Date.now();
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}
