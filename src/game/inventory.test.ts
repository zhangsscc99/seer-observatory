import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INVENTORY_STORAGE_KEY, Inventory } from './inventory.ts';

const legacyStorageKey = 'oceanstar.inventory.v1';
const previousStorageKey = 'oceanstar.inventory.v2';
const newSupplies = ['small-potion', 'full-potion', 'basic-capsule', 'advanced-capsule', 'super-capsule', 'ultimate-capsule'];

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

test('inventory creates both owned pets and persists the initial supplies', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.deepEqual(inventory.snapshot.pets, [
    { id: 'yanhuohou', level: 18, xp: 680, xpNext: 1000 },
    { id: 'beier', level: 8, xp: 0, xpNext: 300 },
  ]);
  assert.equal(inventory.snapshot.equippedPet, 'yanhuohou');
  assert.deepEqual(inventory.snapshot.items.map(({ id }) => id), ['potion', 'chip']);
  assert.deepEqual(inventory.snapshot.battleItems.map(({ id }) => id), newSupplies);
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

test('inventory restores pets, equipment and scans and persists pet removal', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.addPet('beier'), false);
  assert.equal(inventory.removePet('beier'), true);
  assert.equal(inventory.equipPet('beier'), false);
  assert.equal(inventory.addPet('beier'), true);
  assert.equal(inventory.equipPet('beier'), true);
  assert.equal(inventory.recordScan('crystal-cave'), true);
  assert.equal(inventory.recordScan('crystal-cave'), false);
  inventory.removeItem('chip', 2);

  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, inventory.snapshot);
  assert.equal(restored.snapshot.equippedPet, 'beier');
  assert.equal(restored.removePet('beier'), true);
  assert.equal(restored.snapshot.equippedPet, 'yanhuohou');
  assert.equal(restored.removePet('yanhuohou'), true);
  assert.equal(new Inventory(storage).snapshot.equippedPet, null);
});

test('A82 collecting a sample adds one item and one codex entry in the same update', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  const notifications: Array<[boolean, boolean]> = [];
  inventory.subscribe(({ items, scans }) => notifications.push([
    items.some(({ id }) => id === 'canyon-shard'), scans.includes('canyon-shard'),
  ]));

  assert.equal(inventory.collectSample('canyon-shard', NaN), false);
  assert.equal(inventory.collectSample('canyon-shard', 150), true);
  assert.equal(inventory.collectSample('canyon-shard', 175), false);
  assert.deepEqual(notifications, [[false, false], [true, true]]);
  assert.deepEqual(new Inventory(storage).snapshot, inventory.snapshot);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === 'canyon-shard'),
    { id: 'canyon-shard', quantity: 1, pickedUpAt: 150 });
});

test('inventory preserves trained pets and tools when migrating a legacy save', () => {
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
    captures: [],
  };
  const retired = ['shell', 'coral', 'crystal', 'kelp'].map((id) => ({ id, quantity: 4, pickedUpAt: 120 }));
  storage.setItem(legacyStorageKey, JSON.stringify({ ...expected, items: [...retired, ...expected.items], autoRotate: false }));
  const migrated = new Inventory(storage).snapshot;
  const { battleItems, ...bag } = migrated;
  assert.deepEqual(bag, expected);
  assert.deepEqual(battleItems.map(({ id }) => id), newSupplies);
  assert.deepEqual(JSON.parse(storage.getItem(INVENTORY_STORAGE_KEY)!), migrated);
});

test('inventory grants a missing Beier once when migrating a legacy save', () => {
  const storage = memoryStorage();
  const savedPet = { id: 'yanhuohou', level: 21, xp: 904, xpNext: 1200 };
  storage.setItem(legacyStorageKey, JSON.stringify({
    pets: [savedPet], equippedPet: savedPet.id, items: [], scans: ['coral-forest'], autoRotate: true,
  }));

  const migrated = new Inventory(storage);
  assert.deepEqual(migrated.snapshot, {
    pets: [savedPet, { id: 'beier', level: 8, xp: 0, xpNext: 300 }],
    equippedPet: 'yanhuohou', items: [], battleItems: migrated.snapshot.battleItems, scans: ['coral-forest'],
    captures: [],
  });
  assert.deepEqual(migrated.snapshot.battleItems.map(({ id }) => id), newSupplies);
  assert.equal(migrated.removePet('beier'), true);
  assert.deepEqual(new Inventory(storage).snapshot.pets, [savedPet]);
});

