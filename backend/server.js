const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'citizens.json');
const FIREBASE_CONFIG_FILE = path.join(__dirname, '..', 'firebase-applet-config.json');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function sendJson(res, statusCode, payload, extraHeaders = {}) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json', ...extraHeaders });
    res.end(JSON.stringify(payload));
}

function sendDbError(res, err) {
    console.error('Database error:', err && err.code ? err.code : 'UNKNOWN', err && err.message ? err.message : err);
    if (db.isDatabaseEnabled()) {
        const mapped = db.mapPgError(err);
        sendJson(res, mapped.status, { error: mapped.message });
        return;
    }
    sendJson(res, 500, { error: 'Database error' });
}

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, userRecord) {
    const candidate = String(password || '');
    if (!candidate || !userRecord) return false;
    if (userRecord.passwordHash && userRecord.passwordHash.startsWith('scrypt:')) {
        const parts = userRecord.passwordHash.split(':');
        if (parts.length !== 3) return false;
        const [, salt, storedHex] = parts;
        const derivedBuf = crypto.scryptSync(candidate, salt, 64);
        const storedBuf = Buffer.from(storedHex, 'hex');
        if (derivedBuf.length !== storedBuf.length) return false;
        return crypto.timingSafeEqual(derivedBuf, storedBuf);
    }
    if (userRecord.password && typeof userRecord.password === 'string' && userRecord.password.length > 0) {
        const a = Buffer.from(candidate, 'utf8');
        const b = Buffer.from(userRecord.password, 'utf8');
        if (a.length !== b.length) return false;
        return crypto.timingSafeEqual(a, b);
    }
    return false;
}

function signSetupToken(payload) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifySetupToken(token) {
    if (!token || typeof token !== 'string') return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const body = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
        const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!data || !data.exp || Date.now() > data.exp) return null;
        return data;
    } catch (e) {
        return null;
    }
}

