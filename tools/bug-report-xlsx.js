// Builds one Sioniq bug-report workbook (the fixed five-row template +
// embedded screenshots) with exceljs - this laptop has no Python.
//
//   node tools/bug-report-xlsx.js <spec.json>
//
// spec.json: { navPath, bugDesc, alsoIn: [], steps: [], actual, expected,
//              screenshots: [{ path, title, caption }], outDir }
// Layout (per the sioniq-bug-report skill): A = label (Aptos Narrow 11 bold,
// top-left), B = value (Aptos Narrow 11), wrap on B2..B4, widths A 22.85 /
// B 42.85, rows 2-4 sized to their text; screenshots from row 6: optional
// bold page title, a blank row, the image anchored B<n>:U<n+36> (a
// twoCellAnchor - exceljs writes one for a tl/br range), optional caption.
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const FONT = { name: 'Aptos Narrow', size: 11 };
const BOLD = { ...FONT, bold: true };

const estRowHeight = (text, charsPerLine = 42, linePts = 15, pad = 6) => {
  let lines = 0;
  for (const seg of String(text).split('\n')) lines += Math.max(1, Math.ceil((seg || ' ').length / charsPerLine));
  return Math.max(15, lines * linePts + pad);
};
const safeFilename = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').trim();

(async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.getColumn(1).width = 22.85;
  ws.getColumn(2).width = 42.85;
  const titleDesc = spec.bugDesc + (spec.alsoIn && spec.alsoIn.length ? ` (also observed in ${spec.alsoIn.join('; ')})` : '');
  const rows = [
    ['Bug Title', `${spec.navPath} - ${titleDesc}`, false],
    ['Steps to Reproduce', spec.steps.join('\n'), true],
    ['Actual Result', spec.actual, true],
    ['Expected Result', spec.expected, true],
    ['Screenshot', '', false],
  ];
  rows.forEach(([label, value, wrap], i) => {
    const r = i + 1;
    const a = ws.getCell(r, 1); a.value = label; a.font = BOLD; a.alignment = { vertical: 'top', horizontal: 'left' };
    const b = ws.getCell(r, 2); b.value = value; b.font = FONT;
    if (wrap) { b.alignment = { vertical: 'top', wrapText: true }; ws.getRow(r).height = estRowHeight(value); }
  });

  const ROW_SPAN = 36, GAP = 2, TITLE_GAP = 1;
  let cursor = 6;
  for (const shot of spec.screenshots || []) {
    if (shot.title) { const t = ws.getCell(cursor, 2); t.value = shot.title; t.font = BOLD; cursor += 1 + TITLE_GAP; }
    const ext = path.extname(shot.path).replace('.', '').toLowerCase() === 'jpg' ? 'jpeg' : path.extname(shot.path).replace('.', '').toLowerCase();
    const id = wb.addImage({ filename: shot.path, extension: ext });
    // tl col 1 row cursor-1 (0-based) -> br col 20 row cursor-1+36: B<cursor>:U<cursor+36>
    ws.addImage(id, { tl: { col: 1, row: cursor - 1 }, br: { col: 20.25, row: cursor - 1 + ROW_SPAN + 0.2 }, editAs: 'oneCell' });
    cursor += ROW_SPAN + 1 + GAP;
    if (shot.caption) { const c = ws.getCell(cursor, 2); c.value = shot.caption; c.font = FONT; cursor += 2; }
  }

  const menuName = spec.navPath.split('→').pop().trim();
  const file = safeFilename(`${menuName} - ${spec.bugDesc}`) + '.xlsx';
  const out = path.join(spec.outDir || 'bug-reports', file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  console.log(out);
})();
