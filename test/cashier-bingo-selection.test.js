'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCardSelection } = require('../api-modules/cashier-bingo-api');

test('normalizes valid Bingo selections without mutating the submitted list', () => {
    const cardIds = [4, 3];

    assert.deepEqual(normalizeCardSelection(cardIds), [3, 4]);
    assert.deepEqual(cardIds, [4, 3]);
    assert.deepEqual(normalizeCardSelection([]), []);
});

test('rejects duplicate and out-of-range Bingo card selections', () => {
    assert.equal(normalizeCardSelection([3, 3]), null);
    assert.equal(normalizeCardSelection([0]), null);
    assert.equal(normalizeCardSelection([401]), null);
    assert.equal(normalizeCardSelection('3'), null);
});
