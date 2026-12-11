/*
  Cover letter layout and PDF.

  layoutLetter() turns a letter model (see buildLetterModel in utils/coverLetter.js) into positioned lines on A4
  pages. The on-screen preview draws those lines as text and buildCoverLetterPdf() draws the very same lines with
  pdf-lib, so what the person sees is what they download (same line breaks, same page breaks).

  The PDF holds real text (Helvetica, plus Times for the name and signature in the Banner design, selectable and
  readable by applicant-tracking systems), not a picture.
  All units are PDF points, measured from the top-left corner of the page.

  Two designs (options.template): 'banner' (the default: a tinted banner that touches the page edges, with the name
  set large in a serif, a thin divider and the contact details beside it, then an airy letter) and 'classic' (the plain letterhead with a thin
  line, then the applicant's own address, with the date under it, on the right and the employer's address on the left,
  starting below the date, like a traditional business letter). By default the tint, divider and signature take their colour from the resume's colour. The person can also pick a
  light colour for the letter (options.pastel): the banner becomes a soft tint of that colour and the name, divider
  and signature a deep shade of it.

  A drawn or uploaded signature (model.signature, see utils/letterSignature.js) is placed in the gap between the
  closing ("Yours sincerely,") and the typed name, which then closes up to sit just under it. Without one the gap
  stays at its usual 30 points. Closing, signature and name always stay together on one page.
*/

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { normalizeSignature, signatureSize } from './letterSignature';

export const PAGE_W = 595.28;
export const PAGE_H = 841.89;

const MARGIN_X = 58;
const MARGIN_TOP = 60;
const MARGIN_BOTTOM = 64;

const BODY_SIZE = 10.5;
const BODY_LEADING = 16;
const PARA_GAP = 10;
const BULLET_INDENT = 16;

export const COVER_LETTER_WATERMARK = 'Created with RemoPDF \u00b7 remopdf.site';

const INK = [15, 23, 42];
const MUTED = [71, 85, 105];
const FAINT = [148, 163, 184];
const WHITE = [255, 255, 255];
const DEFAULT_ACCENT = [30, 58, 138];

// The designs. `marginX` is the left and right margin of the whole letter; `ink` is the colour of the letter's text.
export const DEFAULT_TEMPLATE = 'banner';
const STYLES = {
  classic: { marginX: MARGIN_X, size: BODY_SIZE, leading: BODY_LEADING, paraGap: PARA_GAP, ink: INK },
  modern: { marginX: MARGIN_X, size: BODY_SIZE, leading: BODY_LEADING, paraGap: PARA_GAP, ink: INK },
  executive: { marginX: MARGIN_X, size: BODY_SIZE, leading: BODY_LEADING, paraGap: PARA_GAP, ink: INK },
  monogram: { marginX: MARGIN_X, size: BODY_SIZE, leading: BODY_LEADING, paraGap: PARA_GAP, ink: INK },
  elegant: { marginX: MARGIN_X, size: BODY_SIZE, leading: BODY_LEADING, paraGap: PARA_GAP, ink: INK },
  banner: { marginX: 54, size: BODY_SIZE, leading: 16.5, paraGap: 11, ink: [46, 44, 40] },
};

['edge', 'split', 'ribbon', 'minimal'].forEach((id) => {
  STYLES[id] = STYLES.classic;
});

// Banner design measurements. The banner's background runs to the left, right and top edges of the page; its text
// stays inside the letter's margins, so the name lines up with the body of the letter.
const BANNER_PAD_Y = 44;
const BANNER_MIN_H = 156;
const BANNER_BASE = [245, 238, 220]; // the warm ivory the resume's colour is stirred into
const PASTEL_BASE = [252, 251, 249]; // a picked colour is stirred into this near-white to make the banner's light tint
const PASTEL_AMOUNT = 0.17;

/* ------------------------------------------------------------------ fonts */

// pdf-lib's built-in Helvetica fonts. Their measurements are available without any download, so the browser can
// lay the letter out for the preview with exactly the widths the PDF will use.
let metricsPromise = null;
export function loadFontMetrics() {
  if (!metricsPromise) {
    metricsPromise = (async () => {
      const doc = await PDFDocument.create();
      return {
        regular: await doc.embedFont(StandardFonts.Helvetica),
        bold: await doc.embedFont(StandardFonts.HelveticaBold),
        serif: await doc.embedFont(StandardFonts.TimesRoman),
      };
    })().catch((err) => {
      metricsPromise = null; // a failed start is tried again next time
      throw err;
    });
  }
  return metricsPromise;
}

