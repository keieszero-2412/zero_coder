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

async function thumbnails(ratio) {
  const list = find('.zc-pdf-thumbnails');
  const painted = n => {
    const canvas = list.children[n - 1]?.querySelector('canvas');
    if (!canvas || !canvas.width) return false;
    const { width, height } = canvas.parentElement.getBoundingClientRect();
    if (Math.abs(width / height / ratio - 1) > 0.02) return false;
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((v, i) => i % 4 === 0 && v < 100 && pixels[i + 3] === 255);
  };
  await check('unselected 2-3 and aspect ratio ' + ratio, () => painted(2) && painted(3));
  list.scrollTop = list.scrollHeight;
  await check('last thumbnail', () => painted(20));
  list.scrollTop = 0;
  await check('return to top', () => painted(2));
}

async function run() {
  await check('ready', () => find('[data-testid="dev-pdf-input"]'));
  let peak = 0;
  const observer = new MutationObserver(() => {
    peak = Math.max(peak, frame.contentDocument.querySelectorAll('.zc-pdf-thumb-canvas[data-state="rendering"]').length);
  });
  observer.observe(frame.contentDocument.body, { subtree: true, attributes: true, attributeFilter: ['data-state'] });
  await load([800, 500], 'landscape.pdf');
  if (!location.search.includes('search-only')) await thumbnails(1.6);
  await search();
  if (location.search.includes('search-only')) return;
  await load([500, 800], 'portrait.pdf');
  await thumbnails(0.625);
  find('[aria-label="Rotate page 90 degrees"]').click();
  await thumbnails(1.6);
  frame.width = '390';
  await check('mobile', () => find('.zc-pdf-thumb-frame')?.getBoundingClientRect().width === 72);
  observer.disconnect();
  if (peak < 1 || peak > 3) throw new Error('peak renders ' + peak);
  status.textContent += '\nPeak ' + peak;
  status.textContent += '\nPASS';
}
run().catch(error => { status.textContent += '\nFAIL ' + error; });