test('v2 saves receive new supplies once and preserve consumed stacks and capture records', () => {
  const storage = memoryStorage();
  const prior = new Inventory().snapshot;
  const captures = [{ pet: 'beier', encounterId: 'ocean-star:beier:0', outcome: 'captured' }];
  storage.setItem(previousStorageKey, JSON.stringify({
    ...prior,
    items: prior.items.filter(({ id }) => id === 'chip'),
    battleItems: undefined,
    captures,
  }));
  const migrated = new Inventory(storage);
  assert.deepEqual(migrated.snapshot.items.map(({ id }) => id), ['chip']);
  assert.deepEqual(migrated.snapshot.battleItems.map(({ id }) => id), newSupplies);
  assert.deepEqual(migrated.snapshot.captures, captures);
  assert.equal(migrated.removeItem('basic-capsule', 8), true);
  assert.equal(migrated.removeItem('full-potion'), true);
  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot, migrated.snapshot);
  assert.equal(restored.snapshot.battleItems.find(({ id }) => id === 'full-potion')?.quantity, 1);
});

test('v3 saves receive one ultimate capsule and keep their existing and depleted stacks', () => {
  const storage = memoryStorage();
  const { items, battleItems, ...saved } = new Inventory().snapshot;
  const remaining = battleItems.filter(({ id }) => id !== 'basic-capsule' && id !== 'ultimate-capsule');
  storage.setItem('oceanstar.inventory.v3', JSON.stringify({ ...saved, items: [...items, ...remaining] }));

  const restored = new Inventory(storage);
  assert.deepEqual(restored.snapshot.items, items);
  assert.deepEqual(restored.snapshot.battleItems.slice(0, -1), remaining);
  const ultimate = restored.snapshot.battleItems.at(-1);
  assert.equal(ultimate?.id, 'ultimate-capsule');
  assert.equal(ultimate?.quantity, 1);
  assert.equal(restored.removeItem('ultimate-capsule'), true);
  assert.equal(restored.removeItem('basic-capsule'), false);
  assert.equal(restored.addItem('basic-capsule', 2, 120), true);
  assert.equal(restored.removeItem('basic-capsule'), true);
  assert.deepEqual(restored.snapshot.battleItems.at(-1), { id: 'basic-capsule', quantity: 1, pickedUpAt: 120 });
  assert.deepEqual(new Inventory(storage).snapshot, restored.snapshot);
});

test('inventory recovers from malformed or inaccessible storage', () => {
  const storage = memoryStorage();
  storage.setItem(INVENTORY_STORAGE_KEY, '{ broken');
  assert.equal(new Inventory(storage).snapshot.equippedPet, 'yanhuohou');

  const denied = new Inventory({
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  });
  assert.equal(denied.equipPet('beier'), true);
  assert.equal(denied.snapshot.pets.length, 2);
});

test('individual Beier captures grow the codex once and persist alongside the species roster', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.equal(inventory.recordPetCapture('beier', ''), false);
  assert.equal(inventory.recordPetCapture('beier', 'ocean-star:beier:3'), true);
  assert.equal(inventory.recordPetCapture('beier', 'ocean-star:beier:3'), false);
  assert.equal(inventory.snapshot.pets.filter(({ id }) => id === 'beier').length, 1);
  assert.deepEqual(inventory.snapshot.captures, [{ pet: 'beier', encounterId: 'ocean-star:beier:3' }]);

  const restored = new Inventory(storage);
  assert.equal(restored.recordPetCapture('beier', 'ocean-star:beier:3'), false);
  assert.equal(restored.removePet('beier'), true);
  assert.equal(restored.recordPetCapture('beier', 'ocean-star:beier:8'), true);
  assert.equal(restored.snapshot.pets.filter(({ id }) => id === 'beier').length, 1);
  assert.equal(restored.snapshot.captures.length, 2);
  assert.deepEqual(new Inventory(storage).snapshot, restored.snapshot);
});

test('capture and victory keep separate outcomes without dropping prior Beier records', () => {
  const storage = memoryStorage();
  const inventory = new Inventory(storage);
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:0'));
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:1', 'victory'));
  assert.ok(inventory.recordPetCapture('beier', 'ocean-star:beier:2', 'captured'));
  assert.equal(inventory.recordPetCapture('beier', 'ocean-star:beier:1', 'captured'), false);
  assert.deepEqual(new Inventory(storage).snapshot.captures, [
    { pet: 'beier', encounterId: 'ocean-star:beier:0' },
    { pet: 'beier', encounterId: 'ocean-star:beier:1', outcome: 'victory' },
    { pet: 'beier', encounterId: 'ocean-star:beier:2', outcome: 'captured' },
  ]);
});
