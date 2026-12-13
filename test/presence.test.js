import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PresenceTrigger, hasNearbyFace } from '../public/presence.js';

test('espera con el encuadre vacío y descarta apariciones fugaces', () => {
  const trigger = new PresenceTrigger();
  for (let now = 0; now <= 5000; now += 200) assert.equal(trigger.update(false, now).state, 'idle');
  assert.equal(trigger.update(true, 5200).state, 'settling');
  assert.equal(trigger.update(false, 6600).state, 'idle');
  assert.equal(trigger.update(true, 6800).state, 'settling');
});

test('cuenta 3, 2, 1 después de presencia estable y captura una sola vez', () => {
  const trigger = new PresenceTrigger();
  trigger.update(true, 0);
  assert.deepEqual(trigger.update(true, 1000), { state: 'countdown', seconds: 3 });
  assert.deepEqual(trigger.update(true, 2000), { state: 'countdown', seconds: 2 });
  assert.deepEqual(trigger.update(true, 3000), { state: 'countdown', seconds: 1 });
  assert.equal(trigger.update(true, 4000).state, 'capture');
  for (let now = 4200; now <= 20000; now += 200) assert.equal(trigger.update(true, now).state, 'locked');
});

test('tolera pérdidas breves y cancela si la persona sale durante la cuenta', () => {
  const trigger = new PresenceTrigger();
  trigger.update(true, 0);
  trigger.update(true, 1000);
  assert.equal(trigger.update(false, 1400).state, 'countdown');
  assert.equal(trigger.update(true, 1600).state, 'countdown');
  assert.equal(trigger.update(false, 2400).state, 'countdown');
  assert.equal(trigger.update(false, 2800).state, 'countdown');
  assert.equal(trigger.update(true, 2850).state, 'countdown');
  assert.equal(trigger.update(false, 4100).state, 'idle');
  assert.equal(trigger.update(true, 4200).state, 'settling');
});

test('no dispara sin una detección actual al terminar la cuenta', () => {
  const trigger = new PresenceTrigger();
  trigger.update(true, 0);
  trigger.update(true, 1000);
  trigger.update(true, 3800);
  assert.equal(trigger.update(false, 4000).state, 'countdown');
  assert.equal(trigger.update(false, 4600).state, 'countdown');
  assert.equal(trigger.update(false, 5100).state, 'idle');
});

test('solo se rearma después de que el encuadre esté vacío de forma continua', () => {
  const trigger = new PresenceTrigger();
  trigger.lock();
  trigger.update(false, 0);
  assert.equal(trigger.update(true, 1000).state, 'locked');
  trigger.update(false, 1200);
  assert.equal(trigger.update(false, 2600).state, 'locked');
  assert.equal(trigger.update(false, 2700).state, 'idle');
  assert.equal(trigger.update(true, 2900).state, 'settling');
  trigger.lock();
  trigger.reset(); // Repetición explícita o cancelación.
  assert.equal(trigger.update(true, 3000).state, 'settling');
});

test('ignora caras al fondo o fuera de la zona, acepta una o varias personas enfrente', () => {
  const face = (originX, originY, width, height) => ({ boundingBox: { originX, originY, width, height } });
  assert.equal(hasNearbyFace([], 1920, 1080), false);
  assert.equal(hasNearbyFace([face(900, 300, 24, 30)], 1920, 1080), false);
  assert.equal(hasNearbyFace([face(0, 200, 200, 200)], 1920, 1080), false);
  assert.equal(hasNearbyFace([face(800, 200, 200, 200)], 1920, 1080), true);
  assert.equal(hasNearbyFace([face(0, 200, 200, 200), face(800, 200, 200, 200)], 1920, 1080), true);
});

test('inicia una cuenta estable con personas más alejadas, sin aceptar rostros diminutos', () => {
  const box = height => [{ boundingBox: { originX: 480, originY: 420, width: 60, height } }];
  const present = hasNearbyFace(box(45), 1080, 1080);
  assert.equal(present, true);
  assert.equal(hasNearbyFace(box(30), 1080, 1080), false);
  const trigger = new PresenceTrigger();
  assert.equal(trigger.update(present, 0).state, 'settling');
  assert.deepEqual(trigger.update(present, 1000), { state: 'countdown', seconds: 3 });
});
