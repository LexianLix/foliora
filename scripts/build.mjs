import { cp, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const output = new URL('../dist/', import.meta.url);
const packages = new URL('../node_modules/', import.meta.url);
const from = (path) => new URL(path, packages);
const to = (path) => new URL(path, output);

await mkdir(output, { recursive: true });
await cp(new URL('../src/renderer/', import.meta.url), output, { recursive: true });
await cp(new URL('../src/shared/', import.meta.url), to('shared/'), { recursive: true });
await mkdir(to('pdfjs/'), { recursive: true });
for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
  await copyFile(from('pdfjs-dist/build/' + file), to('pdfjs/' + file));
}
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(from('pdfjs-dist/' + folder), to('pdfjs/' + folder), { recursive: true });
}
await copyFile(from('pdfjs-dist/LICENSE'), to('pdfjs/LICENSE'));
await copyFile(from('pdfjs-dist/web/pdf_viewer.css'), to('pdfjs/pdf_viewer.css'));

const names = [
  'panel-left', 'panel-right', 'house', 'plus', 'x', 'chevron-left', 'chevron-right',
  'file-text', 'book-open', 'highlighter', 'list', 'minus', 'scan', 'sun', 'search',
  'folder-open', 'check', 'arrow-up-right', 'trash-2', 'library-big', 'info',
  'workflow', 'git-commit-horizontal', 'git-branch', 'panel-bottom', 'text-cursor', 'hand', 'pencil',
  'columns-2', 'link-2', 'locate',
];
const symbols = await Promise.all(names.map(async (name) => {
  const svg = await readFile(from('lucide-static/icons/' + name + '.svg'), 'utf8');
  return '<symbol id="' + name + '" viewBox="0 0 24 24">' +
    svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.indexOf('</svg>')) + '</symbol>';
}));
await writeFile(to('icons.svg'), '<svg xmlns="http://www.w3.org/2000/svg">' + symbols.join('') + '</svg>');
await copyFile(from('lucide-static/LICENSE'), to('icons-LICENSE'));
console.log('Built offline reader in dist/');
