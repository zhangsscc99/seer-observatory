import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Inventory, PARTY_CAPACITY, PET_SPECIES, petAbilitiesAtLevel, petName } from './inventory.ts';

function catchBeier(inventory: Inventory, encounterId: string, roll = 0.5, enemyLevel = 8) {
  return inventory.capturePet({ species: 'beier', encounterId, enemyLevel, capsule: 'advanced-capsule' }, () => roll, 120);
}

test('A115 Liyayu has its own water skills and level-scaled health and speed', () => {
  const { name, element, starter, wildLevels, skills, abilities } = PET_SPECIES.liyayu;
  assert.equal(name, '利牙鱼');
  assert.equal(element, '水系');
  assert.deepEqual(wildLevels, [11, 14]);
  assert.deepEqual(skills.map(({ name, power, pp }) => [name, power, pp]), [
    ['利齿', 34, 30], ['水流突袭', 42, 25], ['急流摆尾', 50, 20], ['深潜撕咬', 58, 15],
  ]);
  assert.deepEqual(petAbilitiesAtLevel('liyayu', starter.level), abilities);
  assert.deepEqual(wildLevels.map((level) => {
    const { 体力, 速度 } = petAbilitiesAtLevel('liyayu', level);
    return [体力, 速度];
  }), [[46, 43], [52, 46]]);
});

test('each inventory starts with the same owned pets, supplies and empty records', () => {
  const { snapshot } = new Inventory();
  assert.deepEqual(snapshot.pets.map(({ id, species, level, xp, xpNext }) => ({ id, species, level, xp, xpNext })), [
    { id: 'starter-yanhuohou', species: 'yanhuohou', level: 18, xp: 680, xpNext: 1000 },
    { id: 'starter-beier', species: 'beier', level: 8, xp: 0, xpNext: 300 },
  ]);
  assert.equal(snapshot.equippedPet, 'starter-yanhuohou');
  assert.ok(snapshot.pets.every((pet) => !pet.capture && pet.hp === pet.abilities.体力));
  assert.equal(snapshot.pendingCapture, null);
  assert.deepEqual(snapshot.releasedCaptures, []);
  assert.deepEqual(Object.fromEntries([...snapshot.items, ...snapshot.battleItems].map(({ id, quantity }) => [id, quantity])), {
    potion: 3, chip: 2, 'small-potion': 4, 'full-potion': 2,
    'basic-capsule': 8, 'advanced-capsule': 4, 'high-capsule': 2, 'super-capsule': 1, 'ultimate-capsule': 1,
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
  assert.equal(inventory.equipPet('starter-beier'), true);
  assert.equal(inventory.recordScan('crystal-cave'), true);
  assert.equal(inventory.recordScan('crystal-cave'), false);
  assert.equal(inventory.removeItem('basic-capsule', 8), true);
  assert.equal(inventory.removeItem('full-potion'), true);
  assert.equal(inventory.addItem('chip', 1, 120), true);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === 'chip'), { id: 'chip', quantity: 3, pickedUpAt: 120 });
  assert.equal(inventory.snapshot.battleItems.some(({ id }) => id === 'basic-capsule'), false);
  assert.equal(inventory.releasePet('starter-beier'), true);
  assert.equal(inventory.equipPet('starter-beier'), false);
  assert.equal(inventory.snapshot.equippedPet, 'starter-yanhuohou');
  assert.equal(inventory.releasePet('starter-yanhuohou'), true);
  assert.equal(inventory.snapshot.equippedPet, null);
  assert.deepEqual(new Inventory().snapshot, initial);
});

test('A82 collecting a sample adds one item and one codex entry in the same update', () => {
  const inventory = new Inventory();
  const notifications: Array<[boolean, boolean]> = [];
  inventory.subscribe(({ items, scans }) => notifications.push([
    items.some(({ id }) => id === 'canyon-shard'), scans.includes('canyon-shard'),
  ]));

  assert.equal(inventory.collectSample('canyon-shard', NaN), false);
  assert.equal(inventory.collectSample('canyon-shard', 150), true);
  assert.equal(inventory.collectSample('canyon-shard', 175), false);
  assert.deepEqual(notifications, [[false, false], [true, true]]);
  assert.deepEqual(new Inventory().snapshot.scans, []);
  assert.deepEqual(inventory.snapshot.items.find(({ id }) => id === 'canyon-shard'),
    { id: 'canyon-shard', quantity: 1, pickedUpAt: 150 });
});

