'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = relativePath => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

function createGateHarness(pathname, initialMode) {
    let maintenanceMode = initialMode;
    let fetchCount = 0;
    let fetchFails = false;
    const children = [];
    const intervals = [];
    const documentElement = {
        appendChild(node) {
            node.parentNode = this;
            children.push(node);
        },
        removeChild(node) {
            const index = children.indexOf(node);
            if (index >= 0) children.splice(index, 1);
            node.parentNode = null;
        }
    };
    const document = {
        body: {},
        hidden: false,
        documentElement,
        addEventListener() {},
        getElementById(id) {
            return children.find(node => node.id === id) || null;
        },
        createElement() {
            return {
                parentNode: null,
                style: {},
                setAttribute() {},
                remove() {
                    if (this.parentNode) this.parentNode.removeChild(this);
                }
            };
        }
    };
    const window = {
        location: { pathname },
        addEventListener() {}
    };
    class MutationObserver {
        constructor(callback) {
            this.callback = callback;
        }
        observe() {}
        disconnect() {}
    }
    const context = {
        document,
        window,
        MutationObserver,
        fetch: async () => {
            fetchCount += 1;
            if (fetchFails) throw new Error('Temporary fetch failure.');
            return { ok: true, json: async () => ({ success: true, maintenanceMode }) };
        },
        console: { error() {} },
        setInterval(callback) {
            intervals.push(callback);
            return intervals.length;
        },
        Promise
    };

    vm.runInNewContext(read('public/js/maintenance-gate.js'), context);
    return {
        window,
        document,
        setMaintenanceMode(value) {
            maintenanceMode = value;
        },
        setFetchFailure(value) {
            fetchFails = value;
        },
        get fetchCount() {
            return fetchCount;
        },
        get intervalCount() {
            return intervals.length;
        }
    };
}

test('maintenance gate covers public pages while enabled and lifts after disable', async () => {
    const harness = createGateHarness('/sports', true);
    await new Promise(resolve => setImmediate(resolve));

    assert.ok(harness.document.getElementById('maintenanceOverlay'));
    harness.setFetchFailure(true);
    await harness.window.maintenanceGate.check();
    assert.ok(harness.document.getElementById('maintenanceOverlay'));
    harness.setFetchFailure(false);
    harness.setMaintenanceMode(false);
    await harness.window.maintenanceGate.check();
    assert.equal(harness.document.getElementById('maintenanceOverlay'), null);
});

test('maintenance gate leaves the Root portal available to turn maintenance off', async () => {
    const harness = createGateHarness('/root/portal/dashboard/index.html', true);

    assert.equal(harness.window.maintenanceGate, undefined);
    assert.equal(harness.fetchCount, 0);
    assert.equal(harness.intervalCount, 0);
});

test('served HTML loads the gate and only Root admins may change maintenance mode', () => {
    const server = read('server.js');
    const fundApi = read('api-modules/fund-api.js');

    assert.match(server, /function injectMaintenanceGate\(html\)/);
    assert.match(server, /injectMaintenanceGate\(injectFileUploadAssets\(injectSiteTitleScript\(html\)\)\)/);
    assert.match(fundApi, /router\.post\('\/settings\/maintenance',\s*requireFundRootAdmin,/);
});
