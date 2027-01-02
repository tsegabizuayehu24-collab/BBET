'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { roundSummary } = require('../api-modules/cashier-bingo-api');

test('Cashier Bingo round summary counts distinct player names', async () => {
    const bookingRows = [
        { id: 1, cashierId: 1, cardId: 10, playerName: 'Alex', stake: 10, winnerRank: null, payout: 0 },
        { id: 2, cashierId: 1, cardId: 11, playerName: 'alex', stake: 10, winnerRank: null, payout: 0 },
        { id: 3, cashierId: 2, cardId: 12, playerName: 'Sam', stake: 5, winnerRank: null, payout: 0 }
    ];
    const db = {
        async query(sql) {
            if (sql.includes('FROM cashier_bingo_bookings')) return { rows: bookingRows };
            if (sql.includes('FROM cashier_bingo_cards')) {
                return { rows: [{ numbers_json: JSON.stringify(Array.from({ length: 5 }, () => Array(5).fill(1))) }] };
            }
            throw new Error(`Unexpected query: ${sql}`);
        }
    };

    const summary = await roundSummary(db, {
        round: 1,
        phase: 'booking',
        payoutPercent: 77,
        calledNumbers: [],
        winners: []
    });

    assert.equal(summary.players, 2);
    assert.equal(summary.bookings.length, 3);
});
