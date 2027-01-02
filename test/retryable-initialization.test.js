'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRetryableInitialization } = require('../api-modules/retryable-initialization');

test('shares an in-flight initialization and retries after a transient failure', async () => {
    let attempts = 0;
    const ensureInitialized = createRetryableInitialization(async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('temporary database outage');
    });

    const firstAttempt = await Promise.allSettled([
        ensureInitialized(),
        ensureInitialized()
    ]);
    assert.equal(attempts, 1);
    assert.ok(firstAttempt.every(result => result.status === 'rejected'));

    await ensureInitialized();
    assert.equal(attempts, 2);
    await ensureInitialized();
    assert.equal(attempts, 2);
});
