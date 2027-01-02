'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    applyBetSettings,
    cashierConfig,
    possibleTicketWin
} = require('../api-modules/cashier-spinwin-vr-api');

test('cashier Spin Win session config includes the table and configured limits', () => {
    const config = cashierConfig({
        min_bet: 2,
        max_bet: 250,
        max_payout: 1000,
        enabled: 1
    });

    assert.equal(config.minBet, 2);
    assert.equal(config.maxBet, 250);
    assert.equal(config.maxPayout, 1000);
    assert.equal(config.enabled, true);
    assert.equal(config.payouts.red.label, 'Red');
    assert.equal(config.payouts.straight.returnMultiplier, 36);
});

test('Spin Win booking and payout keep the house edge and payout cap with the ticket', () => {
    const queue = applyBetSettings(
        [{ betType: 'straight', betValue: 7, stake: 5 }],
        { house_edge: 10, max_payout: 20 }
    );

    assert.equal(queue[0].houseEdge, 10);
    assert.equal(queue[0].maxPayout, 20);
    assert.equal(possibleTicketWin(queue), 20);
});