function readFirebaseConfig() {
    try {
        const raw = fs.readFileSync(FIREBASE_CONFIG_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

function verifyFirebaseIdToken(idToken, apiKey) {
    return new Promise((resolve, reject) => {
        if (!idToken || !apiKey) return reject(new Error('Missing token or api key'));
        const payload = JSON.stringify({ idToken });
        const req = https.request({
            hostname: 'identitytoolkit.googleapis.com',
            path: `/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 10000
        }, (res) => {
            let chunks = '';
            res.on('data', (c) => chunks += c);
            res.on('end', () => {
                try {
                    const json = JSON.parse(chunks);
                    if (res.statusCode !== 200 || !json.users || !json.users[0]) {
                        return reject(new Error((json.error && json.error.message) || 'INVALID_ID_TOKEN'));
                    }
                    resolve(json.users[0]);
                } catch (e) {
                    reject(new Error('Failed to parse token verification response'));
                }
            });
        });
        req.on('error', reject);
        req.on('timeout', () => {
            req.destroy(new Error('Token verification timed out'));
        });
        req.write(payload);
        req.end();
    });
}

function sanitizeUserForClient(u) {
    const role = u.role === 'admin' ? 'admin' : 'co_admin';
    const hasPassword = Boolean((u.passwordHash && u.passwordHash.startsWith('scrypt:')) || (u.password && String(u.password).length > 0));
    return {
        id: u.id,
        username: u.username || u.email || '',
        email: u.email || '',
        name: u.name || u.username || u.email || '',
        mobile: u.mobile || '',
        role,
        hasPassword,
        needsSetup: Boolean(u.needsSetup),
        inviteStatus: u.inviteStatus || (u.needsSetup ? 'pending' : 'active'),
        invitedAt: u.invitedAt || null,
        activatedAt: u.activatedAt || null
    };
}

function isSameOriginRequest(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
        const originHost = new URL(origin).host.toLowerCase();
        const forwardedHost = (req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
        const reqHost = (req.headers.host || '').trim().toLowerCase();
        return originHost === reqHost || (forwardedHost && originHost === forwardedHost);
    } catch (e) {
        return false;
    }
}

function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
        let body = '';
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
                reject(new Error('PAYLOAD_TOO_LARGE'));
                req.destroy();
                return;
            }
            body += chunk.toString();
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(body || '{}'));
            } catch (e) {
                reject(new Error('INVALID_JSON'));
            }
        });
        req.on('error', reject);
    });
}

function setPanelSessionCookies(req, res, { role, name, username, citizenId }) {
    const cookieAttrs = getCookieAttrs(req, true);
    const clearAttrs = `${getCookieAttrs(req, false)}; Max-Age=0`;
    const cookies = [
        `session_role=${encodeURIComponent(role)}; ${cookieAttrs}`,
        `session_name=${encodeURIComponent(name)}; ${cookieAttrs}`,
        `session_username=${encodeURIComponent(username || '')}; ${cookieAttrs}`,
        `pending_setup=; ${clearAttrs}`
    ];
    if (citizenId) {
        cookies.push(`session_citizen_id=${encodeURIComponent(citizenId)}; ${cookieAttrs}`);
    } else {
        cookies.push(`session_citizen_id=; ${clearAttrs}`);
    }
    res.setHeader('Set-Cookie', cookies);
}

// Mock data to initialize citizens.json if it doesn't exist
const INITIAL_MOCK_DATA = [
    {
        id: "citizen-1",
        nameBn: "মোঃ আব্দুর রহমান",
        nameEn: "Md. Abdur Rahman",
        fatherName: "মৃত আবুল কাশেম",
        motherName: "রাহেলা বেগম",
        nid: "5509876543",
        birthReg: "19855509876543210",
        mobile: "01712345678",
        dob: "1985-04-12",
        gender: "পুরুষ",
        bloodGroup: "A+",
        ward: "৩",
        village: "উত্তরপাড়া",
        holding: "১৪৫/ক",
        occupation: "কৃষিজীবী",
        maritalStatus: "বিবাহিত",
        familyHead: "মৃত আবুল কাশেম",
        socialWelfare: "বয়স্ক ভাতা"
    },
    {
        id: "citizen-2",
        nameBn: "মোসাম্মৎ মরিয়ম বেগম",
        nameEn: "Most. Marium Begum",
        fatherName: "মোঃ ইউনুস আলী",
        motherName: "আমেনা খাতুন",
        nid: "1234567890",
        birthReg: "19901234567890123",
        mobile: "01823456789",
        dob: "1990-08-24",
        gender: "মহিলা",
        bloodGroup: "O+",
        ward: "৫",
        village: "মধ্যগ্রাম",
        holding: "১২",
        occupation: "গৃহিণী",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ ইউনুস আলী",
        socialWelfare: "None"
    }
];

// Helper to write JSON safely
function writeDataFile(data, callback) {
    fs.writeFile(DATA_FILE, JSON.stringify(data, null, 4), 'utf8', (err) => {
        callback(err);
    });
}

// Helper to read JSON safely
function readDataFile(callback) {
    fs.exists(DATA_FILE, (exists) => {
        if (!exists) {
            // Write mock data first
            writeDataFile(INITIAL_MOCK_DATA, (err) => {
                if (err) return callback(err, null);
                callback(null, INITIAL_MOCK_DATA);
            });
        } else {
            fs.readFile(DATA_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    const parsed = JSON.parse(content);
                    const updated = parsed.map(c => {
                        if (c.approved === undefined) {
                            c.approved = true;
                        }
                        return c;
                    });
                    callback(null, updated);
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const USERS_FILE = path.join(__dirname, 'users.json');

const DEFAULT_USERS = [
    { id: "user-1", username: "admin", password: "admin123", name: "ইউনিয়ন সচিব", role: "admin" },
    { id: "user-2", username: "staff", password: "staff123", name: "ইউনিয়ন সহকারী", role: "staff" }
];

function writeUsersFile(users, callback) {
    fs.writeFile(USERS_FILE, JSON.stringify(users, null, 4), 'utf8', callback);
}

function readUsersFile(callback) {
    fs.exists(USERS_FILE, (exists) => {
        if (!exists) {
            writeUsersFile(DEFAULT_USERS, (err) => {
                if (err) return callback(err, null);
                callback(null, DEFAULT_USERS);
            });
        } else {
            fs.readFile(USERS_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    callback(null, JSON.parse(content));
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const SMS_LOGS_FILE = path.join(__dirname, 'sms_logs.json');

function writeSMSLogsFile(logs, callback) {
    fs.writeFile(SMS_LOGS_FILE, JSON.stringify(logs, null, 4), 'utf8', callback);
}

function readSMSLogsFile(callback) {
    fs.exists(SMS_LOGS_FILE, (exists) => {
        if (!exists) {
            writeSMSLogsFile([], (err) => {
                if (err) return callback(err, null);
                callback(null, []);
            });
        } else {
            fs.readFile(SMS_LOGS_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    callback(null, JSON.parse(content));
                } catch (e) {
                    callback(e, null);
                }
            });
        }
    });
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml'
};

function parseCookies(cookieHeader) {
    const list = {};
    if (!cookieHeader) return list;
    cookieHeader.split(';').forEach(cookie => {
        const parts = cookie.split('=');
        const name = parts.shift().trim();
        const val = parts.join('=');
        list[name] = decodeURIComponent(val);
    });
    return list;
}

function getCookieAttrs(req, persistent = true) {
    const isHttps = req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
    const maxAge = persistent ? '; Max-Age=2592000' : '';
    return isHttps
        ? `Path=/; HttpOnly; SameSite=None; Secure${maxAge}`
        : `Path=/; HttpOnly; SameSite=Lax${maxAge}`;
}

const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin && isSameOriginRequest(req)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-session-role');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;
    const cookies = parseCookies(req.headers.cookie);

    const sessionRole = cookies.session_role || req.headers['x-session-role'] || '';
    const sessionCitizenId = cookies.session_citizen_id || '';
    const sessionName = cookies.session_name || '';
    const sessionUsername = cookies.session_username || '';
    const isAdmin = sessionRole === 'admin';
    const isCoAdmin = sessionRole === 'co_admin' || sessionRole === 'staff';
    const isPanelUser = isAdmin || isCoAdmin;

    // 1. API: Unified Login (Citizen, Co-Admin, Admin) + Legacy Aliases
    if ((pathname === '/api/login' || pathname === '/api/citizen/login' || pathname === '/api/admin/login') && req.method === 'POST') {
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const identifier = String(payload.identifier || payload.username || payload.mobile || '').trim();
                const credential = String(payload.credential || payload.password || '').trim();

                if (!identifier || !credential) {
                    sendJson(res, 400, { error: "লগইন তথ্য ও পাসওয়ার্ড/পরিচয় নম্বর উভয়ই দিন।" });
                    return;
                }

                const cookieAttrs = getCookieAttrs(req);

                if (db.isDatabaseEnabled()) {
                    const matchedUser = await db.findUserByIdentifier(identifier);
                    if (matchedUser) {
                        if (matchedUser.needsSetup) {
                            sendJson(res, 403, { error: "প্রথমে 'Continue with Google' দিয়ে যাচাই করে আপনার নাম ও পাসওয়ার্ড সেটআপ করুন।" });
                            return;
                        }
                        if (verifyPassword(credential, matchedUser)) {
                            const normalizedRole = matchedUser.role === 'admin' ? 'admin' : 'co_admin';
                            const displayName = matchedUser.name || matchedUser.username || matchedUser.email;
                            const displayUsername = matchedUser.username || matchedUser.email || '';
                            await db.updateUserLoginMeta(matchedUser.id, null).catch(() => {});
                            setPanelSessionCookies(req, res, {
                                role: normalizedRole,
                                name: displayName,
                                username: displayUsername,
                                citizenId: null
                            });
                            sendJson(res, 200, {
                                success: true,
                                accountType: 'panel',
                                role: normalizedRole,
                                name: displayName,
                                username: displayUsername,
                                redirect: '/dashboard'
                            });
                            return;
                        }
                    }

                    const candidates = await db.findCitizenForLogin(identifier);
                    const citizen = (candidates || []).find(c =>
                        (c.password && c.password === credential) ||
                        (c.passwordHash && verifyPassword(credential, c)) ||
                        (c.nid && c.nid === credential) ||
                        (c.birthReg && c.birthReg === credential) ||
                        (c.voterNo && c.voterNo === credential) ||
                        (c.dob && c.dob === credential)
                    );

                    if (citizen) {
                        const role = citizen.role === 'admin'
                            ? 'admin'
                            : (citizen.role === 'co_admin' || citizen.role === 'staff' ? 'co_admin' : 'citizen');
                        const isElevated = role === 'admin' || role === 'co_admin';
                        const displayName = citizen.nameBn || citizen.nameEn || 'নাগরিক';
                        const displayUsername = citizen.mobile || citizen.voterNo || citizen.id;
                        sendJson(res, 200, {
                            success: true,
                            accountType: isElevated ? 'panel' : 'citizen',
                            role,
                            name: displayName,
                            username: displayUsername,
                            citizenId: citizen.id,
                            redirect: isElevated ? '/dashboard' : `/profile?id=${encodeURIComponent(citizen.id)}`
                        }, {
                            'Set-Cookie': [
                                `session_role=${encodeURIComponent(role)}; ${cookieAttrs}`,
                                `session_name=${encodeURIComponent(displayName)}; ${cookieAttrs}`,
                                `session_username=${encodeURIComponent(displayUsername)}; ${cookieAttrs}`,
                                `session_citizen_id=${encodeURIComponent(citizen.id)}; ${cookieAttrs}`
                            ]
                        });
                    } else {
                        sendJson(res, 401, { error: "প্রদত্ত তথ্য বা পাসওয়ার্ড সঠিক নয়!" });
                    }
                    return;
                }

                // Local JSON fallback (only when DATABASE_URL is unset)
                readUsersFile((uErr, users) => {
                    const userList = (!uErr && Array.isArray(users)) ? users : [];
                    const matchedUser = userList.find(u =>
                        (u.username && u.username.toLowerCase() === identifier.toLowerCase()) ||
                        (u.email && u.email.toLowerCase() === identifier.toLowerCase()) ||
                        (u.mobile && u.mobile === identifier)
                    );

                    if (matchedUser) {
                        if (matchedUser.needsSetup) {
                            sendJson(res, 403, { error: "প্রথমে 'Continue with Google' দিয়ে যাচাই করে আপনার নাম ও পাসওয়ার্ড সেটআপ করুন।" });
                            return;
                        }
                        if (verifyPassword(credential, matchedUser)) {
                            const normalizedRole = matchedUser.role === 'admin' ? 'admin' : 'co_admin';
                            const displayName = matchedUser.name || matchedUser.username || matchedUser.email;
                            const displayUsername = matchedUser.username || matchedUser.email || '';
                            if (!matchedUser.passwordHash && matchedUser.password) {
                                matchedUser.passwordHash = hashPassword(credential);
                                delete matchedUser.password;
                                writeUsersFile(userList, () => {});
                            }
                            setPanelSessionCookies(req, res, {
                                role: normalizedRole,
                                name: displayName,
                                username: displayUsername,
                                citizenId: null
                            });
                            sendJson(res, 200, {
                                success: true,
                                accountType: 'panel',
                                role: normalizedRole,
                                name: displayName,
                                username: displayUsername,
                                redirect: '/dashboard'
                            });
                            return;
                        }
                    }

                    readDataFile((cErr, citizens) => {
                        if (cErr) {
                            sendJson(res, 500, { error: "Database error" });
                            return;
                        }

                        const citizen = citizens.find(c => {
                            const idMatch =
                                (c.mobile && c.mobile === identifier) ||
                                (c.voterNo && c.voterNo === identifier) ||
                                (c.nid && c.nid === identifier);
                            if (!idMatch) return false;
                            return (
                                (c.password && c.password === credential) ||
                                (c.nid && c.nid === credential) ||
                                (c.birthReg && c.birthReg === credential) ||
                                (c.voterNo && c.voterNo === credential) ||
                                (c.dob && c.dob === credential)
                            );
                        });

                        if (citizen) {
                            const role = citizen.role === 'admin'
                                ? 'admin'
                                : (citizen.role === 'co_admin' || citizen.role === 'staff' ? 'co_admin' : 'citizen');
                            const isElevated = role === 'admin' || role === 'co_admin';
                            const displayName = citizen.nameBn || citizen.nameEn || 'নাগরিক';
                            const displayUsername = citizen.mobile || citizen.voterNo || citizen.id;
                            sendJson(res, 200, {
                                success: true,
                                accountType: isElevated ? 'panel' : 'citizen',
                                role,
                                name: displayName,
                                username: displayUsername,
                                citizenId: citizen.id,
                                redirect: isElevated ? '/dashboard' : `/profile?id=${encodeURIComponent(citizen.id)}`
                            }, {
                                'Set-Cookie': [
                                    `session_role=${encodeURIComponent(role)}; ${cookieAttrs}`,
                                    `session_name=${encodeURIComponent(displayName)}; ${cookieAttrs}`,
                                    `session_username=${encodeURIComponent(displayUsername)}; ${cookieAttrs}`,
                                    `session_citizen_id=${encodeURIComponent(citizen.id)}; ${cookieAttrs}`
                                ]
                            });
                        } else {
                            sendJson(res, 401, { error: "প্রদত্ত তথ্য বা পাসওয়ার্ড সঠিক নয়!" });
                        }
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: "Invalid JSON input" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 1a. API: Public Firebase Web Config (safe public fields only)
    if (pathname === '/firebase-applet-config.json' && req.method === 'GET') {
        const cfg = readFirebaseConfig();
        if (!cfg) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "Firebase config not found" }));
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
        res.end(JSON.stringify({
            projectId: cfg.projectId,
            appId: cfg.appId,
            apiKey: cfg.apiKey,
            authDomain: cfg.authDomain,
            firestoreDatabaseId: cfg.firestoreDatabaseId,
            storageBucket: cfg.storageBucket,
            messagingSenderId: cfg.messagingSenderId,
            measurementId: cfg.measurementId || ''
        }));
        return;
    }

    // 1a-2. API: Google Sign-In verification (invite-only allowlist for Admin / Co-Admin)
    if (pathname === '/api/auth/google' && req.method === 'POST') {
        if (!isSameOriginRequest(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" }));
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const idToken = String(payload.idToken || '').trim();
                if (!idToken) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "গুগল টোকেন পাওয়া যায়নি।" }));
                    return;
                }
                const cfg = readFirebaseConfig();
                if (!cfg || !cfg.apiKey) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "ফায়ারবেস কনফিগারেশন পাওয়া যায়নি।" }));
                    return;
                }
                const fbUser = await verifyFirebaseIdToken(idToken, cfg.apiKey);
                const verifiedEmail = String(fbUser.email || '').trim().toLowerCase();
                if (!verifiedEmail || fbUser.emailVerified !== true) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "আপনার গুগল ইমেইলটি ভেরিফাইড নয়।" }));
                    return;
                }

                const handleGoogleMatch = async (matched) => {
                    if (!matched) {
                        sendJson(res, 403, {
                            error: `এই ইমেইল (${verifiedEmail}) অনুমোদিত নয়। অ্যাডমিন অ্যাক্সেস দিলে তবেই লগইন করতে পারবেন।`
                        });
                        return;
                    }

                    const normalizedRole = matched.role === 'admin' ? 'admin' : 'co_admin';
                    const hasPassword = Boolean((matched.passwordHash && matched.passwordHash.startsWith('scrypt:')) || (matched.password && String(matched.password).length > 0));
                    const requiresSetup = Boolean(matched.needsSetup || !hasPassword);

                    if (db.isDatabaseEnabled()) {
                        await db.updateUserLoginMeta(matched.id, fbUser.localId || null).catch(() => {});
                    }

                    if (requiresSetup) {
                        const setupToken = signSetupToken({
                            userId: matched.id,
                            email: verifiedEmail,
                            exp: Date.now() + 15 * 60 * 1000
                        });
                        const setupAttrs = `${getCookieAttrs(req, false)}; Max-Age=900`;
                        sendJson(res, 200, {
                            success: true,
                            needsSetup: true,
                            email: verifiedEmail,
                            name: matched.name || fbUser.displayName || '',
                            mobile: matched.mobile || '',
                            role: normalizedRole
                        }, {
                            'Set-Cookie': `pending_setup=${encodeURIComponent(setupToken)}; ${setupAttrs}`
                        });
                        return;
                    }

                    const displayName = matched.name || fbUser.displayName || verifiedEmail;
                    const displayUsername = matched.username || matched.email || verifiedEmail;
                    setPanelSessionCookies(req, res, {
                        role: normalizedRole,
                        name: displayName,
                        username: displayUsername,
                        citizenId: null
                    });
                    sendJson(res, 200, {
                        success: true,
                        needsSetup: false,
                        role: normalizedRole,
                        name: displayName,
                        username: displayUsername,
                        redirect: '/dashboard'
                    });
                };

                if (db.isDatabaseEnabled()) {
                    let matched = await db.findUserByEmail(verifiedEmail);
                    if (!matched) {
                        const initialAdminEmail = String(process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
                        const userCount = await db.getUserCount();
                        if (userCount === 0 && initialAdminEmail && initialAdminEmail === verifiedEmail) {
                            const created = await db.upsertInvitedUser({
                                email: verifiedEmail,
                                name: fbUser.displayName || verifiedEmail.split('@')[0],
                                role: 'admin',
                                invitedById: null
                            });
                            matched = created.user;
                        }
                    }
                    await handleGoogleMatch(matched);
                    return;
                }

                readUsersFile((uErr, users) => {
                    const userList = (!uErr && Array.isArray(users)) ? users : [];
                    const matched = userList.find(u =>
                        (u.email && u.email.toLowerCase() === verifiedEmail) ||
                        (u.username && u.username.toLowerCase() === verifiedEmail)
                    );
                    handleGoogleMatch(matched).catch((err) => sendDbError(res, err));
                });
            } catch (e) {
                sendJson(res, 401, { error: "গুগল ভেরিফিকেশন ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।" });
            }
        })();
        return;
    }

    // 1a-3. API: Complete first-time Google invite setup (Name required, Mobile optional, Password required)
    if (pathname === '/api/auth/complete-setup' && req.method === 'POST') {
        if (!isSameOriginRequest(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" }));
            return;
        }
        const setupData = verifySetupToken(cookies.pending_setup);
        if (!setupData) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "সেটআপ সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার Google দিয়ে যাচাই করুন।" }));
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const name = String(payload.name || '').trim();
                const mobile = String(payload.mobile || '').trim();
                const password = String(payload.password || '');

                if (!name) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "আপনার নাম অবশ্যই দিতে হবে।" }));
                    return;
                }
                if (password.length < 6) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" }));
                    return;
                }

                const newHash = hashPassword(password);

                if (db.isDatabaseEnabled()) {
                    const updated = await db.completeUserSetup({
                        userId: setupData.userId,
                        email: setupData.email,
                        name,
                        mobile,
                        passwordHash: newHash
                    });
                    if (!updated) {
                        sendJson(res, 404, { error: "অ্যাকাউন্টটি পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।" });
                        return;
                    }
                    const normalizedRole = updated.role === 'admin' ? 'admin' : 'co_admin';
                    setPanelSessionCookies(req, res, {
                        role: normalizedRole,
                        name: updated.name,
                        username: updated.username || updated.email,
                        citizenId: null
                    });
                    sendJson(res, 200, {
                        success: true,
                        role: normalizedRole,
                        name: updated.name,
                        username: updated.username || updated.email,
                        redirect: '/dashboard'
                    });
                    return;
                }

                readUsersFile((uErr, users) => {
                    const userList = (!uErr && Array.isArray(users)) ? users : [];
                    const idx = userList.findIndex(u =>
                        u.id === setupData.userId ||
                        (u.email && u.email.toLowerCase() === setupData.email)
                    );
                    if (idx === -1) {
                        sendJson(res, 404, { error: "অ্যাকাউন্টটি পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।" });
                        return;
                    }
                    const target = userList[idx];
                    target.name = name;
                    target.mobile = mobile;
                    target.email = setupData.email;
                    if (!target.username) target.username = setupData.email;
                    target.passwordHash = newHash;
                    delete target.password;
                    target.needsSetup = false;
                    target.inviteStatus = 'active';
                    target.activatedAt = new Date().toISOString();

                    writeUsersFile(userList, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: "তথ্য সংরক্ষণ করা যায়নি।" });
                            return;
                        }
                        const normalizedRole = target.role === 'admin' ? 'admin' : 'co_admin';
                        setPanelSessionCookies(req, res, {
                            role: normalizedRole,
                            name: target.name,
                            username: target.username || target.email,
                            citizenId: null
                        });
                        sendJson(res, 200, {
                            success: true,
                            role: normalizedRole,
                            name: target.name,
                            username: target.username || target.email,
                            redirect: '/dashboard'
                        });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: "Invalid JSON" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 1b. API: Get all users/staff (Admin only, sanitized without password/hash)
    if (pathname === '/api/users' && req.method === 'GET') {
        if (sessionRole !== 'admin') {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }

        if (db.isDatabaseEnabled()) {
            db.getUsers()
                .then((users) => sendJson(res, 200, users.map(sanitizeUserForClient)))
                .catch((err) => sendDbError(res, err));
            return;
        }

        readUsersFile((err, users) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
            } else {
                const safeList = (Array.isArray(users) ? users : []).map(sanitizeUserForClient);
                sendJson(res, 200, safeList);
            }
        });
        return;
    }

    // 1b-2. API: Invite Admin or Co-Admin by Google email (Admin only)
    if (pathname === '/api/users/invite' && req.method === 'POST') {
        if (sessionRole !== 'admin') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }
        if (!isSameOriginRequest(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" }));
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const email = String(payload.email || '').trim().toLowerCase();
                const name = String(payload.name || '').trim();
                const role = payload.role === 'admin' ? 'admin' : 'co_admin';

                if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "সঠিক Gmail / ইমেইল ঠিকানা লিখুন।" }));
                    return;
                }

                if (db.isDatabaseEnabled()) {
                    const invitedById = await db.findUserIdBySessionUsername(sessionUsername).catch(() => null);
                    const result = await db.upsertInvitedUser({ email, name, role, invitedById });
                    sendJson(res, 200, {
                        success: true,
                        updated: result.updated,
                        user: sanitizeUserForClient(result.user)
                    });
                    return;
                }

                readUsersFile((uErr, users) => {
                    const userList = (!uErr && Array.isArray(users)) ? users : [];
                    const existing = userList.find(u =>
                        (u.email && u.email.toLowerCase() === email) ||
                        (u.username && u.username.toLowerCase() === email)
                    );

                    if (existing) {
                        existing.email = email;
                        existing.role = role;
                        if (name) existing.name = name;
                        writeUsersFile(userList, (wErr) => {
                            if (wErr) {
                                sendJson(res, 500, { error: "Database save error" });
                                return;
                            }
                            sendJson(res, 200, { success: true, updated: true, user: sanitizeUserForClient(existing) });
                        });
                        return;
                    }

                    const newUser = {
                        id: `user-${Date.now()}`,
                        username: email,
                        email,
                        name: name || email.split('@')[0],
                        mobile: '',
                        role,
                        needsSetup: true,
                        inviteStatus: 'pending',
                        invitedBy: sessionUsername || 'admin',
                        invitedAt: new Date().toISOString()
                    };
                    userList.push(newUser);
                    writeUsersFile(userList, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: "Database save error" });
                            return;
                        }
                        sendJson(res, 200, { success: true, updated: false, user: sanitizeUserForClient(newUser) });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: "Invalid JSON" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 1c. API: Save all users/staff (Admin only, preserves hashes and hashes new passwords)
    if (pathname === '/api/users' && req.method === 'POST') {
        if (sessionRole !== 'admin') {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" }));
            return;
        }
        if (!isSameOriginRequest(req)) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" }));
            return;
        }

        (async () => {
            try {
                const incomingUsers = await readJsonBody(req, 2 * 1024 * 1024);
                if (!Array.isArray(incomingUsers)) {
                    sendJson(res, 400, { error: "Invalid users format" });
                    return;
                }

                const mergeUsers = (prevList) => incomingUsers.map((u) => {
                    const prev = prevList.find(p =>
                        (u.id && p.id === u.id) ||
                        (u.username && p.username && p.username.toLowerCase() === String(u.username).toLowerCase()) ||
                        (u.email && p.email && p.email.toLowerCase() === String(u.email).toLowerCase())
                    );
                    const email = String(u.email || (prev && prev.email) || '').trim().toLowerCase();
                    const username = String(u.username || email || (prev && prev.username) || '').trim();
                    const role = u.role === 'admin' ? 'admin' : 'co_admin';
                    const record = {
                        id: u.id || (prev && prev.id) || `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        username,
                        email,
                        name: String(u.name || '').trim() || username || email,
                        mobile: String(u.mobile !== undefined ? u.mobile : ((prev && prev.mobile) || '')).trim(),
                        role,
                        needsSetup: u.needsSetup !== undefined ? Boolean(u.needsSetup) : Boolean(prev && prev.needsSetup),
                        inviteStatus: u.inviteStatus || (prev && prev.inviteStatus) || (u.needsSetup ? 'pending' : 'active'),
                        invitedBy: (prev && prev.invitedBy) || u.invitedBy || undefined,
                        invitedAt: (prev && prev.invitedAt) || u.invitedAt || undefined,
                        activatedAt: (prev && prev.activatedAt) || u.activatedAt || undefined
                    };

                    const newPass = typeof u.password === 'string' ? u.password.trim() : '';
                    if (newPass.length > 0) {
                        record.passwordHash = hashPassword(newPass);
                        record.needsSetup = false;
                        record.inviteStatus = 'active';
                    } else if (prev && prev.passwordHash) {
                        record.passwordHash = prev.passwordHash;
                    } else if (prev && prev.password) {
                        record.password = prev.password;
                    }
                    return record;
                });

                if (db.isDatabaseEnabled()) {
                    const prevList = await db.getUsers();
                    const merged = mergeUsers(prevList);
                    await db.syncUsers(merged);
                    sendJson(res, 200, { success: true, count: merged.length });
                    return;
                }

                readUsersFile((rErr, existingUsers) => {
                    const prevList = (!rErr && Array.isArray(existingUsers)) ? existingUsers : [];
                    const merged = mergeUsers(prevList);
                    writeUsersFile(merged, (err) => {
                        if (err) {
                            sendJson(res, 500, { error: "Database save error" });
                        } else {
                            sendJson(res, 200, { success: true, count: merged.length });
                        }
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: "Invalid JSON" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 3. API: Logout
    if (pathname === '/api/logout' || pathname === '/api/admin/logout' || pathname === '/api/citizen/logout') {
        const clearAttrs = `${getCookieAttrs(req, false)}; Max-Age=0`;
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Set-Cookie': [
                `session_role=; ${clearAttrs}`,
                `session_name=; ${clearAttrs}`,
                `session_username=; ${clearAttrs}`,
                `session_citizen_id=; ${clearAttrs}`,
                `pending_setup=; ${clearAttrs}`
            ]
        });
        res.end(JSON.stringify({ success: true }));
        return;
    }

    // 3b. API: Current Session Info (safe subset, no passwords)
    if (pathname === '/api/me' && req.method === 'GET') {
        if (!sessionRole) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ authenticated: false, role: null, name: null, username: null, citizenId: null }));
            return;
        }
        const normalizedRole = isAdmin ? 'admin' : (isCoAdmin ? 'co_admin' : 'citizen');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            authenticated: true,
            role: normalizedRole,
            name: sessionName || (isAdmin ? 'ইউনিয়ন সচিব' : (isCoAdmin ? 'কো-অ্যাডমিন' : 'নাগরিক')),
            username: sessionUsername || '',
            citizenId: sessionCitizenId || null
        }));
        return;
    }

    // 4. API: Public Live Stats Count
    if (pathname === '/api/stats' && req.method === 'GET') {
        if (db.isDatabaseEnabled()) {
            db.getCitizenCount()
                .then((count) => sendJson(res, 200, { count }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readDataFile((err, citizens) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
            } else {
                sendJson(res, 200, { count: citizens.length });
            }
        });
        return;
    }

    // 4b. API: Public Read-Only Voter List (strictly PDF voter-list fields, NO private PII)
    if (pathname === '/api/public/voters' && req.method === 'GET') {
        if (db.isDatabaseEnabled()) {
            db.getPublicVoters()
                .then((publicList) => sendJson(res, 200, publicList, { 'Cache-Control': 'no-cache' }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readDataFile((err, citizens) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            const publicList = (Array.isArray(citizens) ? citizens : [])
                .filter(c => c.approved !== false)
                .map(c => ({
                    id: c.id || '',
                    serialNo: c.serialNo || '',
                    voterNo: c.voterNo || '',
                    voterAreaCode: c.voterAreaCode || '',
                    voterAreaName: c.voterAreaName || '',
                    ward: c.ward || '',
                    gender: c.gender || '',
                    nameBn: c.nameBn || '',
                    nameEn: c.nameEn || '',
                    fatherName: c.fatherName || '',
                    motherName: c.motherName || '',
                    occupation: c.occupation || '',
                    dob: c.dob || '',
                    address: c.address || '',
                    village: c.village || '',
                    approved: true
                }));
            sendJson(res, 200, publicList, { 'Cache-Control': 'no-cache' });
        });
        return;
    }

    // 5. API: Specific Citizen Profile Detail
    if (pathname === '/api/citizen/profile' && req.method === 'GET') {
        const id = parsedUrl.searchParams.get('id');
        if (!id) {
            sendJson(res, 400, { error: "ID missing" });
            return;
        }

        const isAuthorized = (isPanelUser || (sessionRole === 'citizen' && sessionCitizenId === id));
        if (!isAuthorized) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }

        if (db.isDatabaseEnabled()) {
            db.getCitizenById(id)
                .then((citizen) => {
                    if (citizen) sendJson(res, 200, citizen);
                    else sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি" });
                })
                .catch((err) => sendDbError(res, err));
            return;
        }

        readDataFile((err, citizens) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            const citizen = citizens.find(c => c.id === id);
            if (citizen) {
                const safe = { ...citizen };
                delete safe.password;
                delete safe.passwordHash;
                sendJson(res, 200, safe);
            } else {
                sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি" });
            }
        });
        return;
    }

    // 6. API: Get all citizens (Admin & Co-Admin/Staff only)
    if (pathname === '/api/citizens' && req.method === 'GET') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }

        if (db.isDatabaseEnabled()) {
            db.getCitizens()
                .then((data) => sendJson(res, 200, data))
                .catch((err) => sendDbError(res, err));
            return;
        }

        readDataFile((err, data) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
            } else {
                sendJson(res, 200, data.map((c) => {
                    const safe = { ...c };
                    delete safe.password;
                    delete safe.passwordHash;
                    return safe;
                }));
            }
        });
        return;
    }

    // 6b. API: Approve all pending citizens at once (Admin only)
    if (pathname === '/api/citizens/approve-all' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: "শুধুমাত্র অ্যাডমিন সব তথ্য অনুমোদন করতে পারবেন।" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }
        if (db.isDatabaseEnabled()) {
            db.findUserIdBySessionUsername(sessionUsername)
                .catch(() => null)
                .then((approvedById) => db.approveAllCitizens(approvedById))
                .then((updatedCount) => sendJson(res, 200, { success: true, count: updatedCount }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readDataFile((err, existingData) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            let updatedCount = 0;
            const nextData = existingData.map((c) => {
                if (c.approved === false) {
                    updatedCount++;
                    return { ...c, approved: true };
                }
                return c;
            });
            writeDataFile(nextData, (wErr) => {
                if (wErr) sendJson(res, 500, { error: "Database save error" });
                else sendJson(res, 200, { success: true, count: updatedCount });
            });
        });
        return;
    }

    // 7. API: Save all citizens (Admin or Co-Admin/Staff)
    if (pathname === '/api/citizens' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }

        (async () => {
            try {
                const incomingData = await readJsonBody(req, 10 * 1024 * 1024);
                if (!Array.isArray(incomingData)) {
                    sendJson(res, 400, { error: "Invalid data format" });
                    return;
                }

                const prepareCitizens = (existingData) => incomingData.map((rawCitizen) => {
                    const citizen = { ...rawCitizen };
                    const existing = existingData.find(c => c.id === citizen.id);

                    if (isCoAdmin) {
                        if (existing && existing.role) citizen.role = existing.role;
                        else delete citizen.role;

                        if (!existing) {
                            citizen.approved = false;
                        } else {
                            let hasChanged = false;
                            for (const key in citizen) {
                                if (key !== 'approved' && citizen[key] !== existing[key]) {
                                    hasChanged = true;
                                    break;
                                }
                            }
                            citizen.approved = (hasChanged || !existing.approved) ? false : true;
                        }
                    } else if (isAdmin) {
                        if (citizen.approved === undefined) {
                            citizen.approved = true;
                        }
                    }
                    return citizen;
                });

                if (db.isDatabaseEnabled()) {
                    const existingData = await db.getCitizens();
                    const finalData = prepareCitizens(existingData);
                    const count = await db.syncCitizens(finalData);
                    sendJson(res, 200, { success: true, count });
                    return;
                }

                readDataFile((err, existingData) => {
                    const prev = err ? [] : existingData;
                    const finalData = prepareCitizens(prev);
                    writeDataFile(finalData, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: "Database save error" });
                        } else {
                            sendJson(res, 200, { success: true, count: finalData.length });
                        }
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: "Invalid JSON" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 8. API: Send Bulk SMS to Citizens
    if (pathname === '/api/send-sms' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }

        (async () => {
            try {
                const { messageTemplate } = await readJsonBody(req, 256 * 1024);
                if (!messageTemplate) {
                    sendJson(res, 400, { error: "Message template is required" });
                    return;
                }

                const buildSmsLogs = (citizens) => {
                    const activeCitizens = citizens.filter(c => c.mobile && c.approved !== false);
                    const timestamp = new Date().toISOString();
                    return activeCitizens.map(citizen => ({
                        id: `sms-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
                        citizenId: citizen.id,
                        ward: citizen.ward || '',
                        recipientName: citizen.nameBn || citizen.nameEn || 'নাগরিক',
                        mobile: citizen.mobile,
                        message: String(messageTemplate).replace(/{name}/g, citizen.nameBn || citizen.nameEn || ''),
                        status: "Sent",
                        timestamp
                    }));
                };

                if (db.isDatabaseEnabled()) {
                    const citizens = await db.getCitizens();
                    const newLogs = buildSmsLogs(citizens);
                    await db.insertSmsLogs(newLogs);
                    sendJson(res, 200, { success: true, count: newLogs.length, logs: newLogs });
                    return;
                }

                readDataFile((err, citizens) => {
                    if (err) {
                        sendJson(res, 500, { error: "Database error reading citizens" });
                        return;
                    }
                    const newLogs = buildSmsLogs(citizens);
                    readSMSLogsFile((lErr, existingLogs) => {
                        const prevLogs = lErr ? [] : existingLogs;
                        const updatedLogs = [...newLogs, ...prevLogs];
                        writeSMSLogsFile(updatedLogs, (wErr) => {
                            if (wErr) {
                                sendJson(res, 500, { error: "Database save error for SMS logs" });
                            } else {
                                sendJson(res, 200, { success: true, count: newLogs.length, logs: newLogs });
                            }
                        });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: "Invalid JSON" });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 9. API: Get SMS Logs
    if (pathname === '/api/sms-logs' && req.method === 'GET') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }

        if (db.isDatabaseEnabled()) {
            db.getSmsLogs()
                .then((logs) => sendJson(res, 200, logs))
                .catch((err) => sendDbError(res, err));
            return;
        }

        readSMSLogsFile((err, logs) => {
            if (err) {
                sendJson(res, 500, { error: "Database error reading logs" });
            } else {
                sendJson(res, 200, logs);
            }
        });
        return;
    }

    // Clean URLs & Legacy .html Redirects (keeps query strings intact)
    const frontendDir = path.join(__dirname, '..', 'frontend');
    const rootDir = path.join(__dirname, '..');
    const backendDir = __dirname;
    const querySuffix = parsedUrl.search || '';

    const LEGACY_REDIRECTS = {
        '/index.html': '/',
        '/login.html': '/login',
        '/frontend/login.html': '/login',
        '/admin_login.html': '/login',
        '/frontend/admin_login.html': '/login',
        '/dashboard.html': '/dashboard',
        '/frontend/dashboard.html': '/dashboard',
        '/citizen_list.html': '/citizens',
        '/frontend/citizen_list.html': '/citizens',
        '/send_sms.html': '/sms',
        '/frontend/send_sms.html': '/sms',
        '/admin_profile.html': '/admin',
        '/frontend/admin_profile.html': '/admin',
        '/profile.html': '/profile',
        '/frontend/profile.html': '/profile'
    };

    if (Object.prototype.hasOwnProperty.call(LEGACY_REDIRECTS, pathname)) {
        res.writeHead(301, { 'Location': `${LEGACY_REDIRECTS[pathname]}${querySuffix}` });
        res.end();
        return;
    }

    // Normalize trailing slash on non-root routes
    const normalizedPath = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;

    // Protected Panel Clean Routes
    const PANEL_ROUTES = {
        '/dashboard': 'dashboard.html',
        '/citizens': 'citizen_list.html',
        '/sms': 'send_sms.html',
        '/admin': 'admin_profile.html'
    };

    if (Object.prototype.hasOwnProperty.call(PANEL_ROUTES, normalizedPath)) {
        if (!isPanelUser) {
            res.writeHead(302, { 'Location': '/login' });
            res.end();
            return;
        }
        if (normalizedPath === '/admin' && !isAdmin) {
            res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1>অনাধিকার প্রবেশ নিষিদ্ধ</h1><p>শুধুমাত্র অ্যাডমিন এই পেজটি অ্যাক্সেস করতে পারেন।</p>');
            return;
        }
        const fullPath = path.join(backendDir, PANEL_ROUTES[normalizedPath]);
        fs.readFile(fullPath, (err, content) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('পেজটি পাওয়া যায়নি');
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
                res.end(content);
            }
        });
        return;
    }

    // Protected Profile Clean Route (only accessible when logged in)
    if (normalizedPath === '/profile') {
        if (!sessionRole) {
            res.writeHead(302, { 'Location': '/login' });
            res.end();
            return;
        }
        const fullPath = path.join(frontendDir, 'profile.html');
        fs.readFile(fullPath, (err, content) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('পেজটি পাওয়া যায়নি');
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
                res.end(content);
            }
        });
        return;
    }

    // Public Clean Routes
    const PUBLIC_ROUTES = {
        '/': path.join(rootDir, 'index.html'),
        '/login': path.join(frontendDir, 'login.html'),
        '/voters': path.join(frontendDir, 'voters.html'),
        '/voter-list': path.join(frontendDir, 'voters.html')
    };

    if (Object.prototype.hasOwnProperty.call(PUBLIC_ROUTES, normalizedPath)) {
        fs.readFile(PUBLIC_ROUTES[normalizedPath], (err, content) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('পেজটি পাওয়া যায়নি');
            } else {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
                res.end(content);
            }
        });
        return;
    }

    // Static Assets (CSS, JS, images, etc.)
    let mappedPath = normalizedPath;
    if (normalizedPath.startsWith('/frontend/')) {
        mappedPath = normalizedPath.substring(9);
    }

    const extname = path.extname(mappedPath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';
    const fullPath = path.join(frontendDir, mappedPath);

    // Prevent directory traversal attacks
    const resolvedPath = path.resolve(fullPath);
    const isAllowed = resolvedPath.startsWith(path.resolve(frontendDir) + path.sep);
    if (!isAllowed) {
        res.writeHead(403);
        res.end('Access Denied');
        return;
    }

    fs.readFile(fullPath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('ফাইলটি পাওয়া যায়নি');
            } else {
                res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end(`সার্ভার ত্রুটি: ${err.code}`);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
            res.end(content);
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    const mode = db.isDatabaseEnabled() ? 'Neon PostgreSQL' : 'Local JSON fallback (DATABASE_URL not set)';
    console.log(`Server is running at http://0.0.0.0:${PORT} [storage: ${mode}]`);
});
