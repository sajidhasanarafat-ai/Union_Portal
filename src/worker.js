import { neon } from '@neondatabase/serverless';
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { PROTECTED_PAGES, PUBLIC_FIREBASE_CONFIG } from './protected-pages.js';

let ephemeralSecret = null;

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
    '/profile.html': '/profile',
    '/frontend/profile.html': '/profile',
    '/services.html': '/services',
    '/frontend/services.html': '/services',
    '/certificate.html': '/certificate',
    '/frontend/certificate.html': '/certificate'
};

const KNOWN_CITIZEN_KEYS = new Set([
    'id', 'areaId', 'importBatchId',
    'serialNo', 'voterAreaCode', 'voterAreaName',
    'voterNo', 'nid', 'smartNid', 'birthReg', 'passportNo', 'tinNo',
    'nameBn', 'nameEn', 'fatherName', 'motherName', 'spouseName',
    'dob', 'birthPlace', 'gender', 'religion', 'bloodGroup',
    'nationality', 'education', 'occupation', 'maritalStatus', 'disabilityStatus',
    'mobile', 'altMobile', 'email',
    'division', 'district', 'upazila', 'unionName', 'postOffice', 'postcode',
    'ward', 'village', 'holding', 'address', 'permanentAddress',
    'familyHead', 'familyMembersCount', 'socialWelfare', 'allowanceCardNo',
    'photoUrl', 'photoKey', 'nidFrontUrl', 'nidFrontKey', 'nidBackUrl', 'nidBackKey',
    'birthCertUrl', 'birthCertKey', 'signatureUrl', 'signatureKey',
    'notes', 'extraData', 'sourceType', 'approved', 'approvedBy', 'approvedAt',
    'isActive', 'createdAt', 'updatedAt'
]);

function getSessionSecret(env) {
    const configured = env && env.SESSION_SECRET ? String(env.SESSION_SECRET).trim() : '';
    if (configured) return configured;
    if (!ephemeralSecret) {
        ephemeralSecret = randomBytes(32).toString('hex');
    }
    return ephemeralSecret;
}

function getSql(env) {
    const url = env && env.DATABASE_URL ? String(env.DATABASE_URL).trim() : '';
    if (!url) {
        const err = new Error('DATABASE_URL is not configured');
        err.code = 'MISSING_DATABASE_URL';
        throw err;
    }
    return neon(url);
}

function nullIfEmpty(value) {
    if (value === undefined || value === null) return null;
    const str = String(value).trim();
    return str.length > 0 ? str : null;
}

function toAsciiDigits(str) {
    const bn = '০১২৩৪৫৬৭৮৯';
    return String(str).replace(/[০-৯]/g, (d) => String(bn.indexOf(d)));
}

function safeInt(value) {
    if (value === undefined || value === null || value === '') return null;
    const cleaned = toAsciiDigits(String(value).trim());
    if (!/^-?\d+$/.test(cleaned)) return null;
    const parsed = parseInt(cleaned, 10);
    return Number.isFinite(parsed) ? parsed : null;
}

function safeDate(value) {
    if (!value) return null;
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
    }
    const str = toAsciiDigits(String(value).trim());
    if (!str) return null;
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        const [, y, m, d] = isoMatch;
        const dt = new Date(`${y}-${m}-${d}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() === Number(y) && (dt.getUTCMonth() + 1) === Number(m) && dt.getUTCDate() === Number(d)) {
            return `${y}-${m}-${d}`;
        }
        return null;
    }
    const dmyMatch = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (dmyMatch) {
        const [, d, m, y] = dmyMatch;
        const mm = m.padStart(2, '0');
        const dd = d.padStart(2, '0');
        const dt = new Date(`${y}-${mm}-${dd}T00:00:00Z`);
        if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() === Number(y) && (dt.getUTCMonth() + 1) === Number(mm) && dt.getUTCDate() === Number(dd)) {
            return `${y}-${mm}-${dd}`;
        }
        return null;
    }
    return null;
}

function formatDateOutput(value) {
    if (!value) return '';
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
    }
    const str = String(value);
    const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : str;
}

function normalizeIsoTimestamp(value) {
    if (!value) return null;
    const dt = new Date(value);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function hashPassword(password) {
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync(String(password), salt, 64).toString('hex');
    return `scrypt:${salt}:${derived}`;
}

function verifyPassword(password, userRecord) {
    const candidate = String(password || '');
    if (!candidate || !userRecord) return false;
    if (userRecord.passwordHash && userRecord.passwordHash.startsWith('scrypt:')) {
        const parts = userRecord.passwordHash.split(':');
        if (parts.length !== 3) return false;
        const [, salt, storedHex] = parts;
        const derivedBuf = scryptSync(candidate, salt, 64);
        const storedBuf = Buffer.from(storedHex, 'hex');
        if (derivedBuf.length !== storedBuf.length) return false;
        return timingSafeEqual(derivedBuf, storedBuf);
    }
    if (userRecord.password && typeof userRecord.password === 'string' && userRecord.password.length > 0) {
        const a = Buffer.from(candidate, 'utf8');
        const b = Buffer.from(userRecord.password, 'utf8');
        if (a.length !== b.length) return false;
        return timingSafeEqual(a, b);
    }
    return false;
}

function signSetupToken(payload, secret) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', secret).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifySetupToken(token, secret) {
    if (!token || typeof token !== 'string') return null;
    const dot = token.indexOf('.');
    if (dot <= 0) return null;
    const body = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = createHmac('sha256', secret).update(body).digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
        const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!data || !data.exp || Date.now() > data.exp) return null;
        return data;
    } catch {
        return null;
    }
}

async function verifyFirebaseIdToken(idToken, apiKey) {
    const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken })
        }
    );
    const data = await resp.json();
    if (!resp.ok || !data.users || !data.users[0]) {
        throw new Error((data.error && data.error.message) || 'INVALID_ID_TOKEN');
    }
    return data.users[0];
}

function parseCookies(cookieHeader) {
    const list = {};
    if (!cookieHeader) return list;
    for (const cookie of cookieHeader.split(';')) {
        const idx = cookie.indexOf('=');
        if (idx <= 0) continue;
        const name = cookie.slice(0, idx).trim();
        const val = cookie.slice(idx + 1);
        try {
            list[name] = decodeURIComponent(val);
        } catch {
            list[name] = val;
        }
    }
    return list;
}

function isSameOriginRequest(request) {
    const origin = request.headers.get('Origin');
    if (!origin) return true;
    try {
        return new URL(origin).host.toLowerCase() === new URL(request.url).host.toLowerCase();
    } catch {
        return false;
    }
}

function getCookieAttrs(request, persistent = true) {
    const isHttps = new URL(request.url).protocol === 'https:';
    const maxAge = persistent ? '; Max-Age=2592000' : '';
    return isHttps
        ? `Path=/; HttpOnly; SameSite=Lax; Secure${maxAge}`
        : `Path=/; HttpOnly; SameSite=Lax${maxAge}`;
}

function buildCorsHeaders(request) {
    const headers = new Headers();
    const origin = request.headers.get('Origin');
    if (origin && isSameOriginRequest(request)) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Credentials', 'true');
        headers.set('Vary', 'Origin');
    }
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, x-session-role');
    return headers;
}

function jsonResponse(request, data, status = 200, extraHeaders = {}, cookies = []) {
    const headers = buildCorsHeaders(request);
    headers.set('Content-Type', 'application/json; charset=utf-8');
    for (const [k, v] of Object.entries(extraHeaders)) {
        headers.set(k, v);
    }
    for (const c of cookies) {
        headers.append('Set-Cookie', c);
    }
    return new Response(JSON.stringify(data), { status, headers });
}

function errorResponse(request, err) {
    if (err && err.code === 'MISSING_DATABASE_URL') {
        return jsonResponse(request, { error: 'Cloudflare ভ্যারিয়েবলে DATABASE_URL সেট করা হয়নি।' }, 503);
    }
    if (err && err.code === '23505') {
        const detail = String(err.detail || err.message || '');
        if (detail.includes('nid')) return jsonResponse(request, { error: 'একই NID নম্বর দিয়ে ইতোমধ্যে একজন নাগরিক সংরক্ষিত আছেন।' }, 409);
        if (detail.includes('voter_no')) return jsonResponse(request, { error: 'একই ভোটার নম্বর দিয়ে ইতোমধ্যে একজন ভোটার সংরক্ষিত আছেন।' }, 409);
        if (detail.includes('smart_nid')) return jsonResponse(request, { error: 'একই স্মার্ট কার্ড নম্বর ইতোমধ্যে সংরক্ষিত আছে।' }, 409);
        if (detail.includes('email') || detail.includes('username')) return jsonResponse(request, { error: 'এই ইমেইল বা ইউজারনেম ইতোমধ্যে ব্যবহৃত হয়েছে।' }, 409);
        return jsonResponse(request, { error: 'ডুপ্লিকেট তথ্য পাওয়া গেছে। NID/ভোটার নম্বর/ইমেইল যাচাই করুন।' }, 409);
    }
    if (err && (err.code === '22007' || err.code === '22P02')) {
        return jsonResponse(request, { error: 'ভুল ডেটা ফরম্যাট (যেমন জন্ম তারিখ YYYY-MM-DD হতে হবে)।' }, 400);
    }
    console.error('Worker DB error:', err && err.code, err && err.message);
    return jsonResponse(request, { error: 'ডাটাবেসে তথ্য সংরক্ষণ বা পড়তে সমস্যা হয়েছে।' }, 500);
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

function rowToUser(row) {
    return {
        id: row.id,
        username: row.username || '',
        email: row.email || '',
        passwordHash: row.password_hash || '',
        name: row.name || '',
        role: row.role === 'admin' ? 'admin' : 'co_admin',
        mobile: row.mobile || '',
        photoUrl: row.photo_url || '',
        firebaseUid: row.firebase_uid || '',
        inviteStatus: row.invite_status || (row.needs_setup ? 'pending' : 'active'),
        needsSetup: Boolean(row.needs_setup),
        invitedBy: row.invited_by || null,
        invitedAt: row.invited_at ? new Date(row.invited_at).toISOString() : null,
        activatedAt: (!row.needs_setup && row.updated_at) ? new Date(row.updated_at).toISOString() : null
    };
}

function rowToCitizen(row, includeAuthSecrets = false) {
    const extra = (row.extra_data && typeof row.extra_data === 'object') ? row.extra_data : {};
    const citizen = {
        id: row.id,
        areaId: row.area_id ?? undefined,
        importBatchId: row.import_batch_id ?? undefined,
        serialNo: row.serial_no || '',
        voterAreaCode: row.voter_area_code || '',
        voterAreaName: row.voter_area_name || '',
        voterNo: row.voter_no || '',
        nid: row.nid || '',
        smartNid: row.smart_nid || '',
        birthReg: row.birth_reg || '',
        passportNo: row.passport_no || '',
        tinNo: row.tin_no || '',
        nameBn: row.name_bn || '',
        nameEn: row.name_en || '',
        fatherName: row.father_name || '',
        motherName: row.mother_name || '',
        spouseName: row.spouse_name || '',
        dob: formatDateOutput(row.dob),
        birthPlace: row.birth_place || '',
        gender: row.gender || '',
        religion: row.religion || '',
        bloodGroup: row.blood_group || '',
        nationality: row.nationality || 'বাংলাদেশী',
        education: row.education || '',
        occupation: row.occupation || '',
        maritalStatus: row.marital_status || '',
        disabilityStatus: row.disability_status || 'None',
        mobile: row.mobile || '',
        altMobile: row.alt_mobile || '',
        email: row.email || '',
        division: row.division || '',
        district: row.district || '',
        upazila: row.upazila || '',
        unionName: row.union_name || '',
        postOffice: row.post_office || '',
        postcode: row.postcode || '',
        ward: row.ward || '',
        village: row.village || '',
        holding: row.holding || '',
        address: row.address || '',
        permanentAddress: row.permanent_address || '',
        familyHead: row.family_head || '',
        familyMembersCount: row.family_members_count ?? '',
        socialWelfare: row.social_welfare || 'None',
        allowanceCardNo: row.allowance_card_no || '',
        photoUrl: row.photo_url || '',
        nidFrontUrl: row.nid_front_url || '',
        nidBackUrl: row.nid_back_url || '',
        birthCertUrl: row.birth_cert_url || '',
        signatureUrl: row.signature_url || '',
        notes: row.notes || '',
        sourceType: row.source_type || 'manual',
        approved: Boolean(row.approved)
    };
    for (const [k, v] of Object.entries(extra)) {
        if (!includeAuthSecrets && (k === 'password' || k === 'passwordHash')) continue;
        if (citizen[k] === undefined) citizen[k] = v;
    }
    return citizen;
}

const CITIZEN_SUMMARY_COLUMNS = `
    id, serial_no, voter_area_code, voter_area_name, voter_no, nid, smart_nid,
    name_bn, name_en, father_name, mother_name, dob, gender, blood_group,
    occupation, mobile, post_office, ward, village, address, approved
`;

function rowToCitizenSummary(row) {
    const out = { id: row.id, approved: Boolean(row.approved) };
    if (row.serial_no) out.serialNo = row.serial_no;
    if (row.voter_area_code) out.voterAreaCode = row.voter_area_code;
    if (row.voter_area_name) out.voterAreaName = row.voter_area_name;
    if (row.voter_no) out.voterNo = row.voter_no;
    if (row.nid) out.nid = row.nid;
    if (row.smart_nid) out.smartNid = row.smart_nid;
    if (row.name_bn) out.nameBn = row.name_bn;
    if (row.name_en) out.nameEn = row.name_en;
    if (row.father_name) out.fatherName = row.father_name;
    if (row.mother_name) out.motherName = row.mother_name;
    const dob = formatDateOutput(row.dob);
    if (dob) out.dob = dob;
    if (row.gender) out.gender = row.gender;
    if (row.blood_group) out.bloodGroup = row.blood_group;
    if (row.occupation) out.occupation = row.occupation;
    if (row.mobile) out.mobile = row.mobile;
    if (row.post_office) out.postOffice = row.post_office;
    if (row.ward) out.ward = row.ward;
    if (row.village) out.village = row.village;
    if (row.address) out.address = row.address;
    return out;
}

const CITIZEN_UPSERT_SQL = `
    INSERT INTO citizens (
        id, area_id, import_batch_id,
        serial_no, voter_area_code, voter_area_name,
        voter_no, nid, smart_nid, birth_reg, passport_no, tin_no,
        name_bn, name_en, father_name, mother_name, spouse_name,
        dob, birth_place, gender, religion, blood_group,
        nationality, education, occupation, marital_status, disability_status,
        mobile, alt_mobile, email,
        division, district, upazila, union_name, post_office, postcode,
        ward, village, holding, address, permanent_address,
        family_head, family_members_count, social_welfare, allowance_card_no,
        photo_url, photo_key, nid_front_url, nid_front_key, nid_back_url, nid_back_key,
        birth_cert_url, birth_cert_key, signature_url, signature_key,
        notes, extra_data, source_type, approved, is_active
    ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
        $13, $14, $15, $16, $17, $18, $19, $20, $21, $22,
        $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36,
        $37, $38, $39, $40, $41, $42, $43, $44, $45,
        $46, $47, $48, $49, $50, $51, $52, $53, $54, $55,
        $56, $57::jsonb, $58, $59, TRUE
    )
    ON CONFLICT (id) DO UPDATE SET
        area_id = COALESCE(EXCLUDED.area_id, citizens.area_id),
        import_batch_id = COALESCE(EXCLUDED.import_batch_id, citizens.import_batch_id),
        serial_no = EXCLUDED.serial_no,
        voter_area_code = EXCLUDED.voter_area_code,
        voter_area_name = EXCLUDED.voter_area_name,
        voter_no = EXCLUDED.voter_no,
        nid = EXCLUDED.nid,
        smart_nid = EXCLUDED.smart_nid,
        birth_reg = EXCLUDED.birth_reg,
        passport_no = EXCLUDED.passport_no,
        tin_no = EXCLUDED.tin_no,
        name_bn = EXCLUDED.name_bn,
        name_en = EXCLUDED.name_en,
        father_name = EXCLUDED.father_name,
        mother_name = EXCLUDED.mother_name,
        spouse_name = EXCLUDED.spouse_name,
        dob = EXCLUDED.dob,
        birth_place = EXCLUDED.birth_place,
        gender = EXCLUDED.gender,
        religion = EXCLUDED.religion,
        blood_group = EXCLUDED.blood_group,
        nationality = EXCLUDED.nationality,
        education = EXCLUDED.education,
        occupation = EXCLUDED.occupation,
        marital_status = EXCLUDED.marital_status,
        disability_status = EXCLUDED.disability_status,
        mobile = EXCLUDED.mobile,
        alt_mobile = EXCLUDED.alt_mobile,
        email = EXCLUDED.email,
        division = EXCLUDED.division,
        district = EXCLUDED.district,
        upazila = EXCLUDED.upazila,
        union_name = EXCLUDED.union_name,
        post_office = EXCLUDED.post_office,
        postcode = EXCLUDED.postcode,
        ward = EXCLUDED.ward,
        village = EXCLUDED.village,
        holding = EXCLUDED.holding,
        address = EXCLUDED.address,
        permanent_address = EXCLUDED.permanent_address,
        family_head = EXCLUDED.family_head,
        family_members_count = EXCLUDED.family_members_count,
        social_welfare = EXCLUDED.social_welfare,
        allowance_card_no = EXCLUDED.allowance_card_no,
        photo_url = EXCLUDED.photo_url,
        photo_key = COALESCE(EXCLUDED.photo_key, citizens.photo_key),
        nid_front_url = EXCLUDED.nid_front_url,
        nid_front_key = COALESCE(EXCLUDED.nid_front_key, citizens.nid_front_key),
        nid_back_url = EXCLUDED.nid_back_url,
        nid_back_key = COALESCE(EXCLUDED.nid_back_key, citizens.nid_back_key),
        birth_cert_url = EXCLUDED.birth_cert_url,
        birth_cert_key = COALESCE(EXCLUDED.birth_cert_key, citizens.birth_cert_key),
        signature_url = EXCLUDED.signature_url,
        signature_key = COALESCE(EXCLUDED.signature_key, citizens.signature_key),
        notes = EXCLUDED.notes,
        extra_data = EXCLUDED.extra_data,
        source_type = EXCLUDED.source_type,
        approved = EXCLUDED.approved,
        is_active = TRUE
`;

function buildCitizenParams(c, existingExtra = {}) {
    const id = nullIfEmpty(c.id) || `citizen-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const extra = { ...(existingExtra && typeof existingExtra === 'object' ? existingExtra : {}) };
    if (c.extraData && typeof c.extraData === 'object') Object.assign(extra, c.extraData);
    for (const [k, v] of Object.entries(c)) {
        if (!KNOWN_CITIZEN_KEYS.has(k) && v !== undefined) extra[k] = v;
    }
    const validSource = (c.sourceType === 'pdf_import' || c.sourceType === 'online_form') ? c.sourceType : 'manual';
    const nameBn = nullIfEmpty(c.nameBn) || nullIfEmpty(c.nameEn) || 'নাম নেই';
    return [
        id, safeInt(c.areaId), nullIfEmpty(c.importBatchId),
        nullIfEmpty(c.serialNo), nullIfEmpty(c.voterAreaCode), nullIfEmpty(c.voterAreaName),
        nullIfEmpty(c.voterNo), nullIfEmpty(c.nid), nullIfEmpty(c.smartNid), nullIfEmpty(c.birthReg),
        nullIfEmpty(c.passportNo), nullIfEmpty(c.tinNo),
        nameBn, nullIfEmpty(c.nameEn), nullIfEmpty(c.fatherName), nullIfEmpty(c.motherName), nullIfEmpty(c.spouseName),
        safeDate(c.dob), nullIfEmpty(c.birthPlace), nullIfEmpty(c.gender), nullIfEmpty(c.religion), nullIfEmpty(c.bloodGroup),
        nullIfEmpty(c.nationality) || 'বাংলাদেশী', nullIfEmpty(c.education), nullIfEmpty(c.occupation),
        nullIfEmpty(c.maritalStatus), nullIfEmpty(c.disabilityStatus) || 'None',
        nullIfEmpty(c.mobile), nullIfEmpty(c.altMobile), nullIfEmpty(c.email),
        nullIfEmpty(c.division), nullIfEmpty(c.district), nullIfEmpty(c.upazila), nullIfEmpty(c.unionName),
        nullIfEmpty(c.postOffice), nullIfEmpty(c.postcode), nullIfEmpty(c.ward), nullIfEmpty(c.village),
        nullIfEmpty(c.holding), nullIfEmpty(c.address), nullIfEmpty(c.permanentAddress),
        nullIfEmpty(c.familyHead), safeInt(c.familyMembersCount), nullIfEmpty(c.socialWelfare) || 'None',
        nullIfEmpty(c.allowanceCardNo),
        nullIfEmpty(c.photoUrl), nullIfEmpty(c.photoKey),
        nullIfEmpty(c.nidFrontUrl), nullIfEmpty(c.nidFrontKey),
        nullIfEmpty(c.nidBackUrl), nullIfEmpty(c.nidBackKey),
        nullIfEmpty(c.birthCertUrl), nullIfEmpty(c.birthCertKey),
        nullIfEmpty(c.signatureUrl), nullIfEmpty(c.signatureKey),
        nullIfEmpty(c.notes), JSON.stringify(extra), validSource, Boolean(c.approved)
    ];
}

