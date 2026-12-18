// Serve with Vite in local-emulator mode. Open /tests/pdf/reader-e2e.html.
import { PDFDocument } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import fontUrl from '@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff?url';

const frame = document.querySelector('iframe');
const status = document.querySelector('#status');
const find = selector => frame.contentDocument.querySelector(selector);
async function check(label, condition) {
  const end = Date.now() + 20000;
  while (!condition()) {
    if (Date.now() > end) throw new Error(label);
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  status.textContent += '\nOK ' + label;
}

async function load(size, name) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await fetch(fontUrl).then(r => r.arrayBuffer()), { subset: true });
  for (let i = 1; i <= 20; i++) {
    const page = pdf.addPage(size);
    page.drawRectangle({ x: 15, y: 15, width: 90, height: 90 });
    if (i === 3 || i === 17) {
      page.drawText('cross\nline', { x: 50, y: 300 });
      if (i === 3) page.drawText('Ệ', { font, x: 50, y: 160 });
    }
  }
  const files = new DataTransfer();
  files.items.add(new File([await pdf.save()], name, { type: 'application/pdf' }));
  const input = find('[data-testid="dev-pdf-input"]');
  input.files = files.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await check(name, () => find('[data-render-state="rendered"]'));
}

async function search() {
  const input = find('[aria-label="Search PDF content"]');
  const query = text => {
    Object.getOwnPropertyDescriptor(frame.contentWindow.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  query('ệ');
  await check('Vietnamese page 3', () => find('[data-display-page="3"] mark.active'));
  query('cross line');
  await check('two items', () => find('.zc-pdf-match-count')?.textContent === '1/2' &&
    frame.contentDocument.querySelectorAll('[data-display-page="3"] mark.active').length >= 2);
  find('[aria-label="Next match"]').click();
  await check('next', () => find('[data-display-page="17"] mark.active'));
  find('[aria-label="Previous match"]').click();
  await check('previous', () => find('[data-display-page="3"] mark.active'));
  query('');
}

async function run() {
  await check('ready', () => find('[data-testid="dev-pdf-input"]'));
  await load([800, 500], 'landscape.pdf');
  await search();
  status.textContent += '\nPASS';
}
run().catch(error => { status.textContent += '\nFAIL ' + error; });
