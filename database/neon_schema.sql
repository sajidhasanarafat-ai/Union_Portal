-- ইউনিয়ন পোর্টাল (AUP) - Neon PostgreSQL Full Database Schema
-- নোট: এখানে কোনো ডেটা (INSERT) যোগ করা হয়নি, শুধু ফাঁকা টেবিল তৈরি করার SQL কোড দেওয়া হয়েছে।
-- ছবি ও ডকুমেন্ট ফাইল Cloudflare R2-তে রেখে তার URL ও Key এখানে সেভ করা হবে (ডাটাবেস ফাস্ট ও হালকা থাকবে)।

-- ১) ভোটার এলাকা / ওয়ার্ড তথ্য টেবিল
CREATE TABLE IF NOT EXISTS voter_areas (
    id                  SERIAL PRIMARY KEY,
    region              TEXT,                               -- অঞ্চল
    district            TEXT,                               -- জেলা
    upazila             TEXT,                               -- উপজেলা/থানা
    city_corp_or_paura  TEXT,                               -- সিটি কর্পোরেশন/পৌরসভা (যদি থাকে)
    union_name          TEXT,                               -- ইউনিয়ন/পৌর ওয়ার্ড/ক্যান্টনমেন্ট বোর্ড
    post_office         TEXT,                               -- ডাকঘর
    postcode            TEXT,                               -- পোস্টকোড
    ward                TEXT,                               -- ওয়ার্ড নম্বর
    voter_area_code     TEXT UNIQUE,                        -- ভোটার এলাকার নম্বর/কোড
    voter_area_name     TEXT NOT NULL,                      -- ভোটার এলাকার নাম
    total_voters        INTEGER DEFAULT 0,                  -- সর্বমোট ভোটার সংখ্যা
    male_voters         INTEGER DEFAULT 0,                  -- মোট পুরুষ ভোটার সংখ্যা
    female_voters       INTEGER DEFAULT 0,                  -- মোট মহিলা ভোটার সংখ্যা
    ocv_voters          INTEGER DEFAULT 0,                  -- মোট OCV ভোটার সংখ্যা
    icpv_voters         INTEGER DEFAULT 0,                  -- মোট ICPV ভোটার সংখ্যা
    published_date      DATE,                               -- ভোটার তালিকা প্রকাশের তারিখ
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ২) অ্যাডমিন ও কো-অ্যাডমিন ইউজার টেবিল (Firebase Google Invite-Only সহ)
CREATE TABLE IF NOT EXISTS users (
    id                  TEXT PRIMARY KEY,
    username            TEXT NOT NULL UNIQUE,               -- লগইন ইউজারনেম
    email               TEXT,                               -- Gmail / ইমেইল (Google লগইন ও ইনভাইটের জন্য)
    password_hash       TEXT,                               -- scrypt হ্যাশ করা পাসওয়ার্ড (প্রথম সেটআপের আগে NULL থাকতে পারে)
    name                TEXT NOT NULL,                      -- নাম / পদবি
    role                TEXT NOT NULL DEFAULT 'co_admin'
                        CHECK (role IN ('admin', 'co_admin')),
    mobile              TEXT,                               -- মোবাইল নম্বর (ঐচ্ছিক)
    photo_url           TEXT,                               -- প্রোফাইল ছবির লিংক
    firebase_uid        TEXT UNIQUE,                        -- Firebase Auth UID (প্রথম Google লগইনে যুক্ত হবে)
    invite_status       TEXT NOT NULL DEFAULT 'active'
                        CHECK (invite_status IN ('pending', 'active')),
    needs_setup         BOOLEAN NOT NULL DEFAULT FALSE,     -- প্রথম Google লগইনে নাম ও পাসওয়ার্ড সেট করা বাকি কি না
    invited_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
    invited_at          TIMESTAMPTZ,
    last_login_at       TIMESTAMPTZ,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower
    ON users (LOWER(email))
    WHERE email IS NOT NULL AND email <> '';

-- ৩) PDF ইমপোর্ট ব্যাচ হিস্ট্রি টেবিল (কোন PDF থেকে কবে কোন ডেটা যোগ হয়েছে তা ট্র্যাক করার জন্য)
CREATE TABLE IF NOT EXISTS import_batches (
    id                  TEXT PRIMARY KEY,                   -- যেমন: UUID বা batch-...
    area_id             INTEGER REFERENCES voter_areas(id) ON DELETE SET NULL,
    file_name           TEXT NOT NULL,                      -- মূল PDF ফাইলের নাম
    file_url            TEXT,                               -- Cloudflare R2-তে রাখা PDF-এর লিংক
    file_key            TEXT,                               -- Cloudflare R2 object key
    gender_scope        TEXT,                               -- male / female / mixed
    total_records       INTEGER DEFAULT 0,                  -- PDF-এ মোট ভোটার সংখ্যা
    imported_count      INTEGER DEFAULT 0,                  -- সফলভাবে যুক্ত হওয়া সংখ্যা
    skipped_count       INTEGER DEFAULT 0,                  -- বাদ যাওয়া / ডুপ্লিকেট সংখ্যা
    status              TEXT NOT NULL DEFAULT 'completed'
                        CHECK (status IN ('processing', 'completed', 'failed')),
    notes               TEXT,                               -- অতিরিক্ত নোট
    uploaded_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ৪) নাগরিক ও ভোটার তালিকা মূল টেবিল (PDF + বর্তমান পোর্টাল + ভবিষ্যতের ছবি/NID/ডকুমেন্ট অপশনসহ)
