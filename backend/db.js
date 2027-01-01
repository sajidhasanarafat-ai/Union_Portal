const { neon } = require('@neondatabase/serverless');
const crypto = require('crypto');

let cachedSql = null;
let cachedUrl = '';

function isDatabaseEnabled() {
    return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

function getSql() {
    const url = (process.env.DATABASE_URL || '').trim();
    if (!url) {
        throw new Error('DATABASE_URL is not configured');
    }
    if (!cachedSql || cachedUrl !== url) {
        cachedSql = neon(url);
        cachedUrl = url;
    }
    return cachedSql;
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
        if (Number.isNaN(value.getTime())) return null;
        return value.toISOString().slice(0, 10);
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
        if (Number.isNaN(value.getTime())) return '';
        return value.toISOString().slice(0, 10);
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

function rowToCitizen(row, options = {}) {
    const includeAuthSecrets = Boolean(options.includeAuthSecrets);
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
        approved: Boolean(row.approved),
        approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : undefined,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : undefined
    };

    for (const [k, v] of Object.entries(extra)) {
        if (!includeAuthSecrets && (k === 'password' || k === 'passwordHash')) continue;
        if (citizen[k] === undefined) {
            citizen[k] = v;
        }
    }
    return citizen;
}

const CITIZEN_SUMMARY_COLUMNS = `
    id,
    serial_no,
    voter_area_code,
    voter_area_name,
    voter_no,
    nid,
    smart_nid,
    name_bn,
    name_en,
    father_name,
    mother_name,
    dob,
    gender,
    blood_group,
    occupation,
    mobile,
    post_office,
    ward,
    village,
    address,
    approved
`;

function rowToCitizenSummary(row) {
    const out = {
        id: row.id,
        approved: Boolean(row.approved)
    };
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
        lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
        activatedAt: (!row.needs_setup && row.updated_at) ? new Date(row.updated_at).toISOString() : null,
        isActive: row.is_active !== false
    };
}

function rowToSmsLog(row) {
    return {
        id: row.id,
        citizenId: row.citizen_id || '',
        ward: row.ward || '',
        recipientName: row.recipient_name || '',
        mobile: row.mobile || '',
        message: row.message || '',
        status: row.status || 'Sent',
        timestamp: row.sent_at ? new Date(row.sent_at).toISOString() : new Date().toISOString()
    };
}

