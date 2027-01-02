'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createSportResultHintCache } = require('../api-modules/sport-result-hint-cache');

test('coalesces concurrent lookups and caches successful hints', async () => {
    const cache = createSportResultHintCache();
    let resolveLookup;
    let lookupCount = 0;
    const load = () => {
        lookupCount += 1;
        return new Promise(resolve => { resolveLookup = resolve; });
    };

    const first = cache.lookup('match', load);
    const second = cache.lookup('match', load);
    await new Promise(resolve => setImmediate(resolve));
    resolveLookup({ text: 'home 1 - 0 away' });

    assert.deepEqual(await first, { text: 'home 1 - 0 away' });
    assert.deepEqual(await second, { text: 'home 1 - 0 away' });
    assert.deepEqual(await cache.lookup('match', load), { text: 'home 1 - 0 away' });
    assert.equal(lookupCount, 1);
});

test('backs off repeated lookup failures exponentially', async () => {
    let currentTime = 1000;
    const cache = createSportResultHintCache({
        now: () => currentTime,
        failureBaseMs: 100,
        failureMaxMs: 400
    });
    let lookupCount = 0;
    const fail = async () => {
        lookupCount += 1;
        throw new Error('timeout');
    };
    const succeed = async () => {
        lookupCount += 1;
        return { text: 'home 1 - 0 away' };
    };

    await assert.rejects(cache.lookup('match', fail), /timeout/);
    assert.equal(await cache.lookup('match', succeed), null);
    assert.equal(lookupCount, 1);

    currentTime += 100;
    await assert.rejects(cache.lookup('match', fail), /timeout/);
    currentTime += 199;
    assert.equal(await cache.lookup('match', succeed), null);
    assert.equal(lookupCount, 2);

    currentTime += 1;
    assert.deepEqual(await cache.lookup('match', succeed), { text: 'home 1 - 0 away' });
    assert.equal(lookupCount, 3);
});
