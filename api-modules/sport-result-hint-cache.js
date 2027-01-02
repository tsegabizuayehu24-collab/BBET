'use strict';

function createSportResultHintCache(options = {}) {
    const now = options.now || Date.now;
    const successTtlMs = options.successTtlMs || 10 * 60 * 1000;
    const emptyTtlMs = options.emptyTtlMs || 2 * 60 * 1000;
    const failureBaseMs = options.failureBaseMs || 60 * 1000;
    const failureMaxMs = options.failureMaxMs || 15 * 60 * 1000;
    const maxEntries = options.maxEntries || 500;
    const entries = new Map();
    const inFlight = new Map();

    function remember(key, entry) {
        entries.delete(key);
        entries.set(key, entry);
        while (entries.size > maxEntries) {
            entries.delete(entries.keys().next().value);
        }
    }

    function lookup(key, load) {
        const cached = entries.get(key);
        if (cached && cached.expiresAt > now()) return Promise.resolve(cached.value);
        if (inFlight.has(key)) return inFlight.get(key);

        const pending = Promise.resolve()
            .then(load)
            .then(value => {
                const cachedValue = value == null ? null : value;
                remember(key, {
                    value: cachedValue,
                    failures: 0,
                    expiresAt: now() + (cachedValue === null ? emptyTtlMs : successTtlMs)
                });
                return cachedValue;
            })
            .catch(error => {
                const failures = (cached ? cached.failures : 0) + 1;
                const backoffMs = Math.min(failureBaseMs * (2 ** (failures - 1)), failureMaxMs);
                remember(key, { value: null, failures, expiresAt: now() + backoffMs });
                throw error;
            })
            .finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
        return pending;
    }

    return { lookup };
}

module.exports = { createSportResultHintCache };
