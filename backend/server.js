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

const ACCESS_REQUESTS_FILE = path.join(__dirname, 'access_requests.json');

function toAsciiDigitsLocal(str) {
    const bn = '০১২৩৪৫৬৭৮৯';
    return String(str || '').replace(/[০-৯]/g, (d) => String(bn.indexOf(d)));
}

function writeAccessRequestsFile(list, callback) {
    fs.writeFile(ACCESS_REQUESTS_FILE, JSON.stringify(list, null, 4), 'utf8', callback);
}

function readAccessRequestsFile(callback) {
    fs.exists(ACCESS_REQUESTS_FILE, (exists) => {
        if (!exists) {
            writeAccessRequestsFile([], (err) => {
                if (err) return callback(err, null);
                callback(null, []);
            });
        } else {
            fs.readFile(ACCESS_REQUESTS_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    const parsed = JSON.parse(content);
                    callback(null, Array.isArray(parsed) ? parsed : []);
                } catch (e) {
                    callback(null, []);
                }
            });
        }
    });
}

function validateAccessRequestInput(payload) {
    const rawMobile = toAsciiDigitsLocal(payload && payload.mobile).replace(/[\s\-()]/g, '');
    const email = String((payload && payload.email) || '').trim().toLowerCase();
    const rawNid = toAsciiDigitsLocal(payload && payload.nid).replace(/[\s\-]/g, '');

    if (!rawMobile || !/^\+?\d{10,15}$/.test(rawMobile)) {
        return { error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' };
    }
    if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { error: 'সঠিক Gmail / ইমেইল ঠিকানা লিখুন।' };
    }
    if (!rawNid || !/^\d{8,20}$/.test(rawNid)) {
        return { error: 'সঠিক জাতীয় পরিচয়পত্র (NID) নম্বর দিন।' };
    }
    return { mobile: rawMobile, email, nid: rawNid };
}

const LEADERSHIP_MESSAGES_FILE = path.join(__dirname, 'leadership_messages.json');
const SITE_SETTINGS_FILE = path.join(__dirname, 'site_settings.json');

function readSiteSettingsFile(callback) {
    fs.exists(SITE_SETTINGS_FILE, (exists) => {
        if (!exists) {
            return callback(null, { leadershipSectionEnabled: true });
        }
        fs.readFile(SITE_SETTINGS_FILE, 'utf8', (err, content) => {
            if (err) return callback(null, { leadershipSectionEnabled: true });
            try {
                const parsed = JSON.parse(content);
                callback(null, {
                    leadershipSectionEnabled: !(parsed && parsed.leadershipSectionEnabled === false)
                });
            } catch (e) {
                callback(null, { leadershipSectionEnabled: true });
            }
        });
    });
}

function writeSiteSettingsFile(settings, callback) {
    fs.writeFile(SITE_SETTINGS_FILE, JSON.stringify(settings, null, 4), 'utf8', callback);
}

const CERT_SETTINGS_FILE = path.join(__dirname, 'certificate_settings.json');
const CERT_APPS_FILE = path.join(__dirname, 'certificate_applications.json');

function readCertSettingsFile() {
    try {
        if (!fs.existsSync(CERT_SETTINGS_FILE)) {
            const templates = db.sanitizeTemplatesMap(null, null);
            return { ...db.DEFAULT_CERTIFICATE_SETTINGS, template: templates.citizenship, templates, updatedAt: null };
        }
        const parsed = JSON.parse(fs.readFileSync(CERT_SETTINGS_FILE, 'utf8'));
        const templates = db.sanitizeTemplatesMap(parsed && parsed.templates, parsed && parsed.template);
        return {
            chairmanName: (parsed && parsed.chairmanName) || db.DEFAULT_CERTIFICATE_SETTINGS.chairmanName,
            chairmanQualification: (parsed && parsed.chairmanQualification) ?? db.DEFAULT_CERTIFICATE_SETTINGS.chairmanQualification,
            chairmanTitle: (parsed && parsed.chairmanTitle) || db.DEFAULT_CERTIFICATE_SETTINGS.chairmanTitle,
            chairmanUnionLine: (parsed && parsed.chairmanUnionLine) ?? db.DEFAULT_CERTIFICATE_SETTINGS.chairmanUnionLine,
            chairmanMobile: (parsed && parsed.chairmanMobile) ?? db.DEFAULT_CERTIFICATE_SETTINGS.chairmanMobile,
            chairmanEmail: (parsed && parsed.chairmanEmail) ?? db.DEFAULT_CERTIFICATE_SETTINGS.chairmanEmail,
            signatureDataUrl: (parsed && parsed.signatureDataUrl) || '',
            template: templates.citizenship,
            templates,
            updatedAt: (parsed && parsed.updatedAt) || null
        };
    } catch (e) {
        const templates = db.sanitizeTemplatesMap(null, null);
        return { ...db.DEFAULT_CERTIFICATE_SETTINGS, template: templates.citizenship, templates, updatedAt: null };
    }
}