test('A90 each successful encounter adds a distinct individual and one linked codex record', () => {
  const inventory = new Inventory();
  assert.equal(catchBeier(inventory, ''), null);
  assert.ok(inventory.recordVictory('beier', 'wild-0'));
  assert.equal(inventory.snapshot.pets.length, 2);
  assert.equal(catchBeier(inventory, 'wild-0'), null);
  const first = catchBeier(inventory, 'wild-1', 0)!;
  assert.equal(inventory.snapshot.pets.length, 3);
  const second = catchBeier(inventory, 'wild-2', 0.99)!;
  assert.equal(catchBeier(inventory, 'wild-1'), null);
  assert.deepEqual([first.level, second.level], [7, 9]);
  assert.deepEqual([first.temperament, second.temperament], ['沉着', '温和']);
  assert.ok([first, second].every((pet) => pet.species === 'beier' && pet.hp === pet.abilities.体力));
  assert.deepEqual(first.capture, { capsule: 'advanced-capsule', capturedAt: 120 });
  assert.deepEqual(first.skills, PET_SPECIES.beier.skills);
  assert.notEqual(first.skills[0], second.skills[0]);
  assert.equal(new Set(inventory.snapshot.pets.map(({ id }) => id)).size, 4);
  assert.deepEqual(inventory.snapshot.captures, [
    { pet: 'beier', encounterId: 'wild-0', outcome: 'victory' },
    { pet: 'beier', encounterId: 'wild-1', outcome: 'captured', individualId: first.id },
    { pet: 'beier', encounterId: 'wild-2', outcome: 'captured', individualId: second.id },
  ]);
  assert.equal(catchBeier(inventory, 'wild-3', 0, 1)!.level, 1);
});

test('A90 rename, lead and release affect one individual and preserve its capture history', () => {
  const inventory = new Inventory();
  const initial = inventory.snapshot;
  const first = catchBeier(inventory, 'wild-0')!;
  const second = catchBeier(inventory, 'wild-1')!;
  const name = '潮声\u{1F41A}贝尔星';
  assert.equal(inventory.renamePet(first.id, '七个字名字太长'), false);
  assert.equal(inventory.renamePet(first.id, '  '), false);
  assert.equal(inventory.renamePet(first.id, `  ${name}  `), true);
  assert.equal(inventory.equipPet(first.id), true);
  assert.equal(petName(inventory.lead!), name);
  inventory.savePetVitals(first.id, 11, [24, 30, 35, 30]);
  assert.equal(inventory.lead?.hp, 11);
  assert.deepEqual(inventory.snapshot.pets.find(({ id }) => id === second.id), second);
  assert.ok(inventory.releasePet(first.id));
  assert.equal(inventory.equipPet(first.id), false);
  assert.equal(inventory.renamePet(first.id, '已放生'), false);
  assert.equal(inventory.snapshot.equippedPet, 'starter-yanhuohou');
  assert.equal(inventory.snapshot.captures.length, 2);
  assert.equal(inventory.snapshot.releasedCaptures[0].id, first.id);
  assert.equal(petName(inventory.snapshot.releasedCaptures[0]), name);
  assert.deepEqual(new Inventory().snapshot, initial);
});

test('A90 a full party can release the new capture or replace a member atomically', () => {
  const inventory = new Inventory();
  for (let i = 0; i < PARTY_CAPACITY - 2; i++) assert.ok(catchBeier(inventory, `wild-${i}`));
  const last = catchBeier(inventory, 'wild-extra')!;
  assert.equal(inventory.snapshot.pets.length, PARTY_CAPACITY);
  assert.equal(inventory.snapshot.pendingCapture, last);
  assert.ok(!inventory.snapshot.pets.includes(last));
  assert.equal(catchBeier(inventory, 'wild-extra-2'), null);
  assert.equal(inventory.resolveCapture(last.id, 'capture-999'), false);
  assert.ok(inventory.resolveCapture(last.id, last.id));
  assert.equal(inventory.snapshot.pendingCapture, null);
  assert.deepEqual(inventory.snapshot.releasedCaptures, [last]);

  const oldLead = inventory.snapshot.pets[2];
  assert.ok(inventory.equipPet(oldLead.id));
  const next = catchBeier(inventory, 'wild-extra-2')!;
  const settlements: Array<[number, boolean, boolean]> = [];
  inventory.subscribe(({ pets, pendingCapture, releasedCaptures }) => settlements.push([
    pets.length, pets.includes(next), !pendingCapture && releasedCaptures.includes(oldLead),
  ]));
  assert.ok(inventory.resolveCapture(next.id, oldLead.id));
  assert.equal(inventory.resolveCapture(next.id, oldLead.id), false);
  assert.deepEqual(settlements, [[PARTY_CAPACITY, false, false], [PARTY_CAPACITY, true, true]]);
  assert.equal(inventory.lead, next);
  const { pets, releasedCaptures, captures } = inventory.snapshot;
  const captured = [...pets, ...releasedCaptures].filter((pet) => pet.capture);
  assert.equal(new Set(captured.map(({ id }) => id)).size, captures.length);
});
