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
  assert.equal(inventory.snapshot.items.length, 6);
  assert.equal(inventory.equipPet('beier'), false);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
});

test('inventory drops empty stacks and only notifies subscribers of actual changes', () => {
  const inventory = new Inventory(memoryStorage());
  inventory.removeItem('shell', 6);
  const quantities: (number | undefined)[] = [];
  const unsubscribe = inventory.subscribe(({ items }) => quantities.push(items.find(({ id }) => id === 'shell')?.quantity));
  assert.equal(inventory.addItem('shell', -1, 120), false);
  assert.equal(inventory.addItem('shell', 2, 120), true);
  assert.equal(inventory.addItem('shell', 3, 90), true);
  assert.equal(inventory.snapshot.items.find(({ id }) => id === 'shell')?.pickedUpAt, 120);
  assert.equal(inventory.removeItem('shell', 6), false);
  assert.equal(inventory.removeItem('shell', 3), true);
  assert.equal(inventory.removeItem('shell', 2), true);
  unsubscribe();
  inventory.addItem('shell');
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
