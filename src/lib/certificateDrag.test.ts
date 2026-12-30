import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDragPosition,
  applySliderYToField,
  detectDraggableElement,
  extractFirstFileFromDrop,
  getDraggableFieldBoxes,
} from './certificateDrag';

const BASE_CONFIG = {
  showQrCode: true,
  qrX: 50,
  qrY: 85,
  qrSize: 180,
  showCertificateNumber: true,
  certificateNumberY: 16,
  nameY: 50,
  nameFontSize: 56,
  showInstitution: true,
  institutionY: 64,
  showAward: true,
  detailY: 74,
  fieldPositions: {},
  logoDataUrl: null,
};

test('detectDraggableElement hits QR and ALL text fields on Ijazah portrait sheets', () => {
  assert.equal(detectDraggableElement(50, 85, BASE_CONFIG, 1754, 2480, true), 'qr');
  assert.equal(detectDraggableElement(50, 16.8, BASE_CONFIG, 1754, 2480, true), 'certificateNumber');
  assert.equal(detectDraggableElement(55, 57.4, BASE_CONFIG, 1754, 2480, true), 'name');
  assert.equal(detectDraggableElement(55, 60.9, BASE_CONFIG, 1754, 2480, true), 'ttl');
  assert.equal(detectDraggableElement(55, 64.0, BASE_CONFIG, 1754, 2480, true), 'institution');
  assert.equal(detectDraggableElement(55, 69.1, BASE_CONFIG, 1754, 2480, true), 'examDate');
  assert.equal(detectDraggableElement(75, 69.1, BASE_CONFIG, 1754, 2480, true), 'examCity');
  assert.equal(detectDraggableElement(60, 71.4, BASE_CONFIG, 1754, 2480, true), 'award');
  assert.equal(detectDraggableElement(70, 74.9, BASE_CONFIG, 1754, 2480, true), 'issuedAt');
});

test('detectDraggableElement hits QR and text bands on non-Ijazah layouts and respects visibility flags', () => {
  assert.equal(detectDraggableElement(50, 85, BASE_CONFIG, 2480, 1754, false), 'qr');
  assert.equal(detectDraggableElement(50, 16, BASE_CONFIG, 2480, 1754, false), 'certificateNumber');
  assert.equal(detectDraggableElement(50, 50, BASE_CONFIG, 2480, 1754, false), 'name');
  assert.equal(detectDraggableElement(50, 64, BASE_CONFIG, 2480, 1754, false), 'institution');
  assert.equal(detectDraggableElement(50, 74, BASE_CONFIG, 2480, 1754, false), 'award');
  assert.equal(
    detectDraggableElement(50, 64, { ...BASE_CONFIG, showInstitution: false }, 2480, 1754, false),
    null
  );
});

test('detectDraggableElement follows dragged custom fieldPositions', () => {
  const movedConfig = {
    ...BASE_CONFIG,
    fieldPositions: {
      name: { x: 20, y: 30 },
      ttl: { x: 20, y: 36 },
    },
  };
  assert.equal(detectDraggableElement(30, 30, movedConfig, 1754, 2480, true), 'name');
  assert.equal(detectDraggableElement(30, 36, movedConfig, 1754, 2480, true), 'ttl');
  assert.equal(detectDraggableElement(55, 57.4, movedConfig, 1754, 2480, true), null);

  const boxes = getDraggableFieldBoxes(movedConfig, 1754, 2480, true);
  const nameBox = boxes.find((b) => b.id === 'name');
  assert.equal(nameBox?.anchorX, 20);
  assert.equal(nameBox?.anchorY, 30);
});

test('applyDragPosition saves full X/Y fieldPositions and syncs Y sliders', () => {
  assert.deepEqual(applyDragPosition('qr', -10, 120), { qrX: 4, qrY: 92 });
  assert.deepEqual(applyDragPosition('qr', 50.24, 84.76), { qrX: 50, qrY: 85 });

  assert.deepEqual(applyDragPosition('certificateNumber', 42.3, 2, BASE_CONFIG), {
    fieldPositions: { certificateNumber: { x: 42.5, y: 3 } },
    certificateNumberY: 5,
  });
  assert.deepEqual(applyDragPosition('name', 28.1, 44.7, BASE_CONFIG), {
    fieldPositions: { name: { x: 28, y: 44.5 } },
    nameY: 45,
  });
  assert.deepEqual(applyDragPosition('ttl', 31.4, 52.8, { fieldPositions: { name: { x: 28, y: 44.5 } } }), {
    fieldPositions: {
      name: { x: 28, y: 44.5 },
      ttl: { x: 31.5, y: 53 },
    },
  });
  assert.deepEqual(applyDragPosition('institution', 33, 10, BASE_CONFIG), {
    fieldPositions: { institution: { x: 33, y: 10 } },
    institutionY: 22,
  });
  assert.deepEqual(applyDragPosition('award', 50, 99, BASE_CONFIG), {
    fieldPositions: { award: { x: 50, y: 97 } },
    detailY: 92,
  });
});

test('applySliderYToField keeps existing X coordinate synced when Y slider changes', () => {
  assert.deepEqual(applySliderYToField({ fieldPositions: {} }, 'name', 48), { nameY: 48 });
  assert.deepEqual(
    applySliderYToField({ fieldPositions: { name: { x: 24, y: 57.5 } } }, 'name', 48),
    {
      nameY: 48,
      fieldPositions: { name: { x: 24, y: 48 } },
    }
  );
});

test('extractFirstFileFromDrop safely handles empty and populated transfers', () => {
  assert.equal(extractFirstFileFromDrop({ files: [] }), null);
  const fakeFile = { name: 'desain.png', type: 'image/png' } as File;
  assert.equal(extractFirstFileFromDrop({ files: [fakeFile] }), fakeFile);
});
