import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Inventory } from './inventory.ts';

test('each inventory starts with the same owned pets, supplies and empty records', () => {
  const { snapshot } = new Inventory();
  assert.deepEqual(snapshot.pets, [
    { id: 'yanhuohou', level: 18, xp: 680, xpNext: 1000 },
    { id: 'beier', level: 8, xp: 0, xpNext: 300 },
  ]);
  assert.equal(snapshot.equippedPet, 'yanhuohou');
  assert.deepEqual(Object.fromEntries([...snapshot.items, ...snapshot.battleItems].map(({ id, quantity }) => [id, quantity])), {
    potion: 3, chip: 2, 'small-potion': 4, 'full-potion': 2,
    'basic-capsule': 8, 'advanced-capsule': 4, 'super-capsule': 2, 'ultimate-capsule': 1,
  });
  assert.ok([...snapshot.items, ...snapshot.battleItems].every(({ pickedUpAt }) => pickedUpAt === null));
  assert.deepEqual(snapshot.scans, []);
  assert.deepEqual(snapshot.captures, []);
  assert.deepEqual(new Inventory().snapshot, snapshot);
});

test('inventory drops empty stacks and only notifies subscribers of actual changes', () => {
  const inventory = new Inventory();
  inventory.removeItem('potion', 3);
  const quantities: (number | undefined)[] = [];
  const unsubscribe = inventory.subscribe(({ items }) => quantities.push(items.find(({ id }) => id === 'potion')?.quantity));
  assert.equal(inventory.addItem('potion', -1, 120), false);
  assert.equal(inventory.addItem('potion', 2, 120), true);
  assert.equal(inventory.addItem('potion', 3, 90), true);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === 'potion')?.pickedUpAt, 120);
  assert.equal(inventory.removeItem('potion', 6), false);
  assert.equal(inventory.removeItem('potion', 3), true);
  assert.equal(inventory.removeItem('potion', 2), true);
  unsubscribe();
  inventory.addItem('potion');
  assert.deepEqual(quantities, [undefined, 2, 5, 2, undefined]);
});

test('equipment, scan progress, pickups and spent supplies belong to one inventory', () => {
  const inventory = new Inventory();
  const initial = inventory.snapshot;
  assert.equal(inventory.addPet('beier'), false);
  assert.equal(inventory.removePet('beier'), true);
  assert.equal(inventory.equipPet('beier'), false);
  assert.equal(inventory.addPet('beier'), true);
  assert.equal(inventory.equipPet('beier'), true);
  assert.equal(inventory.recordScan('crystal-cave'), true);
  assert.equal(inventory.recordScan('crystal-cave'), false);
  assert.equal(inventory.removeItem('basic-capsule', 8), true);
  assert.equal(inventory.removeItem('full-potion'), true);
  assert.equal(inventory.addItem('chip', 1, 120), true);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === 'chip'), { id: 'chip', quantity: 3, pickedUpAt: 120 });
  assert.equal(inventory.snapshot.battleItems.some(({ id }) => id === 'basic-capsule'), false);
  assert.equal(inventory.removePet('beier'), true);
  assert.equal(inventory.snapshot.equippedPet, 'yanhuohou');
  assert.equal(inventory.removePet('yanhuohou'), true);
  assert.equal(inventory.snapshot.equippedPet, null);
  assert.deepEqual(new Inventory().snapshot, initial);
});

test('individual encounters add one codex record each and preserve the species roster', () => {
  const inventory = new Inventory();
  assert.equal(inventory.recordPetCapture('beier', ''), false);
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:0'));
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:1', 'victory'));
  assert.equal(inventory.removePet('beier'), true);
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:2', 'captured'));
  assert.equal(inventory.recordPetCapture('beier', 'ocean-star:beier:1', 'captured'), false);
  assert.equal(inventory.snapshot.pets.filter(({ id }) => id === 'beier').length, 1);
  assert.deepEqual(inventory.snapshot.captures, [
    { pet: 'beier', encounterId: 'ocean-star:beier:0' },
    { pet: 'beier', encounterId: 'ocean-star:beier:1', outcome: 'victory' },
    { pet: 'beier', encounterId: 'ocean-star:beier:2', outcome: 'captured' },
  ]);
  assert.deepEqual(new Inventory().snapshot.captures, []);
});
