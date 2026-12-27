// Fast, ATS-first resume PDF, built straight from the resume DATA (not from the page you see on screen).
//
// Why it exists: the "template design" export has to snapshot the page. It either sends the whole page to the backend's
// Chromium (utils/resumePdfServer.js, which waits for a sleeping Render server to wake up) or screenshots every page in the
// browser (utils/resumePdf.js, slow on phones). This one does neither: it needs no server, no network and no screenshot,
// so the file is ready in a fraction of a second, on any device, offline.
//
// What it produces (the things ATS parsers need):
//   * real text, never a picture of text, written in reading order: name, headline, contact line, then the sections
//     in the order the person chose
//   * ONE column. No tables, text boxes, icons, photo, rating dots or bars. Skill and language levels are written as words
//   * standard section names (Professional Summary, Work Experience, Education, Skills ...)
//   * standard fonts (Helvetica family), dark text on white, a plain bullet character for bullets
//   * the title, author and language are set in the file's properties; e-mail and web addresses are clickable
//
// It uses only the 14 standard PDF fonts, which hold Latin letters (English, Afrikaans, French, Portuguese, Setswana ...).
// A resume with characters those fonts cannot write (Cyrillic, Arabic, Chinese, emoji ...) makes buildFastAtsPdf throw
// FastPdfUnsupportedError, and the caller uses the template-design export for that resume instead.

import { formatDate } from '../components/Resume/Sections/dateFormat.js';
import { PDFDocument, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { parseBlocks, parseInlineRuns } from '../components/Resume/Sections/richTextParse.js';
import { formatRange } from '../components/Resume/Sections/dateFormat.js';

const A4_W = 595.28; // PDF points
const A4_H = 841.89;
const MARGIN_X = 50;
const MARGIN_TOP = 46;
const MARGIN_BOTTOM = 54;
const CONTENT_W = A4_W - MARGIN_X * 2;

const INK = rgb(0.075, 0.09, 0.12);
const MUTED = rgb(0.32, 0.36, 0.42);
const FOOTER = rgb(0.45, 0.49, 0.55);

export class FastPdfUnsupportedError extends Error {
  constructor(chars = []) {
    super(`The fast PDF cannot write these characters: ${chars.join(' ')}`);
    this.name = 'FastPdfUnsupportedError';
    this.chars = chars;
  }
}

/* ------------------------------ Text safety ------------------------------ */

// Characters a standard font cannot write but that have a plain equivalent.
const SPECIAL = {
  '\u00A0': ' ', '\u2002': ' ', '\u2003': ' ', '\u2009': ' ', '\u200A': ' ', '\u202F': ' ',
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2212': '-',
  '\u2032': "'", '\u201B': "'", '\u2033': '"', '\u201F': '"',
  '\u2192': '->', '\u2190': '<-', '\u25CF': '\u2022', '\u25AA': '\u2022', '\u25E6': '\u2022', '\u2023': '\u2022',
  '\u0141': 'L', '\u0142': 'l', '\u0110': 'D', '\u0111': 'd', '\u0131': 'i',
};
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;

// Returns `text` with every character the font can write kept, look-alikes replaced and accents flattened when the accented
// letter itself is missing. Anything else is added to `bad`.
function clean(text, allowed, bad) {
  let out = '';
  for (const raw of String(text ?? '').replace(INVISIBLE, '').normalize('NFC')) {
    let ch = raw;
    const cp = ch.codePointAt(0);
    if (cp === 9 || cp === 10 || cp === 13) { out += ' '; continue; }
    if (cp < 32) continue;
    if (SPECIAL[ch] !== undefined) ch = SPECIAL[ch];
    if ([...ch].every((c) => allowed.has(c.codePointAt(0)))) { out += ch; continue; }
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base && [...base].every((c) => allowed.has(c.codePointAt(0)))) { out += base; continue; }
    if (cp >= 0x0300 && cp <= 0x036f) continue; // a stray combining mark
    bad.add(raw);
  }
  return out;
}

/* --------------------------------- Colours -------------------------------- */

// "#rrggbb" darkened by `amount`, so accent colours stay readable as text on white.
function accentRgb(hex, amount = 0.25) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  let value = m ? m[1] : '334155';
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const n = parseInt(value, 16);
  const ch = (v) => (v * (1 - amount)) / 255;
  return rgb(ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255));
}

/* --------------------------------- Layout --------------------------------- */

