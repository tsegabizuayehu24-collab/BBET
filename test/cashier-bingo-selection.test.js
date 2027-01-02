'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    allocateWinnerPrizes,
    cardWins,
    createCashierBingoRouter,
    normalizeCardSelection
} = require('../api-modules/cashier-bingo-api');

test('registers Bingo selection and winner-check endpoints', () => {
    const router = createCashierBingoRouter({
        db: {},
        getCashierFromRequest: async () => null
    });
    const paths = router.stack
        .filter(layer => layer.route)
        .map(layer => layer.route.path);

    assert.ok(paths.includes('/round/selection'));
    assert.ok(paths.includes('/round/selection/clear'));
    assert.ok(paths.includes('/round/winner-count'));
    assert.ok(paths.includes('/round/check'));
});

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

test('splits the full prize pool across the selected number of winners', () => {
    const shares = [50, 30, 20];

    for (const winnerCount of [1, 2, 3]) {
        const prizes = allocateWinnerPrizes(46.2, shares, winnerCount);
        assert.equal(prizes.length, winnerCount);
        assert.equal(prizes.reduce((total, payout) => total + payout, 0), 46.2);
    }

    assert.deepEqual(allocateWinnerPrizes(46.2, shares, 1), [46.2]);
});

test('validates two-line Bingo claims against two complete lines', () => {
    const numbers = Array.from({ length: 5 }, (_, row) =>
        Array.from({ length: 5 }, (_, column) => row * 5 + column + 1));
    numbers[2][2] = null;
    const oneRowCalled = [1, 2, 3, 4, 5];
    const twoRowsCalled = [...oneRowCalled, 6, 7, 8, 9, 10];

    assert.equal(cardWins(numbers, oneRowCalled, 'two-horizontal'), false);
    assert.equal(cardWins(numbers, twoRowsCalled, 'two-horizontal'), true);
});
