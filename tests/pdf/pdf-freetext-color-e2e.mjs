import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright-core';

const CHROME_PATH = process.env.CHROME_PATH || (
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
);
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForUrl(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch { }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zc-pdf-bl09-'));
  const samplePdfPath = path.join(tmpDir, 'bl09-freetext-sample.pdf');
  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([595, 842]).drawText('Free text color regression fixture', { x: 48, y: 760, size: 16 });
  fs.writeFileSync(samplePdfPath, await pdfDoc.save());

  const viteBin = path.join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
  const devServer = spawn(
    process.execPath,
    [viteBin, '--mode', 'local-emulator', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: process.cwd(),
      stdio: 'pipe',
      env: { ...process.env, VITE_APP_ENV: 'local-emulator', VITE_USE_FIREBASE_EMULATOR: 'true' },
    }
  );
  let browser = null;
  try {
    await waitForUrl(`${BASE_URL}/__dev/pdf-workspace`);
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (e) => { pageErrors.push(e.message); console.error('[PDF_PAGEERROR]', e.message); });
    page.on('console', (msg) => { if (msg.type() === 'error') console.error('[PDF_CONSOLE_ERR]', msg.text()); });

    await page.goto(`${BASE_URL}/__dev/pdf-workspace`, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="dev-pdf-input"]', { timeout: 15000 });
    await page.setInputFiles('[data-testid="dev-pdf-input"]', samplePdfPath);
    await page.waitForSelector('[data-render-state="rendered"]', { timeout: 25000 });

    // Scenario 1: Create Red free-text annotation -> textarea AND deselected display must both be red
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'Color Red', exact: true }).click();

    const overlayBox = await page.locator('.zc-pdf-overlay-layer').first().boundingBox();
    assert.ok(overlayBox, 'Overlay layer bounding box must exist');
    await page.mouse.click(overlayBox.x + 180, overlayBox.y + 180);

    const textarea = page.locator('textarea.zc-pdf-free-text-input');
    await textarea.waitFor({ state: 'visible', timeout: 5000 });
    await textarea.fill('Red free text');

    const inputColor = await textarea.evaluate((el) => getComputedStyle(el).color);
    assert.equal(inputColor, 'rgb(239, 68, 68)', `Textarea color must be red (rgb(239, 68, 68)), got ${inputColor}`);

    // Deselect via Escape (PdfWorkspace clears selectedId for ann-control) -> check display color
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    const display = page.locator('.zc-pdf-free-text-display').first();
    await display.waitFor({ state: 'visible', timeout: 5000 });
    const displayColor = await display.evaluate((el) => getComputedStyle(el).color);
    assert.equal(displayColor, 'rgb(239, 68, 68)', `Display color must be red (rgb(239, 68, 68)), got ${displayColor}`);

    // Scenario 2: Select existing free-text under Text tool -> click Blue swatch -> color switches immediately & persists across reload
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.locator('[data-testid="pdf-free-text"]').first().click();
    await textarea.waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Color Blue', exact: true }).click();

    const updatedInputColor = await textarea.evaluate((el) => getComputedStyle(el).color);
    assert.equal(updatedInputColor, 'rgb(59, 130, 246)', `Selected free-text must immediately turn blue, got ${updatedInputColor}`);

    await page.waitForFunction(
      () => /Saved \(rev/.test(document.querySelector('.zc-pdf-workspace')?.innerText || ''),
      null,
      { timeout: 10000 }
    );

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="dev-pdf-input"]', { timeout: 15000 });
    await page.setInputFiles('[data-testid="dev-pdf-input"]', samplePdfPath);
    await page.waitForSelector('[data-render-state="rendered"]', { timeout: 15000 });

    const reloadedDisplay = page.locator('.zc-pdf-free-text-display').first();
    await reloadedDisplay.waitFor({ state: 'visible', timeout: 10000 });
    assert.equal((await reloadedDisplay.innerText()).trim(), 'Red free text');
    const reloadedColor = await reloadedDisplay.evaluate((el) => getComputedStyle(el).color);
    assert.equal(reloadedColor, 'rgb(59, 130, 246)', `Reloaded free-text must preserve blue color, got ${reloadedColor}`);

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join(' | ')}`);
    console.log('PDF_FREETEXT_COLOR_E2E: PASS');
  } finally {
    if (browser) await browser.close().catch(() => {});
    try { devServer.kill('SIGTERM'); } catch { }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('PDF_FREETEXT_COLOR_E2E_FAIL:', err);
  process.exit(1);
});
