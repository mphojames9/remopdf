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

const REQUEST_TIMEOUT_MS = 25000; // Render free plans can be asleep; past this the caller falls back
const MAX_TRACKING_EM = 0.1;      // wider letter-spacing makes PDF text extraction read "P R O F I L E"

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
async function inlineImages(root) {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    const src = img.getAttribute('src') || '';
    if (!src || src.startsWith('data:')) continue;
    const res = await fetch(img.src);
    if (!res.ok) throw new Error('Could not embed an image for the PDF');
    img.src = await blobToDataUrl(await res.blob());
    img.removeAttribute('srcset');
    img.removeAttribute('loading');
  }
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
 * @param {{ pageWidthPx: number, title?: string, watermark?: string | null }} options
 * @returns {Promise<Uint8Array>} the PDF bytes (same contract as buildResumePdf)
 */
export async function buildResumePdfOnServer(pageNodes, { pageWidthPx, title = 'Resume', watermark = null, onProgress = () => {} }) {
  if (!pageNodes.length) throw new Error('No pages to export');
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2000))]);
  }

  const pageHeightPx = Math.floor((pageWidthPx * 297) / 210); // A4; rounded down so no blank extra page appears
  const mark = watermark ? await watermarkImage(watermark) : null;

  const pagesHtml = [];
  for (const node of pageNodes) {
    await onProgress(pagesHtml.length, pageNodes.length);
    const clone = node.cloneNode(true);
    capLetterSpacing(node, clone);                      // before anything is removed: needs matching structure
    clone.querySelectorAll('.edit-ui').forEach((el) => el.remove()); // edit-mode controls (bin icons)
    applyWatermark(clone, mark);
    await inlineImages(clone);
    pagesHtml.push(clone.outerHTML);
  }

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/resume/download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html_content: html, expected_pages: pageNodes.length }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`PDF server answered ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const magic = String.fromCharCode(...bytes.slice(0, 4));
    if (magic !== '%PDF') throw new Error('PDF server did not return a PDF');
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}
