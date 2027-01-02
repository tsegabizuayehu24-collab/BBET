'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ticketDetails } = require('../api-modules/cashier-spinwin-vr-api');
const cashierGameWallet = require('../api-modules/cashier-game-wallet');

const read = relativePath => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

function createWalletDb({ charged = true } = {}) {
    const state = { packageBalance: 25, ledger: [] };
    return {
        state,
        async query(sql, values = []) {
            const normalized = sql.replace(/\s+/g, ' ').trim().toLowerCase();
            if (normalized.startsWith('select column_name')) {
                return {
                    rows: [
                        'max_ticket_stake',
                        'max_daily_stake',
                        'agent_max_ticket_stake',
                        'agent_max_daily_stake'
                    ].map(column_name => ({ column_name }))
                };
            }
            if (normalized.startsWith('select id from agent_cashiers')) {
                return { rows: [{ id: 1 }] };
            }
            if (normalized.startsWith('select owner_user_id, package_mode, package_balance')) {
                return { rows: [{ owner_user_id: 2, package_mode: 'per_game', package_balance: 0 }] };
            }
            if (normalized.includes('coalesce(cashier_modes.wallet_mode')) {
                return { rows: [{ wallet_mode: 'package' }] };
            }
            if (normalized.startsWith('select package_balance, target_rtp')) {
                return {
                    rows: [{
                        package_balance: state.packageBalance,
                        target_rtp: 95,
                        max_ticket_stake: null,
                        max_daily_stake: null,
                        agent_max_ticket_stake: null,
                        agent_max_daily_stake: null
                    }]
                };
            }
            if (normalized.startsWith('select 1 from cashier_game_wallet_ledger')) {
                return { rows: charged ? [{ '?column?': 1 }] : [] };
            }
            if (normalized.startsWith('update cashier_game_wallets')) {
                state.packageBalance += Number(values[0]);
                return { rowCount: 1, rows: [{ package_balance: state.packageBalance }] };
            }
            if (normalized.startsWith('insert into cashier_game_wallet_ledger')) {
                state.ledger.push({ entryType: 'refund', amount: Number(values[2]) });
                return { rowCount: 1, rows: [] };
            }
            return { rowCount: 0, rows: [] };
        }
    };
}

test('Spin Win ticket responses expose the actual betting round, not the ticket row id', () => {
    const ticket = ticketDetails({
        id: 84,
        round_id: 12,
        ticket_code: 'SW-0123456789AB',
        customer_name: '',
        queue_json: '[]',
        stake: 5,
        status: 'spinning',
        payout: 0,
        server_seed_hash: 'hash',
        client_seed: 'seed',
        nonce: 1
    });

    test('Bingo cancellation restores only stakes that were charged to the game wallet', async () => {
        const db = createWalletDb();
        const refund = await cashierGameWallet.refundPackageStake(db, {
            cashierId: 1,
            gameKey: 'bingo',
            amount: 5,
            sourceDescription: 'Cashier Bingo booking request request-123'
        });
        assert.equal(refund.packageBalance, 30);
        assert.deepEqual(db.state.ledger, [{ entryType: 'refund', amount: 5 }]);

        const legacyDb = createWalletDb({ charged: false });
        const legacyRefund = await cashierGameWallet.refundPackageStake(legacyDb, {
            cashierId: 1,
            gameKey: 'bingo',
            amount: 5,
            sourceDescription: 'Cashier Bingo booking request legacy-request'
        });
        assert.equal(legacyRefund.refunded, false);
        assert.equal(legacyDb.state.packageBalance, 25);
        assert.deepEqual(legacyDb.state.ledger, []);
    });

    assert.equal(ticket.roundId, 12);
    assert.equal(ticket.bettingRoundId, 12);
});

test('Cashier Bingo and Spin Win booking paths apply configured game wallet stakes', () => {
    const bingoApi = read('api-modules/cashier-bingo-api.js');
    const spinWinApi = read('api-modules/cashier-spinwin-vr-api.js');

    assert.match(bingoApi, /deductPackageStake[\s\S]{0,180}gameKey:\s*'bingo'/);
    assert.match(spinWinApi, /deductPackageStake[\s\S]{0,180}gameKey:\s*'spin-win-vr'/);
});

test('cashier booking retries reuse their request IDs and Bingo replays existing bookings', () => {
    const bingoUi = read('cashier/bingo/cashier-bingo.js');
    const spinWinUi = read('cashier/spinwin/spinwin.js');
    const virtualFootballUi = read('cashier/virtual football/cashier-shell.js');
    const racingUi = read('cashier/racing/racing.js');
    const bingoApi = read('api-modules/cashier-bingo-api.js');

    for (const source of [bingoUi, spinWinUi, virtualFootballUi, racingUi]) {
        assert.match(source, /bookingAttempt/);
    }
    assert.match(bingoApi, /request_id = ANY\(\$2::text\[\]\)/);
    assert.match(bingoApi, /existing:\s*true/);
    assert.doesNotMatch(spinWinUi, /if \(data\.round\) applyRound\(data\.round\)/);
});

test('cashier Virtual Football and racing retry startup after temporary database failures', () => {
    const virtualFootballApi = read('api-modules/cashier-virtual-football-api.js');
    const racingApi = read('api-modules/cashier-racing-api.js');
    const virtualFootballUi = read('cashier/virtual football/cashier-shell.js');
    const racingUi = read('cashier/racing/racing.js');

    for (const source of [virtualFootballApi, racingApi]) {
        assert.match(source, /createRetryableInitialization/);
        assert.match(source, /ensureReady\(\)\.then\(\(\) => next\(\)\)/);
    }
    for (const source of [virtualFootballUi, racingUi]) {
        assert.match(source, /bootRetryTimer/);
        assert.match(source, /setTimeout\([\s\S]{0,140}5000\)/);
    }
});

test('Virtual Football and racing game pages require a cashier session before static assets are served', () => {
    const server = read('server.js');
    const authGateIndex = server.indexOf('const CASHIER_GAME_PAGE_PATH');
    const staticAssetsIndex = server.indexOf('app.use(express.static(__dirname))');

    assert.notEqual(authGateIndex, -1);
    assert.ok(staticAssetsIndex > authGateIndex);
    assert.match(server.slice(authGateIndex, staticAssetsIndex),
        /virtual\(\?:%20\| \)football\|dog-racing\|horse-racing\|car-racing/);
    assert.match(server.slice(authGateIndex, staticAssetsIndex), /getCashierFromRequest\(req\)/);
});
