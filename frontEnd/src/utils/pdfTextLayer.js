// Invisible, searchable text for the in-browser PDF export, in ANY script.
//
// The page itself is a screenshot; the words are laid over it as invisible text so the PDF stays searchable and
// ATS parsers can read it. This used to be Helvetica (WinAnsi), which can only write Latin-1, so letters outside
// it were dropped or flattened ("Ł" -> "L") and Cyrillic, Greek, Arabic, Chinese etc. were lost entirely.
//
// Nothing needs to be *drawn* here, so no font file is needed. The text uses a Type0 "Identity-H" font that is
// not embedded, where each character's code is its own Unicode value, plus a ToUnicode map that says "code N is
// character N". PDF viewers, search and text extractors (pdf.js, Acrobat, poppler, pdfminer, PDFBox) all read
// the characters from that map, for every script in the Basic Multilingual Plane. Emoji and other characters
// above U+FFFF are left out, as before (the page image still shows them).

import {
  PDFHexString,
  PDFNumber,
  PDFOperator,
  PDFString,
  TextRenderingMode,
  beginText,
  endText,
  moveText,
  popGraphicsState,
  pushGraphicsState,
  setFontAndSize,
  setTextRenderingMode,
  showText,
} from 'pdf-lib';

// Identity map for the whole BMP, written in two ranges so the surrogate block (D800-DFFF) is not mapped.
const TO_UNICODE_CMAP = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
2 beginbfrange
<0000> <D7FF> <0000>
<E000> <FFFF> <E000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

const ADVANCE = 0.5; // em per character. The real width is applied per word with Tz (see drawInvisibleWord).

// Adds the font to the PDF once and returns what drawInvisibleWord needs.
export function createUnicodeTextFont(pdf) {
  const { context } = pdf;

  const toUnicode = context.flateStream(TO_UNICODE_CMAP);
  const toUnicodeRef = context.register(toUnicode);

  const descriptorRef = context.register(context.obj({
    Type: 'FontDescriptor',
    FontName: 'ArialUnicodeMS',
    Flags: 4, // symbolic: there is no glyph lookup to do
    FontBBox: [0, -200, 1000, 900],
    ItalicAngle: 0,
    Ascent: 900,
    Descent: -200,
    CapHeight: 700,
    StemV: 80,
  }));

  const cidFontRef = context.register(context.obj({
    Type: 'Font',
    Subtype: 'CIDFontType2',
    BaseFont: 'ArialUnicodeMS',
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
    FontDescriptor: descriptorRef,
    DW: ADVANCE * 1000,
    CIDToGIDMap: 'Identity',
  }));

  const fontRef = context.register(context.obj({
    Type: 'Font',
    Subtype: 'Type0',
    BaseFont: 'ArialUnicodeMS',
    Encoding: 'Identity-H',
    DescendantFonts: [cidFontRef],
    ToUnicode: toUnicodeRef,
  }));

  return { fontRef };
}

// Keep characters a BMP code can hold: no controls, no surrogates, nothing above U+FFFF.
export const toBmpCodes = (text) => {
  const codes = [];
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0);
    if (cp < 0x20 || (cp >= 0x7F && cp < 0xA0)) continue; // control characters
    if (cp > 0xFFFF) continue; // emoji and rare scripts: not representable with a 2-byte code
    codes.push(cp);
  }
  return codes;
};


const isRtlCode = (c) => (c >= 0x0590 && c <= 0x08FF) || (c >= 0xFB1D && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFF);
const isLatinLetter = (c) => (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0xC0 && c <= 0x24F);
const isRtlWord = (codes) => codes.some(isRtlCode) && !codes.some(isLatinLetter);

// Writes `text` invisibly with its left edge at (x, y) and stretched to `widthPt`, so each word occupies the same
// space as the real word on the page and extractors see the same word gaps as the eye does.
export function drawInvisibleWord(page, font, text, { x, y, size, widthPt }) {
  let codes = toBmpCodes(text);
  if (!codes.length) return false;
  // Right-to-left words (Arabic, Hebrew) are stored in visual order, left to right on the page, as every PDF
  // producer does; extractors then re-order them back into reading order.
  if (isRtlWord(codes)) codes = [...codes].reverse();

  // The font has to be listed in each page's own resources, so the tag is kept per page.
  const tags = font.tags || (font.tags = new WeakMap());
  let tag = tags.get(page);
  if (!tag) {
    tag = page.node.newFontDictionary('UF', font.fontRef);
    tags.set(page, tag);
  }
  const natural = codes.length * ADVANCE * size; // width of the word at 100% horizontal scale
  const scale = widthPt > 0 ? Math.min(400, Math.max(10, (widthPt / natural) * 100)) : 100;

  // A trailing space keeps neighbouring words apart when an extractor joins a line.
  const hex = [...codes, 0x20].map((c) => c.toString(16).padStart(4, '0')).join('');

  page.pushOperators(
    pushGraphicsState(),
    beginText(),
    setTextRenderingMode(TextRenderingMode.Invisible),
    setFontAndSize(tag, size),
    PDFOperator.of('Tz', [PDFNumber.of(scale)]),
    moveText(x, y),
    showText(PDFHexString.of(hex)),
    endText(),
    popGraphicsState(),
  );
  return true;
}
