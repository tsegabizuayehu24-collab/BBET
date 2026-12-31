const express = require('express');
const authToken = require('./auth-token');
const { pool } = require('../database/db');
const { normalizeEthiopianPhone } = require('./ethiopian-phone');
const XLSX = require('xlsx');

const router = express.Router();
const ROOT_ROLES = new Set(['superroot', 'admin', 'owner']);
const ready = pool.query(`
    CREATE TABLE IF NOT EXISTS app_visitors (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL,
        phone_number TEXT UNIQUE,
        username TEXT NOT NULL DEFAULT '',
        role TEXT NOT NULL DEFAULT '',
        first_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        visit_count BIGINT NOT NULL DEFAULT 1 CHECK (visit_count > 0)
    )
`).then(() => pool.query(`
    CREATE INDEX IF NOT EXISTS idx_app_visitors_last_seen ON app_visitors(last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_app_visitors_role ON app_visitors(role);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_app_visitors_user_without_phone
        ON app_visitors(user_id) WHERE phone_number IS NULL
`));

function verifyToken(token) {
    return new Promise(resolve => authToken.verify(token, (claims, error) => {
        resolve(error ? null : claims);
    }));
}

async function appUser(req, res) {
    const authorization = String(req.get('authorization') || '');
    const token = authorization.replace(/^Bearer\s+/i, '').trim();
    const claims = await verifyToken(token);
    const userId = Number(claims && claims.uid);
    if (!claims || claims.scope !== 'app' || !Number.isSafeInteger(userId) || userId < 1) {
        res.status(401).json({ success: false, message: 'Sign in to record this visit.' });
        return null;
    }
    const result = await pool.query(`
        SELECT id, username, phone, role
        FROM users
        WHERE id = $1::bigint
    `, [userId]);
    const user = result.rows[0];
    if (!user) {
        res.status(403).json({ success: false, message: 'Registered account not found.' });
        return null;
    }
    return user;
}

async function rootAdmin(req, res) {
    const cookie = (req.headers.cookie || '').split(';').map(part => part.trim())
        .find(part => part.startsWith('root_admin_session='));
    if (!cookie) {
        res.status(401).json({ success: false, message: 'Admin sign-in required.' });
        return null;
    }
    let token;
    try {
        token = decodeURIComponent(cookie.slice('root_admin_session='.length));
    } catch (error) {
        res.status(401).json({ success: false, message: 'Invalid admin session.' });
        return null;
    }
    const claims = await verifyToken(token);
    if (!claims || claims.scope !== 'root-admin' || !ROOT_ROLES.has(claims.role)) {
        res.status(403).json({ success: false, message: 'Root admin permission required.' });
        return null;
    }
    return claims;
}

function validateDate(value) {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(new Date(value + 'T00:00:00.000Z').getTime()) &&
        new Date(value + 'T00:00:00.000Z').toISOString().slice(0, 10) === value;
}

function buildVisitorFilters(query) {
    const where = [];
    const values = [];
    const add = (sql, value) => {
        values.push(value);
        where.push(sql.replace('?', '$' + values.length));
    };
    const period = String(query.period || 'today');
    if (period === 'today') where.push('last_seen_at >= CURRENT_DATE');
    else if (period === 'yesterday') {
        where.push('last_seen_at >= CURRENT_DATE - INTERVAL \'1 day\'');
        where.push('last_seen_at < CURRENT_DATE');
    } else if (period === '7d') where.push('last_seen_at >= CURRENT_DATE - INTERVAL \'7 days\'');
    else if (period === '30d') where.push('last_seen_at >= CURRENT_DATE - INTERVAL \'30 days\'');
    else if (period === 'custom') {
        if (!query.startDate || !query.endDate) {
            throw new Error('Choose both a custom start date and end date.');
        }
        if (!validateDate(String(query.startDate))) {
            throw new Error('Enter a valid custom start date.');
        }
        if (!validateDate(String(query.endDate))) {
            throw new Error('Enter a valid custom end date.');
        }
        add('last_seen_at >= ?::date', String(query.startDate));
        add('last_seen_at < (?::date + INTERVAL \'1 day\')', String(query.endDate));
        if (query.startDate && query.endDate && query.startDate > query.endDate) {
            throw new Error('The start date must be on or before the end date.');
        }
    } else if (period !== 'all') {
        throw new Error('Choose a valid visitor period.');
    }
    const role = String(query.role || '').trim();
    if (role && role !== 'all') add('role = ?', role);
    const search = String(query.search || '').trim().slice(0, 100);
    if (search) {
        values.push(`%${search}%`);
        const usernamePlaceholder = '$' + values.length;
        values.push(`%${search}%`);
        const phonePlaceholder = '$' + values.length;
        where.push(`(username ILIKE ${usernamePlaceholder} OR phone_number ILIKE ${phonePlaceholder})`);
    }
    return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', values };
}

