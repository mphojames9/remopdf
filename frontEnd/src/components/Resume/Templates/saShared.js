// Personal Details for the South African CV templates.
//
// The builder hands over one flat list of strings (contact lines and "Label: value" lines). A South African CV
// wants them as labelled rows: Surname, First names, Cell Phone Number, Date of Birth, ID Number, Gender, Marital
// Status, Nationality, Home Language, Drivers License, Other languages, Address, E-mail. This turns the list into
// those rows. Used by SA Modern; SA Standard has its own copy of the same rules.

import { languageLevelInfo } from '../Sections/LanguageLevelSelect';

const DETAIL_RULES = [
  [/^(born|date of birth|dob)\s*:/i, 'Date of Birth'],
  [/^(nationality|citizenship)\s*:/i, 'Nationality'],
  [/^(gender|sex)\s*:/i, 'Gender'],
  [/^(marital status|civil status)\s*:/i, 'Marital Status'],
  [/^(driver'?s?|driving)\s+licen[cs]e\b/i, 'Drivers License'],
  [/^(id number|id no\.?|id|identity( document| number| no\.?)?)\s*:/i, 'ID Number'],
  [/^race\s*:/i, 'Race'],
  [/^home language\s*:/i, 'Home Language'],
];

const parseDetail = (line) => {
  const text = String(line).trim();
  const rule = DETAIL_RULES.find(([re]) => re.test(text));
  if (!rule) return null;
  const m = /^[^:]+:\s*(.+)$/.exec(text);
  return { label: rule[1], value: m ? m[1].trim() : 'Yes' };
};

// An email typed without its "@" (e.g. "name9gmail.com") still counts as an email.
const MAIL_HOST = /^(?!www\.)[^\s@/]+(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton|protonmail)\.(com|me|co\.za|co\.uk)$/;

const contactKind = (raw) => {
  const s = String(raw).trim().toLowerCase();
  const m = s.match(/^([a-z][a-z .\/&-]{1,28}):(?!\/\/)\s*/); // a leading "Label:" (not the "https:" of a URL)
  const label = m ? m[1] : '';
  const value = m ? s.slice(m[0].length) : s;

  if (s.includes('linkedin')) return 'linkedin';
  if (s.includes('github')) return 'github';
  if (value.includes('@') || /e-?mail/.test(label) || MAIL_HOST.test(value)) return 'mail';
  if (/^(tel|telephone|phone|mobile|cell|whatsapp|fax)\b/.test(label) || (/^[+()\d\s.\/,;-]+$/.test(value) && value.replace(/\D/g, '').length >= 7)) return 'phone';
  if (/web|site|portfolio|url|link/.test(label) || /(https?:\/\/|www\.|\.(com|dev|io|net|org|me|site|co|app)\b)/.test(value)) return 'globe';
  if (/address|location|city|based|residen/.test(label)
    || /\d+\s+.*\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|blvd|boulevard|close|crescent|way)\b/.test(value)
    || /\bp\.?o\.?\s*box\b/.test(value)
    || value.includes(',')) return 'pin';
  return 'dot';
};

// A resume has one address: only the first address-like line is the address. If nothing looked like one, the first
// unrecognised line without a "Label:" is the most likely one. Every other unknown line keeps its own label.
const resolveKinds = (lines) => {
  const kinds = lines.map(contactKind);
  let pinSeen = false;
  const out = kinds.map((k) => {
    if (k !== 'pin') return k;
    if (pinSeen) return 'dot';
    pinSeen = true;
    return 'pin';
  });
  if (!pinSeen) {
    const i = out.findIndex((k, idx) => k === 'dot' && !/^[^:]+:\s*\S/.test(lines[idx]));
    if (i >= 0) out[i] = 'pin';
  }
  return out;
};

const stripLabel = (line) => String(line).trim().replace(/^[^:]+:\s*/, '');

/**
 * @returns {{ label: string, value: string, bold?: boolean, wide?: boolean }[]}
 *   rows in reading order. `wide` rows (long values) take the full width; they are listed last.
 */
export function buildPersonalRows({ fullName, contactList, languages, sectionOrder }) {
  const nameParts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  const surname = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
  const firstNames = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : nameParts[0] || '';

  const lines = (contactList || []).filter((c) => typeof c === 'string' && c.trim());
  const kinds = resolveKinds(lines);
  const found = {};
  const extras = [];
  const phones = [];
  lines.forEach((line, i) => {
    const d = parseDetail(line);
    if (d) { found[d.label] = d.value; return; }
    const kind = kinds[i];
    if (kind === 'phone') phones.push(stripLabel(line));
    else if (kind === 'mail') found['E-mail Address'] = stripLabel(line);
    else if (kind === 'pin') found['Physical Address'] = line.trim();
    else if (kind === 'linkedin') extras.push(['LinkedIn', stripLabel(line)]);
    else if (kind === 'github') extras.push(['GitHub', stripLabel(line)]);
    else if (kind === 'globe') extras.push(['Website', stripLabel(line)]);
    else {
      const m = /^([^:]{2,30}):\s*(\S.*)$/.exec(line.trim());
      extras.push(m ? [m[1].trim(), m[2].trim()] : ['Other', line.trim()]);
    }
  });

  // Home Language and Other languages come from the Languages section (when it is switched on), with each level in
  // brackets so it reads as text.
  const items = (languages?.items || []).filter((l) => l.name);
  const languagesOn = (sectionOrder || []).includes('languages') && languages?.enabled && items.length > 0;
  let homeLanguage = found['Home Language'] || '';
  let otherLanguages = '';
  if (languagesOn) {
    const native = items.filter((l) => languageLevelInfo(l).rating >= 5);
    const home = native.length > 0 ? native : [items[0]];
    if (!homeLanguage) homeLanguage = home.map((l) => l.name).join(', ');
    otherLanguages = items
      .filter((l) => !home.includes(l))
      .map((l) => {
        const { label } = languageLevelInfo(l);
        return label ? `${l.name} (${label})` : l.name;
      })
      .join(', ');
  }

  return [
    surname && { label: 'Surname', value: surname },
    firstNames && { label: 'First names', value: firstNames },
    phones.length > 0 && { label: 'Cell Phone Number', value: phones.join(' / '), bold: true },
    found['E-mail Address'] && { label: 'E-mail Address', value: found['E-mail Address'] },
    found['Date of Birth'] && { label: 'Date of Birth', value: found['Date of Birth'] },
    found['ID Number'] && { label: 'ID Number', value: found['ID Number'] },
    found.Gender && { label: 'Gender', value: found.Gender },
    found['Marital Status'] && { label: 'Marital Status', value: found['Marital Status'] },
    found.Nationality && { label: 'Nationality', value: found.Nationality },
    found.Race && { label: 'Race', value: found.Race },
    homeLanguage && { label: 'Home Language', value: homeLanguage },
    found['Drivers License'] && { label: 'Drivers License', value: found['Drivers License'] },
    ...extras.map(([label, value]) => ({ label, value })),
    otherLanguages && { label: 'Other languages', value: otherLanguages, wide: true },
    found['Physical Address'] && { label: 'Physical Address', value: found['Physical Address'], wide: true },
  ].filter(Boolean);
}

/* --------------------------------- Colour --------------------------------- */
const hexToRgb = (color) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((ch) => ch + ch).join('');
  const n = parseInt(hex, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

// The accent, darkened as far as it takes to read clearly as TEXT on white (contrast 4.5:1), and never lighter
// than `minAmount` darker than the accent itself. A dark accent stays as it is; a light one (gold, cyan) is deepened.
export const accentTextColor = (color, minAmount = 0.1) => {
  const rgb = hexToRgb(color);
  if (!rgb) return '#334155';
  for (let amount = minAmount; amount <= 0.85; amount += 0.05) {
    const out = rgb.map((v) => v * (1 - amount));
    if (1.05 / (luminance(out) + 0.05) >= 4.5) return toHex(out);
  }
  return toHex(rgb.map((v) => v * 0.15));
};

// Text colour for a solid block of the accent: white on a dark accent, near-black on a light one.
export const textOnAccent = (color, dark = '#111827') => {
  const rgb = hexToRgb(color);
  if (!rgb) return '#ffffff';
  return luminance(rgb) > 0.4 ? dark : '#ffffff';
};
