import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  viewportPointToPdf,
  pdfPointToViewport,
  viewportRectToPdfRect,
  pdfRectToViewportRect
} from '../../src/utils/pdf/pdfCoordinates.js';

test('PDF user-space coordinates: point round-trip across all 4 rotations and zoom scales', () => {
  const pdfWidth = 612;
  const pdfHeight = 792;
  const rotations = [0, 90, 180, 270];
  const scales = [0.5, 1.0, 1.75, 2.5];

  for (const rotation of rotations) {
    for (const scale of scales) {
      const samplePdf = { x: 145.25, y: 512.75 };
      const vp = pdfPointToViewport({ ...samplePdf, pdfWidth, pdfHeight, scale, rotation });
      const back = viewportPointToPdf({ ...vp, pdfWidth, pdfHeight, scale, rotation });

      assert.ok(Math.abs(back.x - samplePdf.x) < 1e-6, `x mismatch at rot=${rotation}, scale=${scale}`);
      assert.ok(Math.abs(back.y - samplePdf.y) < 1e-6, `y mismatch at rot=${rotation}, scale=${scale}`);
    }
  }
});

test('PDF user-space coordinates: rect round-trip preserves positive width and height', () => {
  const pdfWidth = 595;
  const pdfHeight = 842;

  for (const rotation of [0, 90, 180, 270]) {
    const origRect = { x: 80, y: 200, width: 160, height: 48 };
    const vpRect = pdfRectToViewportRect({ ...origRect, pdfWidth, pdfHeight, scale: 1.5, rotation });
    assert.ok(vpRect.vWidth > 0 && vpRect.vHeight > 0);

    const back = viewportRectToPdfRect({ ...vpRect, pdfWidth, pdfHeight, scale: 1.5, rotation });
    assert.ok(Math.abs(back.x - origRect.x) < 1e-6);
    assert.ok(Math.abs(back.y - origRect.y) < 1e-6);
    assert.ok(Math.abs(back.width - origRect.width) < 1e-6);
    assert.ok(Math.abs(back.height - origRect.height) < 1e-6);
  }
});