function writeCertSettingsFile(settings) {
    fs.writeFileSync(CERT_SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
}

function readCertAppsFile() {
    try {
        if (!fs.existsSync(CERT_APPS_FILE)) return [];
        const parsed = JSON.parse(fs.readFileSync(CERT_APPS_FILE, 'utf8'));
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function writeCertAppsFile(list) {
    fs.writeFileSync(CERT_APPS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function sanitizeCertApplicationInput(body) {
    const clean = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
    const certType = db.normalizeCertType(body && body.certType);
    const certSubtype = db.normalizeCertSubtype(certType, body && body.certSubtype);
    const extraFields = db.sanitizeExtraFields(body && body.extraFields);
    const applicantName = clean(body && body.applicantName, 120);
    const fatherOrHusband = clean(body && body.fatherOrHusband, 120);
    const motherName = clean(body && body.motherName, 120);
    const village = clean(body && body.village, 120);
    const holdingNo = clean(body && body.holdingNo, 60);
    const ward = clean(body && body.ward, 20);
    const postOffice = clean(body && body.postOffice, 120);
    const mobile = clean(body && body.mobile, 30);
    const nidOrBirthReg = clean(body && body.nidOrBirthReg, 40);
    const dob = clean(body && body.dob, 30);
    const mobileNorm = db.normalizeMobileDigits(mobile);

    if (!applicantName || !fatherOrHusband || !motherName || !village || !ward || !postOffice || !mobile) {
        return { error: 'অনুগ্রহ করে সকল আবশ্যক তথ্য পূরণ করুন।' };
    }
    if (mobileNorm.length < 10 || mobileNorm.length > 14) {
        return { error: 'সঠিক মোবাইল নম্বর প্রদান করুন (যেমন: 017XXXXXXXX)।' };
    }
    return {
        data: { certType, certSubtype, extraFields, applicantName, fatherOrHusband, motherName, village, holdingNo, ward, postOffice, mobile, mobileNorm, nidOrBirthReg, dob }
    };
}

function stripAppForPublic(app) {
    if (!app) return null;
    const isApproved = app.status === 'approved';
    const certType = db.normalizeCertType(app.certType);
    const certSubtype = db.normalizeCertSubtype(certType, app.certSubtype);
    const out = {
        id: app.id,
        trackingCode: app.trackingCode,
        certType,
        certSubtype,
        extraFields: db.sanitizeExtraFields(app.extraFields),
        serialNo: app.serialNo || '',
        status: app.status || 'pending',
        applicantName: app.applicantName || '',
        fatherOrHusband: app.fatherOrHusband || '',
        motherName: app.motherName || '',
        village: app.village || '',
        holdingNo: app.holdingNo || '',
        ward: app.ward || '',
        postOffice: app.postOffice || '',
        mobile: app.mobile || '',
        nidOrBirthReg: app.nidOrBirthReg || '',
        dob: app.dob || '',
        rejectReason: app.rejectReason || '',
        approvedAt: app.approvedAt || null,
        createdAt: app.createdAt || null,
        updatedAt: app.updatedAt || null
    };
    if (isApproved) {
        out.chairmanName = app.chairmanName || '';
        out.chairmanQualification = app.chairmanQualification || '';
        out.chairmanTitle = app.chairmanTitle || '';
        out.chairmanUnionLine = app.chairmanUnionLine || '';
        out.chairmanMobile = app.chairmanMobile || '';
        out.chairmanEmail = app.chairmanEmail || '';
        out.chairmanSignature = app.chairmanSignature || '';
        out.templateSnapshot = app.templateSnapshot
            ? db.sanitizeCertificateTemplate(app.templateSnapshot, db.DEFAULT_CERTIFICATE_TEMPLATES[certType])
            : null;
    }
    return out;
}

function writeLeadershipFile(list, callback) {
    fs.writeFile(LEADERSHIP_MESSAGES_FILE, JSON.stringify(list, null, 4), 'utf8', callback);
}

function readLeadershipFile(callback) {
    fs.exists(LEADERSHIP_MESSAGES_FILE, (exists) => {
        if (!exists) {
            const defaults = db.DEFAULT_LEADERSHIP_MESSAGES.map((m) => ({
                ...m,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            }));
            writeLeadershipFile(defaults, (err) => {
                if (err) return callback(err, null);
                callback(null, defaults);
            });
        } else {
            fs.readFile(LEADERSHIP_MESSAGES_FILE, 'utf8', (err, content) => {
                if (err) return callback(err, null);
                try {
                    const parsed = JSON.parse(content);
                    callback(null, Array.isArray(parsed) ? parsed : []);
                } catch (e) {
                    callback(null, []);
                }
            });
        }
    });
}

function safeLeadershipPhotoUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
        if (trimmed.length > 650 * 1024) return null;
        return trimmed;
    }
    if (/^https?:\/\//i.test(trimmed) || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
        if (trimmed.length > 2000) return null;
        return trimmed;
    }
    return null;
}

function validateLeadershipInput(payload) {
    const name = String((payload && payload.name) || '').trim();
    const designation = String((payload && payload.designation) || '').trim();
    const message = String((payload && payload.message) || '').trim();
    const footerLabel = String((payload && payload.footerLabel) || 'ইউনিয়ন পরিষদ সচিবালয়').trim() || 'ইউনিয়ন পরিষদ সচিবালয়';
    const rawPhoto = payload && payload.photoUrl !== undefined ? String(payload.photoUrl || '') : '';
    const safePhoto = safeLeadershipPhotoUrl(rawPhoto);
    const sortOrderRaw = Number(payload && payload.sortOrder);
    const sortOrder = Number.isFinite(sortOrderRaw) ? Math.max(0, Math.min(999, Math.round(sortOrderRaw))) : 1;

    if (!name || name.length > 120) {
        return { error: 'সঠিক নাম লিখুন (সর্বোচ্চ ১২০ অক্ষর)।' };
    }
    if (!designation || designation.length > 160) {
        return { error: 'সঠিক পদবি লিখুন (সর্বোচ্চ ১৬০ অক্ষর)।' };
    }
    if (!message || message.length > 1200) {
        return { error: 'সঠিক বাণী লিখুন (সর্বোচ্চ ১২০০ অক্ষর)।' };
    }
    if (footerLabel.length > 120) {
        return { error: 'নিচের পরিচয়ের লেখা সর্বোচ্চ ১২০ অক্ষর হতে পারে।' };
    }
    if (safePhoto === null) {
        return { error: 'অবৈধ ছবি বা ছবির আকার অনেক বড় (সর্বোচ্চ ৬০০ KB JPG/PNG/WebP)।' };
    }
    return { name, designation, message, footerLabel, photoUrl: safePhoto, sortOrder };
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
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

    // 2. API: Public Admin Access Request Submission
    if (pathname === '/api/access-requests' && req.method === 'POST') {
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 16 * 1024);
                const validated = validateAccessRequestInput(payload);
                if (validated.error) {
                    sendJson(res, 400, { error: validated.error });
                    return;
                }

                if (db.isDatabaseEnabled()) {
                    const created = await db.createAccessRequest(validated);
                    sendJson(res, 201, {
                        success: true,
                        message: 'আপনার আবেদনটি সফলভাবে জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন দিলে Google দিয়ে লগইন করতে পারবেন।',
                        request: created
                    });
                    return;
                }

                readAccessRequestsFile((rErr, list) => {
                    const current = (!rErr && Array.isArray(list)) ? list : [];
                    const dup = current.find(r => r.email && r.email.toLowerCase() === validated.email && r.status === 'pending');
                    if (dup) {
                        sendJson(res, 409, { error: 'এই জিমেইল দিয়ে ইতোমধ্যে একটি আবেদন অপেক্ষমান রয়েছে। অনুগ্রহ করে অ্যাডমিনের অনুমোদনের অপেক্ষা করুন।' });
                        return;
                    }
                    const created = {
                        id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        mobile: validated.mobile,
                        email: validated.email,
                        nid: validated.nid,
                        status: 'pending',
                        assignedRole: null,
                        reviewedBy: null,
                        reviewedAt: null,
                        createdAt: new Date().toISOString()
                    };
                    current.unshift(created);
                    writeAccessRequestsFile(current, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'আবেদন সংরক্ষণ করা যায়নি।' });
                            return;
                        }
                        sendJson(res, 201, {
                            success: true,
                            message: 'আপনার আবেদনটি সফলভাবে জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন দিলে Google দিয়ে লগইন করতে পারবেন।',
                            request: created
                        });
                    });
                });
            } catch (e) {
                if (e && e.statusCode === 409) {
                    sendJson(res, 409, { error: e.message });
                } else if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'Invalid JSON' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 2b. API: List Admin Access Requests (Admin only)
    if (pathname === '/api/access-requests' && req.method === 'GET') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        if (db.isDatabaseEnabled()) {
            db.getAccessRequests()
                .then((list) => sendJson(res, 200, list))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readAccessRequestsFile((err, list) => {
            if (err) {
                sendJson(res, 500, { error: 'Database error' });
                return;
            }
            const sorted = [...list].sort((a, b) => {
                const aPend = a.status === 'pending' ? 0 : 1;
                const bPend = b.status === 'pending' ? 0 : 1;
                if (aPend !== bPend) return aPend - bPend;
                return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
            });
            sendJson(res, 200, sorted);
        });
        return;
    }

    // 2c. API: Approve or Reject Admin Access Request (Admin only)
    if ((pathname === '/api/access-requests/approve' || pathname === '/api/access-requests/reject') && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        const action = pathname.endsWith('/approve') ? 'approve' : 'reject';
        (async () => {
            try {
                const payload = await readJsonBody(req, 16 * 1024);
                const id = String((payload && payload.id) || '').trim();
                const role = payload && payload.role === 'admin' ? 'admin' : 'co_admin';
                if (!id) {
                    sendJson(res, 400, { error: 'আবেদনের আইডি পাওয়া যায়নি।' });
                    return;
                }

                if (db.isDatabaseEnabled()) {
                    const result = await db.reviewAccessRequest({
                        id,
                        action,
                        role,
                        reviewedBy: sessionUsername || sessionName || 'admin'
                    });
                    if (!result) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, {
                        success: true,
                        action,
                        request: result.request,
                        user: result.invitedUser ? sanitizeUserForClient(result.invitedUser) : null
                    });
                    return;
                }

                readAccessRequestsFile((rErr, list) => {
                    const current = (!rErr && Array.isArray(list)) ? list : [];
                    const target = current.find(r => r.id === id);
                    if (!target) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    target.status = action === 'approve' ? 'approved' : 'rejected';
                    target.assignedRole = action === 'approve' ? role : null;
                    target.reviewedBy = sessionUsername || sessionName || 'admin';
                    target.reviewedAt = new Date().toISOString();

                    writeAccessRequestsFile(current, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'তথ্য সংরক্ষণ করা যায়নি।' });
                            return;
                        }
                        if (action !== 'approve') {
                            sendJson(res, 200, { success: true, action, request: target, user: null });
                            return;
                        }
                        readUsersFile((uErr, users) => {
                            const userList = (!uErr && Array.isArray(users)) ? users : [];
                            const email = String(target.email || '').trim().toLowerCase();
                            let existing = userList.find(u =>
                                (u.email && u.email.toLowerCase() === email) ||
                                (u.username && u.username.toLowerCase() === email)
                            );
                            if (existing) {
                                existing.email = email;
                                existing.role = role;
                                if (!existing.mobile && target.mobile) existing.mobile = target.mobile;
                            } else {
                                existing = {
                                    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                    username: email,
                                    email,
                                    name: email.split('@')[0],
                                    mobile: target.mobile || '',
                                    role,
                                    needsSetup: true,
                                    inviteStatus: 'pending',
                                    invitedBy: sessionUsername || 'admin',
                                    invitedAt: new Date().toISOString()
                                };
                                userList.push(existing);
                            }
                            writeUsersFile(userList, (uwErr) => {
                                if (uwErr) {
                                    sendJson(res, 500, { error: 'ইউজার তালিকায় যোগ করা যায়নি।' });
                                    return;
                                }
                                sendJson(res, 200, {
                                    success: true,
                                    action,
                                    request: target,
                                    user: sanitizeUserForClient(existing)
                                });
                            });
                        });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: 'Invalid JSON' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 2c-ii. API: Site Settings (Public GET, Admin-only POST)
    if (pathname === '/api/site-settings' && req.method === 'GET') {
        if (db.isDatabaseEnabled()) {
            db.getSiteSettings()
                .then((settings) => sendJson(res, 200, settings, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readSiteSettingsFile((err, settings) => {
            const val = settings && typeof settings === 'object' ? settings : {};
            sendJson(res, 200, {
                leadershipSectionEnabled: val.leadershipSectionEnabled !== false,
                honorRoll: db.sanitizeHonorRoll(val.honorRoll)
            }, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' });
        });
        return;
    }

    if (pathname === '/api/site-settings' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন সেটিংস পরিবর্তন করতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 128 * 1024);
                const hasLeadership = payload && typeof payload.leadershipSectionEnabled === 'boolean';
                const hasHonorRoll = payload && payload.honorRoll && typeof payload.honorRoll === 'object';
                if (!hasLeadership && !hasHonorRoll) {
                    sendJson(res, 400, { error: 'সঠিক সেটিংস তথ্য প্রদান করুন।' });
                    return;
                }
                const patch = {};
                if (hasLeadership) patch.leadershipSectionEnabled = payload.leadershipSectionEnabled;
                if (hasHonorRoll) patch.honorRoll = db.sanitizeHonorRoll(payload.honorRoll);
                if (db.isDatabaseEnabled()) {
                    const updated = await db.updateSiteSettings(patch);
                    sendJson(res, 200, { success: true, settings: updated });
                    return;
                }
                readSiteSettingsFile((rErr, existing) => {
                    const cur = existing && typeof existing === 'object' ? existing : {};
                    const next = {
                        leadershipSectionEnabled: hasLeadership
                            ? patch.leadershipSectionEnabled
                            : (cur.leadershipSectionEnabled !== false),
                        honorRoll: hasHonorRoll
                            ? patch.honorRoll
                            : db.sanitizeHonorRoll(cur.honorRoll)
                    };
                    writeSiteSettingsFile(next, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'সেটিংস সংরক্ষণ করা যায়নি।' });
                            return;
                        }
                        sendJson(res, 200, { success: true, settings: next });
                    });
                });
            } catch (err) {
                if (err && err.message === 'Payload too large') {
                    sendJson(res, 413, { error: 'অনুরোধের আকার অনেক বড়।' });
                } else if (err && err.message === 'Invalid JSON') {
                    sendJson(res, 400, { error: 'অবৈধ তথ্য ফরম্যাট।' });
                } else {
                    sendDbError(res, err);
                }
            }
        })();
        return;
    }

    // 2d. API: Leadership / Chairman Messages (Public GET, Admin-only Create/Update/Delete)
    if (pathname === '/api/leadership-messages' && req.method === 'GET') {
        if (db.isDatabaseEnabled()) {
            db.getLeadershipMessages()
                .then((list) => sendJson(res, 200, list, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readLeadershipFile((err, list) => {
            if (err) {
                sendJson(res, 500, { error: 'বাণী লোড করতে সমস্যা হয়েছে।' });
                return;
            }
            const sorted = [...list].sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));
            sendJson(res, 200, sorted, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' });
        });
        return;
    }

    if (pathname === '/api/leadership-messages' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন নতুন বাণী যোগ করতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 1024 * 1024);
                const validated = validateLeadershipInput(payload);
                if (validated.error) {
                    sendJson(res, 400, { error: validated.error });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const created = await db.createLeadershipMessage(validated);
                    sendJson(res, 201, { success: true, item: created });
                    return;
                }
                readLeadershipFile((rErr, list) => {
                    const current = (!rErr && Array.isArray(list)) ? list : [];
                    const now = new Date().toISOString();
                    const created = {
                        id: `lead-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                        ...validated,
                        createdAt: now,
                        updatedAt: now
                    };
                    current.push(created);
                    writeLeadershipFile(current, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'বাণী সংরক্ষণ করা যায়নি।' });
                            return;
                        }
                        sendJson(res, 201, { success: true, item: created });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'অবৈধ ডেটা বা ছবির আকার বেশি বড়।' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    if (pathname === '/api/leadership-messages/update' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন বাণী সম্পাদনা করতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 1024 * 1024);
                const id = String((payload && payload.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: 'বাণীর আইডি পাওয়া যায়নি।' });
                    return;
                }
                const validated = validateLeadershipInput(payload);
                if (validated.error) {
                    sendJson(res, 400, { error: validated.error });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const updated = await db.updateLeadershipMessage({ id, ...validated });
                    if (!updated) {
                        sendJson(res, 404, { error: 'বাণীটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true, item: updated });
                    return;
                }
                readLeadershipFile((rErr, list) => {
                    const current = (!rErr && Array.isArray(list)) ? list : [];
                    const idx = current.findIndex((item) => item.id === id);
                    if (idx === -1) {
                        sendJson(res, 404, { error: 'বাণীটি পাওয়া যায়নি।' });
                        return;
                    }
                    current[idx] = {
                        ...current[idx],
                        ...validated,
                        id,
                        updatedAt: new Date().toISOString()
                    };
                    writeLeadershipFile(current, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'বাণী হালনাগাদ করা যায়নি।' });
                            return;
                        }
                        sendJson(res, 200, { success: true, item: current[idx] });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'অবৈধ ডেটা বা ছবির আকার বেশি বড়।' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    if (pathname === '/api/leadership-messages/delete' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন বাণী মুছতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 16 * 1024);
                const id = String((payload && payload.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: 'বাণীর আইডি পাওয়া যায়নি।' });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const deleted = await db.deleteLeadershipMessage(id);
                    if (!deleted) {
                        sendJson(res, 404, { error: 'বাণীটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true });
                    return;
                }
                readLeadershipFile((rErr, list) => {
                    const current = (!rErr && Array.isArray(list)) ? list : [];
                    const next = current.filter((item) => item.id !== id);
                    if (next.length === current.length) {
                        sendJson(res, 404, { error: 'বাণীটি পাওয়া যায়নি।' });
                        return;
                    }
                    writeLeadershipFile(next, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: 'বাণী মুছা যায়নি।' });
                            return;
                        }
                        sendJson(res, 200, { success: true });
                    });
                });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, 400, { error: 'Invalid JSON' });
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

    // 4b. API: Public Voter Area Summary (counts only — NO personal data)
    if (pathname === '/api/public/voter-areas' && req.method === 'GET') {
        if (db.isDatabaseEnabled()) {
            db.getPublicVoterAreas()
                .then((summary) => sendJson(res, 200, summary, { 'Cache-Control': 'public, max-age=60' }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readDataFile((err, citizens) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            const map = new Map();
            let totalVoters = 0;
            for (const c of (Array.isArray(citizens) ? citizens : [])) {
                if (c.approved === false) continue;
                totalVoters++;
                const code = String(c.voterAreaCode || '').trim() || '—';
                const name = String(c.voterAreaName || c.village || '').trim() || 'অনির্ধারিত এলাকা';
                const gender = String(c.gender || '').trim() || 'সাধারণ';
                const ward = String(c.ward || '').trim();
                const key = `${code}||${name}||${gender}||${ward}`;
                if (!map.has(key)) {
                    map.set(key, { code, name, gender, ward, count: 0 });
                }
                map.get(key).count += 1;
            }
            const areas = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'bn'));
            sendJson(res, 200, { totalVoters, areas }, { 'Cache-Control': 'no-cache' });
        });
        return;
    }

    // 4c. API: Public Bounded Voter Search (requires >=2 char name, hard-capped at 20 closest matches)
    if (pathname === '/api/public/voters/search' && req.method === 'GET') {
        const name = String(parsedUrl.searchParams.get('name') || '').trim();
        const ward = String(parsedUrl.searchParams.get('ward') || '').trim();
        const gender = String(parsedUrl.searchParams.get('gender') || '').trim();
        if (db.isDatabaseEnabled()) {
            db.searchPublicVoters({ name, ward, gender })
                .then((result) => sendJson(res, 200, result, { 'Cache-Control': 'no-store' }))
                .catch((err) => sendDbError(res, err));
            return;
        }
        readDataFile((err, citizens) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            const normalizeName = (s) => String(s || '').toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[.:ঃ,।'"`\-]/g, ' ').replace(/\s+/g, ' ').trim();
            const stripHon = (s) => normalizeName(s).replace(/^(মোছা|মো|মুহাম্মদ|মুহাম্মাদ|মোহাম্মদ|মোহাম্মাদ|md|mst|mohammad|muhammad)\s+/g, '').trim();
            const toEn = (s) => String(s || '').replace(/[০-৯]/g, (c) => ({ '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' }[c] || c));
            const rawQ = name.toLowerCase();
            const normQ = normalizeName(name);
            const coreQ = stripHon(name);
            if (normQ.replace(/\s+/g, '').length < 2) {
                sendJson(res, 200, { items: [], limited: false, minLength: 2 }, { 'Cache-Control': 'no-store' });
                return;
            }
            const qTokens = (coreQ || normQ).split(/\s+/).filter(Boolean);
            const ranked = [];
            for (const c of (Array.isArray(citizens) ? citizens : [])) {
                if (c.approved === false) continue;
                if (ward && toEn(c.ward) !== toEn(ward)) continue;
                if (gender && String(c.gender || '').trim() !== gender) continue;
                const normBn = normalizeName(c.nameBn);
                const normEn = normalizeName(c.nameEn);
                const coreBn = stripHon(c.nameBn);
                const coreEn = stripHon(c.nameEn);
                const combined = `${normBn} ${normEn}`.trim();
                const words = combined ? combined.split(/\s+/) : [];
                let score = -1;
                if (normBn === normQ || normEn === normQ || (coreQ && (coreBn === coreQ || coreEn === coreQ))) score = 0;
                else if (normBn.startsWith(normQ) || normEn.startsWith(normQ) || (coreQ && (coreBn.startsWith(coreQ) || coreEn.startsWith(coreQ)))) score = 1;
                else if (words.some((w) => w.startsWith(normQ) || (coreQ && w.startsWith(coreQ)))) score = 2;
                else if (combined.includes(normQ) || String(c.nameBn || '').toLowerCase().includes(rawQ) || (coreQ && (coreBn.includes(coreQ) || coreEn.includes(coreQ)))) score = 3;
                else if (qTokens.length > 0 && qTokens.every((t) => combined.includes(t))) score = 4;
                else if (qTokens.length > 1) {
                    const matched = qTokens.filter((t) => combined.includes(t)).length;
                    if (matched > 0) score = 5 + (qTokens.length - matched);
                }
                if (score >= 0) ranked.push({ c, score });
            }
            ranked.sort((a, b) => a.score - b.score || String(a.c.nameBn || '').length - String(b.c.nameBn || '').length);
            const limited = ranked.length > 20;
            const items = ranked.slice(0, 20).map(({ c }) => ({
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
                dob: c.dob || '',
                village: c.village || ''
            }));
            sendJson(res, 200, { items, limited, minLength: 2 }, { 'Cache-Control': 'no-store' });
        });
        return;
    }

    // 4d. Block full public voter list dump (privacy protection)
    if (pathname === '/api/public/voters' && req.method === 'GET') {
        sendJson(res, 403, { error: "পূর্ণাঙ্গ ভোটার তালিকা সর্বসাধারণের জন্য বন্ধ রয়েছে। নাম দিয়ে অনুসন্ধান করুন।" }, { 'Cache-Control': 'no-store' });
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

    // 6. API: Get all citizens (Admin & Co-Admin/Staff only; lightweight summary by default so 24k+ rows stay fast)
    if (pathname === '/api/citizens' && req.method === 'GET') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }

        const wantFull = parsedUrl.searchParams.get('full') === '1';
        const wantEnvelope = parsedUrl.searchParams.get('envelope') === '1';
        const limitParam = parsedUrl.searchParams.get('limit');
        const offsetParam = parsedUrl.searchParams.get('offset');
        const hasLimit = limitParam !== null && String(limitParam).trim() !== '';
        const safeLimit = hasLimit ? Math.max(1, Math.min(10000, parseInt(limitParam, 10) || 5000)) : null;
        const safeOffset = Math.max(0, parseInt(offsetParam || '0', 10) || 0);

        if (db.isDatabaseEnabled()) {
            const promise = wantFull
                ? db.getCitizensPaginated({ limit: safeLimit, offset: safeOffset })
                : db.getCitizensSummary({ limit: safeLimit, offset: safeOffset });
            promise
                .then((result) => sendJson(res, 200, wantEnvelope ? result : result.items, { 'Cache-Control': 'no-store' }))
                .catch((err) => sendDbError(res, err));
            return;
        }

        readDataFile((err, data) => {
            if (err) {
                sendJson(res, 500, { error: "Database error" });
                return;
            }
            const list = Array.isArray(data) ? data : [];
            const total = list.length;
            const sliced = safeLimit !== null ? list.slice(safeOffset, safeOffset + safeLimit) : list;
            const items = sliced.map((c) => {
                if (wantFull) {
                    const safe = { ...c };
                    delete safe.password;
                    delete safe.passwordHash;
                    return safe;
                }
                const out = { id: c.id, approved: c.approved !== false };
                const copyKeys = [
                    'serialNo', 'voterAreaCode', 'voterAreaName', 'voterNo', 'nid', 'smartNid',
                    'nameBn', 'nameEn', 'fatherName', 'motherName', 'dob', 'gender',
                    'bloodGroup', 'occupation', 'mobile', 'postOffice', 'ward', 'village', 'address'
                ];
                for (const k of copyKeys) {
                    if (c[k]) out[k] = c[k];
                }
                return out;
            });
            const payload = wantEnvelope
                ? {
                    items,
                    total,
                    offset: safeOffset,
                    limit: safeLimit !== null ? safeLimit : total,
                    hasMore: safeLimit !== null ? (safeOffset + items.length < total) : false
                }
                : items;
            sendJson(res, 200, payload, { 'Cache-Control': 'no-store' });
        });
        return;
    }

    // 6.0 API: Fast server-side citizen match for scanner (supports any of Name, Father, Mother, DOB, NID/Voter No)
    if (pathname === '/api/citizens/match' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: "অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }
        readJsonBody(req, 64 * 1024)
            .then(async (body) => {
                if (db.isDatabaseEnabled()) {
                    const matches = await db.matchCitizensForScan(body || {});
                    sendJson(res, 200, { matches }, { 'Cache-Control': 'no-store' });
                    return;
                }
                readDataFile((err, citizens) => {
                    if (err) {
                        sendJson(res, 500, { error: "Database error" });
                        return;
                    }
                    const bnToEn = (s) => String(s || '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
                    const norm = (s) => String(s || '').toLowerCase().replace(/^(মোঃ|মো\.|মোহাম্মদ|মুহাম্মদ|মোছাঃ|মোছা\.|md\.?|mst\.?|mohammad|muhammad)\s+/i, '').replace(/[.:ঃ,।'"`\-]/g, ' ').replace(/\s+/g, ' ').trim();
                    const toks = (s) => norm(s).split(' ').filter((t) => t.length >= 2);
                    const overlap = (qt, target) => {
                        if (!qt.length || !target) return 0;
                        const tn = norm(target);
                        if (!tn) return 0;
                        const tt = tn.split(' ').filter((x) => x.length >= 2);
                        return qt.filter((q) => tn.includes(q) || tt.some((t) => t.includes(q) || (q.length >= 4 && t.length >= 4 && q.slice(0, 4) === t.slice(0, 4)))).length / qt.length;
                    };
                    const input = body || {};
                    const qBn = norm(input.nameBn), qEn = norm(input.nameEn), qF = norm(input.fatherName), qM = norm(input.motherName);
                    const qBnT = toks(input.nameBn), qEnT = toks(input.nameEn), qFT = toks(input.fatherName), qMT = toks(input.motherName);
                    const qNid = bnToEn(input.nid || '').replace(/\D/g, '');
                    const qDob = bnToEn(input.dob || '').trim();
                    const provided = [Boolean(qBn || qEn), Boolean(qF), Boolean(qM), Boolean(qDob), Boolean(qNid.length >= 6)].filter(Boolean).length;
                    if (!provided) {
                        sendJson(res, 200, { matches: [] }, { 'Cache-Control': 'no-store' });
                        return;
                    }
                    const scored = [];
                    for (const c of (Array.isArray(citizens) ? citizens : [])) {
                        let score = 0;
                        const reasons = [];
                        const cNid = bnToEn(c.nid || '').replace(/\D/g, '');
                        const cSnid = bnToEn(c.smartNid || '').replace(/\D/g, '');
                        const cVot = bnToEn(c.voterNo || '').replace(/\D/g, '');
                        if (qNid.length >= 6 && (cNid === qNid || cSnid === qNid || cVot === qNid)) { score = 100; reasons.push('এনআইডি/ভোটার নম্বর মিলেছে'); }
                        if (qDob && String(c.dob || '').trim() === qDob) { score += 38; reasons.push('জন্ম তারিখ মিলেছে'); }
                        const nb = Math.max(overlap(qBnT, c.nameBn), overlap(qEnT, c.nameEn));
                        if ((qBn && norm(c.nameBn) === qBn) || (qEn && norm(c.nameEn) === qEn)) { score += 55; reasons.push('নাম সম্পূর্ণ মিলেছে'); }
                        else if (nb >= 0.75) { score += 42; reasons.push('নাম প্রায় মিলেছে'); }
                        else if (nb >= 0.45) { score += 26; reasons.push('নামের অংশ মিলেছে'); }
                        const fo = overlap(qFT, c.fatherName);
                        if (qF && norm(c.fatherName) === qF) { score += 38; reasons.push('পিতার নাম সম্পূর্ণ মিলেছে'); }
                        else if (fo >= 0.75) { score += 28; reasons.push('পিতার নাম প্রায় মিলেছে'); }
                        else if (fo >= 0.45) { score += 18; reasons.push('পিতার নামের অংশ মিলেছে'); }
                        const mo = overlap(qMT, c.motherName);
                        if (qM && norm(c.motherName) === qM) { score += 36; reasons.push('মাতার নাম সম্পূর্ণ মিলেছে'); }
                        else if (mo >= 0.75) { score += 26; reasons.push('মাতার নাম প্রায় মিলেছে'); }
                        else if (mo >= 0.45) { score += 16; reasons.push('মাতার নামের অংশ মিলেছে'); }
                        const finalScore = Math.min(100, Math.round(score));
                        if (finalScore >= (provided === 1 ? 16 : 28)) {
                            scored.push({
                                score: finalScore,
                                reasons,
                                citizen: {
                                    id: c.id || '', serialNo: c.serialNo || '', voterNo: c.voterNo || '',
                                    voterAreaCode: c.voterAreaCode || '', voterAreaName: c.voterAreaName || c.village || '',
                                    ward: c.ward || '', gender: c.gender || '', nameBn: c.nameBn || '', nameEn: c.nameEn || '',
                                    fatherName: c.fatherName || '', motherName: c.motherName || '', dob: c.dob || ''
                                }
                            });
                        }
                    }
                    scored.sort((a, b) => b.score - a.score);
                    sendJson(res, 200, { matches: scored.slice(0, 15) }, { 'Cache-Control': 'no-store' });
                });
            })
            .catch((err) => sendDbError(res, err));
        return;
    }

    // 6a. API: Upsert a single citizen safely (Admin or Co-Admin/Staff; avoids re-uploading 24k+ rows)
    if (pathname === '/api/citizens/upsert' && req.method === 'POST') {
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
                const payload = await readJsonBody(req, 6 * 1024 * 1024);
                const incoming = (payload && typeof payload === 'object' && payload.citizen && typeof payload.citizen === 'object')
                    ? payload.citizen
                    : payload;
                if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
                    sendJson(res, 400, { error: "Invalid citizen data" });
                    return;
                }
                const nameBn = String(incoming.nameBn || incoming.nameEn || '').trim();
                if (!nameBn) {
                    sendJson(res, 400, { error: "অনুগ্রহ করে অন্তত ভোটারের নাম (বাংলা) লিখুন।" });
                    return;
                }
                if (!incoming.id) {
                    incoming.id = `citizen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                }

                if (db.isDatabaseEnabled()) {
                    const saved = await db.upsertSingleCitizen(incoming, { isAdmin, isCoAdmin });
                    sendJson(res, 200, { success: true, citizen: saved });
                    return;
                }

                readDataFile((err, existingData) => {
                    if (err) {
                        sendJson(res, 500, { error: "Database error" });
                        return;
                    }
                    const list = Array.isArray(existingData) ? [...existingData] : [];
                    const idx = list.findIndex((c) => c.id === incoming.id);
                    const prev = idx !== -1 ? list[idx] : null;
                    const merged = prev ? { ...prev, ...incoming, id: prev.id } : { ...incoming };
                    if (isCoAdmin) {
                        if (prev && prev.role) merged.role = prev.role;
                        else delete merged.role;
                        merged.approved = false;
                    } else if (isAdmin) {
                        if (merged.approved === undefined) merged.approved = prev ? prev.approved !== false : true;
                    }
                    if (idx !== -1) list[idx] = merged;
                    else list.unshift(merged);
                    writeDataFile(list, (wErr) => {
                        if (wErr) {
                            sendJson(res, 500, { error: "Database save error" });
                        } else {
                            const safe = { ...merged };
                            delete safe.password;
                            delete safe.passwordHash;
                            sendJson(res, 200, { success: true, citizen: safe });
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

    // 6b. API: Delete a single citizen (Admin only)
    if (pathname === '/api/citizens/delete' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: "শুধুমাত্র অ্যাডমিন তথ্য মুছে ফেলতে পারবেন।" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const id = String((payload && payload.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: "নাগরিকের আইডি পাওয়া যায়নি।" });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const deleted = await db.deleteSingleCitizen(id);
                    if (!deleted) {
                        sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি।" });
                        return;
                    }
                    sendJson(res, 200, { success: true, id });
                    return;
                }
                readDataFile((err, existingData) => {
                    if (err) {
                        sendJson(res, 500, { error: "Database error" });
                        return;
                    }
                    const list = Array.isArray(existingData) ? existingData : [];
                    const nextData = list.filter((c) => c.id !== id);
                    if (nextData.length === list.length) {
                        sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি।" });
                        return;
                    }
                    writeDataFile(nextData, (wErr) => {
                        if (wErr) sendJson(res, 500, { error: "Database save error" });
                        else sendJson(res, 200, { success: true, id });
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

    // 6c. API: Approve a single citizen (Admin only)
    if (pathname === '/api/citizens/approve' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: "শুধুমাত্র অ্যাডমিন অনুমোদন করতে পারবেন।" });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: "অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)" });
            return;
        }
        (async () => {
            try {
                const payload = await readJsonBody(req, 64 * 1024);
                const id = String((payload && payload.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: "নাগরিকের আইডি পাওয়া যায়নি।" });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const approvedById = await db.findUserIdBySessionUsername(sessionUsername).catch(() => null);
                    const ok = await db.approveSingleCitizen(id, approvedById);
                    if (!ok) {
                        sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি।" });
                        return;
                    }
                    sendJson(res, 200, { success: true, id });
                    return;
                }
                readDataFile((err, existingData) => {
                    if (err) {
                        sendJson(res, 500, { error: "Database error" });
                        return;
                    }
                    let found = false;
                    const nextData = (Array.isArray(existingData) ? existingData : []).map((c) => {
                        if (c.id === id) {
                            found = true;
                            return { ...c, approved: true };
                        }
                        return c;
                    });
                    if (!found) {
                        sendJson(res, 404, { error: "নাগরিক পাওয়া যায়নি।" });
                        return;
                    }
                    writeDataFile(nextData, (wErr) => {
                        if (wErr) sendJson(res, 500, { error: "Database save error" });
                        else sendJson(res, 200, { success: true, id });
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

    // 6d. API: Approve all pending citizens at once (Admin only)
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

    // 9B. Citizenship Certificate Applications & Chairman Signature Settings
    if (pathname === '/api/applications/apply' && req.method === 'POST') {
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 64 * 1024);
                const parsed = sanitizeCertApplicationInput(body);
                if (parsed.error) {
                    sendJson(res, 400, { error: parsed.error });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const created = await db.createCertificateApplication(parsed.data);
                    sendJson(res, 201, { success: true, trackingCode: created.trackingCode, status: created.status, application: stripAppForPublic(created) });
                    return;
                }
                const list = readCertAppsFile();
                let trackingCode = db.generateTrackingCode(parsed.data.certType);
                while (list.some((a) => a.trackingCode === trackingCode)) {
                    trackingCode = db.generateTrackingCode(parsed.data.certType);
                }
                const now = new Date().toISOString();
                const entry = {
                    id: 'cert-' + crypto.randomUUID(),
                    trackingCode,
                    serialNo: '',
                    status: 'pending',
                    ...parsed.data,
                    rejectReason: '',
                    chairmanName: '',
                    chairmanQualification: '',
                    chairmanTitle: '',
                    chairmanUnionLine: '',
                    chairmanMobile: '',
                    chairmanEmail: '',
                    chairmanSignature: '',
                    templateSnapshot: null,
                    approvedAt: null,
                    createdAt: now,
                    updatedAt: now
                };
                list.unshift(entry);
                writeCertAppsFile(list);
                sendJson(res, 201, { success: true, trackingCode: entry.trackingCode, status: entry.status, application: stripAppForPublic(entry) });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'অবৈধ তথ্য প্রেরণ করা হয়েছে।' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    if (pathname === '/api/applications/track' && req.method === 'GET') {
        const code = String(parsedUrl.searchParams.get('code') || '').trim().toUpperCase();
        const mobile = String(parsedUrl.searchParams.get('mobile') || '').trim();
        const mobileNorm = db.normalizeMobileDigits(mobile);
        if (!code || !mobileNorm) {
            sendJson(res, 400, { error: 'ট্র্যাকিং কোড এবং মোবাইল নম্বর উভয়ই প্রদান করুন।' });
            return;
        }
        (async () => {
            try {
                if (db.isDatabaseEnabled()) {
                    const found = await db.trackCertificateApplication(code, mobile);
                    if (!found) {
                        sendJson(res, 404, { error: 'এই ট্র্যাকিং কোড ও মোবাইল নম্বরে কোনো আবেদন পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true, application: stripAppForPublic(found) }, { 'Cache-Control': 'no-store' });
                    return;
                }
                const list = readCertAppsFile();
                const found = list.find((a) => String(a.trackingCode || '').toUpperCase() === code && (a.mobileNorm || db.normalizeMobileDigits(a.mobile)) === mobileNorm);
                if (!found) {
                    sendJson(res, 404, { error: 'এই ট্র্যাকিং কোড ও মোবাইল নম্বরে কোনো আবেদন পাওয়া যায়নি।' });
                    return;
                }
                sendJson(res, 200, { success: true, application: stripAppForPublic(found) }, { 'Cache-Control': 'no-store' });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/applications' && req.method === 'GET') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        const statusFilter = String(parsedUrl.searchParams.get('status') || '').trim().toLowerCase();
        const typeFilterRaw = String(parsedUrl.searchParams.get('type') || '').trim().toLowerCase();
        const typeFilter = db.CERT_TYPES.includes(typeFilterRaw) ? typeFilterRaw : '';
        (async () => {
            try {
                if (db.isDatabaseEnabled()) {
                    const apps = await db.listCertificateApplications(statusFilter, typeFilter);
                    sendJson(res, 200, { applications: apps }, { 'Cache-Control': 'no-store' });
                    return;
                }
                const allowed = new Set(['pending', 'approved', 'rejected']);
                const list = readCertAppsFile().map((a) => {
                    const ct = db.normalizeCertType(a.certType);
                    return { ...a, certType: ct, certSubtype: db.normalizeCertSubtype(ct, a.certSubtype), extraFields: db.sanitizeExtraFields(a.extraFields) };
                });
                const filtered = list.filter((a) => {
                    if (allowed.has(statusFilter) && a.status !== statusFilter) return false;
                    if (typeFilter && a.certType !== typeFilter) return false;
                    return true;
                });
                sendJson(res, 200, { applications: filtered }, { 'Cache-Control': 'no-store' });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/applications/approve' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 32 * 1024);
                const id = String((body && body.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: 'আবেদনের আইডি পাওয়া যায়নি।' });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const updated = await db.approveCertificateApplication(id);
                    if (!updated) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true, application: updated });
                    return;
                }
                const list = readCertAppsFile();
                const idx = list.findIndex((a) => a.id === id);
                if (idx === -1) {
                    sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                    return;
                }
                const chairman = readCertSettingsFile();
                const target = list[idx];
                const certType = db.normalizeCertType(target.certType);
                target.certType = certType;
                target.certSubtype = db.normalizeCertSubtype(certType, target.certSubtype);
                if (!target.serialNo) {
                    const year = new Date().getFullYear();
                    const approvedCount = list.filter((a) => a.status === 'approved' && a.serialNo).length;
                    target.serialNo = `${db.toBanglaDigitsDb(year)}-${db.toBanglaDigitsDb(String(approvedCount + 1).padStart(4, '0'))}`;
                }
                const now = new Date().toISOString();
                target.status = 'approved';
                target.rejectReason = '';
                target.chairmanName = chairman.chairmanName;
                target.chairmanQualification = chairman.chairmanQualification;
                target.chairmanTitle = chairman.chairmanTitle;
                target.chairmanUnionLine = chairman.chairmanUnionLine || '';
                target.chairmanMobile = chairman.chairmanMobile;
                target.chairmanEmail = chairman.chairmanEmail;
                target.chairmanSignature = chairman.signatureDataUrl || '';
                target.templateSnapshot = (chairman.templates && chairman.templates[certType]) || db.DEFAULT_CERTIFICATE_TEMPLATES[certType];
                target.approvedAt = now;
                target.updatedAt = now;
                writeCertAppsFile(list);
                sendJson(res, 200, { success: true, application: target });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/applications/update' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 64 * 1024);
                const id = String((body && body.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: 'আবেদনের আইডি পাওয়া যায়নি।' });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const updated = await db.updateCertificateApplication(id, body || {});
                    if (!updated) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true, application: updated });
                    return;
                }
                const list = readCertAppsFile();
                const idx = list.findIndex((a) => a.id === id);
                if (idx === -1) {
                    sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                    return;
                }
                const cur = list[idx];
                const clean = (v, fallback, max) => (v !== undefined && v !== null ? String(v).trim().replace(/\s+/g, ' ').slice(0, max) : fallback);
                const mobile = clean(body.mobile, cur.mobile, 30) || cur.mobile;
                const certType = body.certType !== undefined ? db.normalizeCertType(body.certType) : db.normalizeCertType(cur.certType);
                const certSubtype = body.certSubtype !== undefined
                    ? db.normalizeCertSubtype(certType, body.certSubtype)
                    : db.normalizeCertSubtype(certType, cur.certSubtype);
                const extraFields = body.extraFields !== undefined
                    ? db.sanitizeExtraFields(body.extraFields)
                    : db.sanitizeExtraFields(cur.extraFields);
                list[idx] = {
                    ...cur,
                    certType,
                    certSubtype,
                    extraFields,
                    serialNo: clean(body.serialNo, cur.serialNo || '', 60),
                    applicantName: clean(body.applicantName, cur.applicantName, 120) || cur.applicantName,
                    fatherOrHusband: clean(body.fatherOrHusband, cur.fatherOrHusband, 120) || cur.fatherOrHusband,
                    motherName: clean(body.motherName, cur.motherName, 120) || cur.motherName,
                    village: clean(body.village, cur.village, 120) || cur.village,
                    holdingNo: clean(body.holdingNo, cur.holdingNo || '', 60),
                    ward: clean(body.ward, cur.ward, 20) || cur.ward,
                    postOffice: clean(body.postOffice, cur.postOffice, 120) || cur.postOffice,
                    mobile,
                    mobileNorm: db.normalizeMobileDigits(mobile),
                    nidOrBirthReg: clean(body.nidOrBirthReg, cur.nidOrBirthReg || '', 40),
                    dob: clean(body.dob, cur.dob || '', 30),
                    updatedAt: new Date().toISOString()
                };
                writeCertAppsFile(list);
                sendJson(res, 200, { success: true, application: list[idx] });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/applications/reject' && req.method === 'POST') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 32 * 1024);
                const id = String((body && body.id) || '').trim();
                const rejectReason = String((body && body.rejectReason) || '').trim().slice(0, 400);
                if (!id) {
                    sendJson(res, 400, { error: 'আবেদনের আইডি পাওয়া যায়নি।' });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const updated = await db.rejectCertificateApplication(id, rejectReason);
                    if (!updated) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true, application: updated });
                    return;
                }
                const list = readCertAppsFile();
                const idx = list.findIndex((a) => a.id === id);
                if (idx === -1) {
                    sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                    return;
                }
                list[idx].status = 'rejected';
                list[idx].rejectReason = rejectReason;
                list[idx].updatedAt = new Date().toISOString();
                writeCertAppsFile(list);
                sendJson(res, 200, { success: true, application: list[idx] });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/applications/delete' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন আবেদন মুছতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 32 * 1024);
                const id = String((body && body.id) || '').trim();
                if (!id) {
                    sendJson(res, 400, { error: 'আবেদনের আইডি পাওয়া যায়নি।' });
                    return;
                }
                if (db.isDatabaseEnabled()) {
                    const ok = await db.deleteCertificateApplication(id);
                    if (!ok) {
                        sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                        return;
                    }
                    sendJson(res, 200, { success: true });
                    return;
                }
                const list = readCertAppsFile();
                const next = list.filter((a) => a.id !== id);
                if (next.length === list.length) {
                    sendJson(res, 404, { error: 'আবেদনটি পাওয়া যায়নি।' });
                    return;
                }
                writeCertAppsFile(next);
                sendJson(res, 200, { success: true });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    // Public non-personal certificate wording templates (never exposes Chairman name/contact/signature)
    if (pathname === '/api/certificate-template' && req.method === 'GET') {
        const reqType = db.normalizeCertType(parsedUrl.searchParams.get('type'));
        (async () => {
            try {
                const settings = db.isDatabaseEnabled() ? await db.getCertificateSettings() : readCertSettingsFile();
                const templates = db.sanitizeTemplatesMap(settings && settings.templates, settings && settings.template);
                sendJson(res, 200, { type: reqType, template: templates[reqType], templates }, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' });
            } catch (e) {
                const fallbackTemplates = db.sanitizeTemplatesMap(null, null);
                sendJson(res, 200, { type: reqType, template: fallbackTemplates[reqType], templates: fallbackTemplates });
            }
        })();
        return;
    }

    if (pathname === '/api/certificate-settings' && req.method === 'GET') {
        if (!isPanelUser) {
            sendJson(res, 403, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' });
            return;
        }
        (async () => {
            try {
                const settings = db.isDatabaseEnabled() ? await db.getCertificateSettings() : readCertSettingsFile();
                sendJson(res, 200, { settings }, { 'Cache-Control': 'no-store' });
            } catch (e) {
                sendDbError(res, e);
            }
        })();
        return;
    }

    if (pathname === '/api/certificate-settings' && req.method === 'POST') {
        if (!isAdmin) {
            sendJson(res, 403, { error: 'শুধুমাত্র অ্যাডমিন সনদ ও চেয়ারম্যান তথ্য পরিবর্তন করতে পারবেন।' });
            return;
        }
        if (!isSameOriginRequest(req)) {
            sendJson(res, 403, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' });
            return;
        }
        (async () => {
            try {
                const body = await readJsonBody(req, 1024 * 1024);
                const sigInput = body && body.signatureDataUrl !== undefined ? body.signatureDataUrl : undefined;
                let safeSig = undefined;
                if (sigInput !== undefined) {
                    safeSig = db.safeSignatureDataUrl(sigInput);
                    if (safeSig === null) {
                        sendJson(res, 400, { error: 'অবৈধ স্বাক্ষর ফাইল। অনুগ্রহ করে PNG, JPG বা WebP ছবি (সর্বোচ্চ ৩০০ KB) দিন।' });
                        return;
                    }
                }
                const patch = {
                    ...(body && body.chairmanName !== undefined ? { chairmanName: body.chairmanName } : {}),
                    ...(body && body.chairmanQualification !== undefined ? { chairmanQualification: body.chairmanQualification } : {}),
                    ...(body && body.chairmanTitle !== undefined ? { chairmanTitle: body.chairmanTitle } : {}),
                    ...(body && body.chairmanUnionLine !== undefined ? { chairmanUnionLine: body.chairmanUnionLine } : {}),
                    ...(body && body.chairmanMobile !== undefined ? { chairmanMobile: body.chairmanMobile } : {}),
                    ...(body && body.chairmanEmail !== undefined ? { chairmanEmail: body.chairmanEmail } : {}),
                    ...(body && body.templateType ? { templateType: body.templateType } : {}),
                    ...(body && body.template !== undefined ? { template: body.template } : {}),
                    ...(body && body.templates && typeof body.templates === 'object' ? { templates: body.templates } : {}),
                    ...(safeSig !== undefined ? { signatureDataUrl: safeSig } : {})
                };
                if (db.isDatabaseEnabled()) {
                    const updated = await db.updateCertificateSettings(patch);
                    sendJson(res, 200, { success: true, settings: updated });
                    return;
                }
                const cur = readCertSettingsFile();
                const nextTemplates = db.sanitizeTemplatesMap(cur.templates, cur.template);
                if (patch.templates && typeof patch.templates === 'object') {
                    for (const t of db.CERT_TYPES) {
                        if (patch.templates[t]) {
                            nextTemplates[t] = db.sanitizeCertificateTemplate(patch.templates[t], nextTemplates[t]);
                        }
                    }
                }
                if (patch.templateType && patch.template !== undefined) {
                    const key = db.normalizeCertType(patch.templateType);
                    nextTemplates[key] = db.sanitizeCertificateTemplate(patch.template, nextTemplates[key]);
                } else if (patch.template !== undefined) {
                    nextTemplates.citizenship = db.sanitizeCertificateTemplate(patch.template, nextTemplates.citizenship);
                }
                const next = {
                    chairmanName: String(patch.chairmanName ?? cur.chairmanName).trim().slice(0, 120) || db.DEFAULT_CERTIFICATE_SETTINGS.chairmanName,
                    chairmanQualification: String(patch.chairmanQualification ?? cur.chairmanQualification).trim().slice(0, 120),
                    chairmanTitle: String(patch.chairmanTitle ?? cur.chairmanTitle).trim().slice(0, 80) || db.DEFAULT_CERTIFICATE_SETTINGS.chairmanTitle,
                    chairmanUnionLine: String(patch.chairmanUnionLine ?? cur.chairmanUnionLine).trim().slice(0, 160),
                    chairmanMobile: String(patch.chairmanMobile ?? cur.chairmanMobile).trim().slice(0, 40),
                    chairmanEmail: String(patch.chairmanEmail ?? cur.chairmanEmail).trim().slice(0, 120),
                    signatureDataUrl: safeSig !== undefined ? safeSig : cur.signatureDataUrl,
                    template: nextTemplates.citizenship,
                    templates: nextTemplates,
                    updatedAt: new Date().toISOString()
                };
                writeCertSettingsFile(next);
                sendJson(res, 200, { success: true, settings: next });
            } catch (e) {
                if (e && (e.message === 'INVALID_JSON' || e.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'ফাইলের আকার অনেক বড়।' });
                } else {
                    sendDbError(res, e);
                }
            }
        })();
        return;
    }

    // 10. API: AI Vision OCR for Bangladesh NID cards (Admin & Co-Admin only; images never persisted)
    if (pathname === '/api/scan-nid' && req.method === 'POST') {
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
                const body = await readJsonBody(req, 6 * 1024 * 1024);
                const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
                let mimeType = String((body && body.mimeType) || '').trim().toLowerCase();
                let rawBase64 = String((body && body.imageBase64) || '').trim();

                const dataUrlMatch = rawBase64.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
                if (dataUrlMatch) {
                    mimeType = dataUrlMatch[1].toLowerCase();
                    rawBase64 = dataUrlMatch[2];
                }
                const cleanBase64 = rawBase64.replace(/\s+/g, '');

                if (!allowedMimes.includes(mimeType)) {
                    sendJson(res, 400, { error: "শুধুমাত্র JPG, PNG অথবা WebP ছবি আপলোড করুন।" });
                    return;
                }
                if (!cleanBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
                    sendJson(res, 400, { error: "সঠিক ছবির ডাটা পাওয়া যায়নি।" });
                    return;
                }
                if (Math.floor(cleanBase64.length * 0.75) > 5.5 * 1024 * 1024) {
                    sendJson(res, 413, { error: "ছবির আকার অনেক বড়। সর্বোচ্চ ৫ MB ছবি দিন।" });
                    return;
                }

                const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
                if (!apiKey) {
                    sendJson(res, 503, {
                        error: "এআই স্ক্যানের জন্য GEMINI_API_KEY সেট করা নেই। অনুগ্রহ করে Settings > Secrets-এ GEMINI_API_KEY যোগ করুন।",
                        missingKey: true
                    });
                    return;
                }

                const { GoogleGenAI } = await import('@google/genai');
                const ai = new GoogleGenAI({
                    apiKey,
                    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
                });

                const nidPrompt = [
                    "Fast accurate OCR for Bangladesh identity documents: Smart NID/old NID (front or back), voter list PDF/screenshot, or printed slip. Handle slight tilt and red/green wavy security patterns carefully.",
                    "If BACK of Smart NID: read the 3-line bottom MRZ (starting with I<BGD...) verbatim into mrz (newline separated) AND read Bengali address.",
                    "If FRONT of Smart NID/NID: carefully read Bengali name, English name, Father/Husband name, Mother name, DOB (YYYY-MM-DD ASCII digits), NID/Voter No (ASCII digits only).",
                    "In Smart NID MRZ: line1 is I<BGD + 9 digits + < + 10th NID digit; line2 starts with YYMMDD DOB; line3 is SURNAME<<GIVEN<NAMES.",
                    "Use empty strings for missing/unreadable fields. cardSide: 'front', 'back', 'document', or 'unknown'. notes: brief Bengali note only if blurry."
                ].join('\n');

                const interaction = await ai.interactions.create({
                    model: 'gemini-3.5-flash-lite',
                    store: false,
                    generation_config: {
                        thinking_level: 'low'
                    },
                    input: [
                        { type: 'image', mime_type: mimeType, data: cleanBase64 },
                        { type: 'text', text: nidPrompt }
                    ],
                    response_format: {
                        type: 'text',
                        mime_type: 'application/json',
                        schema: {
                            type: 'object',
                            properties: {
                                nameBn: { type: 'string' },
                                nameEn: { type: 'string' },
                                dob: { type: 'string' },
                                nid: { type: 'string' },
                                fatherName: { type: 'string' },
                                motherName: { type: 'string' },
                                address: { type: 'string' },
                                mrz: { type: 'string' },
                                cardSide: { type: 'string' },
                                notes: { type: 'string' }
                            },
                            required: ['nameBn', 'nameEn', 'dob', 'nid', 'fatherName', 'motherName', 'address', 'mrz', 'cardSide', 'notes']
                        }
                    }
                });

                const rawText = typeof interaction.output_text === 'string'
                    ? interaction.output_text
                    : (Array.isArray(interaction.outputs)
                        ? interaction.outputs.map((o) => (o && typeof o.text === 'string' ? o.text : '')).join('')
                        : '');

                let parsed;
                try {
                    const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
                    parsed = JSON.parse(cleaned);
                } catch (parseErr) {
                    sendJson(res, 502, { error: "এআই থেকে পড়া তথ্য প্রক্রিয়াকরণে সমস্যা হয়েছে। অনুগ্রহ করে আরও স্পষ্ট ছবি দিয়ে চেষ্টা করুন।" });
                    return;
                }

                const cleanStr = (v, max = 300) => String(v || '').trim().slice(0, max);
                const cleanNid = (v) => cleanStr(v, 40)
                    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
                    .replace(/\D/g, '');
                const parseMrzServer = (raw) => {
                    const mrzOut = { nid: '', dob: '', nameEn: '' };
                    const compact = String(raw || '').toUpperCase().replace(/[^A-Z0-9<\n]/g, '').replace(/\r/g, '');
                    if (!compact.includes('BGD')) return mrzOut;
                    const fixNum = (s) => s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
                    const flat = compact.replace(/\n+/g, '');
                    const l1 = compact.match(/[I1][<K]BGD([A-Z0-9]{9})<?([A-Z0-9])/) || flat.match(/[I1][<K]BGD([A-Z0-9]{9})<?([A-Z0-9])/);
                    if (l1) {
                        const cand = fixNum(l1[1] + l1[2]).replace(/\D/g, '');
                        if (cand.length === 10) mrzOut.nid = cand;
                    }
                    const l2 = compact.match(/([0-9OILS]{6})[0-9OIL<]([MF])[0-9OILS]{6}[0-9OIL<]BGD/) || flat.match(/([0-9OILS]{6})[0-9OIL<]([MF])[0-9OILS]{6}[0-9OIL<]BGD/);
                    if (l2) {
                        const ymd = fixNum(l2[1]);
                        if (/^\d{6}$/.test(ymd)) {
                            const yy = parseInt(ymd.slice(0, 2), 10);
                            const mm = parseInt(ymd.slice(2, 4), 10);
                            const dd = parseInt(ymd.slice(4, 6), 10);
                            if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
                                const curYy = new Date().getFullYear() % 100;
                                const year = yy > curYy + 2 ? 1900 + yy : 2000 + yy;
                                mrzOut.dob = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
                            }
                        }
                    }
                    const mrzLines = compact.split(/\n+/).map((x) => x.trim()).filter(Boolean);
                    const nameLine = mrzLines.find((ln) => ln.includes('<<') && !ln.includes('BGD') && /^[A-Z<]{6,}$/.test(ln));
                    if (nameLine) {
                        const parts = nameLine.split('<<').map((p) => p.replace(/<+/g, ' ').trim()).filter(Boolean);
                        if (parts.length >= 2) mrzOut.nameEn = `${parts.slice(1).join(' ')} ${parts[0]}`.replace(/\s+/g, ' ').trim();
                        else if (parts.length === 1) mrzOut.nameEn = parts[0];
                    }
                    return mrzOut;
                };
                const mrzParsed = parseMrzServer(parsed.mrz);
                const extracted = {
                    nameBn: cleanStr(parsed.nameBn, 150),
                    nameEn: cleanStr(mrzParsed.nameEn || parsed.nameEn, 150),
                    dob: mrzParsed.dob || cleanStr(parsed.dob, 32).replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))),
                    nid: mrzParsed.nid || cleanNid(parsed.nid),
                    fatherName: cleanStr(parsed.fatherName, 150),
                    motherName: cleanStr(parsed.motherName, 150),
                    address: cleanStr(parsed.address, 400),
                    cardSide: ['front', 'back', 'document', 'unknown'].includes(parsed.cardSide)
                        ? parsed.cardSide
                        : (mrzParsed.nid || mrzParsed.dob ? 'back' : 'unknown'),
                    notes: cleanStr(parsed.notes, 250)
                };

                let matches = null;
                if (body && body.autoMatch === true && db.isDatabaseEnabled()) {
                    try {
                        matches = await db.matchCitizensForScan(extracted);
                    } catch (_) {
                        matches = null;
                    }
                }

                sendJson(res, 200, { success: true, mode: 'ai', extracted, matches });
            } catch (err) {
                if (err && (err.message === 'INVALID_JSON' || err.message === 'PAYLOAD_TOO_LARGE')) {
                    sendJson(res, err.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, {
                        error: err.message === 'PAYLOAD_TOO_LARGE' ? "ছবির আকার অনেক বড়। সর্বোচ্চ ৫ MB ছবি দিন।" : "অবৈধ JSON রিকোয়েস্ট।"
                    });
                    return;
                }
                const status = Number((err && (err.status || err.statusCode)) || 0);
                const msg = String((err && err.message) || '');
                console.error('NID scan AI error:', status || 'ERR', msg.slice(0, 180));
                if (status === 429 || /quota|rate|429/i.test(msg)) {
                    sendJson(res, 429, { error: "এআই স্ক্যানের সীমা (Quota/Rate limit) সাময়িকভাবে পূর্ণ হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন অথবা ফ্রি স্ক্যান মোড ব্যবহার করুন।" });
                    return;
                }
                if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key|permission/i.test(msg)) {
                    sendJson(res, 502, { error: "এআই সার্ভিস কী বা অনুমতিতে সমস্যা হয়েছে। অনুগ্রহ করে Settings > Secrets-এ GEMINI_API_KEY যাচাই করুন।" });
                    return;
                }
                if (status === 400) {
                    sendJson(res, 400, { error: "ছবিটি স্পষ্ট নয় বা এআই পড়তে পারেনি। অনুগ্রহ করে সঠিক JPG/PNG/WebP ছবি দিয়ে আবার চেষ্টা করুন।" });
                    return;
                }
                sendJson(res, 502, { error: "এআই ভিশন OCR এই মুহূর্তে কাজ করছে না। অনুগ্রহ করে আবার চেষ্টা করুন অথবা ফ্রি স্ক্যান মোড ব্যবহার করুন।" });
            }
        })();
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
        '/scan.html': '/scan',
        '/backend/scan.html': '/scan',
        '/applications.html': '/applications',
        '/backend/applications.html': '/applications',
        '/admin_profile.html': '/admin',
        '/frontend/admin_profile.html': '/admin',
        '/settings.html': '/settings',
        '/backend/settings.html': '/settings',
        '/cert_settings.html': '/cert-settings',
        '/backend/cert_settings.html': '/cert-settings',
        '/profile.html': '/profile',
        '/frontend/profile.html': '/profile',
        '/services.html': '/services',
        '/frontend/services.html': '/services',
        '/certificate.html': '/certificate',
        '/frontend/certificate.html': '/certificate'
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
        '/scan': 'scan.html',
        '/applications': 'applications.html',
        '/admin': 'admin_profile.html',
        '/settings': 'settings.html',
        '/cert-settings': 'cert_settings.html'
    };

    if (Object.prototype.hasOwnProperty.call(PANEL_ROUTES, normalizedPath)) {
        if (!isPanelUser) {
            res.writeHead(302, { 'Location': '/login' });
            res.end();
            return;
        }
        if ((normalizedPath === '/admin' || normalizedPath === '/settings' || normalizedPath === '/cert-settings') && !isAdmin) {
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
        '/voter-list': path.join(frontendDir, 'voters.html'),
        '/services': path.join(frontendDir, 'services.html'),
        '/certificate': path.join(frontendDir, 'certificate.html')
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
            const cacheControl = ['.css', '.js', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(extname.toLowerCase())
                ? 'public, max-age=3600'
                : 'no-cache';
            res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cacheControl });
            res.end(content);
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    const mode = db.isDatabaseEnabled() ? 'Neon PostgreSQL' : 'Local JSON fallback (DATABASE_URL not set)';
    console.log(`Server is running at http://0.0.0.0:${PORT} [storage: ${mode}]`);
});
