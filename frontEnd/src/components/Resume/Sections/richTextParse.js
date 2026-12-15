// The achievements box's tiny formatting language, parsed with no React in sight so the same rules serve the
// on-screen templates (richText.jsx) and the fast PDF export (utils/resumePdfFast.js):
//   **bold**   *italic*   ***bold italic***
//   a line that starts with "- " (or "• ") is a bullet

export const INLINE_SOURCE = String.raw`\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*`;

const BULLET_LINE = /^\s*[-•*]\s+(.*)$/;
const EMPTY_BULLET = /^\s*[-•*]\s*$/;

// [{ bullet: boolean, text: string }] with blank lines and empty bullets dropped.
export const parseBlocks = (text) =>
  String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '' && !EMPTY_BULLET.test(line))
    .map((line) => {
      const match = BULLET_LINE.exec(line);
      return match ? { bullet: true, text: match[1] } : { bullet: false, text: line.trim() };
    });

// One line of text as styled runs: [{ text, bold, italic }].
export const parseInlineRuns = (text, bold = false, italic = false) => {
  const source = String(text ?? '');
  const re = new RegExp(INLINE_SOURCE, 'g'); // fresh regex: this function calls itself
  const out = [];
  let last = 0;
  let match;
  while ((match = re.exec(source)) !== null) {
    if (match.index > last) out.push({ text: source.slice(last, match.index), bold, italic });
    if (match[1] !== undefined) out.push({ text: match[1], bold: true, italic: true });
    else if (match[2] !== undefined) out.push(...parseInlineRuns(match[2], true, italic));
    else out.push({ text: match[3], bold, italic: true });
    last = match.index + match[0].length;
  }
  if (last < source.length) out.push({ text: source.slice(last), bold, italic });
  return out;
};
