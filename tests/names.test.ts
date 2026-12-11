import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { carColorSlots, legRoster, parsePackingList, splitByNames } from '../src/client/lib/names.js';

describe('stuff-to-bring lists', () => {
  it('reads one item per line with # subheadings and optional bullets', () => {
    assert.deepEqual(parsePackingList('# Kitchen\n- cast iron pan\n\n* cooler\nfirewood\n## \n• cards'), [
      { kind: 'heading', text: 'Kitchen' },
      { kind: 'item', text: 'cast iron pan' },
      { kind: 'item', text: 'cooler' },
      { kind: 'item', text: 'firewood' },
      { kind: 'item', text: 'cards' },
    ]);
  });

  it('finds whole-word crew names, preferring the longest match', () => {
    const crew = ['Alice', 'Al', 'Zoë'];
    assert.deepEqual(splitByNames('speaker (alice)', crew), [
      { kind: 'text', text: 'speaker (' },
      { kind: 'name', text: 'alice', name: 'Alice' },
      { kind: 'text', text: ')' },
    ]);
    assert.deepEqual(splitByNames('Albatross plushie', crew), [{ kind: 'text', text: 'Albatross plushie' }]);
    assert.deepEqual(
      splitByNames('Zoë + Al', crew).filter((p) => p.kind === 'name').map((p) => p.text),
      ['Zoë', 'Al'],
    );
  });
});

describe('who is in a car on a leg', () => {
  const crew = ['Alice Chen', 'Bob', 'Sam', 'Sam Lee', 'Dee'];

  it('matches free-text seats case-insensitively and inside longer text', () => {
    const r = legRoster([['  bob ', 'alice (maybe)'], ['Sam & Dee']], crew);
    assert.deepEqual(r.notInCar, ['Sam Lee']);
    assert.deepEqual(r.inSeveralCars, []);
    assert.deepEqual(r.notOnCrew, []);
  });

  it('uses a first name only when it is unambiguous', () => {
    // "Alice" is unique, but "Sam" is a crew member of its own, so it never means Sam Lee
    const r = legRoster([['Alice', 'Sam']], crew);
    assert.deepEqual(r.notInCar, ['Bob', 'Sam Lee', 'Dee']);
  });

  it('flags people in two cars and names nobody recognises', () => {
    const r = legRoster([['Bob', 'Uncle Joe'], ['bob'], ['', '  ']], crew, ['Bob']);
    assert.deepEqual(r.inSeveralCars, ['Bob']);
    assert.deepEqual(r.notOnCrew, ['Uncle Joe']);
    assert.deepEqual(r.notInCar, []);
  });

  it('does not count a name inside another word', () => {
    assert.deepEqual(legRoster([['Bobby']], ['Bob']).notInCar, ['Bob']);
  });
});

describe('car colors', () => {
  const car = (id: string, direction: string, name: string, driver = '') => ({
    id,
    direction,
    name,
    riders: [{ name: driver }],
  });

  it('matches the same car across legs by name, then by driver', () => {
    const slots = carColorSlots([
      car('t1', 'there', "Alice's Subaru", 'Alice'),
      car('t2', 'there', '', 'Gus'),
      car('t3', 'there', 'Rental', 'Dee'),
      car('b1', 'back', 'rental', 'Carmen'),
      car('b2', 'back', "alice's  subaru", 'Bob'),
      car('b3', 'back', '', 'gus'),
      car('b4', 'back', '', ''),
    ]);
    assert.equal(slots.get('b1'), slots.get('t3'));
    assert.equal(slots.get('b2'), slots.get('t1'));
    assert.equal(slots.get('b3'), slots.get('t2'));
    assert.equal(new Set([slots.get('t1'), slots.get('t2'), slots.get('t3'), slots.get('b4')]).size, 4);
  });

  it('never gives two cars on one leg the same color', () => {
    const slots = carColorSlots([car('a', 'there', 'Van'), car('b', 'there', 'van'), car('c', 'back', 'Van')]);
    assert.notEqual(slots.get('a'), slots.get('b'));
    assert.equal(slots.get('c'), slots.get('a'));
  });
});