// Standard PDF fonts only hold Western European characters. Anything else is simplified (ā -> a) or left out
// instead of making the whole PDF fail.
// Hyphen-like characters (the AI likes U+2011, the non-breaking hyphen) have no glyph in Helvetica and used to be left
// out, so "high-gloss" printed as "highgloss". They become a plain hyphen; invisible characters disappear.
const LOOKALIKES = new Map([
  ['\u2010', '-'],
  ['\u2011', '-'],
  ['\u2012', '-'],
  ['\u2015', '-'],
  ['\u2043', '-'],
  ['\u2212', '-'],
  ['\u00ad', ''],
  ['\u200b', ''],
  ['\u200c', ''],
  ['\u200d', ''],
  ['\ufeff', ''],
]);

const makeSafe = (value, supported) => {
  let out = '';
  let lost = false;
  for (const original of String(value ?? '')) {
    const ch = LOOKALIKES.has(original) ? LOOKALIKES.get(original) : original;
    if (ch === '') continue;
    const cp = ch.codePointAt(0);
    if (supported.has(cp)) {
      out += ch;
      continue;
    }
    if (/\s/.test(ch)) {
      out += ' ';
      continue;
    }
    const base = ch.normalize('NFD').charAt(0);
    if (base && supported.has(base.codePointAt(0))) {
      out += base;
      continue;
    }
    lost = true;
  }
  return { text: out, lost };
};

/**
 * Every string of the model made safe for the PDF fonts.
 * Returns { model, lost } where lost is true when some character had to be left out completely.
 */
export function sanitizeModel(model, fonts) {
  const supported = new Set(fonts.regular.getCharacterSet());
  let lost = false;
  const fix = (value) => {
    const result = makeSafe(value, supported);
    if (result.lost) lost = true;
    return result.text.replace(/ {2,}/g, ' ').trim();
  };
  const safe = {
    name: fix(model.name),
    profession: fix(model.profession),
    contacts: model.contacts.map(fix).filter(Boolean),
    contactsOnly: (model.contactsOnly || model.contacts).map(fix).filter(Boolean),
    address: (model.address || []).map(fix).filter(Boolean),
    dateText: fix(model.dateText),
    recipient: model.recipient.map(fix).filter(Boolean),
    salutation: fix(model.salutation),
    blocks: model.blocks
      .map((block) =>
        block.type === 'bullets'
          ? { type: 'bullets', items: block.items.map(fix).filter(Boolean) }
          : { type: 'p', text: fix(block.text) },
      )
      .filter((block) => (block.type === 'bullets' ? block.items.length > 0 : block.text)),
    closing: fix(model.closing),
    signName: fix(model.signName),
    signature: normalizeSignature(model.signature),
  };
  return { model: safe, lost };
}

/* ------------------------------------------------------------------ line breaking */

