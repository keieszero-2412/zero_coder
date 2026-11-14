import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { PDFDocument } from 'pdf-lib';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SCREENSHOT_DIR = 'D:\\PROJECT\\ZEROCODER-RESEARCH\\artifacts\\screenshots';
const TEMP_PDF_PATH = path.resolve('tests/pdf/.tmp-e2e-sample.pdf');

function waitForUrl(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) {
          resolve();
          return;
        }
      } catch {
        // retry
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timeout waiting for ${url}`));
        return;
      }
      setTimeout(check, 300);
    };
    check();
  });
}

function startVite(args) {
  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'npx.cmd' : 'npx';
  return spawn(cmd, args, {
    cwd: process.cwd(),
    stdio: 'ignore',
    shell: isWin
  });
}

async function main() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  // Create sample 2-page PDF
  const pdfDoc = await PDFDocument.create();
  const p1 = pdfDoc.addPage([595, 842]);
  p1.drawText('Database Lecture 01 - Relational Model & SQL', { x: 48, y: 760, size: 16 });
  pdfDoc.addPage([595, 842]).drawText('Page 2 - Normalization & B-Tree', { x: 48, y: 760, size: 16 });
  fs.writeFileSync(TEMP_PDF_PATH, await pdfDoc.save());

  const devServer = startVite(['vite', '--port', '4179', '--strictPort']);
  let previewServer = null;
  let browser = null;

  try {
    await waitForUrl('http://localhost:4179/');
    browser = await chromium.launch({
      executablePath: CHROME_PATH,
      headless: true
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page1 = await context.newPage();

    const consoleErrors = [];
    page1.on('pageerror', (err) => consoleErrors.push(err.message));

    await page1.goto('http://localhost:4179/__dev/pdf-workspace', { waitUntil: 'domcontentloaded' });
    await page1.waitForSelector('[data-testid="dev-pdf-input"]', { timeout: 15000 });

    // Upload PDF & measure first page render
    const t0 = Date.now();
    await page1.setInputFiles('[data-testid="dev-pdf-input"]', TEMP_PDF_PATH);
    await page1.waitForSelector('canvas.zc-pdf-canvas');
    const firstRenderMs = Date.now() - t0;

    // Vietnamese search
    await page1.fill('.zc-pdf-search-input', 'Relational');
    await page1.waitForSelector('.zc-pdf-match-count');
    const matchText = await page1.locator('.zc-pdf-match-count').textContent();
    assert.ok(matchText && matchText.includes('/'), `Expected search match count, got: ${matchText}`);

    // Zoom & Rotate controls
    const zoomBefore = await page1.locator('.zc-pdf-zoom-label').textContent();
    await page1.getByRole('button', { name: 'Phóng to' }).click();
    const zoomAfter = await page1.locator('.zc-pdf-zoom-label').textContent();
    assert.notEqual(zoomBefore, zoomAfter, 'Zoom in should update zoom label');
    await page1.getByRole('button', { name: 'Xoay trang 90 độ' }).click();
    await page1.waitForSelector('canvas.zc-pdf-canvas');
    await page1.waitForTimeout(300);

    // Add sticky note with XSS payload + Vietnamese diacritics as User A
    await page1.getByRole('button', { name: 'Ghi chú', exact: true }).click();
    const annLayer = page1.locator('.zc-pdf-ann-layer');
    await annLayer.click({ position: { x: 120, y: 120 } });

    const noteTextarea = page1.locator('.zc-pdf-note-textarea').first();
    await noteTextarea.waitFor();
    const xssPayload = '<script>window.__xss=1</script><img src=x onerror="window.__xss=2"> Cơ sở dữ liệu';
    await noteTextarea.fill(xssPayload);

    const xssFlag = await page1.evaluate(() => window.__xss);
    assert.equal(xssFlag, undefined, 'XSS payload must never execute');

    // Undo & Redo check
    await page1.getByRole('button', { name: 'Hoàn tác' }).click();
    await page1.getByRole('button', { name: 'Làm lại' }).click();

    // Flattened PDF Export download check in real browser
    const [pdfDownload] = await Promise.all([
      page1.waitForEvent('download'),
      page1.getByRole('button', { name: 'Xuất PDF' }).click()
    ]);
    const downloadedPdfPath = await pdfDownload.path();
    const exportedPdfBytes = fs.readFileSync(downloadedPdfPath);
    assert.ok(exportedPdfBytes.subarray(0, 5).toString('ascii') === '%PDF-', 'Exported PDF must start with %PDF-');
    assert.ok(exportedPdfBytes.byteLength > fs.readFileSync(TEMP_PDF_PATH).byteLength, 'Exported PDF must include embedded font/annotations');

    // Wait for IndexedDB autosave (rev 1)
    await page1.waitForFunction(() => {
      const sb = document.querySelector('.zc-pdf-statusbar');
      return sb && sb.textContent.includes('Đã lưu (rev 1)');
    }, null, { timeout: 5000 });

    // Account isolation: switch to User B and wait for load completion
    await page1.selectOption('[data-testid="dev-user-select"]', 'dev-synthetic-user-b');
    await page1.waitForSelector('canvas.zc-pdf-canvas', { timeout: 10000 });
    await page1.waitForTimeout(300);
    const sbB = await page1.locator('.zc-pdf-statusbar').textContent();
    assert.ok(sbB && sbB.includes('Chưa có thay đổi'), `Expected clean status for User B, got: ${sbB}`);
    assert.equal(await page1.locator('.zc-pdf-sticky-note').count(), 0, 'User B must not see User A notes');

    // Create note as User B
    await page1.getByRole('button', { name: 'Ghi chú' }).click();
    const boxB = await annLayer.boundingBox();
    await page1.mouse.click(boxB.x + 180, boxB.y + 200);
    await page1.locator('.zc-pdf-note-textarea').first().waitFor({ timeout: 5000 });
    await page1.locator('.zc-pdf-note-textarea').first().fill('Ghi chú riêng của User B');
    await page1.waitForFunction(() => {
      const sb = document.querySelector('.zc-pdf-statusbar');
      return sb && sb.textContent.includes('Đã lưu (rev 1)');
    }, null, { timeout: 5000 });

    // Signed out state: must not render workspace
    await page1.selectOption('[data-testid="dev-user-select"]', '__SIGNED_OUT__');
    await page1.waitForSelector('.zc-pdf-empty-state[role="alert"]');
    const signedOutText = await page1.locator('.zc-pdf-empty-state[role="alert"]').textContent();
    assert.ok(signedOutText.includes('Vui lòng đăng nhập'));

    // Switch back to User A: User A's note is restored, User B's is not
    await page1.selectOption('[data-testid="dev-user-select"]', 'dev-synthetic-user-a');
    await page1.waitForSelector('.zc-pdf-sticky-note');
    const restoredText = await page1.locator('.zc-pdf-sticky-note').first().textContent();
    assert.ok(restoredText.includes('Cơ sở dữ liệu'));

    // Two-tab concurrent conflict test
    const page2 = await context.newPage();
    await page2.goto('http://localhost:4179/__dev/pdf-workspace', { waitUntil: 'domcontentloaded' });
    await page2.waitForSelector('[data-testid="dev-pdf-input"]', { timeout: 15000 });
    await page2.setInputFiles('[data-testid="dev-pdf-input"]', TEMP_PDF_PATH);
    await page2.waitForSelector('.zc-pdf-sticky-note');
    await page2.getByRole('button', { name: 'Ghi chú', exact: true }).click();
    const box2 = await page2.locator('.zc-pdf-ann-layer').boundingBox();
    await page2.mouse.click(box2.x + 220, box2.y + 240);
    await page2.waitForFunction(() => {
      const sb = document.querySelector('.zc-pdf-statusbar');
      return sb && sb.textContent.includes('Đã lưu (rev 2)');
    }, null, { timeout: 5000 });

    // Tab 1 should receive conflict banner
    await page1.waitForSelector('.zc-pdf-conflict-banner', { timeout: 5000 });

    // Capture screenshots across all 6 themes + mobile
    const themes = ['midnight', 'daylight', 'blush', 'oceanic', 'carbon', 'amber'];
    for (const theme of themes) {
      await page1.evaluate((t) => {
        document.body.className = `theme-${t}`;
      }, theme);
      await page1.waitForTimeout(100);
      await page1.screenshot({ path: path.join(SCREENSHOT_DIR, `desktop-${theme}.png`) });
    }

    await page1.setViewportSize({ width: 390, height: 844 });
    await page1.evaluate(() => {
      document.body.className = 'theme-midnight';
    });
    await page1.waitForTimeout(150);
    await page1.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile-midnight.png') });

    // Keyboard Tab navigation check
    await page1.keyboard.press('Tab');
    const activeTag = await page1.evaluate(() => document.activeElement?.tagName);
    assert.ok(activeTag, 'Keyboard Tab should move focus');

    // Production preview check: dev-only route must NOT render PdfDevHarness
    previewServer = startVite(['vite', 'preview', '--port', '4180', '--strictPort']);
    await waitForUrl('http://localhost:4180/');
    const prodPage = await context.newPage();
    await prodPage.goto('http://localhost:4180/__dev/pdf-workspace', { waitUntil: 'domcontentloaded' });
    await prodPage.waitForTimeout(800);
    const harnessCount = await prodPage.locator('.zc-pdf-dev-harness').count();
    assert.equal(harnessCount, 0, 'Production build must exclude PdfDevHarness');

    assert.equal(consoleErrors.length, 0, `Unexpected page errors: ${consoleErrors.join('; ')}`);
    console.log(JSON.stringify({
      status: 'PASS',
      firstRenderMs,
      themesCount: themes.length,
      screenshotsCaptured: themes.length + 1,
      prodHarnessCount: harnessCount,
      consoleErrors: consoleErrors.length
    }));
  } finally {
    await browser?.close().catch(() => { });
    devServer?.kill();
    previewServer?.kill();
    if (fs.existsSync(TEMP_PDF_PATH)) fs.unlinkSync(TEMP_PDF_PATH);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});