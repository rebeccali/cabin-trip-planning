import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseScheduleEntry, sortScheduleItems, timeSortKey, tripDays } from '../src/shared/schedule.js';

describe('trip schedule', () => {
  it('lists every day of the trip, ends included', () => {
    assert.deepEqual(tripDays('2026-12-23', '2026-12-26'), [
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
    ]);
    assert.deepEqual(tripDays('2026-12-30', '2027-01-01'), ['2026-12-30', '2026-12-31', '2027-01-01']);
    assert.deepEqual(tripDays('2026-12-23', ''), ['2026-12-23']);
    assert.deepEqual(tripDays('', '2026-12-26'), []);
  });

  it('reads loose times', () => {
    assert.equal(timeSortKey('9am'), 540);
    assert.equal(timeSortKey('9:30 PM'), 21 * 60 + 30);
    assert.equal(timeSortKey('12am'), 0);
    assert.equal(timeSortKey('12 pm'), 720);
    assert.equal(timeSortKey('14:00'), 840);
    assert.equal(timeSortKey('noon'), 720);
    assert.equal(timeSortKey('after lunch'), null);
    assert.equal(timeSortKey(''), null);
  });

  it('puts timed items in order, then untimed ones as added', () => {
    const items = [
      { time: 'evening', createdAt: '1', id: 'a' },
      { time: '2pm', createdAt: '2', id: 'b' },
      { time: '', createdAt: '3', id: 'c' },
      { time: '9:00', createdAt: '4', id: 'd' },
    ];
    assert.deepEqual(sortScheduleItems(items).map((i) => i.id), ['d', 'b', 'a', 'c']);
  });

  it('splits a typed line into time and text', () => {
    assert.deepEqual(parseScheduleEntry('9am pancakes'), { time: '9am', text: 'pancakes' });
    assert.deepEqual(parseScheduleEntry('7:30 pm - board games'), { time: '7:30 pm', text: 'board games' });
    assert.deepEqual(parseScheduleEntry('14:00 ski lesson'), { time: '14:00', text: 'ski lesson' });
    assert.deepEqual(parseScheduleEntry('Noon: lunch in town'), { time: 'Noon', text: 'lunch in town' });
    assert.deepEqual(parseScheduleEntry('3 hikes to pick from'), { time: '', text: '3 hikes to pick from' });
    assert.deepEqual(parseScheduleEntry('9am'), { time: '', text: '9am' });
    assert.deepEqual(parseScheduleEntry('Sledding'), { time: '', text: 'Sledding' });
  });
});