// Splits text into lines no wider than maxWidth. A word wider than a whole line is broken by characters.
function wrapText(text, font, size, maxWidth) {
  const width = (t) => font.widthOfTextAtSize(t, size);
  const words = String(text).split(' ').filter(Boolean);
  const lines = [];
  let line = '';

  const pushWord = (word) => {
    if (width(word) <= maxWidth) {
      line = word;
      return;
    }
    let chunk = '';
    for (const ch of word) {
      if (width(chunk + ch) > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    line = chunk;
  };

  words.forEach((word) => {
    if (!line) {
      pushWord(word);
      return;
    }
    const candidate = `${line} ${word}`;
    if (width(candidate) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = '';
      pushWord(word);
    }
  });
  if (line) lines.push(line);
  return lines;
}

// "a@x.com · 071 000 0000 · Pretoria" broken into lines at the separators, never in the middle of an item.
function wrapContacts(parts, font, size, maxWidth) {
  const separator = '  \u00b7  ';
  const lines = [];
  let line = '';
  parts.forEach((part) => {
    const candidate = line ? `${line}${separator}${part}` : part;
    if (!line || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = part;
    }
  });
  if (line) lines.push(line);
  return lines;
}

/* ------------------------------------------------------------------ layout */

// `amount` (0 to 1) of colour b stirred into colour a.
const mix = (a, b, amount) => a.map((v, i) => Math.round(v * (1 - amount) + b[i] * amount));

// "Mpho James Matli" -> ["Mpho James", "Matli"]: the surname goes on its own line, as large names are set.
const splitName = (name) => {
  const words = String(name || '').split(' ').filter(Boolean);
  if (words.length < 2) return words;
  return [words.slice(0, -1).join(' '), words[words.length - 1]];
};

export const hexToRgb = (hex) => {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!match) return DEFAULT_ACCENT;
  const n = parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// The colours a picked letter colour gives, so the colour picker can show exactly what the page will use.
//   tint: the banner's light background   deep: the name, divider and signature
export const pastelTint = (hex) => mix(PASTEL_BASE, hexToRgb(hex), PASTEL_AMOUNT);
export const deepShade = (hex) => mix(hexToRgb(hex), [0, 0, 0], 0.55);
export const creamTint = (hex) => mix(BANNER_BASE, hexToRgb(hex), 0.07);

/**
 * Lays the model out on A4 pages.
 *   fonts:   { regular, bold, serif } from loadFontMetrics() (or the fonts of the document being written)
 *   options: { accent: '#rrggbb', pastel: boolean (the banner is a light tint of the accent), watermark: string | null, template: 'banner' | 'classic' }
 * Returns { pages: [{ items }] }. An item is
 *   { type: 'text', x, baseline, text, size, bold, serif?, color: [r,g,b] }   baseline = distance from the top of the page
 *   { type: 'rect', x, top, width, height, color: [r,g,b] }
 *   { type: 'image', x, top, width, height, dataUrl }   the signature (a transparent PNG)
 */
export function layoutLetter(model, fonts, { accent, pastel = false, watermark = null, template = DEFAULT_TEMPLATE } = {}) {
  const design = STYLES[template] ? template : DEFAULT_TEMPLATE;
  const style = STYLES[design];
  const MX = style.marginX;
  const BODY = style.size;
  const LEADING = style.leading;
  const GAP = style.paraGap;
  const INK_COLOR = style.ink;

  const accentRgb = hexToRgb(accent);
  const contentW = PAGE_W - MX * 2;
  const refined = ['modern', 'executive', 'monogram', 'elegant', 'edge', 'split', 'ribbon', 'minimal'].includes(design);
  const bottomLimit = PAGE_H - MARGIN_BOTTOM;

  const pages = [];
  let page = null;
  let y = MARGIN_TOP;

  const newPage = () => {
    page = { items: [] };
    pages.push(page);
    y = MARGIN_TOP;
    // Modern: a strip of the letter's colour down the left edge of every page.
    if (design === 'modern') page.items.push({ type: 'rect', x: 0, top: 0, width: 12, height: PAGE_H, color: accentRgb });
    // Monogram: a short accent rule at the foot. Elegant: a fine frame around every page.
    if (design === 'monogram') page.items.push({ type: 'rect', x: MX, top: PAGE_H - 46, width: 36, height: 2.5, color: accentRgb });
    if (design === 'elegant') {
      const edge = mix(WHITE, accentRgb, 0.45);
      page.items.push(
        { type: 'rect', x: 22, top: 22, width: PAGE_W - 44, height: 0.8, color: edge },
        { type: 'rect', x: 22, top: PAGE_H - 22.8, width: PAGE_W - 44, height: 0.8, color: edge },
        { type: 'rect', x: 22, top: 22, width: 0.8, height: PAGE_H - 44, color: edge },
        { type: 'rect', x: PAGE_W - 22.8, top: 22, width: 0.8, height: PAGE_H - 44, color: edge },
      );
    }
    // Executive: a deep bar along the foot of every page.
    if (design === 'executive') page.items.push({ type: 'rect', x: 0, top: PAGE_H - 8, width: PAGE_W, height: 8, color: mix(accentRgb, [0, 0, 0], 0.62) });
  };
  // Starts a new page when `height` more points would run into the bottom margin.
  const need = (height) => {
    if (y + height > bottomLimit) newPage();
  };

  const baselineFor = (top, size, leading) => top + (leading - size) / 2 + size * 0.82;

  // One line of text that takes `leading` points of height.
  const line = (text, { size = BODY, leading = LEADING, bold = false, serif = false, color = INK_COLOR, x = MX } = {}) => {
    page.items.push({ type: 'text', x, baseline: baselineFor(y, size, leading), text, size, bold, ...(serif ? { serif: true } : {}), color });
    y += leading;
  };

  // Puts a paragraph's lines on the page, moving to the next page when needed. A paragraph is never split so that
  // a single line is left alone at the bottom of one page or the top of the next.
  const flow = (lines, draw) => {
    let index = 0;
    while (index < lines.length) {
      const left = lines.length - index;
      let fit = Math.floor((bottomLimit - y) / LEADING);
      if (fit >= left) fit = left;
      else {
        if (left - fit < 2) fit = left - 2;
        if (fit < 2) {
          newPage();
          continue;
        }
      }
      for (let i = 0; i < fit; i += 1) draw(lines[index + i], index + i);
      index += fit;
      if (index < lines.length) newPage();
    }
  };

  newPage();

  /* Letterhead. */
  const hasName = Boolean(model.name);
  const hasProfession = Boolean(model.profession);
  const hasContacts = model.contacts.length > 0;
  const hasHeader = hasName || hasProfession || hasContacts;

  if (design === 'classic') {
    /* Name, profession, contact details, a thin line in the resume's colour. The applicant's address is not part of
       the contact line here: it is set on the right of the page, above the employer's block (see "Date and recipient"). */
    const headContacts = model.contactsOnly;
    const headHasContacts = headContacts.length > 0;
    const headShown = hasName || hasProfession || headHasContacts;
    if (hasName) wrapText(model.name, fonts.bold, 22, contentW).forEach((t) => line(t, { size: 22, leading: 27, bold: true }));
    const professionColor = pastel ? mix(accentRgb, [0, 0, 0], 0.3) : accentRgb; // a picked light colour is deepened for reading
    if (hasProfession) wrapText(model.profession, fonts.regular, 11.5, contentW).forEach((t) => line(t, { size: 11.5, leading: 17, color: professionColor }));
    if (headHasContacts) {
      y += hasName || hasProfession ? 3 : 0;
      wrapContacts(headContacts, fonts.regular, 9.5, contentW).forEach((t) => line(t, { size: 9.5, leading: 14, color: MUTED }));
    }
    if (headShown) {
      y += 9;
      page.items.push({ type: 'rect', x: MX, top: y, width: contentW, height: 1.4, color: accentRgb });
      y += 1.4 + 28;
    }
  } else if (['edge', 'split', 'ribbon', 'minimal'].includes(design)) {
    /* Four more headers. All show the contact details; the address and date follow below as in Classic. */
    const deep = mix(accentRgb, [0, 0, 0], 0.55);
    const wrap = (t, font, size, width) => (t ? wrapText(t, font, size, width) : []);
    const put = (rows, opts) => rows.forEach((t) => line(t, opts));
    const rect = (x, top, width, height, color) => page.items.push({ type: 'rect', x, top, width, height, color });

    if (hasHeader && design === 'edge') {
      // Everything against the right margin, with a bar of colour on the page edge beside it.
      const right = (rows, font, opts) => rows.forEach((t) => line(t, { ...opts, x: MX + contentW - font.widthOfTextAtSize(t, opts.size) }));
      y = 48;
      right(wrap(model.name, fonts.bold, 30, contentW), fonts.bold, { size: 30, leading: 35, bold: true, color: deep });
      right(wrap(model.profession, fonts.regular, 11.5, contentW), fonts.regular, { size: 11.5, leading: 18, color: mix(accentRgb, [0, 0, 0], 0.3) });
      y += 8;
      right(wrapContacts(model.contactsOnly, fonts.regular, 9, contentW), fonts.regular, { size: 9, leading: 14, color: MUTED });
      rect(PAGE_W - 14, 0, 14, y + 18, accentRgb);
      rect(MX, y + 18, contentW, 0.8, mix(WHITE, accentRgb, 0.4));
      y += 46;
    } else if (hasHeader && design === 'split') {
      // Two panels edge to edge: the name on deep colour, the contact details on a pale tint.
      const cut = PAGE_W * 0.6;
      const name = wrap(model.name, fonts.bold, 26, cut - MX - 20);
      const role = wrap(model.profession, fonts.regular, 11, cut - MX - 20);
      const contacts = model.contactsOnly.flatMap((c) => wrapText(c, fonts.regular, 8.5, PAGE_W - cut - 44));
      const leftH = name.length * 31 + 6 + role.length * 16;
      const rightH = contacts.length * 15;
      const h = Math.max(150, leftH + 60, rightH + 60);
      rect(0, 0, cut, h, deep);
      rect(cut, 0, PAGE_W - cut, h, mix(WHITE, accentRgb, 0.12));
      rect(0, h, PAGE_W, 3, accentRgb);
      y = (h - leftH) / 2;
      put(name, { size: 26, leading: 31, bold: true, color: WHITE });
      y += 6;
      put(role, { size: 11, leading: 16, color: mix(accentRgb, WHITE, 0.7) });
      y = (h - rightH) / 2;
      put(contacts, { size: 8.5, leading: 15, color: deep, x: cut + 22 });
      y = h + 33;
    } else if (hasHeader && design === 'ribbon') {
      // Contact details in a strip across the head of the page, then a large serif name with an accent under it.
      const contacts = wrapContacts(model.contactsOnly, fonts.regular, 8.5, contentW);
      const strip = contacts.length > 0 ? contacts.length * 13 + 18 : 10;
      rect(0, 0, PAGE_W, strip, deep);
      y = 9;
      put(contacts, { size: 8.5, leading: 13, color: WHITE });
      y = strip + 28;
      put(wrap(model.name, fonts.serif, 36, contentW), { size: 36, leading: 41, serif: true, color: deep });
      put(wrap(model.profession, fonts.regular, 11.5, contentW), { size: 11.5, leading: 18, color: MUTED });
      rect(MX, y + 10, 64, 4, accentRgb);
      y += 42;
    } else if (hasHeader) {
      // Minimal: a small square of colour, a light name, and the contact details between two hairlines.
      const hair = mix(WHITE, accentRgb, 0.35);
      const contacts = wrapContacts(model.contactsOnly, fonts.regular, 9, contentW);
      rect(MX, 44, 18, 18, accentRgb);
      y = 76;
      put(wrap(model.name, fonts.regular, 30, contentW), { size: 30, leading: 35 });
      put(wrap(model.profession, fonts.regular, 11, contentW), { size: 11, leading: 17, color: mix(accentRgb, [0, 0, 0], 0.35) });
      if (contacts.length > 0) {
        y += 12;
        rect(MX, y, contentW, 0.7, hair);
        y += 7;
        put(contacts, { size: 9, leading: 14, color: MUTED });
        y += 7;
        rect(MX, y, contentW, 0.7, hair);
      }
      y += 28;
    }
  } else if (design === 'monogram') {
    /* Monogram: a pale header holding a framed initials tile, the name, a short rule and the title. No contact details. */
    if (hasName || hasProfession) {
      const TILE = 78;
      const PAD = 40;
      const deep = mix(accentRgb, [0, 0, 0], 0.55);
      const words = model.name.split(' ').filter(Boolean);
      const initials = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || '').slice(0, 1)).toUpperCase();
      const textX = initials ? MX + TILE + 22 : MX;
      const textW = MX + contentW - textX;
      const nameLines = hasName ? wrapText(model.name, fonts.bold, 27, textW) : [];
      const roleLines = hasProfession ? wrapText(model.profession, fonts.regular, 11, textW) : [];
      const textH = nameLines.length * 32 + (roleLines.length > 0 ? 18 + roleLines.length * 15 : 0);
      const headH = Math.max(TILE, textH) + PAD * 2;
      page.items.push({ type: 'rect', x: 0, top: 0, width: PAGE_W, height: headH, color: mix(WHITE, accentRgb, 0.08) });
      page.items.push({ type: 'rect', x: 0, top: headH, width: PAGE_W, height: 1, color: mix(WHITE, accentRgb, 0.35) });
      if (initials) {
        const tileTop = (headH - TILE) / 2;
        const frame = mix(deep, WHITE, 0.45);
        const inner = TILE - 10;
        page.items.push(
          { type: 'rect', x: MX, top: tileTop, width: TILE, height: TILE, color: deep },
          { type: 'rect', x: MX + 5, top: tileTop + 5, width: inner, height: 0.7, color: frame },
          { type: 'rect', x: MX + 5, top: tileTop + TILE - 5.7, width: inner, height: 0.7, color: frame },
          { type: 'rect', x: MX + 5, top: tileTop + 5, width: 0.7, height: inner, color: frame },
          { type: 'rect', x: MX + TILE - 5.7, top: tileTop + 5, width: 0.7, height: inner, color: frame },
        );
        y = tileTop + (TILE - 36) / 2;
        line(initials, { size: 30, leading: 36, serif: true, color: WHITE, x: MX + (TILE - fonts.serif.widthOfTextAtSize(initials, 30)) / 2 });
      }
      y = (headH - textH) / 2;
      nameLines.forEach((t) => line(t, { size: 27, leading: 32, bold: true, color: deep, x: textX }));
      if (roleLines.length > 0) {
        page.items.push({ type: 'rect', x: textX, top: y + 7, width: 36, height: 2.5, color: accentRgb });
        y += 18;
        roleLines.forEach((t) => line(t, { size: 11, leading: 15, color: MUTED, x: textX }));
      }
      y = headH + 30;
    }
  } else if (design === 'elegant') {
    /* Elegant: a fine page frame, a centred serif name and a divider with a small mark at its centre. No contact details. */
    if (hasName || hasProfession) {
      const centred = (t, font, opts) => line(t, { ...opts, x: (PAGE_W - font.widthOfTextAtSize(t, opts.size)) / 2 });
      y = 54;
      if (hasName) wrapText(model.name, fonts.serif, 38, contentW).forEach((t) => centred(t, fonts.serif, { size: 38, leading: 44, serif: true, color: mix(accentRgb, [0, 0, 0], 0.6) }));
      if (hasProfession) {
        y += 6;
        wrapText(model.profession, fonts.regular, 11, contentW).forEach((t) => centred(t, fonts.regular, { size: 11, leading: 16, color: mix(accentRgb, [0, 0, 0], 0.35) }));
      }
      y += 20;
      const mid = PAGE_W / 2;
      page.items.push(
        { type: 'rect', x: mid - 130, top: y, width: 118, height: 0.8, color: accentRgb },
        { type: 'rect', x: mid + 12, top: y, width: 118, height: 0.8, color: accentRgb },
        { type: 'rect', x: mid - 3, top: y - 2.6, width: 6, height: 6, color: accentRgb },
      );
      y += 32;
    }
  } else if (design === 'executive') {
    /* Executive: a deep band with the name in a serif, a short rule and the title, then a pale strip of contact details. */
    if (hasHeader) {
      const nameLines = hasName ? wrapText(model.name, fonts.serif, 34, contentW) : [];
      const roleLines = hasProfession ? wrapText(model.profession, fonts.regular, 11, contentW) : [];
      const contactLines = wrapContacts(model.contactsOnly, fonts.regular, 9, contentW);
      const bandH = 60 + nameLines.length * 39 + (roleLines.length > 0 ? 20 + roleLines.length * 16 : 0);
      const stripH = contactLines.length > 0 ? contactLines.length * 14 + 18 : 0;
      const centred = (t, font, opts) => line(t, { ...opts, x: (PAGE_W - font.widthOfTextAtSize(t, opts.size)) / 2 });
      page.items.push({ type: 'rect', x: 0, top: 0, width: PAGE_W, height: bandH, color: mix(accentRgb, [0, 0, 0], 0.62) });
      y = 30;
      nameLines.forEach((t) => centred(t, fonts.serif, { size: 34, leading: 39, serif: true, color: WHITE }));
      if (roleLines.length > 0) {
        page.items.push({ type: 'rect', x: PAGE_W / 2 - 20, top: y + 8, width: 40, height: 2, color: mix(accentRgb, WHITE, 0.35) });
        y += 20;
        roleLines.forEach((t) => centred(t, fonts.regular, { size: 11, leading: 16, color: mix(accentRgb, WHITE, 0.72) }));
      }
      if (stripH > 0) {
        page.items.push({ type: 'rect', x: 0, top: bandH, width: PAGE_W, height: stripH, color: mix(WHITE, accentRgb, 0.09) });
        y = bandH + 9;
        contactLines.forEach((t) => centred(t, fonts.regular, { size: 9, leading: 14, color: mix(accentRgb, [0, 0, 0], 0.6) }));
      }
      page.items.push({ type: 'rect', x: 0, top: bandH + stripH, width: PAGE_W, height: 1.5, color: accentRgb });
      y = bandH + stripH + 30;
    }
  } else if (design === 'modern') {
    /* Modern: a softly tinted header with a large name and marked contact details, closed by a fine rule. */
    if (hasHeader) {
      const RIGHT_W = 185;
      const rightEdge = MX + contentW;
      const leftW = model.contactsOnly.length > 0 ? contentW - RIGHT_W - 28 : contentW;
      const nameLines = hasName ? wrapText(model.name, fonts.bold, 30, leftW) : [];
      const roleLines = hasProfession ? wrapText(model.profession, fonts.regular, 11, leftW) : [];
      const contactLines = model.contactsOnly.flatMap((c) => wrapText(c, fonts.regular, 9, RIGHT_W).map((t, i) => ({ t, first: i === 0 })));
      const leftH = nameLines.length * 34 + (roleLines.length > 0 ? 6 + roleLines.length * 15 : 0);
      const rightH = contactLines.length * 15;
      const blockH = Math.max(leftH, rightH);
      const headH = blockH + 80;
      page.items.push({ type: 'rect', x: 12, top: 0, width: PAGE_W - 12, height: headH, color: mix(WHITE, accentRgb, 0.07) });
      page.items.push({ type: 'rect', x: 12, top: headH, width: PAGE_W - 12, height: 0.8, color: mix(WHITE, accentRgb, 0.3) });
      page.items.push({ type: 'rect', x: MX, top: headH - 2, width: 56, height: 4, color: accentRgb });
      y = 40 + (blockH - leftH) / 2;
      nameLines.forEach((t) => line(t, { size: 30, leading: 34, bold: true }));
      if (roleLines.length > 0) {
        y += 6;
        roleLines.forEach((t) => line(t, { size: 11, leading: 15, color: mix(accentRgb, [0, 0, 0], 0.4) }));
      }
      y = 40 + (blockH - rightH) / 2;
      contactLines.forEach(({ t, first }) => {
        if (first) page.items.push({ type: 'rect', x: rightEdge - 4, top: y + 5.5, width: 4, height: 4, color: accentRgb });
        line(t, { size: 9, leading: 15, color: MUTED, x: rightEdge - 11 - fonts.regular.widthOfTextAtSize(t, 9) });
      });
      y = headH + 30;
    }
  } else if (hasHeader) {
    /* Banner: a tinted block that touches the page edges. The name is set large in a serif on the left (surname on
       its own line, the profession under it), a thin divider, and the contact details one per line on the right. */
    const deep = mix(accentRgb, [0, 0, 0], 0.55); // name, divider and signature
    const tint = pastel ? pastelTint(accent) : creamTint(accent); // the banner's colour
    const soft = mix(deep, tint, 0.1); // the profession
    const WARM = [58, 55, 50]; // contact details

    const leftExists = hasName || hasProfession;
    const sideBySide = leftExists && hasContacts;
    const dividerX = MX + contentW * 0.6;
    const leftW = sideBySide ? dividerX - MX - 28 : contentW;
    const rightX = dividerX + 22;
    const rightW = MX + contentW - 18 - rightX;

    // Left block: the name as large as fits, then the profession.
    let nameLines = splitName(model.name);
    let nameSize = 40;
    const widest = (size) => Math.max(0, ...nameLines.map((t) => fonts.serif.widthOfTextAtSize(t, size)));
    while (nameSize > 22 && widest(nameSize) > leftW) nameSize -= 1;
    nameLines = nameLines.flatMap((t) => wrapText(t, fonts.serif, nameSize, leftW));
    const nameLead = nameSize * 1.07;
    const professionLines = hasProfession ? wrapText(model.profession, fonts.regular, 10.5, leftW) : [];
    const professionLead = 15;
    const leftH = nameLines.length * nameLead + (professionLines.length > 0 ? (nameLines.length > 0 ? 11 : 0) + professionLines.length * professionLead : 0);

    // Right block: each contact detail on its own line (long ones wrap inside the column).
    const contactWidth = sideBySide ? rightW : contentW;
    const contactGroups = model.contacts.map((c) => wrapText(c, fonts.regular, 9.5, contactWidth));
    const CONTACT_LEAD = 14.5;
    const CONTACT_GAP = 4;
    const rightH = contactGroups.reduce((sum, g) => sum + g.length * CONTACT_LEAD, 0) + Math.max(0, contactGroups.length - 1) * CONTACT_GAP;

    // Without a name or profession the contact details take the left side on their own.
    const blockH = sideBySide ? Math.max(leftH, rightH) : leftExists ? leftH : rightH;
    const bannerH = Math.max(BANNER_MIN_H, blockH + BANNER_PAD_Y * 2);
    const bannerTop = 0;

    page.items.push({ type: 'rect', x: 0, top: bannerTop, width: PAGE_W, height: bannerH, color: tint });
    if (sideBySide) page.items.push({ type: 'rect', x: dividerX, top: bannerTop, width: 1.4, height: bannerH, color: deep });

    if (leftExists) {
      let top = bannerTop + (bannerH - leftH) / 2;
      nameLines.forEach((t) => {
        page.items.push({ type: 'text', x: MX, baseline: baselineFor(top, nameSize, nameLead), text: t, size: nameSize, bold: false, serif: true, color: deep });
        top += nameLead;
      });
      if (professionLines.length > 0) {
        top += nameLines.length > 0 ? 11 : 0;
        professionLines.forEach((t) => {
          page.items.push({ type: 'text', x: MX, baseline: baselineFor(top, 10.5, professionLead), text: t, size: 10.5, bold: false, color: soft });
          top += professionLead;
        });
      }
    }
    if (hasContacts) {
      let top = bannerTop + (bannerH - rightH) / 2;
      const x = sideBySide ? rightX : MX;
      contactGroups.forEach((group) => {
        group.forEach((t) => {
          page.items.push({ type: 'text', x, baseline: baselineFor(top, 9.5, CONTACT_LEAD), text: t, size: 9.5, bold: false, color: WARM });
          top += CONTACT_LEAD;
        });
        top += CONTACT_GAP;
      });
    }
    y = bannerTop + bannerH + 40;
  }

  /* Date and recipient. */
  const airy = design === 'banner';
  if (design !== 'banner' && model.address.length > 0) {
    /* Classic, Modern and Executive, like a traditional business letter: the applicant's address on the right (each line ending at the right
       margin) with the date under it, then the employer's block on the left, starting below the date. */
    const RIGHT_W = Math.min(contentW * 0.4, 200); // the address wraps inside this width, so it stays a narrow block at the margin
    const right = [];
    model.address.forEach((t) => wrapText(t, fonts.regular, BODY, RIGHT_W).forEach((l) => right.push(l)));
    const left = [];
    model.recipient.forEach((t) => wrapText(t, fonts.regular, BODY, contentW).forEach((l) => left.push(l)));
    const DATE_GAP = 10; // between the address and the date
    const BLOCK_GAP = 14; // between the date and the employer's block
    const rightHeight = right.length * LEADING + (model.dateText ? (right.length > 0 ? DATE_GAP : 0) + LEADING : 0);
    // Both blocks stay together on one page.
    need(rightHeight + (left.length > 0 ? BLOCK_GAP + left.length * LEADING : 0));

    const rightEdge = MX + contentW;
    const rightLine = (t) => line(t, { x: rightEdge - fonts.regular.widthOfTextAtSize(t, BODY) });
    right.forEach(rightLine);
    if (model.dateText) {
      if (right.length > 0) y += DATE_GAP;
      rightLine(model.dateText);
    }
    if (left.length > 0) {
      y += BLOCK_GAP;
      left.forEach((t, i) => line(t, { bold: refined && i === 0 }));
    }
    y += 14;
  } else {
    if (model.dateText) {
      line(model.dateText);
      y += airy ? 22 : 14;
    }
    if (model.recipient.length > 0) {
      let first = true;
      model.recipient.forEach((t) => {
        wrapText(t, fonts.regular, BODY, contentW).forEach((l) => line(l, { bold: (airy || refined) && first }));
        first = false;
      });
      y += airy ? 22 : 14;
    }
  }

  /* Salutation. */
  line(model.salutation, { bold: airy || refined });
  y += airy ? 12 : GAP;

  /* Body. */
  model.blocks.forEach((block) => {
    if (block.type === 'p') {
      flow(wrapText(block.text, fonts.regular, BODY, contentW), (t) => line(t));
      y += GAP;
      return;
    }
    block.items.forEach((item) => {
      flow(wrapText(item, fonts.regular, BODY, contentW - BULLET_INDENT), (t, i) => {
        if (i === 0) {
          page.items.push({ type: 'text', x: MX + 3, baseline: baselineFor(y, BODY, LEADING), text: '\u2022', size: BODY, bold: false, color: airy ? mix(accentRgb, [0, 0, 0], 0.55) : accentRgb });
        }
        line(t, { x: MX + BULLET_INDENT });
      });
      y += 3;
    });
    y += GAP - 3;
  });

  /* Closing and signature stay together. The banner design signs in the serif of its heading. */
  if (model.closing || model.signName) {
    const serifSign = airy || design === 'executive' || design === 'elegant' || design === 'ribbon';
    const signSize = serifSign ? 16 : BODY;
    const signLead = serifSign ? 22 : LEADING;
    // The gap under the closing: 30 points, or just the room the signature needs (never less than 24, so a small
    // signature does not crowd the line above it).
    const sign = model.closing && model.signature ? signatureSize(model.signature.aspect) : null;
    const closingGap = sign ? Math.max(24, sign.height + 2) : 30;
    const signatureHeight = (model.closing ? LEADING + closingGap : 0) + (model.signName ? signLead : 0);
    need(signatureHeight);
    if (model.closing) {
      line(model.closing);
      if (sign) {
        page.items.push({ type: 'image', x: MX, top: y + (closingGap - sign.height) / 2 - 1, width: sign.width, height: sign.height, dataUrl: model.signature.dataUrl });
      }
      y += closingGap;
    }
    if (model.signName) {
      if (serifSign) line(model.signName, { size: signSize, leading: signLead, serif: true, color: mix(accentRgb, [0, 0, 0], 0.55) });
      else line(model.signName, { bold: true, color: refined ? mix(accentRgb, [0, 0, 0], 0.4) : INK_COLOR });
    }
  }

  /* Footer on every page: the free-version label, and page numbers when there is more than one page. */
  pages.forEach((p, index) => {
    const baseline = PAGE_H - 30;
    if (watermark) {
      const w = fonts.regular.widthOfTextAtSize(watermark, 8);
      p.items.push({ type: 'text', x: (PAGE_W - w) / 2, baseline, text: watermark, size: 8, bold: false, color: FAINT });
    }
    if (pages.length > 1) {
      const label = `${index + 1} / ${pages.length}`;
      const w = fonts.regular.widthOfTextAtSize(label, 8);
      p.items.push({ type: 'text', x: PAGE_W - MX - w, baseline, text: label, size: 8, bold: false, color: FAINT });
    }
  });

  return { pages };
}

