import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDragPosition,
  detectDraggableElement,
  extractFirstFileFromDrop,
} from './certificateDrag';

const BASE_CONFIG = {
  showQrCode: true,
  qrX: 50,
  qrY: 85,
  qrSize: 180,
  showCertificateNumber: true,
  certificateNumberY: 16,
  nameY: 50,
  showInstitution: true,
  institutionY: 64,
  showAward: true,
  detailY: 74,
};

test('detectDraggableElement hits QR code first on both Ijazah and custom layouts', () => {
  assert.equal(detectDraggableElement(50, 85, BASE_CONFIG, 1754, 2480, true), 'qr');
  assert.equal(detectDraggableElement(50, 85, BASE_CONFIG, 2480, 1754, false), 'qr');
  // Off-QR on Ijazah portrait sheet stays non-draggable
  assert.equal(detectDraggableElement(50, 50, BASE_CONFIG, 1754, 2480, true), null);
});

test('detectDraggableElement hits text bands on non-Ijazah layouts and respects visibility flags', () => {
  assert.equal(detectDraggableElement(50, 16, BASE_CONFIG, 2480, 1754, false), 'certificateNumber');
  assert.equal(detectDraggableElement(50, 51, BASE_CONFIG, 2480, 1754, false), 'name');
  assert.equal(detectDraggableElement(50, 64, BASE_CONFIG, 2480, 1754, false), 'institution');
  assert.equal(detectDraggableElement(50, 74, BASE_CONFIG, 2480, 1754, false), 'detail');
  assert.equal(
    detectDraggableElement(50, 64, { ...BASE_CONFIG, showInstitution: false }, 2480, 1754, false),
    null
  );
});

test('applyDragPosition clamps coordinates to exact slider bounds', () => {
  assert.deepEqual(applyDragPosition('qr', -10, 120), { qrX: 4, qrY: 92 });
  assert.deepEqual(applyDragPosition('qr', 50.24, 84.76), { qrX: 50, qrY: 85 });
  assert.deepEqual(applyDragPosition('certificateNumber', 50, 2), { certificateNumberY: 5 });
  assert.deepEqual(applyDragPosition('name', 50, 95), { nameY: 80 });
  assert.deepEqual(applyDragPosition('institution', 50, 10), { institutionY: 22 });
  assert.deepEqual(applyDragPosition('detail', 50, 99), { detailY: 92 });
});

test('extractFirstFileFromDrop safely handles empty and populated transfers', () => {
  assert.equal(extractFirstFileFromDrop({ files: [] }), null);
  const fakeFile = { name: 'desain.png', type: 'image/png' } as File;
  assert.equal(extractFirstFileFromDrop({ files: [fakeFile] }), fakeFile);
});