function buildCitizenParams(c, existingExtra = {}) {
    const id = nullIfEmpty(c.id) || `citizen-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const extra = { ...(existingExtra && typeof existingExtra === 'object' ? existingExtra : {}) };
    if (c.extraData && typeof c.extraData === 'object') {
        Object.assign(extra, c.extraData);
    }
    for (const [k, v] of Object.entries(c)) {
        if (!KNOWN_CITIZEN_KEYS.has(k) && v !== undefined) {
            extra[k] = v;
        }
    }

    const validSource = (c.sourceType === 'pdf_import' || c.sourceType === 'online_form') ? c.sourceType : 'manual';
    const nameBn = nullIfEmpty(c.nameBn) || nullIfEmpty(c.nameEn) || 'নাম নেই';

    return [
        id,
        safeInt(c.areaId),
        nullIfEmpty(c.importBatchId),
        nullIfEmpty(c.serialNo),
        nullIfEmpty(c.voterAreaCode),
        nullIfEmpty(c.voterAreaName),
        nullIfEmpty(c.voterNo),
        nullIfEmpty(c.nid),
        nullIfEmpty(c.smartNid),
        nullIfEmpty(c.birthReg),
        nullIfEmpty(c.passportNo),
        nullIfEmpty(c.tinNo),
        nameBn,
        nullIfEmpty(c.nameEn),
        nullIfEmpty(c.fatherName),
        nullIfEmpty(c.motherName),
        nullIfEmpty(c.spouseName),
        safeDate(c.dob),
        nullIfEmpty(c.birthPlace),
        nullIfEmpty(c.gender),
        nullIfEmpty(c.religion),
        nullIfEmpty(c.bloodGroup),
        nullIfEmpty(c.nationality) || 'বাংলাদেশী',
        nullIfEmpty(c.education),
        nullIfEmpty(c.occupation),
        nullIfEmpty(c.maritalStatus),
        nullIfEmpty(c.disabilityStatus) || 'None',
        nullIfEmpty(c.mobile),
        nullIfEmpty(c.altMobile),
        nullIfEmpty(c.email),
        nullIfEmpty(c.division),
        nullIfEmpty(c.district),
        nullIfEmpty(c.upazila),
        nullIfEmpty(c.unionName),
        nullIfEmpty(c.postOffice),
        nullIfEmpty(c.postcode),
        nullIfEmpty(c.ward),
        nullIfEmpty(c.village),
        nullIfEmpty(c.holding),
        nullIfEmpty(c.address),
        nullIfEmpty(c.permanentAddress),
        nullIfEmpty(c.familyHead),
        safeInt(c.familyMembersCount),
        nullIfEmpty(c.socialWelfare) || 'None',
        nullIfEmpty(c.allowanceCardNo),
        nullIfEmpty(c.photoUrl),
        nullIfEmpty(c.photoKey),
        nullIfEmpty(c.nidFrontUrl),
        nullIfEmpty(c.nidFrontKey),
        nullIfEmpty(c.nidBackUrl),
        nullIfEmpty(c.nidBackKey),
        nullIfEmpty(c.birthCertUrl),
        nullIfEmpty(c.birthCertKey),
        nullIfEmpty(c.signatureUrl),
        nullIfEmpty(c.signatureKey),
        nullIfEmpty(c.notes),
        JSON.stringify(extra),
        validSource,
        Boolean(c.approved)
    ];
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
        $1, $2, $3,
        $4, $5, $6,
        $7, $8, $9, $10, $11, $12,
        $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22,
        $23, $24, $25, $26, $27,
        $28, $29, $30,
        $31, $32, $33, $34, $35, $36,
        $37, $38, $39, $40, $41,
        $42, $43, $44, $45,
        $46, $47, $48, $49, $50, $51,
        $52, $53, $54, $55,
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

async function getCitizens(options = {}) {
    const sql = getSql();
    const rows = await sql`
        SELECT *
        FROM citizens
        WHERE is_active = TRUE
        ORDER BY created_at DESC, id ASC
    `;
    return rows.map((r) => rowToCitizen(r, options));
}

async function getCitizensPaginated({ limit, offset = 0, options = {} } = {}) {
    const sql = getSql();
    const safeOffset = Math.max(0, parseInt(offset, 10) || 0);
    const hasLimit = limit !== undefined && limit !== null && String(limit).trim() !== '';
    const safeLimit = hasLimit ? Math.max(1, Math.min(10000, parseInt(limit, 10) || 5000)) : null;

    if (safeLimit === null) {
        const rows = await sql`
            SELECT *
            FROM citizens
            WHERE is_active = TRUE
            ORDER BY created_at DESC, id ASC
        `;
        return {
            items: rows.map((r) => rowToCitizen(r, options)),
            total: rows.length,
            offset: 0,
            limit: rows.length,
            hasMore: false
        };
    }

    const [countRows, rows] = await Promise.all([
        sql`SELECT COUNT(*)::int AS count FROM citizens WHERE is_active = TRUE`,
        sql`
            SELECT *
            FROM citizens
            WHERE is_active = TRUE
            ORDER BY created_at DESC, id ASC
            LIMIT ${safeLimit} OFFSET ${safeOffset}
        `
    ]);
    const total = (countRows[0] && countRows[0].count) || 0;
    const items = rows.map((r) => rowToCitizen(r, options));
    return {
        items,
        total,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: safeOffset + items.length < total
    };
}

async function getCitizensSummary({ limit, offset = 0 } = {}) {
    const sql = getSql();
    const safeOffset = Math.max(0, parseInt(offset, 10) || 0);
    const hasLimit = limit !== undefined && limit !== null && String(limit).trim() !== '';
    const safeLimit = hasLimit ? Math.max(1, Math.min(10000, parseInt(limit, 10) || 5000)) : null;

    if (safeLimit === null) {
        const rows = await sql.query(
            `SELECT ${CITIZEN_SUMMARY_COLUMNS} FROM citizens WHERE is_active = TRUE ORDER BY created_at DESC, id ASC`,
            []
        );
        return {
            items: rows.map(rowToCitizenSummary),
            total: rows.length,
            offset: 0,
            limit: rows.length,
            hasMore: false
        };
    }

    const [countRows, rows] = await Promise.all([
        sql`SELECT COUNT(*)::int AS count FROM citizens WHERE is_active = TRUE`,
        sql.query(
            `SELECT ${CITIZEN_SUMMARY_COLUMNS} FROM citizens WHERE is_active = TRUE ORDER BY created_at DESC, id ASC LIMIT $1 OFFSET $2`,
            [safeLimit, safeOffset]
        )
    ]);
    const total = (countRows[0] && countRows[0].count) || 0;
    const items = rows.map(rowToCitizenSummary);
    return {
        items,
        total,
        offset: safeOffset,
        limit: safeLimit,
        hasMore: safeOffset + items.length < total
    };
}

async function getCitizenById(id, options = {}) {
    const sql = getSql();
    const rows = await sql`
        SELECT *
        FROM citizens
        WHERE id = ${String(id)} AND is_active = TRUE
        LIMIT 1
    `;
    if (!rows || rows.length === 0) return null;
    return rowToCitizen(rows[0], options);
}

async function getCitizenCount() {
    const sql = getSql();
    const rows = await sql`
        SELECT COUNT(*)::int AS count
        FROM citizens
        WHERE is_active = TRUE
    `;
    return (rows[0] && rows[0].count) || 0;
}

async function getPublicVoters() {
    const sql = getSql();
    const rows = await sql`
        SELECT
            id,
            serial_no,
            voter_no,
            voter_area_code,
            voter_area_name,
            ward,
            gender,
            name_bn,
            name_en,
            father_name,
            mother_name,
            occupation,
            dob,
            address,
            village
        FROM citizens
        WHERE is_active = TRUE AND approved = TRUE
        ORDER BY created_at DESC, id ASC
    `;
    return rows.map((r) => ({
        id: r.id || '',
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
        occupation: r.occupation || '',
        dob: formatDateOutput(r.dob),
        address: r.address || '',
        village: r.village || '',
        approved: true
    }));
}

const PUBLIC_SEARCH_MAX_RESULTS = 20;
const PUBLIC_SEARCH_CANDIDATE_CAP = 120;

function normDigitsDb(val) {
    if (!val) return '';
    const map = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
    return String(val).replace(/[০-৯]/g, (c) => map[c]);
}

function toBnDigitsDb(val) {
    const d = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    return String(val).replace(/\d/g, (ch) => d[ch]);
}

function normalizeSearchNameDb(str) {
    return String(str || '')
        .toLowerCase()
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/[.:ঃ,।'"`\-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function stripHonorificsDb(str) {
    return normalizeSearchNameDb(str)
        .replace(/^(মোছা|মো|মুহাম্মদ|মুহাম্মাদ|মোহাম্মদ|মোহাম্মাদ|md|mst|mohammad|muhammad)\s+/g, '')
        .trim();
}

function escapeLikePattern(str) {
    return String(str || '').replace(/[\\%_]/g, '\\$&');
}

function scorePublicNameMatch(candidate, rawQ, normQ, coreQ, qTokens) {
    const rawBn = String(candidate.nameBn || '').trim().toLowerCase();
    const rawEn = String(candidate.nameEn || '').trim().toLowerCase();
    const normBn = normalizeSearchNameDb(candidate.nameBn);
    const normEn = normalizeSearchNameDb(candidate.nameEn);
    const coreBn = stripHonorificsDb(candidate.nameBn);
    const coreEn = stripHonorificsDb(candidate.nameEn);
    const combined = `${normBn} ${normEn}`.trim();
    const words = combined ? combined.split(/\s+/) : [];

    if (!rawQ) return -1;
    if (rawBn === rawQ || rawEn === rawQ || normBn === normQ || normEn === normQ || (coreQ && (coreBn === coreQ || coreEn === coreQ))) return 0;
    if (rawBn.startsWith(rawQ) || rawEn.startsWith(rawQ) || normBn.startsWith(normQ) || normEn.startsWith(normQ) || (coreQ && (coreBn.startsWith(coreQ) || coreEn.startsWith(coreQ)))) return 1;
    if (words.some((w) => w.startsWith(normQ) || (coreQ && w.startsWith(coreQ)))) return 2;
    if (rawBn.includes(rawQ) || rawEn.includes(rawQ) || combined.includes(normQ) || (coreQ && (coreBn.includes(coreQ) || coreEn.includes(coreQ)))) return 3;
    if (qTokens.length > 0 && qTokens.every((t) => combined.includes(t))) return 4;
    if (qTokens.length > 1) {
        const matchedTokens = qTokens.filter((t) => combined.includes(t)).length;
        if (matchedTokens > 0) return 5 + (qTokens.length - matchedTokens);
    }
    return -1;
}

async function getPublicVoterAreas() {
    const sql = getSql();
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
    return { totalVoters, areas };
}

async function searchPublicVoters({ name = '', ward = '', gender = '' } = {}) {
    const rawQ = String(name || '').trim().toLowerCase();
    const normQ = normalizeSearchNameDb(name);
    const coreQ = stripHonorificsDb(name);
    const compactLen = normQ.replace(/\s+/g, '').length;
    if (compactLen < 2) {
        return { items: [], limited: false, minLength: 2 };
    }

    const wardRaw = String(ward || '').trim();
    const wardEn = wardRaw ? normDigitsDb(wardRaw) : '';
    const wardBn = wardEn ? toBnDigitsDb(wardEn) : '';
    const genderClean = String(gender || '').trim();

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

    const sql = getSql();
    const fetchCandidates = async (tokenList, useOr = false) => {
        const localParams = params.slice();
        const clauses = baseClauses.slice();
        const matchParts = tokenList.map((tok) => {
            localParams.push(`%${escapeLikePattern(tok)}%`);
            const idx = localParams.length;
            return `(COALESCE(name_bn, '') ILIKE $${idx} ESCAPE '\\' OR COALESCE(name_en, '') ILIKE $${idx} ESCAPE '\\')`;
        });
        clauses.push(`(${matchParts.join(useOr ? ' OR ' : ' AND ')})`);
        localParams.push(PUBLIC_SEARCH_CANDIDATE_CAP);
        const query = `
            SELECT
                serial_no,
                voter_no,
                voter_area_code,
                voter_area_name,
                ward,
                gender,
                name_bn,
                name_en,
                father_name,
                mother_name,
                dob,
                village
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
        const score = scorePublicNameMatch(c, rawQ, normQ, coreQ, qTokens);
        if (score < 0) continue;
        ranked.push({ c, score });
    }

    ranked.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        const aLen = String(a.c.nameBn || a.c.nameEn || '').length;
        const bLen = String(b.c.nameBn || b.c.nameEn || '').length;
        if (aLen !== bLen) return aLen - bLen;
        const aSer = parseInt(normDigitsDb(a.c.serialNo), 10);
        const bSer = parseInt(normDigitsDb(b.c.serialNo), 10);
        if (!Number.isNaN(aSer) && !Number.isNaN(bSer) && aSer !== bSer) return aSer - bSer;
        return String(a.c.nameBn || '').localeCompare(String(b.c.nameBn || ''), 'bn');
    });

    const limited = ranked.length > PUBLIC_SEARCH_MAX_RESULTS || strictRows.length >= PUBLIC_SEARCH_CANDIDATE_CAP || (broadened && ranked.length >= PUBLIC_SEARCH_MAX_RESULTS);
    return {
        items: ranked.slice(0, PUBLIC_SEARCH_MAX_RESULTS).map((r) => r.c),
        limited,
        minLength: 2
    };
}

function normalizeScanDateIso(raw) {
    const s = normDigitsDb(String(raw || '').trim());
    if (!s) return '';
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31) {
        return `${m[1]}-${m[2]}-${m[3]}`;
    }
    m = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
        return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    }
    return '';
}

function phoneticNormBn(s) {
    return stripHonorificsDb(s)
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
}

function scanTokenOverlap(qTokens, targetStr) {
    if (!qTokens.length || !targetStr) return 0;
    const tNorm = phoneticNormBn(targetStr);
    if (!tNorm) return 0;
    const tTokens = tNorm.split(' ').filter((t) => t.length >= 2);
    let hits = 0;
    for (const qtRaw of qTokens) {
        const qt = phoneticNormBn(qtRaw);
        if (!qt) continue;
        if (tNorm.includes(qt) || tTokens.some((tt) => tt.includes(qt) || (qt.length >= 4 && tt.length >= 4 && qt.slice(0, 4) === tt.slice(0, 4)))) {
            hits++;
        }
    }
    return hits / qTokens.length;
}

function scoreCitizenScanCandidate(c, q) {
    let score = 0;
    const reasons = [];

    const cNid = normDigitsDb(c.nid).replace(/\D/g, '');
    const cSmartNid = normDigitsDb(c.smartNid).replace(/\D/g, '');
    const cVoter = normDigitsDb(c.voterNo).replace(/\D/g, '');
    const cDob = normalizeScanDateIso(c.dob);

    if (q.nid && q.nid.length >= 6) {
        const idExact = (cNid && cNid === q.nid) || (cSmartNid && cSmartNid === q.nid) || (cVoter && cVoter === q.nid);
        const idSuffix = q.nid.length >= 8 && (
            (cNid && cNid.endsWith(q.nid)) || (cSmartNid && cSmartNid.endsWith(q.nid)) || (cVoter && cVoter.endsWith(q.nid))
        );
        if (idExact) {
            score = Math.max(score, 100);
            reasons.push('এনআইডি/ভোটার নম্বর মিলেছে');
        } else if (idSuffix) {
            score = Math.max(score, 94);
            reasons.push('নম্বর আংশিক মিলেছে');
        }
    }

    if (q.dobIso && cDob && q.dobIso === cDob) {
        score += 38;
        reasons.push('জন্ম তারিখ মিলেছে');
    }

    const cBnPhon = phoneticNormBn(c.nameBn);
    const cEnNorm = stripHonorificsDb(c.nameEn);
    const qBnPhon = phoneticNormBn(q.nameBnNorm);
    const exactBn = Boolean(qBnPhon && cBnPhon && qBnPhon === cBnPhon);
    const exactEn = Boolean(q.nameEnNorm && cEnNorm && q.nameEnNorm === cEnNorm);
    const bnOverlap = scanTokenOverlap(q.nameBnTokens, c.nameBn);
    const enOverlap = scanTokenOverlap(q.nameEnTokens, c.nameEn);
    const bestNameOverlap = Math.max(bnOverlap, enOverlap);
    const fullTokenMatch = (q.nameBnTokens.length >= 2 && bnOverlap >= 1) || (q.nameEnTokens.length >= 2 && enOverlap >= 1);
    if (exactBn || exactEn || fullTokenMatch) {
        score += 55;
        reasons.push('নাম সম্পূর্ণ মিলেছে');
    } else if (bestNameOverlap >= 0.75) {
        score += 46;
        reasons.push('নাম প্রায় মিলেছে');
    } else if (bestNameOverlap >= 0.45) {
        score += 28;
        reasons.push('নামের অংশ মিলেছে');
    }

    const cFatherPhon = phoneticNormBn(c.fatherName);
    const qFatherPhon = phoneticNormBn(q.fatherNorm);
    const exactFather = Boolean(qFatherPhon && cFatherPhon && qFatherPhon === cFatherPhon);
    const fOverlap = scanTokenOverlap(q.fatherTokens, c.fatherName);
    if (exactFather || (q.fatherTokens.length >= 2 && fOverlap >= 1)) {
        score += 38;
        reasons.push('পিতার নাম সম্পূর্ণ মিলেছে');
    } else if (fOverlap >= 0.75) {
        score += 30;
        reasons.push('পিতার নাম প্রায় মিলেছে');
    } else if (fOverlap >= 0.45) {
        score += 18;
        reasons.push('পিতার নামের অংশ মিলেছে');
    }

    const cMotherPhon = phoneticNormBn(c.motherName);
    const qMotherPhon = phoneticNormBn(q.motherNorm);
    const exactMother = Boolean(qMotherPhon && cMotherPhon && qMotherPhon === cMotherPhon);
    const mOverlap = scanTokenOverlap(q.motherTokens, c.motherName);
    if (exactMother || (q.motherTokens.length >= 2 && mOverlap >= 1)) {
        score += 36;
        reasons.push('মাতার নাম সম্পূর্ণ মিলেছে');
    } else if (mOverlap >= 0.75) {
        score += 28;
        reasons.push('মাতার নাম প্রায় মিলেছে');
    } else if (mOverlap >= 0.45) {
        score += 16;
        reasons.push('মাতার নামের অংশ মিলেছে');
    }

    const finalScore = Math.min(100, Math.round(score));
    return { score: finalScore, reasons };
}

async function matchCitizensForScan(input = {}) {
    const nameBn = String(input.nameBn || '').trim();
    const nameEn = String(input.nameEn || '').trim();
    const fatherName = String(input.fatherName || '').trim();
    const motherName = String(input.motherName || '').trim();
    const dobIso = normalizeScanDateIso(input.dob);
    const nid = normDigitsDb(input.nid || '').replace(/\D/g, '');

    const q = {
        nameBnNorm: stripHonorificsDb(nameBn),
        nameEnNorm: stripHonorificsDb(nameEn),
        nameBnTokens: stripHonorificsDb(nameBn).split(' ').filter((t) => t.length >= 2).slice(0, 4),
        nameEnTokens: stripHonorificsDb(nameEn).split(' ').filter((t) => t.length >= 2).slice(0, 4),
        fatherNorm: stripHonorificsDb(fatherName),
        fatherTokens: stripHonorificsDb(fatherName).split(' ').filter((t) => t.length >= 2).slice(0, 4),
        motherNorm: stripHonorificsDb(motherName),
        motherTokens: stripHonorificsDb(motherName).split(' ').filter((t) => t.length >= 2).slice(0, 4),
        dobIso,
        nid
    };

    const providedCount = [
        Boolean(q.nameBnNorm || q.nameEnNorm),
        Boolean(q.fatherNorm),
        Boolean(q.motherNorm),
        Boolean(q.dobIso),
        Boolean(q.nid.length >= 6)
    ].filter(Boolean).length;

    if (providedCount === 0) return [];

    const sql = getSql();
    const minScore = providedCount === 1 ? 16 : 28;
    const scoreRows = (rows) => {
        const list = [];
        for (const r of rows || []) {
            const c = {
                id: r.id || '',
                serialNo: r.serial_no || '',
                voterNo: r.voter_no || '',
                voterAreaCode: r.voter_area_code || '',
                voterAreaName: r.voter_area_name || r.village || '',
                ward: r.ward || '',
                gender: r.gender || '',
                nameBn: r.name_bn || '',
                nameEn: r.name_en || '',
                fatherName: r.father_name || '',
                motherName: r.mother_name || '',
                dob: formatDateOutput(r.dob),
                nid: r.nid || '',
                smartNid: r.smart_nid || ''
            };
            const { score, reasons } = scoreCitizenScanCandidate(c, q);
            if (score >= minScore) {
                list.push({
                    score,
                    reasons,
                    citizen: {
                        id: c.id,
                        serialNo: c.serialNo,
                        voterNo: c.voterNo,
                        voterAreaCode: c.voterAreaCode,
                        voterAreaName: c.voterAreaName,
                        ward: c.ward,
                        gender: c.gender,
                        nameBn: c.nameBn,
                        nameEn: c.nameEn,
                        fatherName: c.fatherName,
                        motherName: c.motherName,
                        dob: c.dob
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
            `
            SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
                   name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
            FROM citizens
            WHERE is_active = TRUE AND (nid = $1 OR smart_nid = $1 OR voter_no = $1)
            LIMIT 10
            `,
            [q.nid]
        );
        const exactScored = scoreRows(exactRows);
        if (exactScored.length > 0 && exactScored[0].score >= 95) {
            return exactScored;
        }
    }

    // Fast path 2: exact DOB lookup (avoids full-table ILIKE scan when DOB + name/parents match)
    if (q.dobIso) {
        const dobRows = await sql.query(
            `
            SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
                   name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
            FROM citizens
            WHERE is_active = TRUE AND dob = $1::date
            LIMIT 120
            `,
            [q.dobIso]
        );
        const dobScored = scoreRows(dobRows);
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
            params.push(`%${escapeLikePattern(q.nid)}`);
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
        params.push(`%${escapeLikePattern(tok)}%`);
        const nIdx = params.length;
        orClauses.push(`COALESCE(name_bn, '') ILIKE $${nIdx} ESCAPE '\\'`);
        rankTerms.push(`(CASE WHEN COALESCE(name_bn, '') ILIKE $${nIdx} ESCAPE '\\' THEN 25 ELSE 0 END)`);
    }
    for (const tok of q.nameEnTokens.slice(0, 2)) {
        params.push(`%${escapeLikePattern(tok)}%`);
        const eIdx = params.length;
        orClauses.push(`COALESCE(name_en, '') ILIKE $${eIdx} ESCAPE '\\'`);
        rankTerms.push(`(CASE WHEN COALESCE(name_en, '') ILIKE $${eIdx} ESCAPE '\\' THEN 25 ELSE 0 END)`);
    }
    if (q.fatherTokens.length > 0) {
        params.push(`%${escapeLikePattern(q.fatherTokens.reduce((a, b) => (b.length > a.length ? b : a), q.fatherTokens[0]))}%`);
        const fIdx = params.length;
        orClauses.push(`COALESCE(father_name, '') ILIKE $${fIdx} ESCAPE '\\'`);
        rankTerms.push(`(CASE WHEN COALESCE(father_name, '') ILIKE $${fIdx} ESCAPE '\\' THEN 20 ELSE 0 END)`);
    }
    if (q.motherTokens.length > 0) {
        params.push(`%${escapeLikePattern(q.motherTokens.reduce((a, b) => (b.length > a.length ? b : a), q.motherTokens[0]))}%`);
        const mIdx = params.length;
        orClauses.push(`COALESCE(mother_name, '') ILIKE $${mIdx} ESCAPE '\\'`);
        rankTerms.push(`(CASE WHEN COALESCE(mother_name, '') ILIKE $${mIdx} ESCAPE '\\' THEN 18 ELSE 0 END)`);
    }

    if (orClauses.length === 0) return [];

    // Rank high-signal multi-field matches first so LIMIT 200 never drops exact records in 24k+ rows
    params.push(200);
    const orderExpr = rankTerms.length > 0 ? `(${rankTerms.join(' + ')}) DESC` : 'id DESC';
    const rows = await sql.query(
        `
        SELECT id, serial_no, voter_no, voter_area_code, voter_area_name, ward, gender,
               name_bn, name_en, father_name, mother_name, dob, nid, smart_nid, village
        FROM citizens
        WHERE is_active = TRUE AND (${orClauses.join(' OR ')})
        ORDER BY ${orderExpr}
        LIMIT $${params.length}
        `,
        params
    );

    return scoreRows(rows);
}

async function findCitizenForLogin(identifier) {
    const sql = getSql();
    const idVal = String(identifier || '').trim();
    if (!idVal) return null;
    const rows = await sql`
        SELECT *
        FROM citizens
        WHERE is_active = TRUE
          AND (mobile = ${idVal} OR voter_no = ${idVal} OR nid = ${idVal})
        LIMIT 5
    `;
    return rows.map((r) => rowToCitizen(r, { includeAuthSecrets: true }));
}

async function syncCitizens(citizensList) {
    const sql = getSql();
    const list = Array.isArray(citizensList) ? citizensList : [];

    // Fetch existing extra_data so auth secrets or legacy extra fields aren't wiped by partial UI saves
    const existingRows = await sql`SELECT id, extra_data FROM citizens`;
    const extraById = new Map();
    for (const r of existingRows) {
        extraById.set(r.id, r.extra_data || {});
    }

    const ids = [];
    const queries = [];
    for (const c of list) {
        const params = buildCitizenParams(c, extraById.get(c.id));
        ids.push(params[0]);
        queries.push(sql.query(CITIZEN_UPSERT_SQL, params));
    }

    if (ids.length === 0) {
        queries.push(sql.query('DELETE FROM citizens', []));
    } else {
        queries.push(sql.query('DELETE FROM citizens WHERE NOT (id = ANY($1::text[]))', [ids]));
    }

    await sql.transaction(queries);
    return ids.length;
}

async function getUsers() {
    const sql = getSql();
    const rows = await sql`
        SELECT *
        FROM users
        WHERE is_active = TRUE
        ORDER BY created_at ASC, id ASC
    `;
    return rows.map(rowToUser);
}

async function getUserCount() {
    const sql = getSql();
    const rows = await sql`SELECT COUNT(*)::int AS count FROM users`;
    return (rows[0] && rows[0].count) || 0;
}

async function findUserByIdentifier(identifier) {
    const sql = getSql();
    const val = String(identifier || '').trim();
    if (!val) return null;
    const rows = await sql`
        SELECT *
        FROM users
        WHERE is_active = TRUE
          AND (
              LOWER(username) = LOWER(${val})
              OR LOWER(COALESCE(email, '')) = LOWER(${val})
              OR mobile = ${val}
          )
        LIMIT 1
    `;
    return rows[0] ? rowToUser(rows[0]) : null;
}

async function findUserByEmail(email) {
    const sql = getSql();
    const val = String(email || '').trim().toLowerCase();
    if (!val) return null;
    const rows = await sql`
        SELECT *
        FROM users
        WHERE is_active = TRUE
          AND (
              LOWER(COALESCE(email, '')) = ${val}
              OR LOWER(username) = ${val}
          )
        LIMIT 1
    `;
    return rows[0] ? rowToUser(rows[0]) : null;
}

async function findUserIdBySessionUsername(sessionUsername) {
    if (!sessionUsername) return null;
    const user = await findUserByIdentifier(sessionUsername);
    return user ? user.id : null;
}

async function updateUserPasswordHash(userId, passwordHash) {
    const sql = getSql();
    await sql`
        UPDATE users
        SET password_hash = ${passwordHash}
        WHERE id = ${String(userId)}
    `;
}

async function updateUserLoginMeta(userId, firebaseUid) {
    const sql = getSql();
    const cleanUid = nullIfEmpty(firebaseUid);
    if (cleanUid) {
        await sql`
            UPDATE users
            SET last_login_at = NOW(),
                firebase_uid = COALESCE(firebase_uid, ${cleanUid})
            WHERE id = ${String(userId)}
        `;
    } else {
        await sql`
            UPDATE users
            SET last_login_at = NOW()
            WHERE id = ${String(userId)}
        `;
    }
}

async function completeUserSetup({ userId, email, name, mobile, passwordHash }) {
    const sql = getSql();
    const rows = await sql`
        UPDATE users
        SET name = ${name},
            mobile = ${nullIfEmpty(mobile)},
            email = ${email},
            username = CASE WHEN username IS NULL OR username = '' THEN ${email} ELSE username END,
            password_hash = ${passwordHash},
            needs_setup = FALSE,
            invite_status = 'active',
            last_login_at = NOW()
        WHERE id = ${String(userId)} OR LOWER(COALESCE(email, '')) = LOWER(${email})
        RETURNING *
    `;
    return rows[0] ? rowToUser(rows[0]) : null;
}

async function upsertInvitedUser({ email, name, role, invitedById }) {
    const sql = getSql();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanRole = role === 'admin' ? 'admin' : 'co_admin';
    const existing = await findUserByEmail(cleanEmail);

    if (existing) {
        const nextName = nullIfEmpty(name) || existing.name || cleanEmail.split('@')[0];
        const rows = await sql`
            UPDATE users
            SET email = ${cleanEmail},
                role = ${cleanRole},
                name = ${nextName}
            WHERE id = ${existing.id}
            RETURNING *
        `;
        return { updated: true, user: rowToUser(rows[0]) };
    }

    const newId = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const displayName = nullIfEmpty(name) || cleanEmail.split('@')[0];
    const rows = await sql`
        INSERT INTO users (
            id, username, email, name, mobile, role,
            needs_setup, invite_status, invited_by, invited_at, is_active
        ) VALUES (
            ${newId}, ${cleanEmail}, ${cleanEmail}, ${displayName}, NULL, ${cleanRole},
            TRUE, 'pending', ${nullIfEmpty(invitedById)}, NOW(), TRUE
        )
        RETURNING *
    `;
    return { updated: false, user: rowToUser(rows[0]) };
}

async function syncUsers(mergedUsers) {
    const sql = getSql();
    const list = Array.isArray(mergedUsers) ? mergedUsers : [];
    const ids = list.map((u) => u.id);
    const idSet = new Set(ids);

    const USER_UPSERT_SQL = `
        INSERT INTO users (
            id, username, email, password_hash, name, mobile, role,
            needs_setup, invite_status, invited_by, invited_at, is_active
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, TRUE
        )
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

    const queries = [];
    const inviteUpdates = [];
    for (const u of list) {
        const invitedBy = (u.invitedBy && idSet.has(u.invitedBy)) ? u.invitedBy : null;
        queries.push(sql.query(USER_UPSERT_SQL, [
            u.id,
            u.username,
            nullIfEmpty(u.email),
            nullIfEmpty(u.passwordHash),
            u.name,
            nullIfEmpty(u.mobile),
            u.role === 'admin' ? 'admin' : 'co_admin',
            Boolean(u.needsSetup),
            u.inviteStatus === 'pending' ? 'pending' : 'active',
            null,
            normalizeIsoTimestamp(u.invitedAt)
        ]));
        if (invitedBy) {
            inviteUpdates.push(sql.query('UPDATE users SET invited_by = $2 WHERE id = $1', [u.id, invitedBy]));
        }
    }

    for (const q of inviteUpdates) {
        queries.push(q);
    }

    if (ids.length === 0) {
        queries.push(sql.query('DELETE FROM users', []));
    } else {
        queries.push(sql.query('DELETE FROM users WHERE NOT (id = ANY($1::text[]))', [ids]));
    }

    await sql.transaction(queries);
    return ids.length;
}

async function getSmsLogs() {
    const sql = getSql();
    const rows = await sql`
        SELECT id, citizen_id, ward, recipient_name, mobile, message, status, sent_at
        FROM sms_logs
        ORDER BY sent_at DESC, id DESC
        LIMIT 500
    `;
    return rows.map(rowToSmsLog);
}

async function insertSmsLogs(entries) {
    const sql = getSql();
    const list = Array.isArray(entries) ? entries : [];
    if (list.length === 0) return 0;

    const existingCitizenRows = await sql`SELECT id FROM citizens`;
    const citizenIds = new Set(existingCitizenRows.map((r) => r.id));

    const INSERT_SQL = `
        INSERT INTO sms_logs (
            id, citizen_id, ward, recipient_name, mobile, message, status, sent_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `;

    const queries = list.map((entry) => sql.query(INSERT_SQL, [
        entry.id,
        (entry.citizenId && citizenIds.has(entry.citizenId)) ? entry.citizenId : null,
        nullIfEmpty(entry.ward),
        nullIfEmpty(entry.recipientName) || 'নাগরিক',
        nullIfEmpty(entry.mobile) || '',
        String(entry.message || ''),
        nullIfEmpty(entry.status) || 'Sent',
        normalizeIsoTimestamp(entry.timestamp) || new Date().toISOString()
    ]));

    await sql.transaction(queries);
    return list.length;
}

function mapPgError(err) {
    const code = err && err.code;
    if (code === '23505') {
        const detail = String((err && err.detail) || (err && err.message) || '');
        if (detail.includes('nid')) {
            return { status: 409, message: 'একই NID নম্বর দিয়ে ইতোমধ্যে একজন নাগরিক সংরক্ষিত আছেন।' };
        }
        if (detail.includes('voter_no')) {
            return { status: 409, message: 'একই ভোটার নম্বর দিয়ে ইতোমধ্যে একজন ভোটার সংরক্ষিত আছেন।' };
        }
        if (detail.includes('smart_nid')) {
            return { status: 409, message: 'একই স্মার্ট কার্ড নম্বর ইতোমধ্যে সংরক্ষিত আছে।' };
        }
        if (detail.includes('email') || detail.includes('username')) {
            return { status: 409, message: 'এই ইমেইল বা ইউজারনেম ইতোমধ্যে ব্যবহৃত হয়েছে।' };
        }
        return { status: 409, message: 'ডুপ্লিকেট তথ্য পাওয়া গেছে। অনুগ্রহ করে NID/ভোটার নম্বর/ইমেইল যাচাই করুন।' };
    }
    if (code === '22007' || code === '22P02') {
        return { status: 400, message: 'ভুল ডেটা ফরম্যাট (যেমন জন্ম তারিখ YYYY-MM-DD হতে হবে)।' };
    }
    return { status: 500, message: 'ডাটাবেসে তথ্য সংরক্ষণ বা পড়তে সমস্যা হয়েছে।' };
}

async function upsertSingleCitizen(rawCitizen, { isAdmin = false, isCoAdmin = false } = {}) {
    const sql = getSql();
    const candidate = { ...(rawCitizen || {}) };
    const incomingId = nullIfEmpty(candidate.id);
    let existingRow = null;
    if (incomingId) {
        const rows = await sql`SELECT * FROM citizens WHERE id = ${incomingId} LIMIT 1`;
        existingRow = rows[0] || null;
    }

    const existing = existingRow ? rowToCitizen(existingRow, { includeAuthSecrets: true }) : null;
    const merged = existing ? { ...existing, ...candidate, id: existing.id } : { ...candidate };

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
    return savedRows[0] ? rowToCitizen(savedRows[0], { includeAuthSecrets: false }) : null;
}

async function deleteSingleCitizen(id) {
    const sql = getSql();
    const cleanId = nullIfEmpty(id);
    if (!cleanId) return false;
    const rows = await sql`DELETE FROM citizens WHERE id = ${cleanId} RETURNING id`;
    return rows.length > 0;
}

async function approveSingleCitizen(id, approvedById) {
    const sql = getSql();
    const cleanId = nullIfEmpty(id);
    if (!cleanId) return false;
    const rows = await sql`
        UPDATE citizens
        SET approved = TRUE,
            approved_at = NOW(),
            approved_by = COALESCE(${nullIfEmpty(approvedById)}, approved_by)
        WHERE id = ${cleanId} AND is_active = TRUE
        RETURNING id
    `;
    return rows.length > 0;
}

async function approveAllCitizens(approvedById) {
    const sql = getSql();
    const rows = await sql`
        UPDATE citizens
        SET approved = TRUE,
            approved_at = NOW(),
            approved_by = COALESCE(${nullIfEmpty(approvedById)}, approved_by)
        WHERE is_active = TRUE AND approved = FALSE
        RETURNING id
    `;
    return rows.length;
}

function rowToAccessRequest(row) {
    return {
        id: row.id,
        mobile: row.mobile || '',
        email: row.email || '',
        nid: row.nid || '',
        status: row.status || 'pending',
        assignedRole: row.assigned_role || null,
        reviewedBy: row.reviewed_by || null,
        reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString()
    };
}

let accessRequestsTableReady = false;
async function ensureAccessRequestsTable() {
    if (accessRequestsTableReady) return;
    const sql = getSql();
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
    accessRequestsTableReady = true;
}

async function createAccessRequest({ mobile, email, nid }) {
    await ensureAccessRequestsTable();
    const sql = getSql();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const existing = await sql`
        SELECT id FROM admin_access_requests
        WHERE LOWER(email) = ${cleanEmail} AND status = 'pending'
        LIMIT 1
    `;
    if (existing && existing.length > 0) {
        const err = new Error('এই জিমেইল দিয়ে ইতোমধ্যে একটি আবেদন অপেক্ষমান রয়েছে। অনুগ্রহ করে অ্যাডমিনের অনুমোদনের অপেক্ষা করুন।');
        err.statusCode = 409;
        throw err;
    }
    const id = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const rows = await sql`
        INSERT INTO admin_access_requests (id, mobile, email, nid, status)
        VALUES (${id}, ${String(mobile).trim()}, ${cleanEmail}, ${String(nid).trim()}, 'pending')
        RETURNING *
    `;
    return rowToAccessRequest(rows[0]);
}

async function getAccessRequests() {
    await ensureAccessRequestsTable();
    const sql = getSql();
    const rows = await sql`
        SELECT *
        FROM admin_access_requests
        ORDER BY
            CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
            created_at DESC
        LIMIT 300
    `;
    return rows.map(rowToAccessRequest);
}

async function reviewAccessRequest({ id, action, role, reviewedBy }) {
    await ensureAccessRequestsTable();
    const sql = getSql();
    const reqRows = await sql`
        SELECT * FROM admin_access_requests WHERE id = ${String(id)} LIMIT 1
    `;
    if (!reqRows || reqRows.length === 0) return null;
    const reqRow = reqRows[0];

    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const assignedRole = action === 'approve' ? (role === 'admin' ? 'admin' : 'co_admin') : null;

    const updatedRows = await sql`
        UPDATE admin_access_requests
        SET status = ${nextStatus},
            assigned_role = ${assignedRole},
            reviewed_by = ${nullIfEmpty(reviewedBy)},
            reviewed_at = NOW()
        WHERE id = ${String(id)}
        RETURNING *
    `;

    let invitedResult = null;
    if (action === 'approve') {
        const invitedById = await findUserIdBySessionUsername(reviewedBy).catch(() => null);
        invitedResult = await upsertInvitedUser({
            email: reqRow.email,
            name: null,
            role: assignedRole,
            invitedById
        });
    }

    return {
        request: rowToAccessRequest(updatedRows[0]),
        invitedUser: invitedResult ? invitedResult.user : null,
        userUpdated: invitedResult ? invitedResult.updated : false
    };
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

function rowToLeadershipMessage(row) {
    return {
        id: row.id,
        name: row.name || '',
        designation: row.designation || '',
        message: row.message || '',
        footerLabel: row.footer_label || 'ইউনিয়ন পরিষদ সচিবালয়',
        photoUrl: row.photo_url || '',
        sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
    };
}

let leadershipTableReady = false;
async function ensureLeadershipMessagesTable() {
    if (leadershipTableReady) return;
    const sql = getSql();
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
        // One-time addition of chairmen 9-12 on existing databases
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
    leadershipTableReady = true;
}

async function getLeadershipMessages() {
    await ensureLeadershipMessagesTable();
    const sql = getSql();
    const rows = await sql`
        SELECT *
        FROM leadership_messages
        ORDER BY sort_order ASC, created_at ASC
    `;
    return rows.map(rowToLeadershipMessage);
}

async function createLeadershipMessage({ name, designation, message, footerLabel, photoUrl, sortOrder }) {
    await ensureLeadershipMessagesTable();
    const sql = getSql();
    const id = `lead-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const rows = await sql`
        INSERT INTO leadership_messages (id, name, designation, message, footer_label, photo_url, sort_order)
        VALUES (
            ${id},
            ${name},
            ${designation},
            ${message},
            ${footerLabel || 'ইউনিয়ন পরিষদ সচিবালয়'},
            ${photoUrl || ''},
            ${Number.isFinite(Number(sortOrder)) ? Math.round(Number(sortOrder)) : 10}
        )
        RETURNING *
    `;
    return rowToLeadershipMessage(rows[0]);
}

async function updateLeadershipMessage({ id, name, designation, message, footerLabel, photoUrl, sortOrder }) {
    await ensureLeadershipMessagesTable();
    const sql = getSql();
    const rows = await sql`
        UPDATE leadership_messages
        SET name = ${name},
            designation = ${designation},
            message = ${message},
            footer_label = ${footerLabel || 'ইউনিয়ন পরিষদ সচিবালয়'},
            photo_url = ${photoUrl || ''},
            sort_order = ${Number.isFinite(Number(sortOrder)) ? Math.round(Number(sortOrder)) : 0},
            updated_at = NOW()
        WHERE id = ${String(id)}
        RETURNING *
    `;
    return rows[0] ? rowToLeadershipMessage(rows[0]) : null;
}

async function deleteLeadershipMessage(id) {
    await ensureLeadershipMessagesTable();
    const sql = getSql();
    const rows = await sql`
        DELETE FROM leadership_messages
        WHERE id = ${String(id)}
        RETURNING id
    `;
    return rows.length > 0;
}

let siteSettingsTableReady = false;

async function ensureSiteSettingsTable() {
    if (siteSettingsTableReady) return;
    const sql = getSql();
    await sql`
        CREATE TABLE IF NOT EXISTS site_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `;
    siteSettingsTableReady = true;
}

const DEFAULT_HONOR_ROLL = {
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

function sanitizeHonorRoll(input) {
    const src = input && typeof input === 'object' ? input : {};
    const c = (v, def, max) => {
        if (v === undefined || v === null) return def;
        const s = String(v).trim().slice(0, max);
        return s || def;
    };
    let rows = DEFAULT_HONOR_ROLL.rows.map((r) => ({ ...r }));
    if (Array.isArray(src.rows)) {
        rows = src.rows
            .slice(0, 60)
            .map((r, idx) => {
                const row = r && typeof r === 'object' ? r : {};
                const fallbackSl = toBanglaDigitsDb(String(idx + 1).padStart(2, '0'));
                return {
                    sl: String(row.sl ?? fallbackSl).trim().slice(0, 12) || fallbackSl,
                    name: String(row.name || '').trim().slice(0, 140),
                    designation: String(row.designation || '').trim().slice(0, 160),
                    tenure: String(row.tenure || '').trim().slice(0, 80) || '—',
                    current: Boolean(row.current)
                };
            })
            .filter((r) => r.name.length > 0);
    }
    return {
        enabled: src.enabled !== false,
        unionTitle: c(src.unionTitle, DEFAULT_HONOR_ROLL.unionTitle, 140),
        title: c(src.title, DEFAULT_HONOR_ROLL.title, 220),
        location: c(src.location, DEFAULT_HONOR_ROLL.location, 160),
        footer: c(src.footer, DEFAULT_HONOR_ROLL.footer, 220),
        rows
    };
}

async function getSiteSettings() {
    await ensureSiteSettingsTable();
    const sql = getSql();
    const rows = await sql`
        SELECT setting_value
        FROM site_settings
        WHERE setting_key = 'portal'
        LIMIT 1
    `;
    const val = rows[0] && rows[0].setting_value && typeof rows[0].setting_value === 'object'
        ? rows[0].setting_value
        : {};
    return {
        leadershipSectionEnabled: val.leadershipSectionEnabled !== false,
        honorRoll: sanitizeHonorRoll(val.honorRoll)
    };
}

async function updateSiteSettings(patch) {
    await ensureSiteSettingsTable();
    const sql = getSql();
    const current = await getSiteSettings();
    const next = {
        leadershipSectionEnabled: typeof patch.leadershipSectionEnabled === 'boolean'
            ? patch.leadershipSectionEnabled
            : current.leadershipSectionEnabled,
        honorRoll: patch.honorRoll !== undefined
            ? sanitizeHonorRoll(patch.honorRoll)
            : current.honorRoll
    };
    await sql`
        INSERT INTO site_settings (setting_key, setting_value, updated_at)
        VALUES ('portal', ${JSON.stringify(next)}::jsonb, NOW())
        ON CONFLICT (setting_key)
        DO UPDATE SET setting_value = ${JSON.stringify(next)}::jsonb, updated_at = NOW()
    `;
    return next;
}

const CERT_TYPES = ['citizenship', 'birth_death', 'warish_character'];

const DEFAULT_AWARENESS_BULLETS = [
    'শিশু জন্মের ৪৫ দিনের মধ্যে জন্মনিবন্ধন করুন।',
    'ইউনিয়ন ডিজিটাল সেন্টারের সেবা গ্রহণ করুন।',
    'নিয়মিত ইউঃ পিঃ ট্যাক্স পরিশোধ করুন।',
    'ইউঃ পিঃ ট্রেড লাইসেন্স নিন।',
    'আপনার সন্তানকে স্কুলে পাঠান।',
    'বাল্য বিবাহ প্রতিরোধ করুন।',
    'মাদককে না বলুন।'
];

const DEFAULT_CERTIFICATE_TEMPLATE = {
    bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
    govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
    unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
    locationText: 'সদর, ময়মনসিংহ',
    certHeading: 'পরিচয়পত্র/নাগরিকত্ব সনদ',
    introText: 'এই মর্মে প্রত্যয়ন পত্র প্রদান করছি যে,',
    bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। তিনি আমার পরিচিত। তিনি অত্র ইউনিয়নের স্থায়ী বাসিন্দা ও নাগরিক। আমি যতদূর জানি তার স্বভাব-চরিত্র ভাল। আমার জানামতে তিনি সমাজ ও রাষ্ট্র বিরোধী কোন কার্যকলাপে লিপ্ত নন।',
    wishText: 'আমি তার জীবনের সর্বাঙ্গীন মঙ্গল কামনা করি।',
    awarenessBullets: DEFAULT_AWARENESS_BULLETS
};

const DEFAULT_CERTIFICATE_TEMPLATES = {
    citizenship: { ...DEFAULT_CERTIFICATE_TEMPLATE },
    birth_death: {
        bismillahText: 'বিস্মিল্লাহির রাহমানির রাহিম',
        govtTitle: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
        unionTitle: '১নং অষ্টধার ইউনিয়ন পরিষদ',
        locationText: 'সদর, ময়মনসিংহ',
        certHeading: 'মৃত্যু নিবন্ধন সনদ',
        introText: 'এই মর্মে নিবন্ধন প্রত্যয়ন প্রদান করছি যে,',
        bodySuffix: 'উপজেলা : সদর, জেলা : ময়মনসিংহ। অত্র ইউনিয়ন পরিষদের নিবন্ধন বহির তথ্য অনুযায়ী উল্লিখিত ব্যক্তির মৃত্যু নিবন্ধন তথ্য সঠিক ও যাচাইকৃত।',
        wishText: 'আমি সংশ্লিষ্ট পরিবারের সর্বাঙ্গীন মঙ্গল ও কল্যাণ কামনা করি।',
        awarenessBullets: DEFAULT_AWARENESS_BULLETS,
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
        awarenessBullets: DEFAULT_AWARENESS_BULLETS
    }
};

function normalizeCertType(val) {
    const t = String(val || '').trim().toLowerCase();
    if (t === 'death' || t === 'death_registration') return 'birth_death';
    return CERT_TYPES.includes(t) ? t : 'citizenship';
}

function normalizeCertSubtype(certType, val) {
    const s = String(val || '').trim().toLowerCase();
    if (certType === 'birth_death') return 'death';
    if (certType === 'warish_character') return s === 'warish' ? 'warish' : 'character';
    return '';
}

function sanitizeExtraFields(input) {
    const src = input && typeof input === 'object' ? input : {};
    const c = (v, max) => String(v || '').trim().slice(0, max);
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
}

const DEFAULT_CERTIFICATE_SETTINGS = {
    chairmanName: 'এমদাদুল হক (আরমান)',
    chairmanQualification: 'বিবিএ, এমবিএ',
    chairmanTitle: 'চেয়ারম্যান',
    chairmanUnionLine: '১নং অষ্টধার ইউনিয়ন পরিষদ, সদর, ময়মনসিংহ',
    chairmanMobile: '+৮৮ ০১৭১১-৭৮৪৮৬৯',
    chairmanEmail: 'armanhaque28@gmail.com',
    signatureDataUrl: '',
    template: DEFAULT_CERTIFICATE_TEMPLATE,
    templates: DEFAULT_CERTIFICATE_TEMPLATES
};

function sanitizeCertificateTemplate(input, fallback = DEFAULT_CERTIFICATE_TEMPLATE) {
    const src = input && typeof input === 'object' ? input : {};
    const base = fallback && typeof fallback === 'object' ? fallback : DEFAULT_CERTIFICATE_TEMPLATE;
    const cleanStr = (val, def, max) => {
        if (val === undefined || val === null) return def;
        const s = String(val).trim().slice(0, max);
        return s || def;
    };
    let bullets = base.awarenessBullets || DEFAULT_AWARENESS_BULLETS;
    if (Array.isArray(src.awarenessBullets)) {
        const cleaned = src.awarenessBullets.map((x) => String(x || '').trim().slice(0, 140)).filter(Boolean).slice(0, 14);
        if (cleaned.length > 0) bullets = cleaned;
    } else if (typeof src.awarenessBullets === 'string') {
        const cleaned = src.awarenessBullets.split(/\r?\n/).map((x) => x.trim().slice(0, 140)).filter(Boolean).slice(0, 14);
        if (cleaned.length > 0) bullets = cleaned;
    }
    const out = {
        bismillahText: cleanStr(src.bismillahText, base.bismillahText || DEFAULT_CERTIFICATE_TEMPLATE.bismillahText, 120),
        govtTitle: cleanStr(src.govtTitle, base.govtTitle || DEFAULT_CERTIFICATE_TEMPLATE.govtTitle, 120),
        unionTitle: cleanStr(src.unionTitle, base.unionTitle || DEFAULT_CERTIFICATE_TEMPLATE.unionTitle, 140),
        locationText: cleanStr(src.locationText, base.locationText || DEFAULT_CERTIFICATE_TEMPLATE.locationText, 120),
        certHeading: cleanStr(src.certHeading, base.certHeading || DEFAULT_CERTIFICATE_TEMPLATE.certHeading, 120),
        introText: cleanStr(src.introText, base.introText || DEFAULT_CERTIFICATE_TEMPLATE.introText, 220),
        bodySuffix: cleanStr(src.bodySuffix, base.bodySuffix || DEFAULT_CERTIFICATE_TEMPLATE.bodySuffix, 1000),
        wishText: cleanStr(src.wishText, base.wishText || DEFAULT_CERTIFICATE_TEMPLATE.wishText, 220),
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
    for (const [k, max] of deathKeys) {
        if (src[k] !== undefined || base[k] !== undefined) {
            out[k] = cleanStr(src[k], base[k] || '', max);
        }
    }
    return out;
}

function sanitizeTemplatesMap(templatesJson, legacyCitizenshipJson) {
    const src = templatesJson && typeof templatesJson === 'object' ? templatesJson : {};
    const bdSrc = src.birth_death && typeof src.birth_death === 'object' ? { ...src.birth_death } : null;
    if (bdSrc && bdSrc.certHeading === 'জন্ম ও মৃত্যু নিবন্ধন সনদ') {
        bdSrc.certHeading = DEFAULT_CERTIFICATE_TEMPLATES.birth_death.certHeading;
    }
    return {
        citizenship: sanitizeCertificateTemplate(src.citizenship || legacyCitizenshipJson, DEFAULT_CERTIFICATE_TEMPLATES.citizenship),
        birth_death: sanitizeCertificateTemplate(bdSrc, DEFAULT_CERTIFICATE_TEMPLATES.birth_death),
        warish_character: sanitizeCertificateTemplate(src.warish_character, DEFAULT_CERTIFICATE_TEMPLATES.warish_character)
    };
}

function toBanglaDigitsDb(val) {
    const map = { '0': '০', '1': '১', '2': '২', '3': '৩', '4': '৪', '5': '৫', '6': '৬', '7': '৭', '8': '৮', '9': '৯' };
    return String(val ?? '').replace(/[0-9]/g, (d) => map[d] || d);
}

function normalizeMobileDigits(val) {
    let digits = normDigitsDb(String(val || '')).replace(/\D/g, '');
    if (digits.startsWith('880') && digits.length >= 13) digits = '0' + digits.slice(3);
    else if (digits.startsWith('88') && digits.length >= 12) digits = digits.slice(2);
    return digits;
}

function safeSignatureDataUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) return null;
    if (trimmed.length > 460 * 1024) return null;
    return trimmed;
}

function generateTrackingCode(certType = 'citizenship') {
    const year = new Date().getFullYear();
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(5);
    let suffix = '';
    for (let i = 0; i < 5; i++) suffix += alphabet[bytes[i] % alphabet.length];
    const prefix = certType === 'birth_death' ? 'BD' : (certType === 'warish_character' ? 'WC' : 'CS');
    return `${prefix}-${year}-${suffix}`;
}

function mapCertificateAppRow(row, includeSecrets = true) {
    if (!row) return null;
    const isApproved = row.status === 'approved';
    const certType = normalizeCertType(row.cert_type);
    const certSubtype = normalizeCertSubtype(certType, row.cert_subtype);
    const base = {
        id: row.id,
        trackingCode: row.tracking_code,
        certType,
        certSubtype,
        extraFields: sanitizeExtraFields(row.extra_fields),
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
    if (includeSecrets || isApproved) {
        base.chairmanName = row.chairman_name || '';
        base.chairmanQualification = row.chairman_qualification || '';
        base.chairmanTitle = row.chairman_title || '';
        base.chairmanUnionLine = row.chairman_union_line || '';
        base.chairmanMobile = row.chairman_mobile || '';
        base.chairmanEmail = row.chairman_email || '';
        base.chairmanSignature = row.chairman_signature || '';
        base.templateSnapshot = row.template_snapshot && typeof row.template_snapshot === 'object'
            ? sanitizeCertificateTemplate(row.template_snapshot, DEFAULT_CERTIFICATE_TEMPLATES[certType])
            : null;
    }
    return base;
}

let certTablesReady = false;

async function ensureCertificateTables() {
    if (certTablesReady) return;
    const sql = getSql();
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
            ${DEFAULT_CERTIFICATE_SETTINGS.chairmanName},
            ${DEFAULT_CERTIFICATE_SETTINGS.chairmanQualification},
            ${DEFAULT_CERTIFICATE_SETTINGS.chairmanTitle},
            ${DEFAULT_CERTIFICATE_SETTINGS.chairmanMobile},
            ${DEFAULT_CERTIFICATE_SETTINGS.chairmanEmail},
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
    certTablesReady = true;
}

async function getCertificateSettings() {
    await ensureCertificateTables();
    const sql = getSql();
    const rows = await sql`
        SELECT chairman_name, chairman_qualification, chairman_title, chairman_union_line, chairman_mobile, chairman_email, signature_data_url, template_json, templates_json, updated_at
        FROM certificate_settings
        WHERE id = 'default'
        LIMIT 1
    `;
    const r = rows[0];
    if (!r) return { ...DEFAULT_CERTIFICATE_SETTINGS, updatedAt: null };
    const templates = sanitizeTemplatesMap(r.templates_json, r.template_json);
    return {
        chairmanName: r.chairman_name || DEFAULT_CERTIFICATE_SETTINGS.chairmanName,
        chairmanQualification: r.chairman_qualification || DEFAULT_CERTIFICATE_SETTINGS.chairmanQualification,
        chairmanTitle: r.chairman_title || DEFAULT_CERTIFICATE_SETTINGS.chairmanTitle,
        chairmanUnionLine: r.chairman_union_line || DEFAULT_CERTIFICATE_SETTINGS.chairmanUnionLine,
        chairmanMobile: r.chairman_mobile || DEFAULT_CERTIFICATE_SETTINGS.chairmanMobile,
        chairmanEmail: r.chairman_email || DEFAULT_CERTIFICATE_SETTINGS.chairmanEmail,
        signatureDataUrl: r.signature_data_url || '',
        template: templates.citizenship,
        templates,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null
    };
}

async function updateCertificateSettings(patch) {
    await ensureCertificateTables();
    const sql = getSql();
    const current = await getCertificateSettings();
    const nextSig = patch.signatureDataUrl !== undefined ? patch.signatureDataUrl : current.signatureDataUrl;
    const nextTemplates = {
        citizenship: sanitizeCertificateTemplate(current.templates.citizenship, DEFAULT_CERTIFICATE_TEMPLATES.citizenship),
        birth_death: sanitizeCertificateTemplate(current.templates.birth_death, DEFAULT_CERTIFICATE_TEMPLATES.birth_death),
        warish_character: sanitizeCertificateTemplate(current.templates.warish_character, DEFAULT_CERTIFICATE_TEMPLATES.warish_character)
    };
    if (patch.templates && typeof patch.templates === 'object') {
        for (const t of CERT_TYPES) {
            if (patch.templates[t]) {
                nextTemplates[t] = sanitizeCertificateTemplate(patch.templates[t], nextTemplates[t]);
            }
        }
    }
    if (patch.templateType && patch.template !== undefined) {
        const key = normalizeCertType(patch.templateType);
        nextTemplates[key] = sanitizeCertificateTemplate(patch.template, nextTemplates[key]);
    } else if (patch.template !== undefined) {
        nextTemplates.citizenship = sanitizeCertificateTemplate(patch.template, nextTemplates.citizenship);
    }
    const next = {
        chairmanName: String(patch.chairmanName ?? current.chairmanName).trim().slice(0, 120) || DEFAULT_CERTIFICATE_SETTINGS.chairmanName,
        chairmanQualification: String(patch.chairmanQualification ?? current.chairmanQualification).trim().slice(0, 120),
        chairmanTitle: String(patch.chairmanTitle ?? current.chairmanTitle).trim().slice(0, 80) || DEFAULT_CERTIFICATE_SETTINGS.chairmanTitle,
        chairmanUnionLine: String(patch.chairmanUnionLine ?? current.chairmanUnionLine).trim().slice(0, 160),
        chairmanMobile: String(patch.chairmanMobile ?? current.chairmanMobile).trim().slice(0, 40),
        chairmanEmail: String(patch.chairmanEmail ?? current.chairmanEmail).trim().slice(0, 120),
        signatureDataUrl: nextSig || '',
        template: nextTemplates.citizenship,
        templates: nextTemplates
    };
    const rows = await sql`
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
    return { ...next, updatedAt: rows[0] && rows[0].updated_at ? new Date(rows[0].updated_at).toISOString() : new Date().toISOString() };
}

async function createCertificateApplication(payload) {
    await ensureCertificateTables();
    const sql = getSql();
    const id = 'cert-' + crypto.randomUUID();
    const certType = normalizeCertType(payload.certType);
    const certSubtype = normalizeCertSubtype(certType, payload.certSubtype);
    const extraFields = sanitizeExtraFields(payload.extraFields);
    const mobileNorm = normalizeMobileDigits(payload.mobile);
    let trackingCode = generateTrackingCode(certType);
    for (let attempt = 0; attempt < 4; attempt++) {
        const exists = await sql`SELECT 1 FROM certificate_applications WHERE tracking_code = ${trackingCode} LIMIT 1`;
        if (exists.length === 0) break;
        trackingCode = generateTrackingCode(certType);
    }
    const rows = await sql`
        INSERT INTO certificate_applications (
            id, tracking_code, cert_type, cert_subtype, extra_fields, status, applicant_name, father_or_husband, mother_name,
            village, holding_no, ward, post_office, mobile, mobile_norm, nid_or_birth_reg, dob
        )
        VALUES (
            ${id}, ${trackingCode}, ${certType}, ${certSubtype}, ${JSON.stringify(extraFields)}::jsonb, 'pending', ${payload.applicantName}, ${payload.fatherOrHusband}, ${payload.motherName},
            ${payload.village}, ${payload.holdingNo || ''}, ${payload.ward}, ${payload.postOffice}, ${payload.mobile}, ${mobileNorm},
            ${payload.nidOrBirthReg || ''}, ${payload.dob || ''}
        )
        RETURNING *
    `;
    return mapCertificateAppRow(rows[0], false);
}

async function trackCertificateApplication(trackingCode, mobile) {
    await ensureCertificateTables();
    const sql = getSql();
    const code = String(trackingCode || '').trim().toUpperCase();
    const mobileNorm = normalizeMobileDigits(mobile);
    if (!code || !mobileNorm) return null;
    const rows = await sql`
        SELECT *
        FROM certificate_applications
        WHERE UPPER(tracking_code) = ${code} AND mobile_norm = ${mobileNorm}
        LIMIT 1
    `;
    if (rows.length === 0) return null;
    return mapCertificateAppRow(rows[0], false);
}

async function listCertificateApplications(statusFilter, typeFilter) {
    await ensureCertificateTables();
    const sql = getSql();
    const allowedStatus = new Set(['pending', 'approved', 'rejected']);
    const hasStatus = allowedStatus.has(statusFilter);
    const hasType = CERT_TYPES.includes(typeFilter);
    let rows;
    if (hasStatus && hasType) {
        rows = await sql`SELECT * FROM certificate_applications WHERE status = ${statusFilter} AND cert_type = ${typeFilter} ORDER BY created_at DESC LIMIT 500`;
    } else if (hasStatus) {
        rows = await sql`SELECT * FROM certificate_applications WHERE status = ${statusFilter} ORDER BY created_at DESC LIMIT 500`;
    } else if (hasType) {
        rows = await sql`SELECT * FROM certificate_applications WHERE cert_type = ${typeFilter} ORDER BY created_at DESC LIMIT 500`;
    } else {
        rows = await sql`SELECT * FROM certificate_applications ORDER BY created_at DESC LIMIT 500`;
    }
    return rows.map((r) => mapCertificateAppRow(r, true));
}

async function approveCertificateApplication(id) {
    await ensureCertificateTables();
    const sql = getSql();
    const existingRows = await sql`SELECT * FROM certificate_applications WHERE id = ${id} LIMIT 1`;
    if (existingRows.length === 0) return null;
    const existing = existingRows[0];
    const certType = normalizeCertType(existing.cert_type);
    const chairman = await getCertificateSettings();
    const chosenTemplate = (chairman.templates && chairman.templates[certType]) || DEFAULT_CERTIFICATE_TEMPLATES[certType];
    let serialNo = existing.serial_no || '';
    if (!serialNo) {
        const year = new Date().getFullYear();
        const cntRows = await sql`SELECT COUNT(*)::int AS cnt FROM certificate_applications WHERE status = 'approved' AND serial_no <> ''`;
        const nextNum = ((cntRows[0] && cntRows[0].cnt) || 0) + 1;
        serialNo = `${toBanglaDigitsDb(year)}-${toBanglaDigitsDb(String(nextNum).padStart(4, '0'))}`;
    }
    const rows = await sql`
        UPDATE certificate_applications
        SET
            status = 'approved',
            serial_no = ${serialNo},
            reject_reason = '',
            chairman_name = ${chairman.chairmanName},
            chairman_qualification = ${chairman.chairmanQualification},
            chairman_title = ${chairman.chairmanTitle},
            chairman_union_line = ${chairman.chairmanUnionLine || ''},
            chairman_mobile = ${chairman.chairmanMobile},
            chairman_email = ${chairman.chairmanEmail},
            chairman_signature = ${chairman.signatureDataUrl || ''},
            template_snapshot = ${JSON.stringify(chosenTemplate)}::jsonb,
            approved_at = NOW(),
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
    `;
    return mapCertificateAppRow(rows[0], true);
}

async function updateCertificateApplication(id, patch) {
    await ensureCertificateTables();
    const sql = getSql();
    const exRows = await sql`SELECT * FROM certificate_applications WHERE id = ${id} LIMIT 1`;
    if (exRows.length === 0) return null;
    const cur = exRows[0];
    const clean = (v, fallback, max) => (v !== undefined && v !== null ? String(v).trim().replace(/\s+/g, ' ').slice(0, max) : fallback);
    const mobile = clean(patch.mobile, cur.mobile, 30);
    const certType = patch.certType !== undefined ? normalizeCertType(patch.certType) : normalizeCertType(cur.cert_type);
    const certSubtype = patch.certSubtype !== undefined
        ? normalizeCertSubtype(certType, patch.certSubtype)
        : normalizeCertSubtype(certType, cur.cert_subtype);
    const extraFields = patch.extraFields !== undefined
        ? sanitizeExtraFields(patch.extraFields)
        : sanitizeExtraFields(cur.extra_fields);
    const rows = await sql`
        UPDATE certificate_applications
        SET
            cert_type = ${certType},
            cert_subtype = ${certSubtype},
            extra_fields = ${JSON.stringify(extraFields)}::jsonb,
            serial_no = ${clean(patch.serialNo, cur.serial_no || '', 60)},
            applicant_name = ${clean(patch.applicantName, cur.applicant_name, 120) || cur.applicant_name},
            father_or_husband = ${clean(patch.fatherOrHusband, cur.father_or_husband, 120) || cur.father_or_husband},
            mother_name = ${clean(patch.motherName, cur.mother_name, 120) || cur.mother_name},
            village = ${clean(patch.village, cur.village, 120) || cur.village},
            holding_no = ${clean(patch.holdingNo, cur.holding_no || '', 60)},
            ward = ${clean(patch.ward, cur.ward, 20) || cur.ward},
            post_office = ${clean(patch.postOffice, cur.post_office, 120) || cur.post_office},
            mobile = ${mobile || cur.mobile},
            mobile_norm = ${normalizeMobileDigits(mobile || cur.mobile)},
            nid_or_birth_reg = ${clean(patch.nidOrBirthReg, cur.nid_or_birth_reg || '', 40)},
            dob = ${clean(patch.dob, cur.dob || '', 30)},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
    `;
    return mapCertificateAppRow(rows[0], true);
}

async function rejectCertificateApplication(id, rejectReason) {
    await ensureCertificateTables();
    const sql = getSql();
    const rows = await sql`
        UPDATE certificate_applications
        SET status = 'rejected', reject_reason = ${String(rejectReason || '').trim().slice(0, 400)}, updated_at = NOW()
        WHERE id = ${id}
        RETURNING *
    `;
    return rows.length > 0 ? mapCertificateAppRow(rows[0], true) : null;
}

async function deleteCertificateApplication(id) {
    await ensureCertificateTables();
    const sql = getSql();
    const rows = await sql`DELETE FROM certificate_applications WHERE id = ${id} RETURNING id`;
    return rows.length > 0;
}

module.exports = {
    isDatabaseEnabled,
    nullIfEmpty,
    safeInt,
    safeDate,
    formatDateOutput,
    getCitizens,
    getCitizensPaginated,
    getCitizensSummary,
    rowToCitizenSummary,
    getCitizenById,
    getCitizenCount,
    getPublicVoters,
    getPublicVoterAreas,
    searchPublicVoters,
    matchCitizensForScan,
    findCitizenForLogin,
    syncCitizens,
    upsertSingleCitizen,
    deleteSingleCitizen,
    approveSingleCitizen,
    approveAllCitizens,
    getUsers,
    getUserCount,
    findUserByIdentifier,
    findUserByEmail,
    findUserIdBySessionUsername,
    updateUserPasswordHash,
    updateUserLoginMeta,
    completeUserSetup,
    upsertInvitedUser,
    syncUsers,
    getSmsLogs,
    insertSmsLogs,
    createAccessRequest,
    getAccessRequests,
    reviewAccessRequest,
    DEFAULT_LEADERSHIP_MESSAGES,
    getLeadershipMessages,
    createLeadershipMessage,
    updateLeadershipMessage,
    deleteLeadershipMessage,
    DEFAULT_HONOR_ROLL,
    sanitizeHonorRoll,
    getSiteSettings,
    updateSiteSettings,
    CERT_TYPES,
    DEFAULT_CERTIFICATE_TEMPLATE,
    DEFAULT_CERTIFICATE_TEMPLATES,
    DEFAULT_CERTIFICATE_SETTINGS,
    normalizeCertType,
    normalizeCertSubtype,
    sanitizeExtraFields,
    sanitizeCertificateTemplate,
    sanitizeTemplatesMap,
    normalizeMobileDigits,
    toBanglaDigitsDb,
    generateTrackingCode,
    safeSignatureDataUrl,
    getCertificateSettings,
    updateCertificateSettings,
    createCertificateApplication,
    trackCertificateApplication,
    listCertificateApplications,
    approveCertificateApplication,
    updateCertificateApplication,
    rejectCertificateApplication,
    deleteCertificateApplication,
    mapPgError
};
