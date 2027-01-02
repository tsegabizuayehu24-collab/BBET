'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const Module = require('node:module');

const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8n8AAAAASUVORK5CYII=';
const imageData = Buffer.from(pngDataUrl.split(',')[1], 'base64');

function createDatabaseMock() {
    const row = {
        site_name: 'Old Brand',
        site_tagline: 'Play Smart. Win Big.',
        logo_path: '/media/logo22.png',
        favicon_path: '/media/logo22.png',
        powered_by_name: '',
        responsible_play_text: 'Adults 21+ only. Play responsibly and within your limits.',
        footer_legal_text: '',
        responsible_play_age: 21,
        copyright_year: 2024,
        web_app_version: '1.0.0',
        show_web_app_version: true,
        home_ticker_duration_seconds: 28,
        home_show_leaderboard_ticker: false,
        home_show_leaderboard_prize_pool: true,
        home_show_leaderboard_stats: true,
        support_telegram: '',
        support_whatsapp: '',
        support_linkedin: '',
        support_email: '',
        country_iso: 'ET',
        show_country_flag: true,
        logo_data: null,
        logo_content_type: null,
        logo_extension: null,
        logo_sha256: null,
        favicon_data: null,
        favicon_content_type: null,
        favicon_extension: null,
        favicon_sha256: null
    };
    const columns = Object.keys(row).map(column_name => ({ column_name }));

    return {
        row,
        async query(sql, values = []) {
            const normalized = sql.replace(/\s+/g, ' ').trim().toLowerCase();
            if (normalized.startsWith('select column_name')) return { rows: columns };
            if (normalized.startsWith('update site_brand_settings')) {
                [
                    'site_name', 'site_tagline', 'logo_path', 'favicon_path', 'powered_by_name',
                    'responsible_play_text', 'footer_legal_text', 'responsible_play_age',
                    'copyright_year', 'home_ticker_duration_seconds',
                    'home_show_leaderboard_ticker', 'home_show_leaderboard_prize_pool',
                    'home_show_leaderboard_stats', 'web_app_version', 'show_web_app_version',
                    'support_telegram', 'support_whatsapp', 'support_linkedin', 'support_email',
                    'country_iso', 'show_country_flag'
                ].forEach((column, index) => { row[column] = values[index]; });
                if (values[21]) {
                    row.logo_data = values[22];
                    row.logo_content_type = values[23];
                    row.logo_extension = values[24];
                    row.logo_sha256 = values[25];
                }
                if (values[26]) {
                    row.favicon_data = values[27];
                    row.favicon_content_type = values[28];
                    row.favicon_extension = values[29];
                    row.favicon_sha256 = values[30];
                }
                return { rows: [], rowCount: 1 };
            }
            if (normalized.startsWith('select logo_data as image_data')) {
                return {
                    rows: [{
                        image_data: row.logo_data,
                        content_type: row.logo_content_type,
                        extension: row.logo_extension,
                        sha256: row.logo_sha256
                    }]
                };
            }
            if (normalized.startsWith('select favicon_data as image_data')) {
                return {
                    rows: [{
                        image_data: row.favicon_data,
                        content_type: row.favicon_content_type,
                        extension: row.favicon_extension,
                        sha256: row.favicon_sha256
                    }]
                };
            }
            if (normalized.includes('from site_brand_settings where id = 1')) {
                return { rows: [{ ...row }] };
            }
            return { rows: [], rowCount: 1 };
        }
    };
}

test('Root branding uploads persist in PostgreSQL and are served from content-addressed URLs', async t => {
    const database = createDatabaseMock();
    const apiPath = require.resolve('../api-modules/site-settings-api');
    const originalLoad = Module._load;
    delete require.cache[apiPath];
    Module._load = function loadWithBrandingMocks(request, parent, isMain) {
        if (parent && parent.filename === apiPath) {
            if (request === '../database/db') return { pool: database };
            if (request === './auth-token') {
                return { verify: (_token, callback) => callback({ scope: 'root-admin', role: 'superroot' }, null) };
            }
            if (request === './optional-cache') {
                return { getOrLoad: async (_key, _ttl, load) => load(), invalidate: async () => {} };
            }
            if (request === './object-storage') return { normalizePublicUrl: value => value };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    let siteSettingsApi;
    try {
        siteSettingsApi = require(apiPath);
    } finally {
        Module._load = originalLoad;
    }

    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/site-settings', siteSettingsApi);
    const server = await new Promise(resolve => {
        const listeningServer = app.listen(0, '127.0.0.1', () => resolve(listeningServer));
    });
    t.after(() => new Promise((resolve, reject) => {
        server.closeAllConnections();
        server.close(error => error ? reject(error) : resolve());
    }));

    const baseUrl = `http://127.0.0.1:${server.address().port}/api/site-settings`;
    const rejected = await fetch(`${baseUrl}/`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteName: 'New Brand' })
    });
    assert.equal(rejected.status, 401);

    const saved = await fetch(`${baseUrl}/`, {
        method: 'PUT',
        headers: {
            Cookie: 'root_admin_session=test-token',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            siteName: 'New Brand',
            siteTagline: 'Play Smart. Win Big.',
            poweredByName: '',
            responsiblePlayText: 'Adults 21+ only. Play responsibly and within your limits.',
            footerLegalText: '',
            responsiblePlayAge: 21,
            copyrightYear: 2024,
            webAppVersion: '1.0.0',
            showWebAppVersion: true,
            homeTickerDurationSeconds: 28,
            homeShowLeaderboardTicker: false,
            homeShowLeaderboardPrizePool: true,
            homeShowLeaderboardStats: true,
            supportTelegram: '',
            supportWhatsApp: '',
            supportLinkedIn: '',
            supportEmail: '',
            countryIso: 'ET',
            showCountryFlag: true,
            logoDataUrl: pngDataUrl,
            faviconDataUrl: pngDataUrl
        })
    });
    const savedBody = await saved.json();
    assert.equal(saved.status, 200, savedBody.message);
    const settings = savedBody.data;
    const expectedHash = crypto.createHash('sha256').update(imageData).digest('hex');
    assert.equal(settings.logoPath, `/api/site-settings/assets/logo/${expectedHash}.png`);
    assert.equal(settings.faviconPath, `/api/site-settings/assets/favicon/${expectedHash}.png`);
    assert.deepEqual(database.row.logo_data, imageData);
    assert.deepEqual(database.row.favicon_data, imageData);

    const refreshed = await fetch(`${baseUrl}/`);
    const refreshedSettings = (await refreshed.json()).data;
    assert.equal(refreshedSettings.logoPath, settings.logoPath);
    assert.equal(refreshedSettings.faviconPath, settings.faviconPath);

    for (const assetPath of [settings.logoPath, settings.faviconPath]) {
        const imageResponse = await fetch(new URL(assetPath, baseUrl));
        if (imageResponse.status !== 200) {
            assert.fail(`${assetPath}: ${await imageResponse.text()}`);
        }
        assert.equal(imageResponse.headers.get('content-type'), 'image/png');
        assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), imageData);
        assert.match(imageResponse.headers.get('cache-control'), /immutable/);
    }
});