class Layout {
  constructor(pdf, fonts, allowed, accent) {
    this.pdf = pdf;
    this.fonts = fonts;
    this.allowed = allowed;
    this.accent = accent;
    this.bad = new Set();
    this.pages = [];
    this.page = null;
    this.y = 0;
    this.newPage();
  }

  newPage() {
    this.page = this.pdf.addPage([A4_W, A4_H]);
    this.pages.push(this.page);
    this.y = A4_H - MARGIN_TOP;
  }

  // Starts a new page unless `height` points still fit on this one.
  need(height) {
    if (this.y - height < MARGIN_BOTTOM) this.newPage();
  }

  // Vertical space; never at the very top of a page.
  gap(height) {
    if (this.y < A4_H - MARGIN_TOP - 0.5) this.y -= height;
  }

  clean(text) {
    return clean(text, this.allowed, this.bad);
  }

  font(bold, italic) {
    const f = this.fonts;
    if (bold && italic) return f.boldItalic;
    if (bold) return f.bold;
    return italic ? f.italic : f.regular;
  }

  // [{ text, bold, italic }] -> words that remember their font and whether a space came before them.
  tokens(runs) {
    const out = [];
    let pendingSpace = false;
    for (const run of runs) {
      const text = this.clean(run.text);
      const font = this.font(run.bold, run.italic);
      let sawToken = false;
      for (const m of text.matchAll(/(\s*)(\S+)/g)) {
        out.push({ text: m[2], font, spaceBefore: m[1].length > 0 || (!sawToken && pendingSpace && out.length > 0) });
        sawToken = true;
      }
      pendingSpace = /\s$/.test(text) || (!sawToken && text.length > 0);
    }
    return out;
  }

  // Greedy line breaking. Returns [{ segs: [{ text, font }], width }].
  wrap(runs, width, size) {
    const lines = [];
    let cur = { segs: [], width: 0 };
    const flush = () => {
      if (cur.segs.length) lines.push(cur);
      cur = { segs: [], width: 0 };
    };
    const add = (tok, withSpace, w, spaceW) => {
      const last = cur.segs[cur.segs.length - 1];
      if (last && last.font === tok.font) {
        last.text += (withSpace ? ' ' : '') + tok.text;
      } else {
        // The space goes at the START of the new run (not the end of the old one): some extractors drop a run's trailing space
        // and would glue "layer.Every" together.
        cur.segs.push({ text: (withSpace ? ' ' : '') + tok.text, font: tok.font });
      }
      cur.width += (withSpace ? spaceW : 0) + w;
    };

    for (const tok of this.tokens(runs)) {
      const w = tok.font.widthOfTextAtSize(tok.text, size);
      const spaceW = tok.font.widthOfTextAtSize(' ', size);
      let withSpace = cur.segs.length > 0 && tok.spaceBefore;
      if (cur.segs.length && cur.width + (withSpace ? spaceW : 0) + w > width) {
        flush();
        withSpace = false; // a line never starts with a space
      }
      if (!cur.segs.length && w > width) {
        // One unbroken word wider than the line (a long web address): cut it by characters.
        let piece = '';
        for (const ch of tok.text) {
          if (tok.font.widthOfTextAtSize(piece + ch, size) > width && piece) {
            cur.segs.push({ text: piece, font: tok.font });
            cur.width = tok.font.widthOfTextAtSize(piece, size);
            flush();
            piece = '';
          }
          piece += ch;
        }
        if (piece) add({ text: piece, font: tok.font }, false, tok.font.widthOfTextAtSize(piece, size), spaceW);
        continue;
      }
      add(tok, withSpace, w, spaceW);
    }
    flush();
    return lines;
  }

  baseline(lineHeight, size) {
    return this.y - lineHeight / 2 - size * 0.35;
  }

  drawSegs(segs, x, baseline, size, color) {
    let cx = x;
    for (const seg of segs) {
      this.page.drawText(seg.text, { x: cx, y: baseline, size, font: seg.font, color });
      cx += seg.font.widthOfTextAtSize(seg.text, size);
    }
  }