async function listVisitors(query, pageSize, offset = 0, exportAll = false) {
    await ready;
    const filters = buildVisitorFilters(query);
    const count = await pool.query(
        `SELECT COUNT(*)::int AS total FROM app_visitors ${filters.where}`,
        filters.values
    );
    const roles = await pool.query('SELECT DISTINCT role FROM app_visitors WHERE role <> \'\' ORDER BY role');
    const rowsSql = `SELECT username, phone_number, role, first_seen_at, last_seen_at, visit_count
                     FROM app_visitors ${filters.where}
                     ORDER BY last_seen_at DESC, username ASC`;
    const result = exportAll
        ? await pool.query(rowsSql, filters.values)
        : await pool.query(
            `${rowsSql} LIMIT $${filters.values.length + 1} OFFSET $${filters.values.length + 2}`,
            filters.values.concat(pageSize, offset)
        );
    return {
        visitors: result.rows,
        total: count.rows[0].total,
        roles: roles.rows.map(row => row.role)
    };
}

router.post('/track', async (req, res) => {
    try {
        const user = await appUser(req, res);
        if (!user) return;
        const rawPhone = String(user.phone || '').trim();
        const phoneNumber = normalizeEthiopianPhone(rawPhone) || rawPhone || null;
        await ready;
        const result = phoneNumber
            ? await pool.query(`
                WITH removed_phone_less_visit AS (
                    DELETE FROM app_visitors
                    WHERE user_id = $2::bigint AND phone_number IS NULL
                )
                INSERT INTO app_visitors (user_id, phone_number, username, role)
                VALUES ($2::bigint, $1, $3, $4)
                ON CONFLICT (phone_number) DO UPDATE SET
                    user_id = EXCLUDED.user_id,
                    username = EXCLUDED.username,
                    role = EXCLUDED.role,
                    last_seen_at = CURRENT_TIMESTAMP,
                    visit_count = app_visitors.visit_count + 1
                RETURNING phone_number, username, role, first_seen_at, last_seen_at, visit_count
            `, [phoneNumber, user.id, user.username || '', user.role || 'user'])
            : await pool.query(`
                INSERT INTO app_visitors (user_id, username, role)
                VALUES ($1::bigint, $2, $3)
                ON CONFLICT (user_id) WHERE phone_number IS NULL DO UPDATE SET
                    username = EXCLUDED.username,
                    role = EXCLUDED.role,
                    last_seen_at = CURRENT_TIMESTAMP,
                    visit_count = app_visitors.visit_count + 1
                RETURNING phone_number, username, role, first_seen_at, last_seen_at, visit_count
            `, [user.id, user.username || '', user.role || 'user']);
        res.json({ success: true, visitor: result.rows[0] });
    } catch (error) {
        console.error('Could not record authenticated app visit:', error.message);
        res.status(500).json({ success: false, message: 'Could not record this visit.' });
    }
});

router.get('/admin', async (req, res) => {
    if (!await rootAdmin(req, res)) return;
    const page = Number(req.query.page || 1);
    const pageSize = Math.min(20, Math.max(1, Number(req.query.limit) || 20));
    if (!Number.isSafeInteger(page) || page < 1) {
        return res.status(400).json({ success: false, message: 'Invalid visitor page.' });
    }
    try {
        const result = await listVisitors(req.query, pageSize, (page - 1) * pageSize);
        res.json({
            success: true,
            ...result,
            pagination: {
                page,
                pageSize,
                total: result.total,
                totalPages: Math.max(1, Math.ceil(result.total / pageSize))
            }
        });
    } catch (error) {
        const status = /date|period/i.test(error.message) ? 400 : 500;
        if (status === 500) console.error('Could not load Root visitor records:', error.message);
        res.status(status).json({ success: false, message: error.message || 'Could not load visitor records.' });
    }
});

router.get('/admin/export', async (req, res) => {
    if (!await rootAdmin(req, res)) return;
    try {
        const result = await listVisitors(req.query, 100000, 0, true);
        const headers = ['Username', 'Phone Number', 'Account Type / Role', 'First Seen', 'Last Seen', 'Visit Count'];
        const rows = result.visitors.map(visitor => [
            visitor.username,
            visitor.phone_number,
            visitor.role,
            visitor.first_seen_at,
            visitor.last_seen_at,
            Number(visitor.visit_count)
        ]);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([headers, ...rows]), 'Visitors');
        const file = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        res.set({
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="visitors.xlsx"',
            'Content-Length': file.length
        });
        res.send(file);
    } catch (error) {
        const status = /date|period/i.test(error.message) ? 400 : 500;
        if (status === 500) console.error('Could not export Root visitor records:', error.message);
        res.status(status).json({ success: false, message: error.message || 'Could not export visitor records.' });
    }
});

module.exports = router;
