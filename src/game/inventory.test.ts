import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INVENTORY_STORAGE_KEY, Inventory } from './inventory.ts';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('inventory creates the starter companion and persists the initial supplies', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.deepEqual(inventory.snapshot.pets.map(({ id }) => id), ['yanhuohou']);
  assert.equal(inventory.snapshot.equippedPet, 'yanhuohou');
  assert.deepEqual(inventory.snapshot.items.map(({ id }) => id), ['potion', 'chip']);
  assert.equal(inventory.equipPet('beier'), false);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
});

test('inventory drops empty stacks and only notifies subscribers of actual changes', () => {
  const inventory = new Inventory(memoryStorage());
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

test('inventory restores captures, equipment, scans and turntable preference', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.addPet('beier'), true);
  assert.equal(inventory.addPet('beier'), false);
  assert.equal(inventory.equipPet('beier'), true);
  assert.equal(inventory.recordScan('crystal-cave'), true);
  assert.equal(inventory.recordScan('crystal-cave'), false);
  inventory.setAutoRotate(false);
  inventory.removeItem('chip', 2);

  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, inventory.snapshot);
  assert.equal(restored.snapshot.equippedPet, 'beier');
  assert.equal(restored.removePet('beier'), true);
  assert.equal(restored.snapshot.equippedPet, 'yanhuohou');
  assert.equal(restored.removePet('yanhuohou'), true);
  assert.equal(new Inventory(storage).snapshot.equippedPet, null);
});

test('inventory restores pets and tools from saves with retired item stacks', () => {
  const storage = memoryStorage();
  const expected = {
    pets: [
      { id: 'yanhuohou', level: 21, xp: 904, xpNext: 1200 },
      { id: 'beier', level: 11, xp: 160, xpNext: 450 },
    ],
    equippedPet: 'beier',
    items: [
      { id: 'potion', quantity: 9, pickedUpAt: 90 },
      { id: 'chip', quantity: 2, pickedUpAt: 90 },
    ],
    scans: ['coral-forest'],
    autoRotate: false,
  };
  const retired = ['shell', 'coral', 'crystal', 'kelp'].map((id) => ({ id, quantity: 4, pickedUpAt: 120 }));
  storage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify({ ...expected, items: [...retired, ...expected.items] }));
  assert.deepEqual(new Inventory(storage).snapshot, expected);
});

test('inventory recovers from malformed or inaccessible storage', () => {
  const storage = memoryStorage();
  storage.setItem(INVENTORY_STORAGE_KEY, '{ broken');
  assert.equal(new Inventory(storage).snapshot.equippedPet, 'yanhuohou');

  const denied = new Inventory({
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  });
  assert.equal(denied.addPet('beier'), true);
  assert.equal(denied.snapshot.pets.length, 2);
});