  link(x, baseline, width, size, uri) {
    const { context } = this.pdf;
    const ref = context.register(context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, baseline - size * 0.25, x + width, baseline + size * 0.9],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(uri) },
    }));
    this.page.node.addAnnot(ref);
  }

  // A paragraph (or one bullet). runs: [{ text, bold, italic }].
  paragraph(runs, { size = 10, color = INK, lead = 1.38, x = MARGIN_X, width = CONTENT_W, indent = 0, bullet = false, align = 'left', after = 2 } = {}) {
    const lines = this.wrap(runs, width - indent, size);
    const lh = size * lead;
    lines.forEach((line, i) => {
      this.need(lh);
      const base = this.baseline(lh, size);
      let lx = x + indent;
      if (align === 'center') lx = x + (width - line.width) / 2;
      if (bullet && i === 0) this.page.drawText('\u2022', { x, y: base, size, font: this.fonts.regular, color });
      this.drawSegs(line.segs, lx, base, size, color);
      this.y -= lh;
    });
    if (lines.length) this.y -= after;
  }

  // The bold first line of an entry (job title, degree, project name, certificate name).
  titleLine(text) {
    this.paragraph([{ text, bold: true }], { size: 10.5, lead: 1.4, after: 0 });
  }

  // The line under it: employer / institution / issuer, place and dates, joined with plain separators so a parser reads
  // "Sandtech · Remote | Oct 2024 – Nov 2024" as ONE line. (Dates pushed to the right edge are read as a separate
  // column by some parsers, which detaches them from the job they belong to.)
  metaLine(place, dates) {
    const text = [place, dates].filter(Boolean).join('  |  ');
    if (text) this.paragraph([{ text }], { size: 10, color: MUTED, lead: 1.4, after: 0 });
  }

  // A clickable web address on its own line.
  linkLine(text) {
    const label = this.clean(text).trim();
    if (!label) return;
    const size = 9.5;
    const lh = size * 1.4;
    this.need(lh);
    const base = this.baseline(lh, size);
    this.page.drawText(label, { x: MARGIN_X, y: base, size, font: this.fonts.regular, color: MUTED });
    const uri = linkFor(label);
    if (uri) this.link(MARGIN_X, base, this.fonts.regular.widthOfTextAtSize(label, size), size, uri);
    this.y -= lh;
  }

  heading(text) {
    this.need(62); // a heading is never left alone at the bottom of a page
    this.gap(11);
    const size = 11;
    const lh = size * 1.4;
    const base = this.baseline(lh, size);
    this.page.drawText(this.clean(text), { x: MARGIN_X, y: base, size, font: this.fonts.bold, color: INK });
    this.y -= lh + 1;
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: MARGIN_X + CONTENT_W, y: this.y }, thickness: 0.8, color: this.accent });
    this.y -= 6;
  }

  // The achievements box's text: bullets and paragraphs with **bold** and *italic*.
  rich(text, opts = {}) {
    for (const block of parseBlocks(text)) {
      const runs = parseInlineRuns(block.text);
      if (block.bullet) this.paragraph(runs, { ...opts, bullet: true, indent: 12, after: 1.5 });
      else this.paragraph(runs, { ...opts, after: 2 });
    }
  }
}

/* ------------------------------ Small helpers ----------------------------- */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_LIKE = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;
const PHONE = /^\+?[\d\s().-]{7,}$/;

function linkFor(text) {
  const t = String(text || '').trim();
  if (EMAIL.test(t)) return `mailto:${t}`;
  if (PHONE.test(t)) return `tel:${t.replace(/[^\d+]/g, '')}`;
  if (URL_LIKE.test(t)) return /^https?:\/\//i.test(t) ? t : `https://${t}`;
  return null;
}

// "Jan 2020 – Present" for one job (same rule the templates use).
function jobDatesText(job) {
  const start = formatDate([job.startMonth, job.startYear].filter(Boolean).join(' '));
  if (!start) return '';
  const end = job.current ? 'Present' : formatDate([job.endMonth, job.endYear].filter(Boolean).join(' '));
  return end ? `${start} \u2013 ${end}` : start;
}

const skillRating = (skill) => {
  const n = Number(skill && skill.rating);
  return n >= 1 ? Math.min(5, Math.round(n)) : 0;
};

/* ------------------------------- The builder ------------------------------ */

/**
 * @param {object} data  what the templates receive: { fullName, contactList, jobs, educations, namedSkills, personal, summary,
 *   hobbies, languages, projects, references, certificates, sectionOrder }
 * @param {object} options
 *   title               the file's title property
 *   accentColor         '#rrggbb': used for the rules and the headline (text stays dark)
 *   skillLevelLabel     (rating 1-5) => 'Expert' ...   (kept out of here so this file needs no React)
 *   languageLevelLabel  (language) => 'Fluent' ...
 *   pageNumberText      (page, total) => string | null   (null or missing: no page numbers)
 *   watermark           { bytes: Uint8Array (PNG), width, height } | null   free-plan label, drawn as a picture
 * @returns {Promise<Uint8Array>} the PDF
 * @throws {FastPdfUnsupportedError} when the text has characters the standard fonts cannot write
 */
