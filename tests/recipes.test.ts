import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  aggregateGroceries,
  getTripDinnerDates,
  parseIngredientLines,
  singularizeIngredient,
} from '../src/shared/recipes.js';
import type { Recipe } from '../src/shared/types.js';

describe('recipes & grocery aggregation', () => {
  it('singularizes culinary plurals while preserving naturally s-ending foods', () => {
    assert.equal(singularizeIngredient('potatoes'), 'potato');
    assert.equal(singularizeIngredient('yukon gold potatoes'), 'yukon gold potato');
    assert.equal(singularizeIngredient('cherry tomatoes'), 'cherry tomato');
    assert.equal(singularizeIngredient('strawberries'), 'strawberry');
    assert.equal(singularizeIngredient('Carrots'), 'Carrot');
    assert.equal(singularizeIngredient('hummus'), 'hummus');
    assert.equal(singularizeIngredient('asparagus'), 'asparagus');
    assert.equal(singularizeIngredient('oats'), 'oats');
  });

  it('parses fractions, mixed numbers, decimals, unicode fractions, units, and singularizes', () => {
    const parsed = parseIngredientLines(`
      - 2 cups arborio rice
      1 1/2 lbs cremini mushrooms
      ½ cup parmesan
      4 cloves garlic
      3 yukon gold potatoes
      olive oil
    `);
    assert.equal(parsed.length, 6);
    assert.deepEqual(parsed[0], { quantity: 2, unit: 'cup', name: 'arborio rice' });
    assert.deepEqual(parsed[1], { quantity: 1.5, unit: 'lb', name: 'cremini mushroom' });
    assert.deepEqual(parsed[2], { quantity: 0.5, unit: 'cup', name: 'parmesan' });
    assert.deepEqual(parsed[3], { quantity: 4, unit: 'clove', name: 'garlic' });
    assert.deepEqual(parsed[4], { quantity: 3, unit: '', name: 'yukon gold potato' });
    assert.deepEqual(parsed[5], { quantity: null, unit: '', name: 'olive oil' });
  });

  it('scales recipes and aggregates matching ingredients across recipes', () => {
    const recipes: Recipe[] = [
      {
        id: 'r1',
        tripId: 't1',
        mealId: null,
        name: 'Risotto',
        scale: 2,
        notes: '',
        createdAt: '',
        ingredients: [
          { id: 'i1', recipeId: 'r1', tripId: 't1', name: 'Garlic', quantity: 3, unit: 'cloves', checked: false, sortOrder: 1 },
          { id: 'i2', recipeId: 'r1', tripId: 't1', name: 'Butter', quantity: 2, unit: 'tbsp', checked: false, sortOrder: 2 },
        ],
      },
      {
        id: 'r2',
        tripId: 't1',
        mealId: null,
        name: 'Garlic Bread',
        scale: 1.5,
        notes: '',
        createdAt: '',
        ingredients: [
          { id: 'i3', recipeId: 'r2', tripId: 't1', name: 'garlic', quantity: 4, unit: 'clove', checked: false, sortOrder: 1 },
        ],
      },
    ];

    const agg = aggregateGroceries(recipes);
    const garlic = agg.find((x) => x.key === 'garlic');
    assert.ok(garlic);
    // 3*2 + 4*1.5 = 12 cloves
    assert.deepEqual(garlic.quantities, [{ amount: 12, unit: 'clove' }]);
    assert.equal(garlic.sources.length, 2);
  });

  it('generates dinner dates for each night from check-in through night before check-out', () => {
    assert.deepEqual(getTripDinnerDates('2027-01-15', '2027-01-18'), [
      '2027-01-15',
      '2027-01-16',
      '2027-01-17',
    ]);
    assert.deepEqual(getTripDinnerDates('2027-01-15', '2027-01-15'), ['2027-01-15']);
  });
});