/* ------------------------------------------------------------------ the PDF file */

const toColor = ([r, g, b]) => rgb(r / 255, g / 255, b / 255);

/**
 * The letter as PDF bytes.
 *   model:   from buildLetterModel()
 *   options: { accent: '#rrggbb', pastel: boolean, watermark: string | null, title: string, template: 'banner' | 'classic' }
 */
export async function buildCoverLetterPdf(model, { accent, pastel = false, watermark = null, title = 'Cover letter', template = DEFAULT_TEMPLATE } = {}) {
  const doc = await PDFDocument.create();
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    serif: await doc.embedFont(StandardFonts.TimesRoman),
  };

  const { model: safe } = sanitizeModel(model, fonts);
  const { pages } = layoutLetter(safe, fonts, { accent, pastel, watermark, template });

  doc.setTitle(title);
  if (safe.name) doc.setAuthor(safe.name);
  doc.setCreator('RemoPDF');
  doc.setProducer('RemoPDF');

  // The signature is embedded once however many times it is drawn. A picture that cannot be read is left out:
  // the letter must still download.
  const pictures = new Map();
  const picture = async (dataUrl) => {
    if (!pictures.has(dataUrl)) {
      try {
        pictures.set(dataUrl, await doc.embedPng(dataUrl));
      } catch (err) {
        console.error('The signature could not be added to the PDF', err);
        pictures.set(dataUrl, null);
      }
    }
    return pictures.get(dataUrl);
  };

  for (const p of pages) {
    const pdfPage = doc.addPage([PAGE_W, PAGE_H]);
    for (const item of p.items) {
      if (item.type === 'rect') {
        pdfPage.drawRectangle({
          x: item.x,
          y: PAGE_H - item.top - item.height,
          width: item.width,
          height: item.height,
          color: toColor(item.color),
        });
        continue;
      }
      if (item.type === 'image') {
        const png = await picture(item.dataUrl);
        if (png) pdfPage.drawImage(png, { x: item.x, y: PAGE_H - item.top - item.height, width: item.width, height: item.height });
        continue;
      }
      if (!item.text) continue;
      pdfPage.drawText(item.text, {
        x: item.x,
        y: PAGE_H - item.baseline,
        size: item.size,
        font: item.serif ? fonts.serif : item.bold ? fonts.bold : fonts.regular,
        color: toColor(item.color),
      });
    }
  }

  return doc.save();
}