CREATE TABLE IF NOT EXISTS citizens (
    id                  TEXT PRIMARY KEY,                   -- ইউনিক আইডি (যেমন: UUID)
    area_id             INTEGER REFERENCES voter_areas(id) ON DELETE SET NULL,
    import_batch_id     TEXT REFERENCES import_batches(id) ON DELETE SET NULL,

    -- ভোটার ও পরিচয়পত্র নম্বর
    serial_no           TEXT,                               -- PDF তালিকার ক্রমিক নং (যেমন: ০০১ বা 001)
    voter_area_code     TEXT,                               -- ভোটার এলাকা নম্বর/কোড (দ্রুত ফিল্টারের জন্য)
    voter_area_name     TEXT,                               -- ভোটার এলাকার নাম (দ্রুত ফিল্টারের জন্য)
    voter_no            TEXT UNIQUE,                        -- ভোটার নং (১২ ডিজিট বা প্রযোজ্য)
    nid                 TEXT UNIQUE,                        -- এনআইডি নম্বর (১০ বা ১৭ ডিজিট)
    smart_nid           TEXT UNIQUE,                        -- স্মার্ট কার্ড নম্বর (যদি আলাদা থাকে)
    birth_reg           TEXT,                               -- জন্ম নিবন্ধন নম্বর (১৭ ডিজিট)
    passport_no         TEXT,                               -- পাসপোর্ট নম্বর (ঐচ্ছিক)
    tin_no              TEXT,                               -- TIN নম্বর (ঐচ্ছিক)

    -- ব্যক্তিগত তথ্য
    name_bn             TEXT NOT NULL,                      -- নাম (বাংলা)
    name_en             TEXT,                               -- নাম (ইংরেজি)
    father_name         TEXT,                               -- পিতার নাম
    mother_name         TEXT,                               -- মাতার নাম
    spouse_name         TEXT,                               -- স্বামী/স্ত্রীর নাম
    dob                 DATE,                               -- জন্ম তারিখ
    birth_place         TEXT,                               -- জন্মস্থান
    gender              TEXT,                               -- লিঙ্গ (পুরুষ / মহিলা / অন্যান্য)
    religion            TEXT,                               -- ধর্ম
    blood_group         TEXT,                               -- রক্তের গ্রুপ
    nationality         TEXT DEFAULT 'বাংলাদেশী',          -- জাতীয়তা
    education           TEXT,                               -- শিক্ষাগত যোগ্যতা
    occupation          TEXT,                               -- পেশা
    marital_status      TEXT,                               -- বৈবাহিক অবস্থা
    disability_status   TEXT DEFAULT 'None',                -- প্রতিবন্ধী তথ্য (যদি থাকে)

    -- যোগাযোগ ও ঠিকানা
    mobile              TEXT,                               -- মোবাইল নম্বর
    alt_mobile          TEXT,                               -- বিকল্প মোবাইল নম্বর
    email               TEXT,                               -- ইমেইল (ঐচ্ছিক)
    division            TEXT,                               -- বিভাগ
    district            TEXT,                               -- জেলা
    upazila             TEXT,                               -- উপজেলা/থানা
    union_name          TEXT,                               -- ইউনিয়ন
    post_office         TEXT,                               -- ডাকঘর
    postcode            TEXT,                               -- পোস্টকোড
    ward                TEXT,                               -- ওয়ার্ড নম্বর
    village             TEXT,                               -- গ্রাম / এলাকা
    holding             TEXT,                               -- হোল্ডিং নম্বর
    address             TEXT,                               -- বর্তমান / PDF-এর পূর্ণ ঠিকানা
    permanent_address   TEXT,                               -- স্থায়ী ঠিকানা (ভিন্ন হলে)

    -- পরিবার ও সামাজিক সুবিধা
    family_head         TEXT,                               -- পরিবার প্রধানের নাম
    family_members_count INTEGER,                           -- পরিবারের সদস্য সংখ্যা
    social_welfare      TEXT DEFAULT 'None',                -- ভাতা / সামাজিক নিরাপত্তা সুবিধা
    allowance_card_no   TEXT,                               -- ভাতা কার্ড নম্বর

    -- ছবি ও NID ফাইল লিংক (Cloudflare R2 URL ও Object Key)
    photo_url           TEXT,                               -- নাগরিকের ছবি (URL)
    photo_key           TEXT,                               -- Cloudflare R2 key
    nid_front_url       TEXT,                               -- NID কার্ডের সামনের ছবি (URL)
    nid_front_key       TEXT,                               -- Cloudflare R2 key
    nid_back_url        TEXT,                               -- NID কার্ডের পেছনের ছবি (URL)
    nid_back_key        TEXT,                               -- Cloudflare R2 key
    birth_cert_url      TEXT,                               -- জন্ম নিবন্ধন সনদের ছবি/PDF (URL)
    birth_cert_key      TEXT,                               -- Cloudflare R2 key
    signature_url       TEXT,                               -- স্বাক্ষরের ছবি (URL)
    signature_key       TEXT,                               -- Cloudflare R2 key

    -- ভবিষ্যতের যেকোনো অতিরিক্ত তথ্যের জন্য নমনীয় ফিল্ড
    notes               TEXT,                               -- অ্যাডমিনের নোট / মন্তব্য
    extra_data          JSONB NOT NULL DEFAULT '{}'::jsonb, -- নতুন যেকোনো কাস্টম ফিল্ড এখানে রাখা যাবে

    -- ডেটার উৎস ও যাচাইকরণ তথ্য
    source_type         TEXT NOT NULL DEFAULT 'manual'
                        CHECK (source_type IN ('pdf_import', 'manual', 'online_form')),
    approved            BOOLEAN NOT NULL DEFAULT FALSE,     -- অ্যাডমিন অনুমোদিত কি না
    approved_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
    approved_at         TIMESTAMPTZ,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,      -- সফট ডিলিটের জন্য (TRUE = সক্রিয়)
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- দ্রুত খোঁজা ও ফিল্টার করার জন্য ইনডেক্স
CREATE INDEX IF NOT EXISTS idx_citizens_area_id ON citizens(area_id);
CREATE INDEX IF NOT EXISTS idx_citizens_batch_id ON citizens(import_batch_id);
CREATE INDEX IF NOT EXISTS idx_citizens_ward ON citizens(ward);
CREATE INDEX IF NOT EXISTS idx_citizens_ward_gender ON citizens(ward, gender);
CREATE INDEX IF NOT EXISTS idx_citizens_area_code ON citizens(voter_area_code);
CREATE INDEX IF NOT EXISTS idx_citizens_village ON citizens(village);
CREATE INDEX IF NOT EXISTS idx_citizens_mobile ON citizens(mobile);
CREATE INDEX IF NOT EXISTS idx_citizens_name_bn ON citizens(name_bn);
CREATE INDEX IF NOT EXISTS idx_citizens_dob ON citizens(dob);
CREATE INDEX IF NOT EXISTS idx_citizens_father_name ON citizens(father_name);
CREATE INDEX IF NOT EXISTS idx_citizens_blood_group ON citizens(blood_group);
CREATE INDEX IF NOT EXISTS idx_citizens_occupation ON citizens(occupation);
CREATE INDEX IF NOT EXISTS idx_citizens_approved ON citizens(approved);
CREATE INDEX IF NOT EXISTS idx_citizens_is_active ON citizens(is_active);
CREATE INDEX IF NOT EXISTS idx_citizens_extra_data ON citizens USING GIN (extra_data);

-- ৫) অতিরিক্ত ডকুমেন্ট ও ছবি টেবিল (একজন নাগরিকের যত খুশি তত ছবি/ফাইল রাখার জন্য)
CREATE TABLE IF NOT EXISTS citizen_documents (
    id                  TEXT PRIMARY KEY,                   -- ইউনিক আইডি (UUID)
    citizen_id          TEXT NOT NULL REFERENCES citizens(id) ON DELETE CASCADE,
    doc_type            TEXT NOT NULL,                      -- যেমন: 'photo', 'nid_front', 'nid_back', 'birth_cert', 'passport', 'citizenship_cert', 'holding_tax', 'welfare_card', 'other'
    doc_number          TEXT,                               -- ডকুমেন্ট নম্বর (ঐচ্ছিক)
    title               TEXT,                               -- ডকুমেন্টের নাম/শিরোনাম
    file_url            TEXT NOT NULL,                      -- Cloudflare R2-এর ফাইল URL
    file_key            TEXT,                               -- Cloudflare R2 object key (ডিলিট/রিপ্লেস করতে কাজে লাগবে)
    mime_type           TEXT,                               -- যেমন: image/jpeg, image/png, application/pdf
    file_size_bytes     INTEGER,                            -- ফাইলের সাইজ (বাইটে)
    uploaded_by         TEXT REFERENCES users(id) ON DELETE SET NULL,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_citizen_docs_citizen_id ON citizen_documents(citizen_id);
CREATE INDEX IF NOT EXISTS idx_citizen_docs_type ON citizen_documents(doc_type);

-- ৬) SMS পাঠানোর লগ / ইতিহাস টেবিল
CREATE TABLE IF NOT EXISTS sms_logs (
    id                  TEXT PRIMARY KEY,
    citizen_id          TEXT REFERENCES citizens(id) ON DELETE SET NULL,
    area_id             INTEGER REFERENCES voter_areas(id) ON DELETE SET NULL,
    ward                TEXT,                               -- কোন ওয়ার্ডে পাঠানো হয়েছিল
    recipient_name      TEXT NOT NULL,                      -- প্রাপকের নাম
    mobile              TEXT NOT NULL,                      -- মোবাইল নম্বর
    message             TEXT NOT NULL,                      -- পাঠানো বার্তা
    status              TEXT NOT NULL DEFAULT 'Sent',       -- Sent / Failed / Pending
    gateway_response    TEXT,                               -- SMS গেটওয়ের রেসপন্স (ঐচ্ছিক)
    sent_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_logs_citizen_id ON sms_logs(citizen_id);
CREATE INDEX IF NOT EXISTS idx_sms_logs_sent_at ON sms_logs(sent_at DESC);

-- ৭) updated_at স্বয়ংক্রিয়ভাবে আপডেট করার ফাংশন ও ট্রিগার
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_voter_areas_updated_at ON voter_areas;
CREATE TRIGGER trg_voter_areas_updated_at
    BEFORE UPDATE ON voter_areas
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_users_updated_at ON users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_citizens_updated_at ON citizens;
CREATE TRIGGER trg_citizens_updated_at
    BEFORE UPDATE ON citizens
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- নোট: যদি আগে পুরনো neon_schema.sql রান করে থাকেন, তাহলে শুধু নিচের
-- কমেন্ট করা অংশটি আলাদা করে চালালেই নতুন কলামগুলো নিরাপদে যুক্ত হবে:
-- =====================================================================
/*
ALTER TABLE citizens
    ADD COLUMN IF NOT EXISTS import_batch_id TEXT REFERENCES import_batches(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS smart_nid TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS passport_no TEXT,
    ADD COLUMN IF NOT EXISTS tin_no TEXT,
    ADD COLUMN IF NOT EXISTS spouse_name TEXT,
    ADD COLUMN IF NOT EXISTS birth_place TEXT,
    ADD COLUMN IF NOT EXISTS religion TEXT,
    ADD COLUMN IF NOT EXISTS nationality TEXT DEFAULT 'বাংলাদেশী',
    ADD COLUMN IF NOT EXISTS education TEXT,
    ADD COLUMN IF NOT EXISTS disability_status TEXT DEFAULT 'None',
    ADD COLUMN IF NOT EXISTS alt_mobile TEXT,
    ADD COLUMN IF NOT EXISTS email TEXT,
    ADD COLUMN IF NOT EXISTS division TEXT,
    ADD COLUMN IF NOT EXISTS district TEXT,
    ADD COLUMN IF NOT EXISTS upazila TEXT,
    ADD COLUMN IF NOT EXISTS union_name TEXT,
    ADD COLUMN IF NOT EXISTS post_office TEXT,
    ADD COLUMN IF NOT EXISTS postcode TEXT,
    ADD COLUMN IF NOT EXISTS permanent_address TEXT,
    ADD COLUMN IF NOT EXISTS family_members_count INTEGER,
    ADD COLUMN IF NOT EXISTS allowance_card_no TEXT,
    ADD COLUMN IF NOT EXISTS photo_url TEXT,
    ADD COLUMN IF NOT EXISTS photo_key TEXT,
    ADD COLUMN IF NOT EXISTS nid_front_url TEXT,
    ADD COLUMN IF NOT EXISTS nid_front_key TEXT,
    ADD COLUMN IF NOT EXISTS nid_back_url TEXT,
    ADD COLUMN IF NOT EXISTS nid_back_key TEXT,
    ADD COLUMN IF NOT EXISTS birth_cert_url TEXT,
    ADD COLUMN IF NOT EXISTS birth_cert_key TEXT,
    ADD COLUMN IF NOT EXISTS signature_url TEXT,
    ADD COLUMN IF NOT EXISTS signature_key TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'manual',
    ADD COLUMN IF NOT EXISTS approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
*/