function panelSessionCookies(request, { role, name, username, citizenId }) {
    const cookieAttrs = getCookieAttrs(request, true);
    const clearAttrs = `${getCookieAttrs(request, false)}; Max-Age=0`;
    return [
        `session_role=${encodeURIComponent(role)}; ${cookieAttrs}`,
        `session_name=${encodeURIComponent(name)}; ${cookieAttrs}`,
        `session_username=${encodeURIComponent(username || '')}; ${cookieAttrs}`,
        `pending_setup=; ${clearAttrs}`,
        citizenId
            ? `session_citizen_id=${encodeURIComponent(citizenId)}; ${cookieAttrs}`
            : `session_citizen_id=; ${clearAttrs}`
    ];
}

async function purgePublicCaches(origin) {
    try {
        const cache = caches.default;
        await Promise.all([
            cache.delete(new Request(`${origin}/api/stats`)),
            cache.delete(new Request(`${origin}/api/public/voter-areas`)),
            cache.delete(new Request(`${origin}/api/public/voters`))
        ]);
    } catch {
        // Ignore cache API errors
    }
}

async function purgeLeadershipCache(origin) {
    try {
        await caches.default.delete(new Request(`${origin}/api/leadership-messages`));
    } catch {
        // Ignore cache API errors
    }
}

async function purgeSiteSettingsCache(origin) {
    try {
        await caches.default.delete(new Request(`${origin}/api/site-settings`));
    } catch {
        // Ignore cache API errors
    }
}