export async function buildFastAtsPdf(data, options = {}) {
  const {
    title = 'Resume', accentColor, skillLevelLabel = () => '', languageLevelLabel = (l) => l?.level || '',
    pageNumberText = null, watermark = null,
  } = options;
  const {
    fullName = '', contactList = [], jobs = [], educations = [], namedSkills = [], personal = {}, summary = '',
    hobbies, languages, projects, references, certificates, sectionOrder = [],
  } = data;

  const pdf = await PDFDocument.create();
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
    boldItalic: await pdf.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const allowed = new Set(fonts.regular.getCharacterSet());
  const accent = accentRgb(accentColor, 0);
  const accentText = accentRgb(accentColor, 0.3);
  const L = new Layout(pdf, fonts, allowed, accent);

  /* ---- Header: name, headline, contact line ---- */
  const displayName = (fullName || '').trim();
  if (displayName) {
    const size = displayName.length <= 22 ? 22 : displayName.length <= 32 ? 18 : 15;
    L.paragraph([{ text: displayName, bold: true }], { size, align: 'center', lead: 1.25, after: 1 });
  }
  const headline = String(personal.profession || '').split('|').map((p) => p.trim()).filter(Boolean).join(' | ');
  if (headline) L.paragraph([{ text: headline }], { size: 11, color: accentText, align: 'center', after: 3 });

  const contacts = contactList.map((c) => L.clean(c).trim()).filter(Boolean);
  if (contacts.length) {
    const size = 9;
    const sep = '  |  ';
    const sepW = fonts.regular.widthOfTextAtSize(sep, size);
    const itemW = (t) => fonts.regular.widthOfTextAtSize(t, size);
    // Pack whole items onto lines (an item is never split unless it is wider than the page).
    const rows = [];
    let row = [];
    let rowW = 0;
    for (const item of contacts) {
      const w = itemW(item);
      if (row.length && rowW + sepW + w > CONTENT_W) { rows.push(row); row = []; rowW = 0; }
      rowW += (row.length ? sepW : 0) + w;
      row.push(item);
    }
    if (row.length) rows.push(row);
    const lh = size * 1.45;
    for (const items of rows) {
      L.need(lh);
      const base = L.baseline(lh, size);
      const total = items.reduce((s, t, i) => s + itemW(t) + (i ? sepW : 0), 0);
      let x = MARGIN_X + Math.max(0, (CONTENT_W - total) / 2);
      items.forEach((t, i) => {
        if (i) { L.page.drawText(sep, { x, y: base, size, font: fonts.regular, color: MUTED }); x += sepW; }
        L.page.drawText(t, { x, y: base, size, font: fonts.regular, color: MUTED });
        const uri = linkFor(t);
        if (uri) L.link(x, base, itemW(t), size, uri);
        x += itemW(t);
      });
      L.y -= lh;
    }
  }
  if (displayName || headline || contacts.length) {
    L.y -= 4;
    L.page.drawLine({ start: { x: MARGIN_X, y: L.y }, end: { x: MARGIN_X + CONTENT_W, y: L.y }, thickness: 1.4, color: accent });
    L.y -= 4;
  }

  /* ---- Sections ---- */
  const sections = {
    summary() {
      if (!parseBlocks(summary).length) return;
      L.heading('Professional Summary');
      L.rich(summary);
    },

    experience() {
      if (!jobs.length) return;
      L.heading('Work Experience');
      for (const job of jobs) {
        L.need(52); // the title lines and the first bullet stay together
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(' \u00B7 ');
        const dates = jobDatesText(job);
        if (job.title && job.employer) {
          L.titleLine(job.title);
          L.metaLine([job.employer, place].filter(Boolean).join(' \u00B7 '), dates);
        } else {
          L.titleLine(job.title || job.employer);
          L.metaLine(place, dates);
        }
        L.gap(2);
        L.rich(job.achievements);
        L.gap(5);
      }
    },

    education() {
      if (!educations.length) return;
      L.heading('Education');
      for (const ed of educations) {
        L.need(44);
        const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
        const where = [ed.institution, ed.location].filter(Boolean).join(' \u00B7 ');
        if (degree && where) {
          L.titleLine(degree);
          L.metaLine(where, ed.date || '');
        } else {
          L.titleLine(degree || where);
          L.metaLine('', ed.date || '');
        }
        L.gap(2);
        L.rich(ed.achievements);
        L.gap(5);
      }
    },

    skills() {
      const items = namedSkills.map((s) => {
        const rating = skillRating(s);
        const label = rating > 0 ? skillLevelLabel(rating) : '';
        return label ? `${s.text} (${label})` : s.text;
      });
      if (!items.length) return;
      L.heading('Skills');
      L.paragraph([{ text: items.join(', ') }], { size: 10 });
    },

    languages() {
      const items = (languages?.items || []).filter((l) => l.name).map((l) => {
        const label = languageLevelLabel(l);
        return label ? `${l.name} (${label})` : l.name;
      });
      if (!languages?.enabled || !items.length) return;
      L.heading('Languages');
      L.paragraph([{ text: items.join(', ') }], { size: 10 });
    },

    hobbies() {
      if (!hobbies?.enabled || !parseBlocks(hobbies.text).length) return;
      L.heading('Hobbies & Interests');
      L.rich(hobbies.text);
    },

    projects() {
      const items = (projects?.items || []).filter((p) => p.title || p.description);
      if (!projects?.enabled || !items.length) return;
      L.heading('Projects');
      for (const p of items) {
        L.need(40);
        if (p.title) L.titleLine(p.title);
        L.linkLine(p.link || '');
        L.gap(2);
        L.rich(p.description);
        L.gap(5);
      }
    },

    references() {
      const items = (references?.items || []).filter((r) => r.name);
      if (!references?.enabled || !(references.availableUponRequest || items.length)) return;
      L.heading('References');
      if (references.availableUponRequest) {
        L.paragraph([{ text: 'Available upon request.' }], { size: 10 });
        return;
      }
      for (const r of items) {
        L.paragraph([
          { text: r.name, bold: true },
          { text: [r.relationship, r.contact].filter(Boolean).map((t) => ` \u00B7 ${t}`).join('') },
        ], { size: 10 });
      }
    },

    certificates() {
      const items = (certificates?.items || []).filter((c) => c.name || c.issuer);
      if (!certificates?.enabled || !items.length) return;
      L.heading('Certificates');
      for (const c of items) {
        L.need(40);
        const date = c.date ? formatRange(c.date) : '';
        if (c.name && c.issuer) {
          L.titleLine(c.name);
          L.metaLine(c.issuer, date);
        } else {
          L.titleLine(c.name || c.issuer);
          L.metaLine('', date);
        }
        L.linkLine(c.link || '');
        L.gap(2);
        L.rich(c.description);
        L.gap(5);
      }
    },
  };

  for (const key of sectionOrder) {
    if (typeof sections[key] === 'function') sections[key]();
  }

  if (L.bad.size) throw new FastPdfUnsupportedError([...L.bad].slice(0, 12));

  /* ---- Footers: page numbers and the free-plan label ---- */
  const total = L.pages.length;
  let markImage = null;
  if (watermark?.bytes) {
    try { markImage = await pdf.embedPng(watermark.bytes); } catch { markImage = null; }
  }
  L.pages.forEach((page, i) => {
    const label = typeof pageNumberText === 'function' ? L.clean(pageNumberText(i + 1, total) || '') : '';
    if (label) {
      const size = 8.5;
      const w = fonts.regular.widthOfTextAtSize(label, size);
      page.drawText(label, { x: A4_W - MARGIN_X - w, y: 24, size, font: fonts.regular, color: FOOTER });
    }
    if (markImage) {
      // CSS pixels -> points, so it matches the size of the label in the template-design export.
      const w = watermark.width * 0.75;
      const h = watermark.height * 0.75;
      page.drawImage(markImage, { x: (A4_W - w) / 2, y: 10, width: w, height: h });
    }
  });

  pdf.setTitle(title);
  if (displayName) pdf.setAuthor(displayName);
  pdf.setSubject('Resume');
  pdf.setCreator('RemoPDF');
  pdf.setProducer('RemoPDF');
  pdf.setLanguage('en-US');
  pdf.setCreationDate(new Date());
  pdf.setModificationDate(new Date());

  // Plain object streams off: the most widely readable form of a PDF, for old ATS parsers too.
  return pdf.save({ useObjectStreams: false });
}

/**
 * The free-plan label as a small PNG, so it is a picture and never part of the PDF's text (same idea as the
 * template-design export). Browser only. Resolves to { bytes, width, height } or null.
 */
export async function makeWatermarkPng(text) {
  if (!text || typeof document === 'undefined') return null;
  const scale = 4;
  const font = '500 10px Inter, system-ui, Arial, sans-serif';
  try { await document.fonts.load(font); } catch { /* use whatever is available */ }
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
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}
