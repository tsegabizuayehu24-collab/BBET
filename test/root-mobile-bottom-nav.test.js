'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = relativePath => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

test('Root dashboard has a permission-aware fixed mobile quick menu', () => {
    const html = read('root/portal/dashboard/index.html');
    const css = read('root/portal/dashboard/dashboard.css');
    const script = read('root/portal/dashboard/dashboard.js');

    assert.match(html, /id="rootMobileBottomNav"[\s\S]*data-root-mobile-section="home"[\s\S]*data-root-mobile-section="user-control"[\s\S]*data-root-mobile-section="visitors"[\s\S]*data-root-mobile-section="finance"[\s\S]*id="rootMobileMenuButton"/);
    assert.match(css, /\.root-mobile-bottom-nav\s*\{[\s\S]*position:\s*fixed;[\s\S]*bottom:\s*0;/);
    assert.match(css, /safe-area-inset-bottom/);
    assert.match(script, /root-mobile-bottom-nav \[data-root-mobile-section\][\s\S]*item\.hidden = !allowed\.has/);
    assert.match(script, /window\.showSection\(sectionName\)/);
    assert.match(script, /window\.toggleSidebar\(\)/);
    assert.match(script, /mobileNav\.contains\(event\.target\)/);
});
