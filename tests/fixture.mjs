import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const escape = (text) => text.replace(/[()\\]/g, '\\$&');

export function fixturePdf(count = 3, padding = 0) {
  const objects = [];
  const add = (value) => objects.push(value);
  const pages = Array.from({ length: count }, (_, index) => 8 + index * 2);
  add('<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R >>');
  add('<< /Type /Pages /Count ' + count + ' /Kids [' + pages.map((page) => page + ' 0 R').join(' ') + '] >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>');
  add('<< /Type /Outlines /First 6 0 R /Last 7 0 R /Count 2 >>');
  add('<< /Title (Reading and evidence) /Parent 5 0 R /Next 7 0 R /Dest [8 0 R /Fit] >>');
  add('<< /Title (Return to the source) /Parent 5 0 R /Prev 6 0 R /Dest [' + pages.at(-1) + ' 0 R /Fit] >>');
  for (const [index, page] of pages.entries()) {
    const rotated = index === 2;
    const title = ['Reading and evidence', 'Fragments and arguments', 'Return to the source'][index] ?? 'Archive page ' + (index + 1);
    const line = (text, x, y, size = 12, font = 'F1') =>
      'BT /' + font + ' ' + size + ' Tf ' + x + ' ' + y + ' Td (' + escape(text) + ') Tj ET';
    const content = [
      '0.12 0.20 0.30 rg',
      line('FOLIORA   /   READING NOTES', 52, 736, 9),
      line(String(index + 1).padStart(2, '0'), 545, 736, 9),
      '0.75 0.80 0.87 RG 52 721 m 560 721 l S',
      line(title, 52, 665, 34, 'F2'),
      line('A short field guide to keeping a passage in context', 53, 634, 13),
      line('1   Make the source easy to find', 52, 573, 18, 'F2'),
      '0.19 0.23 0.29 rg',
      line('An exact quotation lets you return to the evidence.', 53, 540),
      line('Keep the original page close to every working claim.', 53, 520),
      line('Good reading notes capture the question as well as the answer.', 53, 500),
      '0.93 0.95 0.98 rg 52 376 508 76 re f 0.26 0.47 0.71 rg 52 376 3 76 re f',
      '0.12 0.20 0.30 rg',
      line('WORKING QUESTION', 68, 429, 9),
      line('What changes when this passage is read in its original context?', 68, 402),
      line('2   Connect ideas with care', 52, 326, 18, 'F2'),
      '0.19 0.23 0.29 rg',
      line('Some claims support one another. Others share a term but make different points.', 53, 294),
      line('The difference becomes clearer when both sources can be opened again.', 53, 274),
      line('RESEARCH WORKBENCH', 52, 49, 8),
    ].join('\n') + '\n' + (padding ? '%' + 'x'.repeat(padding) + '\n' : '');
    add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      (rotated ? '/Rotate 90 ' : '') + '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (page + 1) + ' 0 R >>');
    add('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  }

  let result = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(result.length);
    result += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  }
  const xref = result.length;
  result += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) result += String(offset).padStart(10, '0') + ' 00000 n \n';
  result += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(result, 'ascii');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeFile(process.argv[2], fixturePdf(Number(process.argv[3] ?? 3), Number(process.argv[4] ?? 0)));
}
