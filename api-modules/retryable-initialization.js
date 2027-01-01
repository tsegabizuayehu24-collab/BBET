'use strict';

function createRetryableInitialization(initialize) {
    let initialization = null;
    return function ensureInitialized() {
        if (!initialization) {
            initialization = Promise.resolve()
                .then(initialize)
                .catch(error => {
                    initialization = null;
                    throw error;
                });
        }
        return initialization;
    };
}

module.exports = { createRetryableInitialization };