const DEFAULT_LEADERSHIP_MESSAGES = [
    {
        id: 'lead-chair-12',
        name: 'এমদাদুল হক আরমান',
        designation: 'চেয়ারম্যান, ১নং অষ্টধার ইউনিয়ন পরিষদ (২০২১ থেকে চলমান)',
        message: 'স্মার্ট ও জনবান্ধব ১নং অষ্টধার ইউনিয়ন বিনির্মাণে সকল নাগরিক ও ভোটারের তথ্য একীভূত এবং ডিজিটাল করার লক্ষ্যে এই পোর্টাল চালু করা হয়েছে। এখানে প্রতিটি নাগরিক সহজেই প্রয়োজনীয় তথ্য যাচাই ও দ্রুত সেবা নিতে পারবেন।',
        footerLabel: '১নং অষ্টধার ইউনিয়ন পরিষদ • ২০২১ থেকে চলমান',
        photoUrl: '',
        sortOrder: 1
    },
    {
        id: 'lead-chair-11',
        name: 'মোঃ তারেক হাসান মুক্তা',
        designation: 'সাবেক চেয়ারম্যান, ১নং অষ্টধার ইউনিয়ন পরিষদ (২০১৬-২০২১)',
        message: 'জনগণের আস্থা ও ভালোবাসাকে শক্তি করে আমরা সবসময় এলাকার উন্নয়ন, স্বচ্ছতা ও নাগরিক সেবাকে অগ্রাধিকার দিয়েছি। ১নং অষ্টধার ইউনিয়ন পরিষদের অগ্রযাত্রা আরও সমৃদ্ধ হোক—এই প্রত্যাশা রইল।',
        footerLabel: 'সাবেক চেয়ারম্যান • কার্যকাল ২০১৬-২০২১',
        photoUrl: '',
        sortOrder: 2
    },
    {
        id: 'lead-chair-10',
        name: 'মোঃ শফিকুল হক বাবলু',
        designation: 'সাবেক চেয়ারম্যান, ১নং অষ্টধার ইউনিয়ন পরিষদ (২০১১-২০১৬)',
        message: 'একটি আধুনিক, শিক্ষিত ও শান্তিপূর্ণ ইউনিয়ন গড়ার স্বপ্ন নিয়ে আমরা জনসেবার ধারা অব্যাহত রেখেছিলাম। ডিজিটাল তথ্যসেবার এই উদ্যোগ এলাকার মানুষের সময় ও ভোগান্তি কমাবে বলে আমি বিশ্বাস করি।',
        footerLabel: 'সাবেক চেয়ারম্যান • কার্যকাল ২০১১-২০১৬',
        photoUrl: '',
        sortOrder: 3
    },
    {
        id: 'lead-chair-09',
        name: 'মোঃ আঃ কাদের',
        designation: 'সাবেক চেয়ারম্যান, ১নং অষ্টধার ইউনিয়ন পরিষদ (২০০৩-২০১১)',
        message: 'জনসেবাই ১নং অষ্টধার ইউনিয়ন পরিষদের চিরন্তন ঐতিহ্য। প্রজন্ম থেকে প্রজন্ম ধরে ইউনিয়নের উন্নয়ন ও মানুষের কল্যাণে সবাই মিলে ঐক্যবদ্ধভাবে কাজ করে যাবেন—এই শুভকামনা জানাই।',
        footerLabel: 'সাবেক চেয়ারম্যান • কার্যকাল ২০০৩-২০১১',
        photoUrl: '',
        sortOrder: 4
    },
    {
        id: 'lead-secretary',
        name: 'ইউনিয়ন প্রশাসনিক কর্মকর্তা',
        designation: 'সচিব, ১নং অষ্টধার ইউনিয়ন পরিষদ',
        message: 'নাগরিক সেবা সহজ, স্বচ্ছ ও সময়সাশ্রয়ী করাই আমাদের মূল লক্ষ্য। অনলাইন ভোটার অনুসন্ধান ও ডিজিটাল রেজিস্ট্রি ব্যবস্থার মাধ্যমে ইউনিয়নের প্রতিটি পরিবার এখন দ্রুত সেবা পাচ্ছেন।',
        footerLabel: 'ইউনিয়ন পরিষদ সচিবালয়',
        photoUrl: '',
        sortOrder: 5
    },
    {
        id: 'lead-panel',
        name: 'প্যানেল চেয়ারম্যান',
        designation: 'সদস্য, ১নং অষ্টধার ইউনিয়ন পরিষদ',
        message: 'প্রযুক্তিনির্ভর এই উদ্যোগের ফলে এলাকার সাধারণ মানুষ ঘরে বসেই ভোটার নম্বর, ওয়ার্ড ও সিরিয়াল তথ্য জানতে পারছেন। আমাদের ইউনিয়নকে একটি আধুনিক ও স্বচ্ছ মডেল ইউনিয়ন হিসেবে গড়ে তুলতে সবার সহযোগিতা কাম্য।',
        footerLabel: 'ইউনিয়ন পরিষদ সচিবালয়',
        photoUrl: '',
        sortOrder: 6
    }
];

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

    if (!name || name.length > 120) return { error: 'সঠিক নাম লিখুন (সর্বোচ্চ ১২০ অক্ষর)।' };
    if (!designation || designation.length > 160) return { error: 'সঠিক পদবি লিখুন (সর্বোচ্চ ১৬০ অক্ষর)।' };
    if (!message || message.length > 1200) return { error: 'সঠিক বাণী লিখুন (সর্বোচ্চ ১২০০ অক্ষর)।' };
    if (footerLabel.length > 120) return { error: 'নিচের পরিচয়ের লেখা সর্বোচ্চ ১২০ অক্ষর হতে পারে।' };
    if (safePhoto === null) return { error: 'অবৈধ ছবি বা ছবির আকার অনেক বড় (সর্বোচ্চ ৬০০ KB JPG/PNG/WebP)।' };
    return { name, designation, message, footerLabel, photoUrl: safePhoto, sortOrder };
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const pathname = url.pathname;
        const normalizedPath = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
        const method = request.method.toUpperCase();

        if (method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
        }

        // Legacy .html redirects
        if (Object.prototype.hasOwnProperty.call(LEGACY_REDIRECTS, pathname)) {
            return Response.redirect(`${url.origin}${LEGACY_REDIRECTS[pathname]}${url.search}`, 301);
        }

        const cookies = parseCookies(request.headers.get('Cookie'));
        const sessionRole = cookies.session_role || request.headers.get('x-session-role') || '';
        const sessionCitizenId = cookies.session_citizen_id || '';
        const sessionName = cookies.session_name || '';
        const sessionUsername = cookies.session_username || '';
        const isAdmin = sessionRole === 'admin';
        const isCoAdmin = sessionRole === 'co_admin' || sessionRole === 'staff';
        const isPanelUser = isAdmin || isCoAdmin;

        // Public Firebase Web Config
        if (normalizedPath === '/firebase-applet-config.json' && method === 'GET') {
            if (!PUBLIC_FIREBASE_CONFIG) {
                return jsonResponse(request, { error: 'Firebase config not found' }, 404);
            }
            return jsonResponse(request, PUBLIC_FIREBASE_CONFIG, 200, { 'Cache-Control': 'public, max-age=3600' });
        }

        // Protected Panel & Profile HTML Pages (never stored in public ./dist)
        if (method === 'GET' && Object.prototype.hasOwnProperty.call(PROTECTED_PAGES, normalizedPath)) {
            if (normalizedPath === '/profile') {
                if (!sessionRole) {
                    return Response.redirect(`${url.origin}/login`, 302);
                }
                return new Response(PROTECTED_PAGES['/profile'], {
                    status: 200,
                    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }
                });
            }
            if (!isPanelUser) {
                return Response.redirect(`${url.origin}/login`, 302);
            }
            if ((normalizedPath === '/admin' || normalizedPath === '/settings' || normalizedPath === '/cert-settings') && !isAdmin) {
                return new Response('<h1>অনাধিকার প্রবেশ নিষিদ্ধ</h1><p>শুধুমাত্র অ্যাডমিন এই পেজটি অ্যাক্সেস করতে পারেন।</p>', {
                    status: 403,
                    headers: { 'Content-Type': 'text/html; charset=utf-8' }
                });
            }
            return new Response(PROTECTED_PAGES[normalizedPath], {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }
            });
        }

        // Public cached endpoints (keeps Neon free tier safe during 1-day traffic spikes)
        if (normalizedPath === '/api/stats' && method === 'GET') {
            const cacheKey = new Request(`${url.origin}/api/stats`);
            const cache = caches.default;
            const cached = await cache.match(cacheKey);
            if (cached) return cached;
            try {
                const sql = getSql(env);
                const rows = await sql`SELECT COUNT(*)::int AS count FROM citizens WHERE is_active = TRUE`;
                const resp = jsonResponse(request, { count: (rows[0] && rows[0].count) || 0 }, 200, {
                    'Cache-Control': 'public, max-age=60, s-maxage=300'
                });
                ctx.waitUntil(cache.put(cacheKey, resp.clone()));
                return resp;
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/public/voter-areas' && method === 'GET') {
            const cacheKey = new Request(`${url.origin}/api/public/voter-areas`);
            const cache = caches.default;
            const cached = await cache.match(cacheKey);
            if (cached) return cached;
            try {
                const sql = getSql(env);
                const rows = await sql`
                    SELECT
                        COALESCE(NULLIF(TRIM(voter_area_code), ''), '—') AS code,
                        COALESCE(NULLIF(TRIM(voter_area_name), ''), NULLIF(TRIM(village), ''), 'অনির্ধারিত এলাকা') AS name,
                        COALESCE(NULLIF(TRIM(gender), ''), 'সাধারণ') AS gender,
                        COALESCE(TRIM(ward), '') AS ward,
                        COUNT(*)::int AS count
                    FROM citizens
                    WHERE is_active = TRUE AND approved = TRUE
                    GROUP BY 1, 2, 3, 4
                    ORDER BY 2 ASC, 4 ASC, 3 ASC
                `;
                const areas = rows.map((r) => ({
                    code: r.code || '—',
                    name: r.name || 'অনির্ধারিত এলাকা',
                    gender: r.gender || 'সাধারণ',
                    ward: r.ward || '',
                    count: Number(r.count) || 0
                }));
                const totalVoters = areas.reduce((sum, a) => sum + a.count, 0);
                const resp = jsonResponse(request, { totalVoters, areas }, 200, {
                    'Cache-Control': 'public, max-age=60, s-maxage=300'
                });
                ctx.waitUntil(cache.put(cacheKey, resp.clone()));
                return resp;
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/public/voters/search' && method === 'GET') {
            try {
                const PUBLIC_SEARCH_MAX_RESULTS = 20;
                const PUBLIC_SEARCH_CANDIDATE_CAP = 120;
                const bnToEn = (s) => String(s || '').replace(/[০-৯]/g, (c) => ({ '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' }[c] || c));
                const enToBn = (s) => String(s || '').replace(/\d/g, (ch) => ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'][ch]);
                const normalizeName = (s) => String(s || '').toLowerCase().replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[.:ঃ,।'"`\-]/g, ' ').replace(/\s+/g, ' ').trim();
                const stripHon = (s) => normalizeName(s).replace(/^(মোছা|মো|মুহাম্মদ|মুহাম্মাদ|মোহাম্মদ|মোহাম্মাদ|md|mst|mohammad|muhammad)\s+/g, '').trim();
                const escLike = (s) => String(s || '').replace(/[\\%_]/g, '\\$&');

                const name = String(url.searchParams.get('name') || '').trim();
                const rawQ = name.toLowerCase();
                const normQ = normalizeName(name);
                const coreQ = stripHon(name);
                if (normQ.replace(/\s+/g, '').length < 2) {
                    return jsonResponse(request, { items: [], limited: false, minLength: 2 }, 200, { 'Cache-Control': 'no-store' });
                }

                const wardRaw = String(url.searchParams.get('ward') || '').trim();
                const wardEn = wardRaw ? bnToEn(wardRaw) : '';
                const wardBn = wardEn ? enToBn(wardEn) : '';
                const genderClean = String(url.searchParams.get('gender') || '').trim();
                const qTokens = (coreQ || normQ).split(/\s+/).filter((t) => t.length >= 2).slice(0, 4);
                const primaryTokens = qTokens.length > 0 ? qTokens : [normQ];
                const longestToken = primaryTokens.reduce((a, b) => (b.length > a.length ? b : a), primaryTokens[0]);

                const params = [];
                const baseClauses = ['is_active = TRUE', 'approved = TRUE'];
                if (wardEn) {
                    params.push(wardEn, wardBn);
                    baseClauses.push(`(TRIM(COALESCE(ward, '')) = $${params.length - 1} OR TRIM(COALESCE(ward, '')) = $${params.length})`);
                }
                if (genderClean) {
                    params.push(genderClean);
                    baseClauses.push(`TRIM(COALESCE(gender, '')) = $${params.length}`);
                }

                const sql = getSql(env);
                const fetchCandidates = async (tokenList, useOr = false) => {
                    const localParams = params.slice();
                    const clauses = baseClauses.slice();
                    const matchParts = tokenList.map((tok) => {
                        localParams.push(`%${escLike(tok)}%`);
                        const idx = localParams.length;
                        return `(COALESCE(name_bn, '') ILIKE $${idx} ESCAPE '\\' OR COALESCE(name_en, '') ILIKE $${idx} ESCAPE '\\')`;
                    });
                    clauses.push(`(${matchParts.join(useOr ? ' OR ' : ' AND ')})`);
                    localParams.push(PUBLIC_SEARCH_CANDIDATE_CAP);
                    const query = `
                        SELECT serial_no, voter_no, voter_area_code, voter_area_name,
                               ward, gender, name_bn, name_en, father_name, mother_name,
                               dob, village
                        FROM citizens
                        WHERE ${clauses.join(' AND ')}
                        LIMIT $${localParams.length}
                    `;
                    return sql.query(query, localParams);
                };

                const rowMap = new Map();
                const addRows = (rows) => {
                    for (const r of rows || []) {
                        const key = `${r.serial_no || ''}|${r.voter_no || ''}|${r.name_bn || ''}|${r.voter_area_code || ''}`;
                        if (!rowMap.has(key)) {
                            rowMap.set(key, {
                                serialNo: r.serial_no || '',
                                voterNo: r.voter_no || '',
                                voterAreaCode: r.voter_area_code || '',
                                voterAreaName: r.voter_area_name || '',
                                ward: r.ward || '',
                                gender: r.gender || '',
                                nameBn: r.name_bn || '',
                                nameEn: r.name_en || '',
                                fatherName: r.father_name || '',
                                motherName: r.mother_name || '',
                                dob: formatDateOutput(r.dob),
                                village: r.village || ''
                            });
                        }
                    }
                };

                const strictRows = await fetchCandidates(primaryTokens, false);
                addRows(strictRows);

                let broadened = false;
                if (rowMap.size < PUBLIC_SEARCH_MAX_RESULTS && primaryTokens.length > 1) {
                    const looseRows = await fetchCandidates(primaryTokens, true);
                    if ((looseRows || []).length > 0) broadened = true;
                    addRows(looseRows);
                } else if (rowMap.size < 5 && longestToken && longestToken !== primaryTokens[0]) {
                    const fallbackRows = await fetchCandidates([longestToken], false);
                    if ((fallbackRows || []).length > 0) broadened = true;
                    addRows(fallbackRows);
                }

                const ranked = [];
                for (const c of rowMap.values()) {
                    const rawBn = String(c.nameBn || '').trim().toLowerCase();
                    const rawEn = String(c.nameEn || '').trim().toLowerCase();
                    const normBn = normalizeName(c.nameBn);
                    const normEn = normalizeName(c.nameEn);
                    const coreBn = stripHon(c.nameBn);
                    const coreEn = stripHon(c.nameEn);
                    const combined = `${normBn} ${normEn}`.trim();
                    const words = combined ? combined.split(/\s+/) : [];
                    let score = -1;
                    if (rawBn === rawQ || rawEn === rawQ || normBn === normQ || normEn === normQ || (coreQ && (coreBn === coreQ || coreEn === coreQ))) score = 0;
                    else if (rawBn.startsWith(rawQ) || rawEn.startsWith(rawQ) || normBn.startsWith(normQ) || normEn.startsWith(normQ) || (coreQ && (coreBn.startsWith(coreQ) || coreEn.startsWith(coreQ)))) score = 1;
                    else if (words.some((w) => w.startsWith(normQ) || (coreQ && w.startsWith(coreQ)))) score = 2;
                    else if (rawBn.includes(rawQ) || rawEn.includes(rawQ) || combined.includes(normQ) || (coreQ && (coreBn.includes(coreQ) || coreEn.includes(coreQ)))) score = 3;
                    else if (qTokens.length > 0 && qTokens.every((t) => combined.includes(t))) score = 4;
                    else if (qTokens.length > 1) {
                        const matched = qTokens.filter((t) => combined.includes(t)).length;
                        if (matched > 0) score = 5 + (qTokens.length - matched);
                    }
                    if (score >= 0) ranked.push({ c, score });
                }

                ranked.sort((a, b) => {
                    if (a.score !== b.score) return a.score - b.score;
                    const aLen = String(a.c.nameBn || a.c.nameEn || '').length;
                    const bLen = String(b.c.nameBn || b.c.nameEn || '').length;
                    if (aLen !== bLen) return aLen - bLen;
                    const aSer = parseInt(bnToEn(a.c.serialNo), 10);
                    const bSer = parseInt(bnToEn(b.c.serialNo), 10);
                    if (!Number.isNaN(aSer) && !Number.isNaN(bSer) && aSer !== bSer) return aSer - bSer;
                    return String(a.c.nameBn || '').localeCompare(String(b.c.nameBn || ''), 'bn');
                });

                const limited = ranked.length > PUBLIC_SEARCH_MAX_RESULTS || strictRows.length >= PUBLIC_SEARCH_CANDIDATE_CAP || (broadened && ranked.length >= PUBLIC_SEARCH_MAX_RESULTS);
                return jsonResponse(
                    request,
                    { items: ranked.slice(0, PUBLIC_SEARCH_MAX_RESULTS).map((r) => r.c), limited, minLength: 2 },
                    200,
                    { 'Cache-Control': 'no-store' }
                );
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/public/voters' && method === 'GET') {
            return jsonResponse(
                request,
                { error: 'পূর্ণাঙ্গ ভোটার তালিকা সর্বসাধারণের জন্য বন্ধ রয়েছে। নাম দিয়ে অনুসন্ধান করুন।' },
                403,
                { 'Cache-Control': 'no-store' }
            );
        }

        // Session info
        if (normalizedPath === '/api/me' && method === 'GET') {
            if (!sessionRole) {
                return jsonResponse(request, { authenticated: false, role: null, name: null, username: null, citizenId: null });
            }
            const normalizedRole = isAdmin ? 'admin' : (isCoAdmin ? 'co_admin' : 'citizen');
            return jsonResponse(request, {
                authenticated: true,
                role: normalizedRole,
                name: sessionName || (isAdmin ? 'ইউনিয়ন সচিব' : (isCoAdmin ? 'কো-অ্যাডমিন' : 'নাগরিক')),
                username: sessionUsername || '',
                citizenId: sessionCitizenId || null
            });
        }

        // Logout
        if (normalizedPath === '/api/logout' || normalizedPath === '/api/admin/logout' || normalizedPath === '/api/citizen/logout') {
            const clearAttrs = `${getCookieAttrs(request, false)}; Max-Age=0`;
            return jsonResponse(request, { success: true }, 200, {}, [
                `session_role=; ${clearAttrs}`,
                `session_name=; ${clearAttrs}`,
                `session_username=; ${clearAttrs}`,
                `session_citizen_id=; ${clearAttrs}`,
                `pending_setup=; ${clearAttrs}`
            ]);
        }

        // Unified Login
        if ((normalizedPath === '/api/login' || normalizedPath === '/api/citizen/login' || normalizedPath === '/api/admin/login') && method === 'POST') {
            if (!isSameOriginRequest(request)) {
                return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            }
            try {
                const payload = await request.json();
                const identifier = String(payload.identifier || payload.username || payload.mobile || '').trim();
                const credential = String(payload.credential || payload.password || '').trim();
                if (!identifier || !credential) {
                    return jsonResponse(request, { error: 'লগইন তথ্য ও পাসওয়ার্ড/পরিচয় নম্বর উভয়ই দিন।' }, 400);
                }

                const sql = getSql(env);
                const userRows = await sql`
                    SELECT * FROM users
                    WHERE is_active = TRUE
                      AND (LOWER(username) = LOWER(${identifier}) OR LOWER(COALESCE(email, '')) = LOWER(${identifier}) OR mobile = ${identifier})
                    LIMIT 1
                `;
                if (userRows[0]) {
                    const matchedUser = rowToUser(userRows[0]);
                    if (matchedUser.needsSetup) {
                        return jsonResponse(request, { error: "প্রথমে 'Continue with Google' দিয়ে যাচাই করে আপনার নাম ও পাসওয়ার্ড সেটআপ করুন।" }, 403);
                    }
                    if (verifyPassword(credential, matchedUser)) {
                        const role = matchedUser.role === 'admin' ? 'admin' : 'co_admin';
                        const displayName = matchedUser.name || matchedUser.username || matchedUser.email;
                        const displayUsername = matchedUser.username || matchedUser.email || '';
                        ctx.waitUntil(sql`UPDATE users SET last_login_at = NOW() WHERE id = ${matchedUser.id}`.catch(() => {}));
                        return jsonResponse(request, {
                            success: true,
                            accountType: 'panel',
                            role,
                            name: displayName,
                            username: displayUsername,
                            redirect: '/dashboard'
                        }, 200, {}, panelSessionCookies(request, { role, name: displayName, username: displayUsername, citizenId: null }));
                    }
                }

                const cRows = await sql`
                    SELECT * FROM citizens
                    WHERE is_active = TRUE AND (mobile = ${identifier} OR voter_no = ${identifier} OR nid = ${identifier})
                    LIMIT 5
                `;
                const citizen = cRows.map((r) => rowToCitizen(r, true)).find((c) =>
                    (c.password && c.password === credential) ||
                    (c.passwordHash && verifyPassword(credential, c)) ||
                    (c.nid && c.nid === credential) ||
                    (c.birthReg && c.birthReg === credential) ||
                    (c.voterNo && c.voterNo === credential) ||
                    (c.dob && c.dob === credential)
                );

                if (citizen) {
                    const role = citizen.role === 'admin' ? 'admin' : (citizen.role === 'co_admin' || citizen.role === 'staff' ? 'co_admin' : 'citizen');
                    const isElevated = role === 'admin' || role === 'co_admin';
                    const displayName = citizen.nameBn || citizen.nameEn || 'নাগরিক';
                    const displayUsername = citizen.mobile || citizen.voterNo || citizen.id;
                    const cookieAttrs = getCookieAttrs(request, true);
                    return jsonResponse(request, {
                        success: true,
                        accountType: isElevated ? 'panel' : 'citizen',
                        role,
                        name: displayName,
                        username: displayUsername,
                        citizenId: citizen.id,
                        redirect: isElevated ? '/dashboard' : `/profile?id=${encodeURIComponent(citizen.id)}`
                    }, 200, {}, [
                        `session_role=${encodeURIComponent(role)}; ${cookieAttrs}`,
                        `session_name=${encodeURIComponent(displayName)}; ${cookieAttrs}`,
                        `session_username=${encodeURIComponent(displayUsername)}; ${cookieAttrs}`,
                        `session_citizen_id=${encodeURIComponent(citizen.id)}; ${cookieAttrs}`
                    ]);
                }

                return jsonResponse(request, { error: 'প্রদত্ত তথ্য বা পাসওয়ার্ড সঠিক নয়!' }, 401);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Google Sign-In Verification (invite-only allowlist)
        if (normalizedPath === '/api/auth/google' && method === 'POST') {
            if (!isSameOriginRequest(request)) {
                return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            }
            try {
                const payload = await request.json();
                const idToken = String(payload.idToken || '').trim();
                if (!idToken) return jsonResponse(request, { error: 'গুগল টোকেন পাওয়া যায়নি।' }, 400);
                if (!PUBLIC_FIREBASE_CONFIG || !PUBLIC_FIREBASE_CONFIG.apiKey) {
                    return jsonResponse(request, { error: 'ফায়ারবেস কনফিগারেশন পাওয়া যায়নি।' }, 500);
                }

                const fbUser = await verifyFirebaseIdToken(idToken, PUBLIC_FIREBASE_CONFIG.apiKey);
                const verifiedEmail = String(fbUser.email || '').trim().toLowerCase();
                if (!verifiedEmail || fbUser.emailVerified !== true) {
                    return jsonResponse(request, { error: 'আপনার গুগল ইমেইলটি ভেরিফাইড নয়।' }, 403);
                }

                const sql = getSql(env);
                let rows = await sql`
                    SELECT * FROM users
                    WHERE is_active = TRUE AND (LOWER(COALESCE(email, '')) = ${verifiedEmail} OR LOWER(username) = ${verifiedEmail})
                    LIMIT 1
                `;
                let matched = rows[0] ? rowToUser(rows[0]) : null;

                if (!matched) {
                    const initialAdminEmail = String(env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
                    const countRows = await sql`SELECT COUNT(*)::int AS count FROM users`;
                    const userCount = (countRows[0] && countRows[0].count) || 0;
                    if (userCount === 0 && initialAdminEmail && initialAdminEmail === verifiedEmail) {
                        const newId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                        const inserted = await sql`
                            INSERT INTO users (id, username, email, name, role, needs_setup, invite_status, invited_at, is_active)
                            VALUES (${newId}, ${verifiedEmail}, ${verifiedEmail}, ${fbUser.displayName || verifiedEmail.split('@')[0]}, 'admin', TRUE, 'pending', NOW(), TRUE)
                            RETURNING *
                        `;
                        matched = inserted[0] ? rowToUser(inserted[0]) : null;
                    }
                }

                if (!matched) {
                    return jsonResponse(request, {
                        error: `এই ইমেইল (${verifiedEmail}) অনুমোদিত নয়। অ্যাডমিন অ্যাক্সেস দিলে তবেই লগইন করতে পারবেন।`
                    }, 403);
                }

                ctx.waitUntil(sql`
                    UPDATE users
                    SET last_login_at = NOW(), firebase_uid = COALESCE(firebase_uid, ${nullIfEmpty(fbUser.localId)})
                    WHERE id = ${matched.id}
                `.catch(() => {}));

                const role = matched.role === 'admin' ? 'admin' : 'co_admin';
                const hasPassword = Boolean(matched.passwordHash && matched.passwordHash.startsWith('scrypt:'));
                if (matched.needsSetup || !hasPassword) {
                    const setupToken = signSetupToken({
                        userId: matched.id,
                        email: verifiedEmail,
                        exp: Date.now() + 15 * 60 * 1000
                    }, getSessionSecret(env));
                    const setupAttrs = `${getCookieAttrs(request, false)}; Max-Age=900`;
                    return jsonResponse(request, {
                        success: true,
                        needsSetup: true,
                        email: verifiedEmail,
                        name: matched.name || fbUser.displayName || '',
                        mobile: matched.mobile || '',
                        role
                    }, 200, {}, [`pending_setup=${encodeURIComponent(setupToken)}; ${setupAttrs}`]);
                }

                const displayName = matched.name || fbUser.displayName || verifiedEmail;
                const displayUsername = matched.username || matched.email || verifiedEmail;
                return jsonResponse(request, {
                    success: true,
                    needsSetup: false,
                    role,
                    name: displayName,
                    username: displayUsername,
                    redirect: '/dashboard'
                }, 200, {}, panelSessionCookies(request, { role, name: displayName, username: displayUsername, citizenId: null }));
            } catch (err) {
                if (err && err.code) return errorResponse(request, err);
                return jsonResponse(request, { error: 'গুগল ভেরিফিকেশন ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' }, 401);
            }
        }

        // Complete first-time setup
        if (normalizedPath === '/api/auth/complete-setup' && method === 'POST') {
            if (!isSameOriginRequest(request)) {
                return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            }
            const setupData = verifySetupToken(cookies.pending_setup, getSessionSecret(env));
            if (!setupData) {
                return jsonResponse(request, { error: 'সেটআপ সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার Google দিয়ে যাচাই করুন।' }, 401);
            }
            try {
                const payload = await request.json();
                const name = String(payload.name || '').trim();
                const mobile = String(payload.mobile || '').trim();
                const password = String(payload.password || '');
                if (!name) return jsonResponse(request, { error: 'আপনার নাম অবশ্যই দিতে হবে।' }, 400);
                if (password.length < 6) return jsonResponse(request, { error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' }, 400);

                const sql = getSql(env);
                const rows = await sql`
                    UPDATE users
                    SET name = ${name},
                        mobile = ${nullIfEmpty(mobile)},
                        email = ${setupData.email},
                        username = CASE WHEN username IS NULL OR username = '' THEN ${setupData.email} ELSE username END,
                        password_hash = ${hashPassword(password)},
                        needs_setup = FALSE,
                        invite_status = 'active',
                        last_login_at = NOW()
                    WHERE id = ${String(setupData.userId)} OR LOWER(COALESCE(email, '')) = LOWER(${setupData.email})
                    RETURNING *
                `;
                if (!rows[0]) {
                    return jsonResponse(request, { error: 'অ্যাকাউন্টটি পাওয়া যায়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।' }, 404);
                }
                const updated = rowToUser(rows[0]);
                const role = updated.role === 'admin' ? 'admin' : 'co_admin';
                return jsonResponse(request, {
                    success: true,
                    role,
                    name: updated.name,
                    username: updated.username || updated.email,
                    redirect: '/dashboard'
                }, 200, {}, panelSessionCookies(request, { role, name: updated.name, username: updated.username || updated.email, citizenId: null }));
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Users GET (Admin only)
        if (normalizedPath === '/api/users' && method === 'GET') {
            if (!isAdmin) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            try {
                const sql = getSql(env);
                const rows = await sql`SELECT * FROM users WHERE is_active = TRUE ORDER BY created_at ASC, id ASC`;
                return jsonResponse(request, rows.map((r) => sanitizeUserForClient(rowToUser(r))));
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Users Invite POST (Admin only)
        if (normalizedPath === '/api/users/invite' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const payload = await request.json();
                const email = String(payload.email || '').trim().toLowerCase();
                const name = String(payload.name || '').trim();
                const role = payload.role === 'admin' ? 'admin' : 'co_admin';
                if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    return jsonResponse(request, { error: 'সঠিক Gmail / ইমেইল ঠিকানা লিখুন।' }, 400);
                }
                const sql = getSql(env);
                const existing = await sql`
                    SELECT * FROM users WHERE LOWER(COALESCE(email, '')) = ${email} OR LOWER(username) = ${email} LIMIT 1
                `;
                if (existing[0]) {
                    const nextName = nullIfEmpty(name) || existing[0].name || email.split('@')[0];
                    const updated = await sql`
                        UPDATE users SET email = ${email}, role = ${role}, name = ${nextName}, is_active = TRUE
                        WHERE id = ${existing[0].id}
                        RETURNING *
                    `;
                    return jsonResponse(request, { success: true, updated: true, user: sanitizeUserForClient(rowToUser(updated[0])) });
                }
                const inviterRows = sessionUsername
                    ? await sql`SELECT id FROM users WHERE LOWER(username) = LOWER(${sessionUsername}) OR LOWER(COALESCE(email, '')) = LOWER(${sessionUsername}) LIMIT 1`
                    : [];
                const invitedById = inviterRows[0] ? inviterRows[0].id : null;
                const newId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                const inserted = await sql`
                    INSERT INTO users (id, username, email, name, role, needs_setup, invite_status, invited_by, invited_at, is_active)
                    VALUES (${newId}, ${email}, ${email}, ${nullIfEmpty(name) || email.split('@')[0]}, ${role}, TRUE, 'pending', ${invitedById}, NOW(), TRUE)
                    RETURNING *
                `;
                return jsonResponse(request, { success: true, updated: false, user: sanitizeUserForClient(rowToUser(inserted[0])) });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Users Save POST (Admin only)
        if (normalizedPath === '/api/users' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const incomingUsers = await request.json();
                if (!Array.isArray(incomingUsers)) return jsonResponse(request, { error: 'Invalid users format' }, 400);
                const sql = getSql(env);
                const prevRows = await sql`SELECT * FROM users WHERE is_active = TRUE`;
                const prevList = prevRows.map(rowToUser);
                const merged = incomingUsers.map((u) => {
                    const prev = prevList.find((p) =>
                        (u.id && p.id === u.id) ||
                        (u.username && p.username && p.username.toLowerCase() === String(u.username).toLowerCase()) ||
                        (u.email && p.email && p.email.toLowerCase() === String(u.email).toLowerCase())
                    );
                    const email = String(u.email || (prev && prev.email) || '').trim().toLowerCase();
                    const username = String(u.username || email || (prev && prev.username) || '').trim();
                    const role = u.role === 'admin' ? 'admin' : 'co_admin';
                    const rec = {
                        id: u.id || (prev && prev.id) || `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        username,
                        email,
                        name: String(u.name || '').trim() || username || email,
                        mobile: String(u.mobile !== undefined ? u.mobile : ((prev && prev.mobile) || '')).trim(),
                        role,
                        needsSetup: u.needsSetup !== undefined ? Boolean(u.needsSetup) : Boolean(prev && prev.needsSetup),
                        inviteStatus: u.inviteStatus || (prev && prev.inviteStatus) || (u.needsSetup ? 'pending' : 'active'),
                        invitedBy: (prev && prev.invitedBy) || u.invitedBy || null,
                        invitedAt: (prev && prev.invitedAt) || u.invitedAt || null,
                        passwordHash: (prev && prev.passwordHash) || ''
                    };
                    const newPass = typeof u.password === 'string' ? u.password.trim() : '';
                    if (newPass.length > 0) {
                        rec.passwordHash = hashPassword(newPass);
                        rec.needsSetup = false;
                        rec.inviteStatus = 'active';
                    }
                    return rec;
                });

                const ids = merged.map((u) => u.id);
                const idSet = new Set(ids);
                const UPSERT_USER = `
                    INSERT INTO users (id, username, email, password_hash, name, mobile, role, needs_setup, invite_status, invited_by, invited_at, is_active)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, TRUE)
                    ON CONFLICT (id) DO UPDATE SET
                        username = EXCLUDED.username,
                        email = EXCLUDED.email,
                        password_hash = EXCLUDED.password_hash,
                        name = EXCLUDED.name,
                        mobile = EXCLUDED.mobile,
                        role = EXCLUDED.role,
                        needs_setup = EXCLUDED.needs_setup,
                        invite_status = EXCLUDED.invite_status,
                        invited_by = EXCLUDED.invited_by,
                        invited_at = EXCLUDED.invited_at,
                        is_active = TRUE
                `;
                const queries = merged.map((u) => sql.query(UPSERT_USER, [
                    u.id, u.username, nullIfEmpty(u.email), nullIfEmpty(u.passwordHash),
                    u.name, nullIfEmpty(u.mobile), u.role, Boolean(u.needsSetup),
                    u.inviteStatus === 'pending' ? 'pending' : 'active', null, normalizeIsoTimestamp(u.invitedAt)
                ]));
                for (const u of merged) {
                    if (u.invitedBy && idSet.has(u.invitedBy)) {
                        queries.push(sql.query('UPDATE users SET invited_by = $2 WHERE id = $1', [u.id, u.invitedBy]));
                    }
                }
                queries.push(ids.length === 0
                    ? sql.query('DELETE FROM users', [])
                    : sql.query('DELETE FROM users WHERE NOT (id = ANY($1::text[]))', [ids]));
                await sql.transaction(queries);
                return jsonResponse(request, { success: true, count: merged.length });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Specific Citizen Profile GET
        if (normalizedPath === '/api/citizen/profile' && method === 'GET') {
            const id = url.searchParams.get('id');
            if (!id) return jsonResponse(request, { error: 'ID missing' }, 400);
            if (!(isPanelUser || (sessionRole === 'citizen' && sessionCitizenId === id))) {
                return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            }
            try {
                const sql = getSql(env);
                const rows = await sql`SELECT * FROM citizens WHERE id = ${String(id)} AND is_active = TRUE LIMIT 1`;
                if (!rows[0]) return jsonResponse(request, { error: 'নাগরিক পাওয়া যায়নি' }, 404);
                return jsonResponse(request, rowToCitizen(rows[0], false));
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // All Citizens GET (Panel only; compact summary columns + optional limit/offset pagination for 24k+ scale)
        if (normalizedPath === '/api/citizens' && method === 'GET') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            try {
                const sql = getSql(env);
                const wantFull = url.searchParams.get('full') === '1';
                const wantEnvelope = url.searchParams.get('envelope') === '1';
                const limitParam = url.searchParams.get('limit');
                const offsetParam = url.searchParams.get('offset');
                const hasLimit = limitParam !== null && String(limitParam).trim() !== '';
                const safeLimit = hasLimit ? Math.max(1, Math.min(10000, parseInt(limitParam, 10) || 5000)) : null;
                const safeOffset = Math.max(0, parseInt(offsetParam || '0', 10) || 0);

                const selectCols = wantFull ? '*' : CITIZEN_SUMMARY_COLUMNS;
                const mapper = wantFull ? ((r) => rowToCitizen(r, false)) : rowToCitizenSummary;

                if (safeLimit === null) {
                    const rows = await sql.query(
                        `SELECT ${selectCols} FROM citizens WHERE is_active = TRUE ORDER BY created_at DESC, id ASC`,
                        []
                    );
                    const items = rows.map(mapper);
                    return jsonResponse(
                        request,
                        wantEnvelope ? { items, total: items.length, offset: 0, limit: items.length, hasMore: false } : items,
                        200,
                        { 'Cache-Control': 'no-store' }
                    );
                }

                const [countRows, rows] = await Promise.all([
                    sql`SELECT COUNT(*)::int AS count FROM citizens WHERE is_active = TRUE`,
                    sql.query(
                        `SELECT ${selectCols} FROM citizens WHERE is_active = TRUE ORDER BY created_at DESC, id ASC LIMIT $1 OFFSET $2`,
                        [safeLimit, safeOffset]
                    )
                ]);
                const total = (countRows[0] && countRows[0].count) || 0;
                const items = rows.map(mapper);
                return jsonResponse(
                    request,
                    wantEnvelope
                        ? { items, total, offset: safeOffset, limit: safeLimit, hasMore: safeOffset + items.length < total }
                        : items,
                    200,
                    { 'Cache-Control': 'no-store' }
                );
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Fast server-side citizen match for scanner (Panel only; avoids downloading 24k+ rows)
        const matchCitizensWorker = async (input = {}) => {
            const normDigitsW = (v) => String(v || '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
            const stripHonW = (s) => String(s || '').toLowerCase()
                .replace(/[\u200B-\u200D\uFEFF]/g, '')
                .replace(/[.:ঃ,।'"`\-]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
                .replace(/^(মোছা|মো|মুহাম্মদ|মুহাম্মাদ|মোহাম্মদ|মোহাম্মাদ|md|mst|mohammad|muhammad)\s+/g, '')
                .trim();
            const escLikeW = (s) => String(s || '').replace(/[\\%_]/g, '\\$&');
            const normDateW = (raw) => {
                const s = normDigitsW(raw).trim();
                let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
                if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
                m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
                if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31) return `${m[1]}-${m[2]}-${m[3]}`;
                m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
                if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
                return '';
            };
            const phonBnW = (s) => stripHonW(s)
                .replace(/য\u09BC/g, 'জ')
                .replace(/[ডঢ]\u09BC/g, 'র')
                .replace(/\u09BC/g, '')
                .replace(/[ঃঁ]/g, '')
                .replace(/[ী]/g, 'ি')
                .replace(/[ূ]/g, 'ু')
                .replace(/ণ/g, 'ন')
                .replace(/[শষছ]/g, 'স')
                .replace(/[যয়]/g, 'জ')
                .replace(/[ড়ড়]/g, 'র')
                .replace(/[^\u0980-\u09FFa-z0-9\s]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
            const overlapW = (qt, target) => {
                if (!qt.length || !target) return 0;
                const tn = phonBnW(target);
                if (!tn) return 0;
                const tt = tn.split(' ').filter((x) => x.length >= 2);
                let hits = 0;
                for (const qRaw of qt) {
                    const q = phonBnW(qRaw);
                    if (!q) continue;
                    if (tn.includes(q) || tt.some((t) => t.includes(q) || (q.length >= 4 && t.length >= 4 && q.slice(0, 4) === t.slice(0, 4)))) hits++;
                }
                return hits / qt.length;
            };

            const nameBn = String(input.nameBn || '').trim();
            const nameEn = String(input.nameEn || '').trim();
            const fatherName = String(input.fatherName || '').trim();
            const motherName = String(input.motherName || '').trim();
            const dobIso = normDateW(input.dob);
            const nid = normDigitsW(input.nid).replace(/\D/g, '');
            const q = {
                nameBnNorm: stripHonW(nameBn),
                nameEnNorm: stripHonW(nameEn),
                nameBnTokens: stripHonW(nameBn).split(' ').filter((t) => t.length >= 2).slice(0, 4),
                nameEnTokens: stripHonW(nameEn).split(' ').filter((t) => t.length >= 2).slice(0, 4),
                fatherNorm: stripHonW(fatherName),
                fatherTokens: stripHonW(fatherName).split(' ').filter((t) => t.length >= 2).slice(0, 4),
                motherNorm: stripHonW(motherName),
                motherTokens: stripHonW(motherName).split(' ').filter((t) => t.length >= 2).slice(0, 4),
                dobIso,
                nid
            };
            const providedCount = [Boolean(q.nameBnNorm || q.nameEnNorm), Boolean(q.fatherNorm), Boolean(q.motherNorm), Boolean(q.dobIso), Boolean(q.nid.length >= 6)].filter(Boolean).length;
            if (providedCount === 0) return [];

            const sql = getSql(env);
            const minScore = providedCount === 1 ? 16 : 28;
            const scoreRowsW = (rows) => {
                const list = [];
                for (const r of rows || []) {
                    let score = 0;
                    const reasons = [];
                    const cNid = normDigitsW(r.nid).replace(/\D/g, '');
                    const cSnid = normDigitsW(r.smart_nid).replace(/\D/g, '');
                    const cVot = normDigitsW(r.voter_no).replace(/\D/g, '');
                    const cDob = normDateW(formatDateOutput(r.dob));
                    if (q.nid.length >= 6) {
                        const exact = (cNid && cNid === q.nid) || (cSnid && cSnid === q.nid) || (cVot && cVot === q.nid);
                        const suffix = q.nid.length >= 8 && ((cNid && cNid.endsWith(q.nid)) || (cSnid && cSnid.endsWith(q.nid)) || (cVot && cVot.endsWith(q.nid)));
                        if (exact) { score = Math.max(score, 100); reasons.push('এনআইডি/ভোটার নম্বর মিলেছে'); }
                        else if (suffix) { score = Math.max(score, 94); reasons.push('নম্বর আংশিক মিলেছে'); }
                    }
                    if (q.dobIso && cDob && q.dobIso === cDob) { score += 38; reasons.push('জন্ম তারিখ মিলেছে'); }
                    const bnO = overlapW(q.nameBnTokens, r.name_bn);
                    const enO = overlapW(q.nameEnTokens, r.name_en);
                    const bestName = Math.max(bnO, enO);
                    const fullTokenName = (q.nameBnTokens.length >= 2 && bnO >= 1) || (q.nameEnTokens.length >= 2 && enO >= 1);
                    if ((q.nameBnNorm && phonBnW(r.name_bn) === phonBnW(q.nameBnNorm)) || (q.nameEnNorm && stripHonW(r.name_en) === q.nameEnNorm) || fullTokenName) { score += 55; reasons.push('নাম সম্পূর্ণ মিলেছে'); }
                    else if (bestName >= 0.75) { score += 46; reasons.push('নাম প্রায় মিলেছে'); }
                    else if (bestName >= 0.45) { score += 28; reasons.push('নামের অংশ মিলেছে'); }
                    const fO = overlapW(q.fatherTokens, r.father_name);
                    if ((q.fatherNorm && phonBnW(r.father_name) === phonBnW(q.fatherNorm)) || (q.fatherTokens.length >= 2 && fO >= 1)) { score += 38; reasons.push('পিতার নাম সম্পূর্ণ মিলেছে'); }
                    else if (fO >= 0.75) { score += 30; reasons.push('পিতার নাম প্রায় মিলেছে'); }
                    else if (fO >= 0.45) { score += 18; reasons.push('পিতার নামের অংশ মিলেছে'); }
                    const mO = overlapW(q.motherTokens, r.mother_name);
                    if ((q.motherNorm && phonBnW(r.mother_name) === phonBnW(q.motherNorm)) || (q.motherTokens.length >= 2 && mO >= 1)) { score += 36; reasons.push('মাতার নাম সম্পূর্ণ মিলেছে'); }
                    else if (mO >= 0.75) { score += 28; reasons.push('মাতার নাম প্রায় মিলেছে'); }
                    else if (mO >= 0.45) { score += 16; reasons.push('মাতার নামের অংশ মিলেছে'); }
                    const finalScore = Math.min(100, Math.round(score));
                    if (finalScore >= minScore) {
                        list.push({
                            score: finalScore,
                            reasons,
                            citizen: {
                                id: r.id || '', serialNo: r.serial_no || '', voterNo: r.voter_no || '',
                                voterAreaCode: r.voter_area_code || '', voterAreaName: r.voter_area_name || r.village || '',
                                ward: r.ward || '', gender: r.gender || '', nameBn: r.name_bn || '', nameEn: r.name_en || '',
                                fatherName: r.father_name || '', motherName: r.mother_name || '', dob: formatDateOutput(r.dob)
                            }
                        });
                    }
                }
                list.sort((a, b) => b.score - a.score);
                return list.slice(0, 15);
            };

            // Fast path 1: exact NID / Smart NID / Voter No lookup
            if (q.nid.length >= 10) {
                const exactRows = await sql.query(
                    `SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
                            name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
                     FROM citizens
                     WHERE is_active = TRUE AND (nid = $1 OR smart_nid = $1 OR voter_no = $1)
                     LIMIT 10`,
                    [q.nid]
                );
                const exactScored = scoreRowsW(exactRows);
                if (exactScored.length > 0 && exactScored[0].score >= 95) {
                    return exactScored;
                }
            }

            // Fast path 2: exact DOB lookup
            if (q.dobIso) {
                const dobRows = await sql.query(
                    `SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
                            name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
                     FROM citizens
                     WHERE is_active = TRUE AND dob = $1::date
                     LIMIT 120`,
                    [q.dobIso]
                );
                const dobScored = scoreRowsW(dobRows);
                if (dobScored.length > 0 && dobScored[0].score >= 85) {
                    return dobScored;
                }
            }

            const params = [];
            const orClauses = [];
            const rankTerms = [];
            if (q.nid.length >= 6) {
                params.push(q.nid);
                const idx = params.length;
                orClauses.push(`nid = $${idx}`, `smart_nid = $${idx}`, `voter_no = $${idx}`);
                rankTerms.push(`(CASE WHEN nid = $${idx} OR smart_nid = $${idx} OR voter_no = $${idx} THEN 100 ELSE 0 END)`);
                if (q.nid.length >= 8) {
                    params.push(`%${escLikeW(q.nid)}`);
                    const sIdx = params.length;
                    orClauses.push(`nid LIKE $${sIdx} ESCAPE '\\'`, `smart_nid LIKE $${sIdx} ESCAPE '\\'`);
                    rankTerms.push(`(CASE WHEN nid LIKE $${sIdx} ESCAPE '\\' OR smart_nid LIKE $${sIdx} ESCAPE '\\' THEN 80 ELSE 0 END)`);
                }
            }
            if (q.dobIso) {
                params.push(q.dobIso);
                const dIdx = params.length;
                orClauses.push(`dob = $${dIdx}::date`);
                rankTerms.push(`(CASE WHEN dob = $${dIdx}::date THEN 45 ELSE 0 END)`);
            }
            for (const tok of q.nameBnTokens.slice(0, 2)) {
                params.push(`%${escLikeW(tok)}%`);
                const nIdx = params.length;
                orClauses.push(`COALESCE(name_bn, '') ILIKE $${nIdx} ESCAPE '\\'`);
                rankTerms.push(`(CASE WHEN COALESCE(name_bn, '') ILIKE $${nIdx} ESCAPE '\\' THEN 25 ELSE 0 END)`);
            }
            for (const tok of q.nameEnTokens.slice(0, 2)) {
                params.push(`%${escLikeW(tok)}%`);
                const eIdx = params.length;
                orClauses.push(`COALESCE(name_en, '') ILIKE $${eIdx} ESCAPE '\\'`);
                rankTerms.push(`(CASE WHEN COALESCE(name_en, '') ILIKE $${eIdx} ESCAPE '\\' THEN 25 ELSE 0 END)`);
            }
            if (q.fatherTokens.length > 0) {
                params.push(`%${escLikeW(q.fatherTokens.reduce((a, b) => (b.length > a.length ? b : a), q.fatherTokens[0]))}%`);
                const fIdx = params.length;
                orClauses.push(`COALESCE(father_name, '') ILIKE $${fIdx} ESCAPE '\\'`);
                rankTerms.push(`(CASE WHEN COALESCE(father_name, '') ILIKE $${fIdx} ESCAPE '\\' THEN 20 ELSE 0 END)`);
            }
            if (q.motherTokens.length > 0) {
                params.push(`%${escLikeW(q.motherTokens.reduce((a, b) => (b.length > a.length ? b : a), q.motherTokens[0]))}%`);
                const mIdx = params.length;
                orClauses.push(`COALESCE(mother_name, '') ILIKE $${mIdx} ESCAPE '\\'`);
                rankTerms.push(`(CASE WHEN COALESCE(mother_name, '') ILIKE $${mIdx} ESCAPE '\\' THEN 18 ELSE 0 END)`);
            }
            if (orClauses.length === 0) return [];

            params.push(200);
            const orderExpr = rankTerms.length > 0 ? `(${rankTerms.join(' + ')}) DESC` : 'id DESC';
            const rows = await sql.query(
                `SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
                        name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
                 FROM citizens
                 WHERE is_active = TRUE AND (${orClauses.join(' OR ')})
                 ORDER BY ${orderExpr}
                 LIMIT $${params.length}`,
                params
            );
            return scoreRowsW(rows);
        };

        if (normalizedPath === '/api/citizens/match' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const payload = await request.json().catch(() => ({}));
                const matches = await matchCitizensWorker(payload || {});
                return jsonResponse(request, { matches }, 200, { 'Cache-Control': 'no-store' });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Upsert single citizen POST (Panel only; avoids re-uploading 24k+ rows)
        if (normalizedPath === '/api/citizens/upsert' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const payload = await request.json();
                const incoming = (payload && typeof payload === 'object' && payload.citizen && typeof payload.citizen === 'object')
                    ? payload.citizen
                    : payload;
                if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
                    return jsonResponse(request, { error: 'Invalid citizen data' }, 400);
                }
                const nameBn = String(incoming.nameBn || incoming.nameEn || '').trim();
                if (!nameBn) {
                    return jsonResponse(request, { error: 'অনুগ্রহ করে অন্তত ভোটারের নাম (বাংলা) লিখুন।' }, 400);
                }
                const sql = getSql(env);
                const incomingId = nullIfEmpty(incoming.id);
                let existingRow = null;
                if (incomingId) {
                    const foundRows = await sql`SELECT * FROM citizens WHERE id = ${incomingId} LIMIT 1`;
                    existingRow = foundRows[0] || null;
                }
                const existing = existingRow ? rowToCitizen(existingRow, true) : null;
                const merged = existing ? { ...existing, ...incoming, id: existing.id } : {
                    ...incoming,
                    id: incomingId || `citizen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
                };
                if (isCoAdmin) {
                    if (existing && existing.role) merged.role = existing.role;
                    else delete merged.role;
                    merged.approved = false;
                } else if (isAdmin) {
                    if (merged.approved === undefined) merged.approved = existing ? Boolean(existing.approved) : true;
                }
                const params = buildCitizenParams(merged, existingRow ? (existingRow.extra_data || {}) : {});
                await sql.query(CITIZEN_UPSERT_SQL, params);
                const savedRows = await sql`SELECT * FROM citizens WHERE id = ${params[0]} LIMIT 1`;
                ctx.waitUntil(purgePublicCaches(url.origin));
                return jsonResponse(request, {
                    success: true,
                    citizen: savedRows[0] ? rowToCitizen(savedRows[0], false) : null
                });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Delete single citizen POST (Admin only)
        if (normalizedPath === '/api/citizens/delete' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন তথ্য মুছে ফেলতে পারবেন।' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const payload = await request.json();
                const id = nullIfEmpty(payload && payload.id);
                if (!id) return jsonResponse(request, { error: 'নাগরিকের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                const rows = await sql`DELETE FROM citizens WHERE id = ${id} RETURNING id`;
                if (rows.length === 0) return jsonResponse(request, { error: 'নাগরিক পাওয়া যায়নি।' }, 404);
                ctx.waitUntil(purgePublicCaches(url.origin));
                return jsonResponse(request, { success: true, id });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Approve single citizen POST (Admin only)
        if (normalizedPath === '/api/citizens/approve' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন অনুমোদন করতে পারবেন।' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const payload = await request.json();
                const id = nullIfEmpty(payload && payload.id);
                if (!id) return jsonResponse(request, { error: 'নাগরিকের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                const inviterRows = sessionUsername
                    ? await sql`SELECT id FROM users WHERE LOWER(username) = LOWER(${sessionUsername}) OR LOWER(COALESCE(email, '')) = LOWER(${sessionUsername}) LIMIT 1`
                    : [];
                const approvedById = inviterRows[0] ? inviterRows[0].id : null;
                const rows = await sql`
                    UPDATE citizens
                    SET approved = TRUE,
                        approved_at = NOW(),
                        approved_by = COALESCE(${approvedById}, approved_by)
                    WHERE id = ${id} AND is_active = TRUE
                    RETURNING id
                `;
                if (rows.length === 0) return jsonResponse(request, { error: 'নাগরিক পাওয়া যায়নি।' }, 404);
                ctx.waitUntil(purgePublicCaches(url.origin));
                return jsonResponse(request, { success: true, id });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Approve all pending citizens POST (Admin only)
        if (normalizedPath === '/api/citizens/approve-all' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন সব তথ্য অনুমোদন করতে পারবেন।' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const sql = getSql(env);
                const inviterRows = sessionUsername
                    ? await sql`SELECT id FROM users WHERE LOWER(username) = LOWER(${sessionUsername}) OR LOWER(COALESCE(email, '')) = LOWER(${sessionUsername}) LIMIT 1`
                    : [];
                const approvedById = inviterRows[0] ? inviterRows[0].id : null;
                const rows = await sql`
                    UPDATE citizens
                    SET approved = TRUE,
                        approved_at = NOW(),
                        approved_by = COALESCE(${approvedById}, approved_by)
                    WHERE is_active = TRUE AND approved = FALSE
                    RETURNING id
                `;
                ctx.waitUntil(purgePublicCaches(url.origin));
                return jsonResponse(request, { success: true, count: rows.length });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Save Citizens POST (Panel only)
        if (normalizedPath === '/api/citizens' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const incomingData = await request.json();
                if (!Array.isArray(incomingData)) return jsonResponse(request, { error: 'Invalid data format' }, 400);
                const sql = getSql(env);
                const existingRows = await sql`SELECT * FROM citizens WHERE is_active = TRUE`;
                const existingData = existingRows.map((r) => rowToCitizen(r, false));
                const extraById = new Map(existingRows.map((r) => [r.id, r.extra_data || {}]));

                const finalData = incomingData.map((raw) => {
                    const citizen = { ...raw };
                    const existing = existingData.find((c) => c.id === citizen.id);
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
                    } else if (isAdmin && citizen.approved === undefined) {
                        citizen.approved = true;
                    }
                    return citizen;
                });

                const ids = [];
                const queries = [];
                for (const c of finalData) {
                    const params = buildCitizenParams(c, extraById.get(c.id));
                    ids.push(params[0]);
                    queries.push(sql.query(CITIZEN_UPSERT_SQL, params));
                }
                queries.push(ids.length === 0
                    ? sql.query('DELETE FROM citizens', [])
                    : sql.query('DELETE FROM citizens WHERE NOT (id = ANY($1::text[]))', [ids]));
                await sql.transaction(queries);
                ctx.waitUntil(purgePublicCaches(url.origin));
                return jsonResponse(request, { success: true, count: ids.length });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Admin Access Requests: lazy table init + public submit + admin list/approve/reject
        if (normalizedPath === '/api/access-requests' || normalizedPath === '/api/access-requests/approve' || normalizedPath === '/api/access-requests/reject') {
            const ensureTable = async (sql) => {
                await sql`
                    CREATE TABLE IF NOT EXISTS admin_access_requests (
                        id TEXT PRIMARY KEY,
                        mobile TEXT NOT NULL,
                        email TEXT NOT NULL,
                        nid TEXT NOT NULL,
                        status TEXT NOT NULL DEFAULT 'pending',
                        assigned_role TEXT,
                        reviewed_by TEXT,
                        reviewed_at TIMESTAMPTZ,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                `;
            };
            const mapReq = (row) => ({
                id: row.id,
                mobile: row.mobile || '',
                email: row.email || '',
                nid: row.nid || '',
                status: row.status || 'pending',
                assignedRole: row.assigned_role || null,
                reviewedBy: row.reviewed_by || null,
                reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
                createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString()
            });

            if (normalizedPath === '/api/access-requests' && method === 'POST') {
                if (!isSameOriginRequest(request)) {
                    return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                }
                try {
                    const payload = await request.json();
                    const mobile = toAsciiDigits(payload && payload.mobile).replace(/[\s\-()]/g, '');
                    const email = String((payload && payload.email) || '').trim().toLowerCase();
                    const nid = toAsciiDigits(payload && payload.nid).replace(/[\s\-]/g, '');

                    if (!mobile || !/^\+?\d{10,15}$/.test(mobile)) {
                        return jsonResponse(request, { error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' }, 400);
                    }
                    if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                        return jsonResponse(request, { error: 'সঠিক Gmail / ইমেইল ঠিকানা লিখুন।' }, 400);
                    }
                    if (!nid || !/^\d{8,20}$/.test(nid)) {
                        return jsonResponse(request, { error: 'সঠিক জাতীয় পরিচয়পত্র (NID) নম্বর দিন।' }, 400);
                    }

                    const sql = getSql(env);
                    await ensureTable(sql);
                    const existing = await sql`
                        SELECT id FROM admin_access_requests
                        WHERE LOWER(email) = ${email} AND status = 'pending'
                        LIMIT 1
                    `;
                    if (existing && existing.length > 0) {
                        return jsonResponse(request, {
                            error: 'এই জিমেইল দিয়ে ইতোমধ্যে একটি আবেদন অপেক্ষমান রয়েছে। অনুগ্রহ করে অ্যাডমিনের অনুমোদনের অপেক্ষা করুন।'
                        }, 409);
                    }
                    const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                    const rows = await sql`
                        INSERT INTO admin_access_requests (id, mobile, email, nid, status)
                        VALUES (${id}, ${mobile}, ${email}, ${nid}, 'pending')
                        RETURNING *
                    `;
                    return jsonResponse(request, {
                        success: true,
                        message: 'আপনার আবেদনটি সফলভাবে জমা হয়েছে। অ্যাডমিন যাচাই করে অনুমোদন দিলে Google দিয়ে লগইন করতে পারবেন।',
                        request: mapReq(rows[0])
                    }, 201);
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if (normalizedPath === '/api/access-requests' && method === 'GET') {
                if (!isAdmin) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
                try {
                    const sql = getSql(env);
                    await ensureTable(sql);
                    const rows = await sql`
                        SELECT * FROM admin_access_requests
                        ORDER BY
                            CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
                            created_at DESC
                        LIMIT 300
                    `;
                    return jsonResponse(request, rows.map(mapReq));
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if ((normalizedPath === '/api/access-requests/approve' || normalizedPath === '/api/access-requests/reject') && method === 'POST') {
                if (!isAdmin) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
                if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                const action = normalizedPath.endsWith('/approve') ? 'approve' : 'reject';
                try {
                    const payload = await request.json();
                    const id = String((payload && payload.id) || '').trim();
                    const role = payload && payload.role === 'admin' ? 'admin' : 'co_admin';
                    if (!id) return jsonResponse(request, { error: 'আবেদনের আইডি পাওয়া যায়নি।' }, 400);

                    const sql = getSql(env);
                    await ensureTable(sql);
                    const found = await sql`SELECT * FROM admin_access_requests WHERE id = ${id} LIMIT 1`;
                    if (!found[0]) return jsonResponse(request, { error: 'আবেদনটি পাওয়া যায়নি।' }, 404);
                    const reqRow = found[0];

                    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
                    const assignedRole = action === 'approve' ? role : null;
                    const updatedRows = await sql`
                        UPDATE admin_access_requests
                        SET status = ${nextStatus},
                            assigned_role = ${assignedRole},
                            reviewed_by = ${nullIfEmpty(sessionUsername || sessionName || 'admin')},
                            reviewed_at = NOW()
                        WHERE id = ${id}
                        RETURNING *
                    `;

                    let userObj = null;
                    if (action === 'approve') {
                        const email = String(reqRow.email || '').trim().toLowerCase();
                        const existingUser = await sql`
                            SELECT * FROM users WHERE LOWER(COALESCE(email, '')) = ${email} OR LOWER(username) = ${email} LIMIT 1
                        `;
                        if (existingUser[0]) {
                            const uUpd = await sql`
                                UPDATE users
                                SET email = ${email}, role = ${assignedRole}, is_active = TRUE,
                                    mobile = COALESCE(NULLIF(mobile, ''), ${nullIfEmpty(reqRow.mobile)})
                                WHERE id = ${existingUser[0].id}
                                RETURNING *
                            `;
                            userObj = sanitizeUserForClient(rowToUser(uUpd[0]));
                        } else {
                            const inviterRows = sessionUsername
                                ? await sql`SELECT id FROM users WHERE LOWER(username) = LOWER(${sessionUsername}) OR LOWER(COALESCE(email, '')) = LOWER(${sessionUsername}) LIMIT 1`
                                : [];
                            const invitedById = inviterRows[0] ? inviterRows[0].id : null;
                            const newId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                            const inserted = await sql`
                                INSERT INTO users (id, username, email, name, mobile, role, needs_setup, invite_status, invited_by, invited_at, is_active)
                                VALUES (${newId}, ${email}, ${email}, ${email.split('@')[0]}, ${nullIfEmpty(reqRow.mobile)}, ${assignedRole}, TRUE, 'pending', ${invitedById}, NOW(), TRUE)
                                RETURNING *
                            `;
                            userObj = sanitizeUserForClient(rowToUser(inserted[0]));
                        }
                    }

                    return jsonResponse(request, {
                        success: true,
                        action,
                        request: mapReq(updatedRows[0]),
                        user: userObj
                    });
                } catch (err) {
                    return errorResponse(request, err);
                }
            }
        }

        // Site Settings (Public cached GET, Admin-only POST)
        if (normalizedPath === '/api/site-settings') {
            const DEFAULT_HONOR_ROLL_W = {
                enabled: true,
                unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
                title: 'নির্বাচিত সম্মানিত পঞ্চায়েত, প্রেসিডেন্ট ও চেয়ারম্যানগণের নামের তালিকা',
                location: 'উপজেলা: সদর, জেলা: ময়মনসিংহ',
                footer: 'জনসেবা ঐতিহ্য, উন্নয়নে অগ্রযাত্রা — ১নং অষ্টধার ইউনিয়ন পরিষদ, ময়মনসিংহ',
                rows: [
                    { sl: '০১', name: 'মরহুম ছমির উদ্দিন সরকার', designation: 'পঞ্চায়েত', tenure: '—', current: false },
                    { sl: '০২', name: 'স্বর্গীয় হৃদয় তরফদার', designation: 'পঞ্চায়েত', tenure: '—', current: false },
                    { sl: '০৩', name: 'মরহুম মুন্সি আক্তার আলী', designation: 'প্রেসিডেন্ট ৪ বারের নির্বাচিত', tenure: '—', current: false },
                    { sl: '০৪', name: 'মরহুম আইন উদ্দিন মাস্টার', designation: 'প্রেসিডেন্ট ও চেয়ারম্যান ২ বারের নির্বাচিত', tenure: '—', current: false },
                    { sl: '০৫', name: 'মরহুম নূর আহাম্মদ সরকার', designation: 'চেয়ারম্যান', tenure: '—', current: false },
                    { sl: '০৬', name: 'মরহুম আব্বাস আলী', designation: 'চেয়ারম্যান', tenure: '—', current: false },
                    { sl: '০৭', name: 'মরহুম শামছুল হক মন্টু', designation: '৩ বারের নির্বাচিত চেয়ারম্যান', tenure: '—', current: false },
                    { sl: '০৮', name: 'মরহুম ওয়াজেদ আলী', designation: 'চেয়ারম্যান', tenure: '—', current: false },
                    { sl: '০৯', name: 'মোঃ আঃ কাদের', designation: 'চেয়ারম্যান', tenure: '২০০৩-২০১১', current: false },
                    { sl: '১০', name: 'মোঃ শফিকুল হক বাবলু', designation: 'চেয়ারম্যান', tenure: '২০১১-২০১৬', current: false },
                    { sl: '১১', name: 'মোঃ তারেক হাসান মুক্তা', designation: 'চেয়ারম্যান', tenure: '২০১৬-২০২১', current: false },
                    { sl: '১২', name: 'এমদাদুল হক আরমান', designation: 'চেয়ারম্যান', tenure: '২০২১ থেকে চলমান', current: true }
                ]
            };
            const toBnSlW = (num) => {
                const m = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
                return String(num).replace(/[0-9]/g, (d) => m[d] || d);
            };
            const sanitizeHonorRollW = (input) => {
                const src = input && typeof input === 'object' ? input : {};
                const cs = (v, def, max) => (v !== undefined && v !== null ? String(v).trim().slice(0, max) || def : def);
                let rows = DEFAULT_HONOR_ROLL_W.rows.map((r) => ({ ...r }));
                if (Array.isArray(src.rows)) {
                    rows = src.rows.slice(0, 60).map((r, idx) => {
                        const row = r && typeof r === 'object' ? r : {};
                        const fallbackSl = toBnSlW(String(idx + 1).padStart(2, '0'));
                        return {
                            sl: String(row.sl ?? fallbackSl).trim().slice(0, 12) || fallbackSl,
                            name: String(row.name || '').trim().slice(0, 140),
                            designation: String(row.designation || '').trim().slice(0, 160),
                            tenure: String(row.tenure || '').trim().slice(0, 80) || '—',
                            current: Boolean(row.current)
                        };
                    }).filter((r) => r.name.length > 0);
                }
                return {
                    enabled: src.enabled !== false,
                    unionTitle: cs(src.unionTitle, DEFAULT_HONOR_ROLL_W.unionTitle, 140),
                    title: cs(src.title, DEFAULT_HONOR_ROLL_W.title, 220),
                    location: cs(src.location, DEFAULT_HONOR_ROLL_W.location, 160),
                    footer: cs(src.footer, DEFAULT_HONOR_ROLL_W.footer, 220),
                    rows
                };
            };
            const ensureSiteSettingsTable = async (sql) => {
                await sql`
                    CREATE TABLE IF NOT EXISTS site_settings (
                        setting_key TEXT PRIMARY KEY,
                        setting_value JSONB NOT NULL,
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                `;
            };

            if (method === 'GET') {
                const cacheKey = new Request(`${url.origin}/api/site-settings`);
                const cache = caches.default;
                const cached = await cache.match(cacheKey);
                if (cached) return cached;
                try {
                    const sql = getSql(env);
                    await ensureSiteSettingsTable(sql);
                    const rows = await sql`
                        SELECT setting_value FROM site_settings
                        WHERE setting_key = 'portal'
                        LIMIT 1
                    `;
                    const val = rows[0] && rows[0].setting_value && typeof rows[0].setting_value === 'object'
                        ? rows[0].setting_value
                        : {};
                    const resp = jsonResponse(request, {
                        leadershipSectionEnabled: val.leadershipSectionEnabled !== false,
                        honorRoll: sanitizeHonorRollW(val.honorRoll)
                    }, 200, {
                        'Cache-Control': 'public, max-age=30, s-maxage=120'
                    });
                    ctx.waitUntil(cache.put(cacheKey, resp.clone()));
                    return resp;
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if (method === 'POST') {
                if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন সেটিংস পরিবর্তন করতে পারবেন।' }, 403);
                if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                try {
                    const payload = await request.json();
                    const hasLeadership = payload && typeof payload.leadershipSectionEnabled === 'boolean';
                    const hasHonorRoll = payload && payload.honorRoll && typeof payload.honorRoll === 'object';
                    if (!hasLeadership && !hasHonorRoll) {
                        return jsonResponse(request, { error: 'সঠিক সেটিংস তথ্য প্রদান করুন।' }, 400);
                    }
                    const sql = getSql(env);
                    await ensureSiteSettingsTable(sql);
                    const existingRows = await sql`
                        SELECT setting_value FROM site_settings
                        WHERE setting_key = 'portal'
                        LIMIT 1
                    `;
                    const cur = existingRows[0] && existingRows[0].setting_value && typeof existingRows[0].setting_value === 'object'
                        ? existingRows[0].setting_value
                        : {};
                    const next = {
                        leadershipSectionEnabled: hasLeadership
                            ? payload.leadershipSectionEnabled
                            : (cur.leadershipSectionEnabled !== false),
                        honorRoll: hasHonorRoll
                            ? sanitizeHonorRollW(payload.honorRoll)
                            : sanitizeHonorRollW(cur.honorRoll)
                    };
                    await sql`
                        INSERT INTO site_settings (setting_key, setting_value, updated_at)
                        VALUES ('portal', ${JSON.stringify(next)}::jsonb, NOW())
                        ON CONFLICT (setting_key)
                        DO UPDATE SET setting_value = ${JSON.stringify(next)}::jsonb, updated_at = NOW()
                    `;
                    ctx.waitUntil(purgeSiteSettingsCache(url.origin));
                    return jsonResponse(request, { success: true, settings: next }, 200);
                } catch (err) {
                    return errorResponse(request, err);
                }
            }
        }

        // Leadership / Chairman Messages (Public cached GET, Admin-only Create/Update/Delete)
        if (normalizedPath === '/api/leadership-messages' || normalizedPath === '/api/leadership-messages/update' || normalizedPath === '/api/leadership-messages/delete') {
            const ensureLeadershipTable = async (sql) => {
                await sql`
                    CREATE TABLE IF NOT EXISTS leadership_messages (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        designation TEXT NOT NULL,
                        message TEXT NOT NULL,
                        footer_label TEXT NOT NULL DEFAULT 'ইউনিয়ন পরিষদ সচিবালয়',
                        photo_url TEXT NOT NULL DEFAULT '',
                        sort_order INTEGER NOT NULL DEFAULT 0,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                `;
                const countRows = await sql`SELECT COUNT(*)::int AS count FROM leadership_messages`;
                if (((countRows[0] && countRows[0].count) || 0) === 0) {
                    for (const item of DEFAULT_LEADERSHIP_MESSAGES) {
                        await sql`
                            INSERT INTO leadership_messages (id, name, designation, message, footer_label, photo_url, sort_order)
                            VALUES (${item.id}, ${item.name}, ${item.designation}, ${item.message}, ${item.footerLabel}, ${item.photoUrl}, ${item.sortOrder})
                            ON CONFLICT (id) DO NOTHING
                        `;
                    }
                } else {
                    const chairRows = await sql`SELECT COUNT(*)::int AS count FROM leadership_messages WHERE id LIKE 'lead-chair-%'`;
                    if (((chairRows[0] && chairRows[0].count) || 0) === 0) {
                        for (const item of DEFAULT_LEADERSHIP_MESSAGES.filter((m) => m.id.startsWith('lead-chair-'))) {
                            await sql`
                                INSERT INTO leadership_messages (id, name, designation, message, footer_label, photo_url, sort_order)
                                VALUES (${item.id}, ${item.name}, ${item.designation}, ${item.message}, ${item.footerLabel}, ${item.photoUrl}, ${item.sortOrder})
                                ON CONFLICT (id) DO NOTHING
                            `;
                        }
                    }
                }
            };
            const mapMsg = (row) => ({
                id: row.id,
                name: row.name || '',
                designation: row.designation || '',
                message: row.message || '',
                footerLabel: row.footer_label || 'ইউনিয়ন পরিষদ সচিবালয়',
                photoUrl: row.photo_url || '',
                sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
                createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
                updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
            });

            if (normalizedPath === '/api/leadership-messages' && method === 'GET') {
                const cacheKey = new Request(`${url.origin}/api/leadership-messages`);
                const cache = caches.default;
                const cached = await cache.match(cacheKey);
                if (cached) return cached;
                try {
                    const sql = getSql(env);
                    await ensureLeadershipTable(sql);
                    const rows = await sql`
                        SELECT * FROM leadership_messages
                        ORDER BY sort_order ASC, created_at ASC
                    `;
                    const resp = jsonResponse(request, rows.map(mapMsg), 200, {
                        'Cache-Control': 'public, max-age=60, s-maxage=300'
                    });
                    ctx.waitUntil(cache.put(cacheKey, resp.clone()));
                    return resp;
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if (normalizedPath === '/api/leadership-messages' && method === 'POST') {
                if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন নতুন বাণী যোগ করতে পারবেন।' }, 403);
                if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                try {
                    const payload = await request.json();
                    const validated = validateLeadershipInput(payload);
                    if (validated.error) return jsonResponse(request, { error: validated.error }, 400);
                    const sql = getSql(env);
                    await ensureLeadershipTable(sql);
                    const id = `lead-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                    const rows = await sql`
                        INSERT INTO leadership_messages (id, name, designation, message, footer_label, photo_url, sort_order)
                        VALUES (${id}, ${validated.name}, ${validated.designation}, ${validated.message}, ${validated.footerLabel}, ${validated.photoUrl}, ${validated.sortOrder})
                        RETURNING *
                    `;
                    ctx.waitUntil(purgeLeadershipCache(url.origin));
                    return jsonResponse(request, { success: true, item: mapMsg(rows[0]) }, 201);
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if (normalizedPath === '/api/leadership-messages/update' && method === 'POST') {
                if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন বাণী সম্পাদনা করতে পারবেন।' }, 403);
                if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                try {
                    const payload = await request.json();
                    const id = String((payload && payload.id) || '').trim();
                    if (!id) return jsonResponse(request, { error: 'বাণীর আইডি পাওয়া যায়নি।' }, 400);
                    const validated = validateLeadershipInput(payload);
                    if (validated.error) return jsonResponse(request, { error: validated.error }, 400);
                    const sql = getSql(env);
                    await ensureLeadershipTable(sql);
                    const rows = await sql`
                        UPDATE leadership_messages
                        SET name = ${validated.name},
                            designation = ${validated.designation},
                            message = ${validated.message},
                            footer_label = ${validated.footerLabel},
                            photo_url = ${validated.photoUrl},
                            sort_order = ${validated.sortOrder},
                            updated_at = NOW()
                        WHERE id = ${id}
                        RETURNING *
                    `;
                    if (!rows[0]) return jsonResponse(request, { error: 'বাণীটি পাওয়া যায়নি।' }, 404);
                    ctx.waitUntil(purgeLeadershipCache(url.origin));
                    return jsonResponse(request, { success: true, item: mapMsg(rows[0]) }, 200);
                } catch (err) {
                    return errorResponse(request, err);
                }
            }

            if (normalizedPath === '/api/leadership-messages/delete' && method === 'POST') {
                if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন বাণী মুছতে পারবেন।' }, 403);
                if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
                try {
                    const payload = await request.json();
                    const id = String((payload && payload.id) || '').trim();
                    if (!id) return jsonResponse(request, { error: 'বাণীর আইডি পাওয়া যায়নি।' }, 400);
                    const sql = getSql(env);
                    await ensureLeadershipTable(sql);
                    const rows = await sql`
                        DELETE FROM leadership_messages
                        WHERE id = ${id}
                        RETURNING id
                    `;
                    if (rows.length === 0) return jsonResponse(request, { error: 'বাণীটি পাওয়া যায়নি।' }, 404);
                    ctx.waitUntil(purgeLeadershipCache(url.origin));
                    return jsonResponse(request, { success: true }, 200);
                } catch (err) {
                    return errorResponse(request, err);
                }
            }
        }

        // Multi-Certificate Applications & Chairman Signature Settings
        const CERT_TYPES_W = ['citizenship', 'birth_death', 'warish_character'];
        const DEFAULT_BULLETS_W = [
            'শিশু জন্মের ৪৫ দিনের মধ্যে জন্মনিবন্ধন করুন।',
            'ইউনিয়ন ডিজিটাল সেন্টারের সেবা গ্রহণ করুন।',
            'নিয়মিত ইউঃ পিঃ ট্যাক্স পরিশোধ করুন।',
            'ইউঃ পিঃ ট্রেড লাইসেন্স নিন।',
            'আপনার সন্তানকে স্কুলে পাঠান।',
            'বাল্য বিবাহ প্রতিরোধ করুন।',
            'মাদককে না বলুন।'
        ];
        const DEFAULT_CERT_TEMPLATE_W = {
            bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
            govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
            unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
            locationText: 'সদর, ময়মনসিংহ',
            certHeading: 'পরিচয়পত্র/নাগরিকত্ব সনদ',
            introText: 'এই মর্মে প্রত্যয়ন পত্র প্রদান করছি যে,',
            bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। তিনি আমার পরিচিত। তিনি অত্র ইউনিয়নের স্থায়ী বাসিন্দা ও নাগরিক। আমি যতদূর জানি তার স্বভাব-চরিত্র ভাল। আমার জানামতে তিনি সমাজ ও রাষ্ট্র বিরোধী কোন কার্যকলাপে লিপ্ত নন।',
            wishText: 'আমি তার জীবনের সর্বাঙ্গীন মঙ্গল কামনা করি।',
            awarenessBullets: DEFAULT_BULLETS_W
        };
        const DEFAULT_CERT_TEMPLATES_W = {
            citizenship: { ...DEFAULT_CERT_TEMPLATE_W },
            birth_death: {
                bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
                govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
                unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
                locationText: 'সদর, ময়মনসিংহ',
                certHeading: 'মৃত্যু নিবন্ধন সনদ',
                introText: 'এই মর্মে নিবন্ধন প্রত্যয়ন প্রদান করছি যে,',
                bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। অত্র ইউনিয়ন পরিষদের নিবন্ধন বহির তথ্য অনুযায়ী উল্লিখিত ব্যক্তির মৃত্যু নিবন্ধন তথ্য সঠিক ও যাচাইকৃত।',
                wishText: 'আমি সংশ্লিষ্ট পরিবারের সর্বাঙ্গীন মঙ্গল ও কল্যাণ কামনা করি।',
                awarenessBullets: DEFAULT_BULLETS_W,
                govtTitleEn: "Government of the People's Republic of Bangladesh",
                officeLine1: 'Office of the Registrar, Birth and Death Registration',
                officeLine2: '1 No. Ashtadhar Union Parishad',
                officeLine3: 'Sadar, Mymensingh, Bangladesh',
                certHeadingBn: 'মৃত্যু নিবন্ধন সনদ',
                certHeadingEn: 'Death Registration Certificate',
                rulesText: '(Rules 11, 12)',
                assistantLabel: 'Assistant to Registrar\n(Preparation , Verification)',
                registrarLabel: 'Registrar',
                footerNote: 'This Certificate is Generated from 1 No. Ashtadhar Union Parishad Portal and to Verify this Certificate Please Scan the above QR Code'
            },
            warish_character: {
                bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
                govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
                unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
                locationText: 'সদর, ময়মনসিংহ',
                certHeading: 'ওয়ারিশিয়ান ও চারিত্রিক সনদ',
                introText: 'এই মর্মে প্রত্যয়ন পত্র প্রদান করছি যে,',
                bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। তিনি অত্র ইউনিয়নের স্থায়ী বাসিন্দা। আমার জানামতে তার স্বভাব-চরিত্র ভালো এবং তিনি সমাজ ও রাষ্ট্রবিরোধী কোনো কার্যকলাপে লিপ্ত নন (ওয়ারিশিয়ান সনদের ক্ষেত্রে উল্লিখিত ওয়ারিশগণের তালিকা সঠিক)।',
                wishText: 'আমি তার/তাদের জীবনের সর্বাঙ্গীন মঙ্গল কামনা করি।',
                awarenessBullets: DEFAULT_BULLETS_W
            }
        };
        const normCertTypeW = (val) => {
            const t = String(val || '').trim().toLowerCase();
            if (t === 'death' || t === 'death_registration') return 'birth_death';
            return CERT_TYPES_W.includes(t) ? t : 'citizenship';
        };
        const normCertSubtypeW = (certType, val) => {
            const s = String(val || '').trim().toLowerCase();
            if (certType === 'birth_death') return 'death';
            if (certType === 'warish_character') return s === 'warish' ? 'warish' : 'character';
            return '';
        };
        const sanitizeExtraFieldsW = (input) => {
            const src = input && typeof input === 'object' ? input : {};
            const c = (v, m) => String(v || '').trim().slice(0, m);
            return {
                eventDate: c(src.eventDate, 40),
                regNo: c(src.regNo, 80),
                regDate: c(src.regDate, 40),
                issueDate: c(src.issueDate, 40),
                nidNo: c(src.nidNo, 40),
                sex: c(src.sex, 20),
                deathDateWords: c(src.deathDateWords, 180),
                nameEn: c(src.nameEn, 140),
                motherNameEn: c(src.motherNameEn, 140),
                motherNationality: c(src.motherNationality, 60),
                motherNationalityEn: c(src.motherNationalityEn, 60),
                fatherNameEn: c(src.fatherNameEn, 140),
                fatherNationality: c(src.fatherNationality, 60),
                fatherNationalityEn: c(src.fatherNationalityEn, 60),
                placeOfDeath: c(src.placeOfDeath, 180),
                placeOfDeathEn: c(src.placeOfDeathEn, 180),
                spouseName: c(src.spouseName, 140),
                spouseNameEn: c(src.spouseNameEn, 140),
                causeOfDeath: c(src.causeOfDeath, 200),
                causeOfDeathEn: c(src.causeOfDeathEn, 200),
                deceasedName: c(src.deceasedName, 140),
                heirsText: c(src.heirsText, 1600)
            };
        };
        const DEFAULT_CERT_SETTINGS_W = {
            chairmanName: 'এমদাদুল হক (আরমান)',
            chairmanQualification: 'বিবিএ, এমবিএ',
            chairmanTitle: 'চেয়ারম্যান',
            chairmanUnionLine: '১নং অষ্টধার ইউনিয়ন পরিষদ, সদর, ময়মনসিংহ',
            chairmanMobile: '+৮৮ ০১৭১১-৭৮৪৮৬৯',
            chairmanEmail: 'armanhaque28@gmail.com',
            signatureDataUrl: '',
            template: DEFAULT_CERT_TEMPLATE_W,
            templates: DEFAULT_CERT_TEMPLATES_W
        };
        const sanitizeTemplateW = (input, fallback = DEFAULT_CERT_TEMPLATE_W) => {
            const src = input && typeof input === 'object' ? input : {};
            const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_CERT_TEMPLATE_W;
            const cs = (v, d, m) => (v !== undefined && v !== null ? String(v).trim().slice(0, m) || d : d);
            let bullets = base.awarenessBullets || DEFAULT_BULLETS_W;
            if (Array.isArray(src.awarenessBullets)) {
                const c = src.awarenessBullets.map((x) => String(x || '').trim().slice(0, 140)).filter(Boolean).slice(0, 14);
                if (c.length > 0) bullets = c;
            } else if (typeof src.awarenessBullets === 'string') {
                const c = src.awarenessBullets.split(/\r?\n/).map((x) => x.trim().slice(0, 140)).filter(Boolean).slice(0, 14);
                if (c.length > 0) bullets = c;
            }
            const out = {
                bismillahText: cs(src.bismillahText, base.bismillahText || DEFAULT_CERT_TEMPLATE_W.bismillahText, 120),
                govtTitle: cs(src.govtTitle, base.govtTitle || DEFAULT_CERT_TEMPLATE_W.govtTitle, 120),
                unionTitle: cs(src.unionTitle, base.unionTitle || DEFAULT_CERT_TEMPLATE_W.unionTitle, 140),
                locationText: cs(src.locationText, base.locationText || DEFAULT_CERT_TEMPLATE_W.locationText, 120),
                certHeading: cs(src.certHeading, base.certHeading || DEFAULT_CERT_TEMPLATE_W.certHeading, 120),
                introText: cs(src.introText, base.introText || DEFAULT_CERT_TEMPLATE_W.introText, 220),
                bodySuffix: cs(src.bodySuffix, base.bodySuffix || DEFAULT_CERT_TEMPLATE_W.bodySuffix, 1000),
                wishText: cs(src.wishText, base.wishText || DEFAULT_CERT_TEMPLATE_W.wishText, 220),
                awarenessBullets: bullets
            };
            const deathKeys = [
                ['govtTitleEn', 160],
                ['officeLine1', 160],
                ['officeLine2', 160],
                ['officeLine3', 160],
                ['certHeadingBn', 120],
                ['certHeadingEn', 140],
                ['rulesText', 80],
                ['assistantLabel', 160],
                ['registrarLabel', 100],
                ['footerNote', 300]
            ];
            for (const [k, m] of deathKeys) {
                if (src[k] !== undefined || base[k] !== undefined) {
                    out[k] = cs(src[k], base[k] || '', m);
                }
            }
            return out;
        };
        const sanitizeTemplatesMapW = (templatesJson, legacyCitizenshipJson) => {
            const src = templatesJson && typeof templatesJson === 'object' ? templatesJson : {};
            const bdSrc = src.birth_death && typeof src.birth_death === 'object' ? { ...src.birth_death } : null;
            if (bdSrc && bdSrc.certHeading === 'জন্ম ও মৃত্যু নিবন্ধন সনদ') {
                bdSrc.certHeading = DEFAULT_CERT_TEMPLATES_W.birth_death.certHeading;
            }
            return {
                citizenship: sanitizeTemplateW(src.citizenship || legacyCitizenshipJson, DEFAULT_CERT_TEMPLATES_W.citizenship),
                birth_death: sanitizeTemplateW(bdSrc, DEFAULT_CERT_TEMPLATES_W.birth_death),
                warish_character: sanitizeTemplateW(src.warish_character, DEFAULT_CERT_TEMPLATES_W.warish_character)
            };
        };
        const toBnDigitsW = (val) => {
            const m = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
            return String(val ?? '').replace(/[0-9]/g, (d) => m[d] || d);
        };
        const normMobileW = (val) => {
            const bnMap = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
            let d = String(val || '').replace(/[০-৯]/g, (c) => bnMap[c] || c).replace(/\D/g, '');
            if (d.startsWith('880') && d.length >= 13) d = '0' + d.slice(3);
            else if (d.startsWith('88') && d.length >= 12) d = d.slice(2);
            return d;
        };
        const safeSigW = (val) => {
            if (!val || typeof val !== 'string') return '';
            const t = val.trim();
            if (!t) return '';
            if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(t)) return null;
            if (t.length > 460 * 1024) return null;
            return t;
        };
        const genTrackCodeW = (certType = 'citizenship') => {
            const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            const b = randomBytes(5);
            let s = '';
            for (let i = 0; i < 5; i++) s += alpha[b[i] % alpha.length];
            const prefix = certType === 'birth_death' ? 'BD' : (certType === 'warish_character' ? 'WC' : 'CS');
            return `${prefix}-${new Date().getFullYear()}-${s}`;
        };
        const ensureCertTablesW = async (sql) => {
            await sql`
                CREATE TABLE IF NOT EXISTS certificate_settings (
                    id TEXT PRIMARY KEY,
                    chairman_name TEXT NOT NULL DEFAULT '',
                    chairman_qualification TEXT NOT NULL DEFAULT '',
                    chairman_title TEXT NOT NULL DEFAULT 'চেয়ারম্যান',
                    chairman_mobile TEXT NOT NULL DEFAULT '',
                    chairman_email TEXT NOT NULL DEFAULT '',
                    signature_data_url TEXT NOT NULL DEFAULT '',
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `;
            await sql`
                INSERT INTO certificate_settings (
                    id, chairman_name, chairman_qualification, chairman_title, chairman_mobile, chairman_email, signature_data_url
                )
                VALUES (
                    'default',
                    ${DEFAULT_CERT_SETTINGS_W.chairmanName},
                    ${DEFAULT_CERT_SETTINGS_W.chairmanQualification},
                    ${DEFAULT_CERT_SETTINGS_W.chairmanTitle},
                    ${DEFAULT_CERT_SETTINGS_W.chairmanMobile},
                    ${DEFAULT_CERT_SETTINGS_W.chairmanEmail},
                    ''
                )
                ON CONFLICT (id) DO NOTHING
            `;
            await sql`
                CREATE TABLE IF NOT EXISTS certificate_applications (
                    id TEXT PRIMARY KEY,
                    tracking_code TEXT NOT NULL UNIQUE,
                    serial_no TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'pending',
                    applicant_name TEXT NOT NULL,
                    father_or_husband TEXT NOT NULL,
                    mother_name TEXT NOT NULL,
                    village TEXT NOT NULL,
                    holding_no TEXT NOT NULL DEFAULT '',
                    ward TEXT NOT NULL,
                    post_office TEXT NOT NULL,
                    mobile TEXT NOT NULL,
                    mobile_norm TEXT NOT NULL,
                    nid_or_birth_reg TEXT NOT NULL DEFAULT '',
                    dob TEXT NOT NULL DEFAULT '',
                    reject_reason TEXT NOT NULL DEFAULT '',
                    chairman_name TEXT NOT NULL DEFAULT '',
                    chairman_qualification TEXT NOT NULL DEFAULT '',
                    chairman_title TEXT NOT NULL DEFAULT '',
                    chairman_mobile TEXT NOT NULL DEFAULT '',
                    chairman_email TEXT NOT NULL DEFAULT '',
                    chairman_signature TEXT NOT NULL DEFAULT '',
                    approved_at TIMESTAMPTZ,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                )
            `;
            await sql`ALTER TABLE certificate_settings ADD COLUMN IF NOT EXISTS chairman_union_line TEXT NOT NULL DEFAULT ''`;
            await sql`ALTER TABLE certificate_settings ADD COLUMN IF NOT EXISTS template_json JSONB`;
            await sql`ALTER TABLE certificate_settings ADD COLUMN IF NOT EXISTS templates_json JSONB`;
            await sql`ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS chairman_union_line TEXT NOT NULL DEFAULT ''`;
            await sql`ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS template_snapshot JSONB`;
            await sql`ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS cert_type TEXT NOT NULL DEFAULT 'citizenship'`;
            await sql`ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS cert_subtype TEXT NOT NULL DEFAULT ''`;
            await sql`ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS extra_fields JSONB`;
            await sql`CREATE INDEX IF NOT EXISTS idx_cert_apps_status_created ON certificate_applications (status, created_at DESC)`;
            await sql`CREATE INDEX IF NOT EXISTS idx_cert_apps_track ON certificate_applications (tracking_code, mobile_norm)`;
        };
        const mapCertRowW = (row, includeSecrets) => {
            if (!row) return null;
            const certType = normCertTypeW(row.cert_type);
            const certSubtype = normCertSubtypeW(certType, row.cert_subtype);
            const out = {
                id: row.id,
                trackingCode: row.tracking_code,
                certType,
                certSubtype,
                extraFields: sanitizeExtraFieldsW(row.extra_fields),
                serialNo: row.serial_no || '',
                status: row.status || 'pending',
                applicantName: row.applicant_name || '',
                fatherOrHusband: row.father_or_husband || '',
                motherName: row.mother_name || '',
                village: row.village || '',
                holdingNo: row.holding_no || '',
                ward: row.ward || '',
                postOffice: row.post_office || '',
                mobile: row.mobile || '',
                nidOrBirthReg: row.nid_or_birth_reg || '',
                dob: row.dob || '',
                rejectReason: row.reject_reason || '',
                approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
                createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
                updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null
            };
            if (includeSecrets || row.status === 'approved') {
                out.chairmanName = row.chairman_name || '';
                out.chairmanQualification = row.chairman_qualification || '';
                out.chairmanTitle = row.chairman_title || '';
                out.chairmanUnionLine = row.chairman_union_line || '';
                out.chairmanMobile = row.chairman_mobile || '';
                out.chairmanEmail = row.chairman_email || '';
                out.chairmanSignature = row.chairman_signature || '';
                out.templateSnapshot = row.template_snapshot
                    ? sanitizeTemplateW(row.template_snapshot, DEFAULT_CERT_TEMPLATES_W[certType])
                    : null;
            }
            return out;
        };

        if (normalizedPath === '/api/applications/apply' && method === 'POST') {
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                const clean = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
                const certType = normCertTypeW(body && body.certType);
                const certSubtype = normCertSubtypeW(certType, body && body.certSubtype);
                const extraFields = sanitizeExtraFieldsW(body && body.extraFields);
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
                const mobileNorm = normMobileW(mobile);
                if (!applicantName || !fatherOrHusband || !motherName || !village || !ward || !postOffice || !mobile) {
                    return jsonResponse(request, { error: 'অনুগ্রহ করে সকল আবশ্যক তথ্য পূরণ করুন।' }, 400);
                }
                if (mobileNorm.length < 10 || mobileNorm.length > 14) {
                    return jsonResponse(request, { error: 'সঠিক মোবাইল নম্বর প্রদান করুন (যেমন: 017XXXXXXXX)।' }, 400);
                }
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const id = 'cert-' + crypto.randomUUID();
                let trackingCode = genTrackCodeW(certType);
                for (let attempt = 0; attempt < 4; attempt++) {
                    const ex = await sql`SELECT 1 FROM certificate_applications WHERE tracking_code = ${trackingCode} LIMIT 1`;
                    if (ex.length === 0) break;
                    trackingCode = genTrackCodeW(certType);
                }
                const rows = await sql`
                    INSERT INTO certificate_applications (
                        id, tracking_code, cert_type, cert_subtype, extra_fields, status, applicant_name, father_or_husband, mother_name,
                        village, holding_no, ward, post_office, mobile, mobile_norm, nid_or_birth_reg, dob
                    )
                    VALUES (
                        ${id}, ${trackingCode}, ${certType}, ${certSubtype}, ${JSON.stringify(extraFields)}::jsonb, 'pending', ${applicantName}, ${fatherOrHusband}, ${motherName},
                        ${village}, ${holdingNo}, ${ward}, ${postOffice}, ${mobile}, ${mobileNorm}, ${nidOrBirthReg}, ${dob}
                    )
                    RETURNING *
                `;
                return jsonResponse(request, { success: true, trackingCode, status: 'pending', application: mapCertRowW(rows[0], false) }, 201);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications/track' && method === 'GET') {
            const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
            const mobile = String(url.searchParams.get('mobile') || '').trim();
            const mobileNorm = normMobileW(mobile);
            if (!code || !mobileNorm) {
                return jsonResponse(request, { error: 'ট্র্যাকিং কোড এবং মোবাইল নম্বর উভয়ই প্রদান করুন।' }, 400);
            }
            try {
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const rows = await sql`
                    SELECT * FROM certificate_applications
                    WHERE UPPER(tracking_code) = ${code} AND mobile_norm = ${mobileNorm}
                    LIMIT 1
                `;
                if (rows.length === 0) {
                    return jsonResponse(request, { error: 'এই ট্র্যাকিং কোড ও মোবাইল নম্বরে কোনো আবেদন পাওয়া যায়নি।' }, 404);
                }
                return jsonResponse(request, { success: true, application: mapCertRowW(rows[0], false) }, 200, { 'Cache-Control': 'no-store' });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications' && method === 'GET') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            const statusFilter = String(url.searchParams.get('status') || '').trim().toLowerCase();
            const typeFilterRaw = String(url.searchParams.get('type') || '').trim().toLowerCase();
            const hasType = CERT_TYPES_W.includes(typeFilterRaw);
            try {
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const allowed = new Set(['pending', 'approved', 'rejected']);
                const hasStatus = allowed.has(statusFilter);
                let rows;
                if (hasStatus && hasType) {
                    rows = await sql`SELECT * FROM certificate_applications WHERE status = ${statusFilter} AND cert_type = ${typeFilterRaw} ORDER BY created_at DESC LIMIT 500`;
                } else if (hasStatus) {
                    rows = await sql`SELECT * FROM certificate_applications WHERE status = ${statusFilter} ORDER BY created_at DESC LIMIT 500`;
                } else if (hasType) {
                    rows = await sql`SELECT * FROM certificate_applications WHERE cert_type = ${typeFilterRaw} ORDER BY created_at DESC LIMIT 500`;
                } else {
                    rows = await sql`SELECT * FROM certificate_applications ORDER BY created_at DESC LIMIT 500`;
                }
                return jsonResponse(request, { applications: rows.map((r) => mapCertRowW(r, true)) }, 200, { 'Cache-Control': 'no-store' });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications/approve' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                const id = String((body && body.id) || '').trim();
                if (!id) return jsonResponse(request, { error: 'আবেদনের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const exRows = await sql`SELECT * FROM certificate_applications WHERE id = ${id} LIMIT 1`;
                if (exRows.length === 0) return jsonResponse(request, { error: 'আবেদনটি পাওয়া যায়নি।' }, 404);
                const certType = normCertTypeW(exRows[0].cert_type);
                const sRows = await sql`SELECT * FROM certificate_settings WHERE id = 'default' LIMIT 1`;
                const s = sRows[0] || {};
                const templates = sanitizeTemplatesMapW(s.templates_json, s.template_json);
                const chairmanName = s.chairman_name || DEFAULT_CERT_SETTINGS_W.chairmanName;
                const chairmanQualification = s.chairman_qualification || DEFAULT_CERT_SETTINGS_W.chairmanQualification;
                const chairmanTitle = s.chairman_title || DEFAULT_CERT_SETTINGS_W.chairmanTitle;
                const chairmanUnionLine = s.chairman_union_line || DEFAULT_CERT_SETTINGS_W.chairmanUnionLine;
                const chairmanMobile = s.chairman_mobile || DEFAULT_CERT_SETTINGS_W.chairmanMobile;
                const chairmanEmail = s.chairman_email || DEFAULT_CERT_SETTINGS_W.chairmanEmail;
                const chairmanSignature = s.signature_data_url || '';
                const templateSnapshot = templates[certType] || DEFAULT_CERT_TEMPLATES_W[certType];
                let serialNo = exRows[0].serial_no || '';
                if (!serialNo) {
                    const cntRows = await sql`SELECT COUNT(*)::int AS cnt FROM certificate_applications WHERE status = 'approved' AND serial_no <> ''`;
                    const nextNum = ((cntRows[0] && cntRows[0].cnt) || 0) + 1;
                    serialNo = `${toBnDigitsW(new Date().getFullYear())}-${toBnDigitsW(String(nextNum).padStart(4, '0'))}`;
                }
                const rows = await sql`
                    UPDATE certificate_applications
                    SET
                        status = 'approved',
                        serial_no = ${serialNo},
                        reject_reason = '',
                        chairman_name = ${chairmanName},
                        chairman_qualification = ${chairmanQualification},
                        chairman_title = ${chairmanTitle},
                        chairman_union_line = ${chairmanUnionLine},
                        chairman_mobile = ${chairmanMobile},
                        chairman_email = ${chairmanEmail},
                        chairman_signature = ${chairmanSignature},
                        template_snapshot = ${JSON.stringify(templateSnapshot)}::jsonb,
                        approved_at = NOW(),
                        updated_at = NOW()
                    WHERE id = ${id}
                    RETURNING *
                `;
                return jsonResponse(request, { success: true, application: mapCertRowW(rows[0], true) }, 200);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications/update' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                const id = String((body && body.id) || '').trim();
                if (!id) return jsonResponse(request, { error: 'আবেদনের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const exRows = await sql`SELECT * FROM certificate_applications WHERE id = ${id} LIMIT 1`;
                if (exRows.length === 0) return jsonResponse(request, { error: 'আবেদনটি পাওয়া যায়নি।' }, 404);
                const cur = exRows[0];
                const clean = (v, fb, max) => (v !== undefined && v !== null ? String(v).trim().replace(/\s+/g, ' ').slice(0, max) : fb);
                const mobile = clean(body.mobile, cur.mobile, 30) || cur.mobile;
                const certType = body.certType !== undefined ? normCertTypeW(body.certType) : normCertTypeW(cur.cert_type);
                const certSubtype = body.certSubtype !== undefined
                    ? normCertSubtypeW(certType, body.certSubtype)
                    : normCertSubtypeW(certType, cur.cert_subtype);
                const extraFields = body.extraFields !== undefined
                    ? sanitizeExtraFieldsW(body.extraFields)
                    : sanitizeExtraFieldsW(cur.extra_fields);
                const rows = await sql`
                    UPDATE certificate_applications
                    SET
                        cert_type = ${certType},
                        cert_subtype = ${certSubtype},
                        extra_fields = ${JSON.stringify(extraFields)}::jsonb,
                        serial_no = ${clean(body.serialNo, cur.serial_no || '', 60)},
                        applicant_name = ${clean(body.applicantName, cur.applicant_name, 120) || cur.applicant_name},
                        father_or_husband = ${clean(body.fatherOrHusband, cur.father_or_husband, 120) || cur.father_or_husband},
                        mother_name = ${clean(body.motherName, cur.mother_name, 120) || cur.mother_name},
                        village = ${clean(body.village, cur.village, 120) || cur.village},
                        holding_no = ${clean(body.holdingNo, cur.holding_no || '', 60)},
                        ward = ${clean(body.ward, cur.ward, 20) || cur.ward},
                        post_office = ${clean(body.postOffice, cur.post_office, 120) || cur.post_office},
                        mobile = ${mobile},
                        mobile_norm = ${normMobileW(mobile)},
                        nid_or_birth_reg = ${clean(body.nidOrBirthReg, cur.nid_or_birth_reg || '', 40)},
                        dob = ${clean(body.dob, cur.dob || '', 30)},
                        updated_at = NOW()
                    WHERE id = ${id}
                    RETURNING *
                `;
                return jsonResponse(request, { success: true, application: mapCertRowW(rows[0], true) }, 200);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications/reject' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                const id = String((body && body.id) || '').trim();
                const rejectReason = String((body && body.rejectReason) || '').trim().slice(0, 400);
                if (!id) return jsonResponse(request, { error: 'আবেদনের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const rows = await sql`
                    UPDATE certificate_applications
                    SET status = 'rejected', reject_reason = ${rejectReason}, updated_at = NOW()
                    WHERE id = ${id}
                    RETURNING *
                `;
                if (rows.length === 0) return jsonResponse(request, { error: 'আবেদনটি পাওয়া যায়নি।' }, 404);
                return jsonResponse(request, { success: true, application: mapCertRowW(rows[0], true) }, 200);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/applications/delete' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন আবেদন মুছতে পারবেন।' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                const id = String((body && body.id) || '').trim();
                if (!id) return jsonResponse(request, { error: 'আবেদনের আইডি পাওয়া যায়নি।' }, 400);
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const rows = await sql`DELETE FROM certificate_applications WHERE id = ${id} RETURNING id`;
                if (rows.length === 0) return jsonResponse(request, { error: 'আবেদনটি পাওয়া যায়নি।' }, 404);
                return jsonResponse(request, { success: true }, 200);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // Public non-personal certificate wording templates (never exposes Chairman details or signature)
        if (normalizedPath === '/api/certificate-template' && method === 'GET') {
            const reqType = normCertTypeW(url.searchParams.get('type'));
            try {
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const rows = await sql`SELECT template_json, templates_json FROM certificate_settings WHERE id = 'default' LIMIT 1`;
                const r = rows[0] || {};
                const templates = sanitizeTemplatesMapW(r.templates_json, r.template_json);
                return jsonResponse(request, { type: reqType, template: templates[reqType], templates }, 200, { 'Cache-Control': 'public, max-age=30, stale-while-revalidate=60' });
            } catch (err) {
                const fallbackTemplates = sanitizeTemplatesMapW(null, null);
                return jsonResponse(request, { type: reqType, template: fallbackTemplates[reqType], templates: fallbackTemplates }, 200);
            }
        }

        if (normalizedPath === '/api/certificate-settings' && method === 'GET') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            try {
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const rows = await sql`SELECT * FROM certificate_settings WHERE id = 'default' LIMIT 1`;
                const r = rows[0] || {};
                const templates = sanitizeTemplatesMapW(r.templates_json, r.template_json);
                return jsonResponse(request, {
                    settings: {
                        chairmanName: r.chairman_name || DEFAULT_CERT_SETTINGS_W.chairmanName,
                        chairmanQualification: r.chairman_qualification || DEFAULT_CERT_SETTINGS_W.chairmanQualification,
                        chairmanTitle: r.chairman_title || DEFAULT_CERT_SETTINGS_W.chairmanTitle,
                        chairmanUnionLine: r.chairman_union_line || DEFAULT_CERT_SETTINGS_W.chairmanUnionLine,
                        chairmanMobile: r.chairman_mobile || DEFAULT_CERT_SETTINGS_W.chairmanMobile,
                        chairmanEmail: r.chairman_email || DEFAULT_CERT_SETTINGS_W.chairmanEmail,
                        signatureDataUrl: r.signature_data_url || '',
                        template: templates.citizenship,
                        templates,
                        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null
                    }
                }, 200, { 'Cache-Control': 'no-store' });
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        if (normalizedPath === '/api/certificate-settings' && method === 'POST') {
            if (!isAdmin) return jsonResponse(request, { error: 'শুধুমাত্র অ্যাডমিন সনদ ও চেয়ারম্যান তথ্য পরিবর্তন করতে পারবেন।' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const body = await request.json();
                let safeSig = undefined;
                if (body && body.signatureDataUrl !== undefined) {
                    safeSig = safeSigW(body.signatureDataUrl);
                    if (safeSig === null) {
                        return jsonResponse(request, { error: 'অবৈধ স্বাক্ষর ফাইল। অনুগ্রহ করে PNG, JPG বা WebP ছবি (সর্বোচ্চ ৩০০ KB) দিন।' }, 400);
                    }
                }
                const sql = getSql(env);
                await ensureCertTablesW(sql);
                const curRows = await sql`SELECT * FROM certificate_settings WHERE id = 'default' LIMIT 1`;
                const cur = curRows[0] || {};
                const nextTemplates = sanitizeTemplatesMapW(cur.templates_json, cur.template_json);
                if (body && body.templates && typeof body.templates === 'object') {
                    for (const t of CERT_TYPES_W) {
                        if (body.templates[t]) {
                            nextTemplates[t] = sanitizeTemplateW(body.templates[t], nextTemplates[t]);
                        }
                    }
                }
                if (body && body.templateType && body.template !== undefined) {
                    const key = normCertTypeW(body.templateType);
                    nextTemplates[key] = sanitizeTemplateW(body.template, nextTemplates[key]);
                } else if (body && body.template !== undefined) {
                    nextTemplates.citizenship = sanitizeTemplateW(body.template, nextTemplates.citizenship);
                }
                const next = {
                    chairmanName: String((body && body.chairmanName) ?? cur.chairman_name ?? DEFAULT_CERT_SETTINGS_W.chairmanName).trim().slice(0, 120) || DEFAULT_CERT_SETTINGS_W.chairmanName,
                    chairmanQualification: String((body && body.chairmanQualification) ?? cur.chairman_qualification ?? '').trim().slice(0, 120),
                    chairmanTitle: String((body && body.chairmanTitle) ?? cur.chairman_title ?? DEFAULT_CERT_SETTINGS_W.chairmanTitle).trim().slice(0, 80) || DEFAULT_CERT_SETTINGS_W.chairmanTitle,
                    chairmanUnionLine: String((body && body.chairmanUnionLine) ?? cur.chairman_union_line ?? DEFAULT_CERT_SETTINGS_W.chairmanUnionLine).trim().slice(0, 160),
                    chairmanMobile: String((body && body.chairmanMobile) ?? cur.chairman_mobile ?? '').trim().slice(0, 40),
                    chairmanEmail: String((body && body.chairmanEmail) ?? cur.chairman_email ?? '').trim().slice(0, 120),
                    signatureDataUrl: safeSig !== undefined ? safeSig : (cur.signature_data_url || ''),
                    template: nextTemplates.citizenship,
                    templates: nextTemplates
                };
                const saved = await sql`
                    INSERT INTO certificate_settings (
                        id, chairman_name, chairman_qualification, chairman_title, chairman_union_line, chairman_mobile, chairman_email, signature_data_url, template_json, templates_json, updated_at
                    )
                    VALUES (
                        'default', ${next.chairmanName}, ${next.chairmanQualification}, ${next.chairmanTitle}, ${next.chairmanUnionLine}, ${next.chairmanMobile}, ${next.chairmanEmail}, ${next.signatureDataUrl}, ${JSON.stringify(next.template)}::jsonb, ${JSON.stringify(next.templates)}::jsonb, NOW()
                    )
                    ON CONFLICT (id) DO UPDATE SET
                        chairman_name = EXCLUDED.chairman_name,
                        chairman_qualification = EXCLUDED.chairman_qualification,
                        chairman_title = EXCLUDED.chairman_title,
                        chairman_union_line = EXCLUDED.chairman_union_line,
                        chairman_mobile = EXCLUDED.chairman_mobile,
                        chairman_email = EXCLUDED.chairman_email,
                        signature_data_url = EXCLUDED.signature_data_url,
                        template_json = EXCLUDED.template_json,
                        templates_json = EXCLUDED.templates_json,
                        updated_at = NOW()
                    RETURNING updated_at
                `;
                return jsonResponse(request, {
                    success: true,
                    settings: { ...next, updatedAt: saved[0] && saved[0].updated_at ? new Date(saved[0].updated_at).toISOString() : new Date().toISOString() }
                }, 200);
            } catch (err) {
                return errorResponse(request, err);
            }
        }

        // AI Vision OCR for Bangladesh NID cards (Panel users only; images never persisted)
        if (normalizedPath === '/api/scan-nid' && method === 'POST') {
            if (!isPanelUser) return jsonResponse(request, { error: 'অনাধিকার প্রবেশ নিষিদ্ধ (Access Denied)' }, 403);
            if (!isSameOriginRequest(request)) return jsonResponse(request, { error: 'অবৈধ রিকোয়েস্ট উৎস (Invalid Origin)' }, 403);
            try {
                const rawLen = Number(request.headers.get('content-length') || 0);
                if (rawLen > 6.5 * 1024 * 1024) {
                    return jsonResponse(request, { error: 'ছবির আকার অনেক বড়। সর্বোচ্চ ৫ MB ছবি দিন।' }, 413);
                }
                const body = await request.json();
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
                    return jsonResponse(request, { error: 'শুধুমাত্র JPG, PNG অথবা WebP ছবি আপলোড করুন।' }, 400);
                }
                if (!cleanBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
                    return jsonResponse(request, { error: 'সঠিক ছবির ডাটা পাওয়া যায়নি।' }, 400);
                }
                if (Math.floor(cleanBase64.length * 0.75) > 5.5 * 1024 * 1024) {
                    return jsonResponse(request, { error: 'ছবির আকার অনেক বড়। সর্বোচ্চ ৫ MB ছবি দিন।' }, 413);
                }

                const apiKey = env && env.GEMINI_API_KEY ? String(env.GEMINI_API_KEY).trim() : '';
                if (!apiKey) {
                    return jsonResponse(request, {
                        error: 'এআই স্ক্যানের জন্য GEMINI_API_KEY সেট করা নেই। অনুগ্রহ করে Cloudflare Worker Secrets-এ GEMINI_API_KEY যোগ করুন।',
                        missingKey: true
                    }, 503);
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
                } catch {
                    return jsonResponse(request, { error: 'এআই থেকে পড়া তথ্য প্রক্রিয়াকরণে সমস্যা হয়েছে। অনুগ্রহ করে আরও স্পষ্ট ছবি দিয়ে চেষ্টা করুন।' }, 502);
                }

                const cleanStr = (v, max = 300) => String(v || '').trim().slice(0, max);
                const cleanNid = (v) => toAsciiDigits(cleanStr(v, 40)).replace(/\D/g, '');
                const parseMrzW = (raw) => {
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
                const mrzParsed = parseMrzW(parsed.mrz);
                const extracted = {
                    nameBn: cleanStr(parsed.nameBn, 150),
                    nameEn: cleanStr(mrzParsed.nameEn || parsed.nameEn, 150),
                    dob: mrzParsed.dob || toAsciiDigits(cleanStr(parsed.dob, 32)),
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
                if (body && body.autoMatch === true) {
                    try {
                        matches = await matchCitizensWorker(extracted);
                    } catch {
                        matches = null;
                    }
                }

                return jsonResponse(request, { success: true, mode: 'ai', extracted, matches }, 200);
            } catch (err) {
                const status = Number((err && (err.status || err.statusCode)) || 0);
                const msg = String((err && err.message) || '');
                if (status === 429 || /quota|rate|429/i.test(msg)) {
                    return jsonResponse(request, { error: 'এআই স্ক্যানের সীমা সাময়িকভাবে পূর্ণ হয়েছে। কিছুক্ষণ পর চেষ্টা করুন অথবা ফ্রি স্ক্যান মোড ব্যবহার করুন।' }, 429);
                }
                if (status === 401 || status === 403 || /API_KEY_INVALID|invalid api key|permission/i.test(msg)) {
                    return jsonResponse(request, { error: 'এআই সার্ভিস কী বা অনুমতিতে সমস্যা হয়েছে। অনুগ্রহ করে GEMINI_API_KEY যাচাই করুন।' }, 502);
                }
                if (status === 400) {
                    return jsonResponse(request, { error: 'ছবিটি স্পষ্ট নয় বা এআই পড়তে পারেনি। অনুগ্রহ করে সঠিক JPG/PNG/WebP ছবি দিয়ে আবার চেষ্টা করুন।' }, 400);
                }
                return jsonResponse(request, { error: 'এআই ভিশন OCR এই মুহূর্তে কাজ করছে না। অনুগ্রহ করে আবার চেষ্টা করুন অথবা ফ্রি স্ক্যান মোড ব্যবহার করুন।' }, 502);
            }
        }

        // Everything else falls through to Cloudflare Static Assets (unlimited free requests)
        if (env.ASSETS) {
            return env.ASSETS.fetch(request);
        }
        return new Response('Not Found', { status: 404 });
    }
};
