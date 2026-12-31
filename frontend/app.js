// Session helper: persistent cookie + localStorage (no eager sessionStorage logout)

// Constants
const MEDIA_SLOTS = ["photo", "nidFront", "nidBack", "birthCert", "signature"];
const WIZARD_TABS = ["tab-personal", "tab-address", "tab-family"];
const WIZARD_HINTS = [
    "ধাপ ১: PDF-এর তথ্য দিয়ে সরাসরি সংরক্ষণ করতে পারেন",
    "ধাপ ২: যোগাযোগ ও ঠিকানা (ঐচ্ছিক)",
    "ধাপ ৩: এনআইডি, রোল, পরিবার ও ভাতা (ঐচ্ছিক)"
];

// Helper role checks
function getCurrentRole() {
    const raw = (window.UnionUI ? window.UnionUI.getAuth("admin_role") : (localStorage.getItem("admin_role") || sessionStorage.getItem("admin_role"))) || "";
    if (raw === "admin") return "admin";
    if (raw === "co_admin" || raw === "staff") return "co_admin";
    return "";
}

function isAdminRole() {
    return getCurrentRole() === "admin";
}

function isPanelRole() {
    const r = getCurrentRole();
    return r === "admin" || r === "co_admin";
}

// App State
let state = {
    citizens: [],
    loadedFullIds: new Set(),
    loadError: "",
    isLoading: false,
    currentPage: 1,
    itemsPerPage: 100,
    selectedAreaKey: null,
    viewMode: "table", // "table" | "grid"
    currentStep: 1,
    filters: {
        search: "",
        occupation: "",
        status: "all"
    },
    searchPrefs: {
        ward: "",
        gender: ""
    },
    currentEditingId: null,
    media: {
        photoUrl: "",
        nidFrontUrl: "",
        nidBackUrl: "",
        birthCertUrl: "",
        signatureUrl: ""
    }
};

const API_URL = "/api/citizens";
const CITIZENS_CHUNK_SIZE = 5000;

// HTML escape helper to prevent XSS when inserting user data
function escapeHtml(value) {
    if (value === undefined || value === null) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeImageUrl(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (
        trimmed.startsWith("data:image/") ||
        trimmed.startsWith("https://") ||
        trimmed.startsWith("http://") ||
        trimmed.startsWith("/")
    ) {
        return trimmed;
    }
    return "";
}

// Initialize App
document.addEventListener("DOMContentLoaded", async () => {
    initTheme();
    if (window.UnionUI && typeof window.UnionUI.syncSessionFromServer === "function") {
        const info = await window.UnionUI.syncSessionFromServer();
        if (!info || !info.authenticated || (info.role !== "admin" && info.role !== "co_admin")) {
            clearCitizensCache();
            window.location.href = "/login";
            return;
        }
    }
    setupRolePermissions();
    loadPersistentSearchPrefs();
    await loadCitizens();
    renderDashboard();
    setupEventListeners();

    const urlParams = new URLSearchParams(window.location.search);
    const action = urlParams.get("action");
    const editId = urlParams.get("edit");
    const areaParam = urlParams.get("area");
    const pageParam = parseInt(urlParams.get("page") || "1", 10) || 1;
    const queryParam = urlParams.get("q");

    if (queryParam) {
        const nameInput = document.getElementById("voter-search-name");
        const qForm = document.getElementById("voter-quick-search-form");
        if (nameInput) {
            nameInput.value = queryParam;
            if (qForm && typeof qForm.requestSubmit === "function") {
                qForm.requestSubmit();
            }
        }
    }

    if (areaParam) {
        openAreaDetail(areaParam, pageParam);
    }

    if (editId) {
        openEditModal(editId);
    } else if (action === "new") {
        openAddModal();
    } else if (action === "print") {
        setTimeout(() => window.print(), 600);
    } else if (action === "exportCSV") {
        exportCSV();
    } else if (action === "exportJSON") {
        exportJSON();
    } else if (action === "import") {
        triggerImport();
    }
});

function setupRolePermissions() {
    const role = getCurrentRole();
    const storedName = window.UnionUI ? window.UnionUI.getAuth("admin_name") : (localStorage.getItem("admin_name") || sessionStorage.getItem("admin_name"));
    const name = storedName || (role === "co_admin" ? "কো-অ্যাডমিন" : "ইউনিয়ন সচিব");
    const nameEl = document.getElementById("current-user-name");
    const roleEl = document.getElementById("current-user-role");
    const avatarEl = document.getElementById("current-user-avatar");

    if (nameEl) nameEl.textContent = name;
    if (avatarEl) avatarEl.textContent = name.trim().slice(0, 2);

    if (role === "co_admin") {
        if (roleEl) roleEl.textContent = "কো-অ্যাডমিন (Co-Admin)";
        document.querySelectorAll(".admin-only").forEach(el => {
            el.style.display = "none";
        });
    } else {
        if (roleEl) roleEl.textContent = "অ্যাডমিন প্যানেল";
    }
    if (window.UnionUI && typeof window.UnionUI.syncUserBadges === "function") {
        window.UnionUI.syncUserBadges();
    }
}

// IndexedDB cache for fast repeat loads on /dashboard and /citizens (stale-while-revalidate)
const CITIZENS_CACHE_DB = "union_citizens_cache_v1";
const CITIZENS_CACHE_STORE = "cache";
const CITIZENS_CACHE_KEY = "all_citizens";
const CITIZENS_CACHE_TTL_MS = 5 * 60 * 1000;
let _bgRefreshInFlight = false;

function openCitizensCacheDb() {
    return new Promise((resolve) => {
        if (typeof indexedDB === "undefined") return resolve(null);
        try {
            const req = indexedDB.open(CITIZENS_CACHE_DB, 1);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(CITIZENS_CACHE_STORE)) {
                    db.createObjectStore(CITIZENS_CACHE_STORE, { keyPath: "key" });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
        } catch (_) {
            resolve(null);
        }
    });
}

async function readCitizensCache() {
    const db = await openCitizensCacheDb();
    if (!db) return null;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(CITIZENS_CACHE_STORE, "readonly");
            const req = tx.objectStore(CITIZENS_CACHE_STORE).get(CITIZENS_CACHE_KEY);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        } catch (_) {
            resolve(null);
        }
    });
}

async function writeCitizensCache(items) {
    if (!Array.isArray(items)) return;
    const db = await openCitizensCacheDb();
    if (!db) return;
    return new Promise((resolve) => {
        try {
            const tx = db.transaction(CITIZENS_CACHE_STORE, "readwrite");
            tx.objectStore(CITIZENS_CACHE_STORE).put({
                key: CITIZENS_CACHE_KEY,
                savedAt: Date.now(),
                items
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        } catch (_) {
            resolve();
        }
    });
}

function clearCitizensCache() {
    try {
        if (typeof indexedDB !== "undefined") {
            indexedDB.deleteDatabase(CITIZENS_CACHE_DB);
        }
    } catch (_) {}
}

function syncCitizensCache() {
    void writeCitizensCache(state.citizens);
}

async function fetchAllCitizensFromApi(readErrorMessage) {
    const firstUrl = `${API_URL}?limit=${CITIZENS_CHUNK_SIZE}&offset=0&envelope=1`;
    const firstRes = await fetch(firstUrl, { method: "GET", credentials: "same-origin", cache: "no-store" });
    if (firstRes.status === 401) {
        clearCitizensCache();
        window.location.href = "/login";
        throw new Error("UNAUTHORIZED");
    }
    if (!firstRes.ok) {
        throw new Error(await readErrorMessage(firstRes));
    }

    const firstPayload = await firstRes.json();
    // Support plain array fallback if talking to an older response shape
    if (Array.isArray(firstPayload)) {
        return firstPayload.map(c => ({ ...c, approved: c.approved !== false }));
    }

    const allItems = Array.isArray(firstPayload && firstPayload.items)
        ? firstPayload.items.map(c => ({ ...c, approved: c.approved !== false }))
        : [];
    const total = Number((firstPayload && firstPayload.total) || allItems.length);
    const offsets = [];
    for (let off = CITIZENS_CHUNK_SIZE; off < total; off += CITIZENS_CHUNK_SIZE) {
        offsets.push(off);
    }

    // Fetch remaining chunks in parallel batches of 4 to keep Worker/Neon load gentle while reducing total time
    for (let i = 0; i < offsets.length; i += 4) {
        const batchOffsets = offsets.slice(i, i + 4);
        const batchResults = await Promise.all(
            batchOffsets.map(async (off) => {
                const res = await fetch(
                    `${API_URL}?limit=${CITIZENS_CHUNK_SIZE}&offset=${off}&envelope=1`,
                    { method: "GET", credentials: "same-origin", cache: "no-store" }
                );
                if (res.status === 401) {
                    clearCitizensCache();
                    window.location.href = "/login";
                    throw new Error("UNAUTHORIZED");
                }
                if (!res.ok) {
                    throw new Error(await readErrorMessage(res));
                }
                const json = await res.json();
                return Array.isArray(json && json.items) ? json.items : (Array.isArray(json) ? json : []);
            })
        );
        for (const items of batchResults) {
            for (const c of items) {
                allItems.push({ ...c, approved: c.approved !== false });
            }
        }
    }

    return allItems;
}

function refreshCitizensInBackground(readErrorMessage) {
    if (_bgRefreshInFlight) return;
    _bgRefreshInFlight = true;
    fetchAllCitizensFromApi(readErrorMessage)
        .then((freshItems) => {
            if (!Array.isArray(freshItems)) return;
            state.citizens = freshItems;
            void writeCitizensCache(freshItems);
            const activeTag = document.activeElement && document.activeElement.tagName;
            const isEditing = Boolean(document.querySelector(".modal.show")) || activeTag === "INPUT" || activeTag === "TEXTAREA";
            if (!isEditing) {
                renderDashboard();
            }
        })
        .catch(() => {})
        .finally(() => {
            _bgRefreshInFlight = false;
        });
}

// Load citizens from IndexedDB cache immediately, then API in lightweight chunks when missing or stale
async function loadCitizens(options = {}) {
    const force = Boolean(options && options.force);
    state.isLoading = true;
    state.loadError = "";
    state.loadedFullIds = new Set();

    const readErrorMessage = async (response) => {
        try {
            const errJson = await response.json();
            if (errJson && errJson.error) return String(errJson.error);
        } catch (_) {}
        return `সার্ভার ত্রুটি (HTTP ${response.status})। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।`;
    };

    try {
        if (!force) {
            const cached = await readCitizensCache();
            if (cached && Array.isArray(cached.items) && cached.items.length > 0) {
                state.citizens = cached.items;
                state.isLoading = false;
                if (!cached.savedAt || Date.now() - cached.savedAt > CITIZENS_CACHE_TTL_MS) {
                    refreshCitizensInBackground(readErrorMessage);
                }
                return true;
            }
        }

        const allItems = await fetchAllCitizensFromApi(readErrorMessage);
        state.citizens = allItems;
        void writeCitizensCache(allItems);
        return true;
    } catch (e) {
        if (e && e.message === "UNAUTHORIZED") return false;
        const msg = (e && e.message && e.message !== "Failed to fetch")
            ? e.message
            : "সার্ভার থেকে তথ্য লোড করা যায়নি। ইন্টারনেট বা সার্ভার সংযোগ যাচাই করে আবার চেষ্টা করুন।";
        state.loadError = msg;
        state.citizens = [];
        showToast(msg, "error");
        return false;
    } finally {
        state.isLoading = false;
    }
}

async function retryLoadCitizens() {
    await loadCitizens({ force: true });
    renderDashboard();
}

// Fetch full citizen record (with photos, NID, extra fields) on demand
async function fetchFullCitizenById(id) {
    if (!id) return null;
    try {
        const res = await fetch(`/api/citizen/profile?id=${encodeURIComponent(id)}`, {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store"
        });
        if (!res.ok) return null;
        const full = await res.json();
        if (full && full.id) {
            const normalized = { ...full, approved: full.approved !== false };
            const idx = state.citizens.findIndex(c => c.id === normalized.id);
            if (idx !== -1) state.citizens[idx] = normalized;
            state.loadedFullIds.add(normalized.id);
            return normalized;
        }
    } catch (_) {}
    return null;
}

// Save all citizens to API (used only for full JSON backup restore)
async function saveCitizens() {
    try {
        const response = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(state.citizens)
        });
        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            showToast(errData.error || "সার্ভারে ডাটা সংরক্ষণ করা যায়নি!", "error");
            return false;
        }
        syncCitizensCache();
        return true;
    } catch (e) {
        showToast("সার্ভার সংযোগে সমস্যা হয়েছে!", "error");
        return false;
    }
}

function toSummarySnapshot(c) {
    const out = { id: c.id, approved: c.approved !== false };
    const keys = [
        "serialNo", "voterAreaCode", "voterAreaName", "voterNo", "nid", "smartNid",
        "nameBn", "nameEn", "fatherName", "motherName", "dob", "gender",
        "bloodGroup", "occupation", "mobile", "postOffice", "ward", "village", "address"
    ];
    for (const k of keys) {
        if (c[k]) out[k] = c[k];
    }
    return out;
}

// Theme controls
function initTheme() {
    const currentTheme = localStorage.getItem("theme") || "light";
    document.documentElement.setAttribute("data-theme", currentTheme);
    updateThemeIcon(currentTheme);
}

function toggleTheme() {
    const activeTheme = document.documentElement.getAttribute("data-theme");
    const newTheme = activeTheme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
    updateThemeIcon(newTheme);
    showToast(`থিম পরিবর্তন: ${newTheme === "dark" ? "ডার্ক মোড" : "লাইট মোড"}`, "info");
}

function updateThemeIcon(theme) {
    if (window.UnionUI && typeof window.UnionUI.updateThemeControls === "function") {
        window.UnionUI.updateThemeControls(theme);
    }
    const btn = document.getElementById("theme-toggle");
    if (!btn || btn.hasAttribute("data-keep-label")) return;
    if (theme === "dark") {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:19px;height:19px;"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`;
    } else {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:19px;height:19px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>`;
    }
}

// Helpers
function calculateAge(dobString) {
    if (!dobString) return null;
    const birthDate = new Date(dobString);
    if (Number.isNaN(birthDate.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) age--;
    return age >= 0 ? age : null;
}

function toBanglaNums(num) {
    if (num === undefined || num === null) return "";
    const banglaDigits = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
    return String(num).replace(/\d/g, d => banglaDigits[d]);
}

function normDigits(val) {
    if (val === undefined || val === null) return "";
    const map = { "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9" };
    return String(val).replace(/[০-৯]/g, c => map[c]);
}

function normalizeText(str) {
    return String(str || "")
        .trim()
        .toLowerCase()
        .replace(/\s+/g, " ");
}

function normalizeSearchName(str) {
    return String(str || "")
        .toLowerCase()
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/[.:ঃ,।'"`\-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function stripHonorifics(str) {
    return normalizeSearchName(str)
        .replace(/^(মোছা|মো|মুহাম্মদ|মুহাম্মাদ|মোহাম্মদ|মোহাম্মাদ|md|mst|mohammad|muhammad)\s+/g, "")
        .trim();
}

function scoreNameMatch(candidate, rawQ, normQ, coreQ, qTokens) {
    const rawBn = String(candidate.nameBn || "").trim().toLowerCase();
    const rawEn = String(candidate.nameEn || "").trim().toLowerCase();
    const normBn = normalizeSearchName(candidate.nameBn);
    const normEn = normalizeSearchName(candidate.nameEn);
    const coreBn = stripHonorifics(candidate.nameBn);
    const coreEn = stripHonorifics(candidate.nameEn);
    const combined = `${normBn} ${normEn}`.trim();
    const words = combined ? combined.split(/\s+/) : [];

    if (!rawQ) return 0;
    if (rawBn === rawQ || rawEn === rawQ || normBn === normQ || normEn === normQ || (coreQ && (coreBn === coreQ || coreEn === coreQ))) {
        return 0;
    }
    if (rawBn.startsWith(rawQ) || rawEn.startsWith(rawQ) || normBn.startsWith(normQ) || normEn.startsWith(normQ) || (coreQ && (coreBn.startsWith(coreQ) || coreEn.startsWith(coreQ)))) {
        return 1;
    }
    if (words.some(w => w.startsWith(normQ) || (coreQ && w.startsWith(coreQ)))) {
        return 2;
    }
    if (rawBn.includes(rawQ) || rawEn.includes(rawQ) || combined.includes(normQ) || (coreQ && (coreBn.includes(coreQ) || coreEn.includes(coreQ)))) {
        return 3;
    }
    if (qTokens.length > 0 && qTokens.every(t => combined.includes(t))) {
        return 4;
    }
    if (qTokens.length > 1) {
        const matchedTokens = qTokens.filter(t => combined.includes(t)).length;
        if (matchedTokens > 0) {
            return 5 + (qTokens.length - matchedTokens);
        }
    }
    return -1;
}

function getCitizenAreaKey(c) {
    const code = (c.voterAreaCode || "—").trim();
    const name = (c.voterAreaName || c.village || "অনির্ধারিত এলাকা").trim();
    const ward = (c.ward || "—").trim();
    const gender = (c.gender || "অনির্ধারিত").trim();
    return `${code}||${name}||${ward}||${gender}`;
}

function getVoterAreas() {
    const map = new Map();
    state.citizens.forEach(c => {
        const key = getCitizenAreaKey(c);
        if (!map.has(key)) {
            map.set(key, {
                key,
                code: (c.voterAreaCode || "—").trim(),
                name: (c.voterAreaName || c.village || "অনির্ধারিত এলাকা").trim(),
                ward: (c.ward || "—").trim(),
                gender: (c.gender || "অনির্ধারিত").trim(),
                citizens: []
            });
        }
        map.get(key).citizens.push(c);
    });

    const areas = Array.from(map.values());
    areas.sort((a, b) => {
        const w = String(a.ward).localeCompare(String(b.ward), "bn");
        if (w !== 0) return w;
        const c = String(a.code).localeCompare(String(b.code), "bn");
        if (c !== 0) return c;
        const n = String(a.name).localeCompare(String(b.name), "bn");
        if (n !== 0) return n;
        return String(a.gender).localeCompare(String(b.gender), "bn");
    });
    return areas;
}

function formatGenderBadgeClass(gender) {
    if (gender === "পুরুষ") return "male";
    if (gender === "মহিলা") return "female";
    return "";
}

function formatDisplayAddress(c) {
    if (c.address && c.address.trim()) return c.address.trim();
    const parts = [];
    if (c.voterAreaName || c.village) parts.push(c.voterAreaName || c.village);
    if (c.postOffice) parts.push(`ডাক: ${c.postOffice}`);
    if (c.ward) parts.push(`ওয়ার্ড ${toBanglaNums(c.ward)}`);
    return parts.length > 0 ? parts.join(", ") : "—";
}

function countAttachedDocs(citizen) {
    if (!citizen) return 0;
    let count = 0;
    if (citizen.photoUrl) count++;
    if (citizen.nidFrontUrl) count++;
    if (citizen.nidBackUrl) count++;
    if (citizen.birthCertUrl) count++;
    if (citizen.signatureUrl) count++;
    return count;
}

// Dashboard KPIs, Charts & Voter Area Views
function renderDashboard() {
    const totalCitizens = state.citizens.length;
    let maleCount = 0;
    let femaleCount = 0;
    let youthCount = 0;

    const pendingCount = state.citizens.filter(c => c.approved === false).length;
    const pendingBanner = document.getElementById("pending-alert-banner");
    const pendingAlertText = document.getElementById("pending-alert-text");

    if (pendingBanner) {
        if (pendingCount > 0 && isAdminRole()) {
            pendingBanner.style.display = "flex";
            if (pendingAlertText) {
                pendingAlertText.textContent = `অনুমোদনের জন্য ${toBanglaNums(pendingCount)} জন নাগরিকের তথ্য অপেক্ষমাণ রয়েছে।`;
            }
        } else {
            pendingBanner.style.display = "none";
        }
    }

    state.citizens.forEach(c => {
        if (c.gender === "পুরুষ") maleCount++;
        else if (c.gender === "মহিলা") femaleCount++;

        const age = calculateAge(c.dob);
        if (age !== null && age >= 18 && age <= 35) youthCount++;
    });

    const areas = getVoterAreas();

    const elTotal = document.getElementById("stat-total");
    const elMale = document.getElementById("stat-male");
    const elFemale = document.getElementById("stat-female");
    const elAreas = document.getElementById("stat-areas");

    if (elTotal) elTotal.textContent = toBanglaNums(totalCitizens);
    if (elMale) elMale.textContent = toBanglaNums(maleCount);
    if (elFemale) elFemale.textContent = toBanglaNums(femaleCount);
    if (elAreas) elAreas.textContent = toBanglaNums(areas.length);

    renderAgeChart(youthCount, totalCitizens);
    renderNewVotersCard(totalCitizens);
    renderWardComparisonCard();
    renderProfessionChart();
    renderBloodGroupDistribution();
    renderVoterAreaCards(areas);

    if (state.selectedAreaKey) {
        const stillExists = areas.some(a => a.key === state.selectedAreaKey);
        if (stillExists) {
            renderAreaDetail();
        } else {
            closeAreaDetail();
        }
    }
}

function renderAgeChart(youthCount, total) {
    const percentage = total > 0 ? Math.round((youthCount / total) * 100) : 0;
    const fill = document.getElementById("age-progress-fill");
    const label = document.getElementById("age-progress-label");
    if (fill && label) {
        fill.style.width = `${percentage}%`;
        label.textContent = `${toBanglaNums(percentage)}% (${toBanglaNums(youthCount)} জন)`;
    }
}

function parseCitizenDobDate(dobRaw) {
    if (!dobRaw) return null;
    const s = normDigits(String(dobRaw).trim());
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
        const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        return Number.isNaN(dt.getTime()) ? null : dt;
    }
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) {
        const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
        return Number.isNaN(dt.getTime()) ? null : dt;
    }
    const fallback = new Date(s);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
}

// Last UP election was 2021: anyone turning 18 on or after 01 March 2021 (DOB >= 2003-03-01) is a new voter
function renderNewVotersCard(total) {
    const elTotal = document.getElementById("new-voter-total");
    if (!elTotal) return;
    const elShare = document.getElementById("new-voter-share");
    const elMale = document.getElementById("new-voter-male");
    const elFemale = document.getElementById("new-voter-female");
    const barMale = document.getElementById("new-voter-bar-male");
    const barFemale = document.getElementById("new-voter-bar-female");
    const elSub = document.getElementById("new-voter-subnote");

    const minDob = new Date(2003, 2, 1); // 01 March 2003 -> turns 18 on 01 March 2021
    const today = new Date();
    const maxDob = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());

    let newTotal = 0;
    let newMale = 0;
    let newFemale = 0;
    let withDob = 0;

    state.citizens.forEach(c => {
        const dt = parseCitizenDobDate(c.dob);
        if (!dt) return;
        withDob++;
        if (dt >= minDob && dt <= maxDob) {
            newTotal++;
            if (c.gender === "পুরুষ") newMale++;
            else if (c.gender === "মহিলা") newFemale++;
        }
    });

    const sharePct = total > 0 ? ((newTotal / total) * 100).toFixed(1) : "0.0";
    const malePct = newTotal > 0 ? (newMale / newTotal) * 100 : 0;
    const femalePct = newTotal > 0 ? (newFemale / newTotal) * 100 : 0;

    elTotal.textContent = toBanglaNums(newTotal.toLocaleString("en-US"));
    const elCompactSub = document.getElementById("new-voter-sub");
    if (elCompactSub) {
        elCompactSub.textContent = withDob > 0
            ? `পুরুষ ${toBanglaNums(newMale)} • মহিলা ${toBanglaNums(newFemale)} (${toBanglaNums(sharePct)}%)`
            : "০১ মার্চ ২০২১ থেকে ১৮ বছর পূর্ণ";
    }
    if (elShare) elShare.textContent = `${toBanglaNums(sharePct)}%`;
    if (elMale) elMale.textContent = `${toBanglaNums(newMale.toLocaleString("en-US"))} জন`;
    if (elFemale) elFemale.textContent = `${toBanglaNums(newFemale.toLocaleString("en-US"))} জন`;
    if (barMale) barMale.style.width = `${malePct.toFixed(1)}%`;
    if (barFemale) barFemale.style.width = `${femalePct.toFixed(1)}%`;
    if (elSub) {
        elSub.textContent = withDob > 0
            ? `মোট ${toBanglaNums(withDob.toLocaleString("en-US"))} জনের জন্মতারিখ যাচাই করে হিসাবকৃত`
            : "জন্মতারিখের তথ্য পাওয়া গেলে এখানে নতুন ভোটার হিসাব হবে";
    }
}

function openWardCompareModal() {
    const modal = document.getElementById("ward-compare-modal");
    if (!modal) return;
    if (!modal.dataset.boundClose) {
        modal.addEventListener("click", (e) => {
            if (e.target === modal) closeWardCompareModal();
        });
        modal.dataset.boundClose = "1";
    }
    renderWardComparisonCard();
    modal.classList.add("show");
}

function closeWardCompareModal() {
    const modal = document.getElementById("ward-compare-modal");
    if (modal) modal.classList.remove("show");
}

function renderWardComparisonCard() {
    const listEl = document.getElementById("ward-compare-list");
    const summaryEl = document.getElementById("ward-compare-summary");
    const topValEl = document.getElementById("ward-top-value");
    const topSubEl = document.getElementById("ward-top-sub");
    if (!listEl && !topValEl) return;

    const wards = [];
    const byNum = new Map();
    for (let w = 1; w <= 9; w++) {
        const row = { ward: String(w), total: 0, male: 0, female: 0 };
        wards.push(row);
        byNum.set(String(w), row);
    }

    state.citizens.forEach(c => {
        const raw = normDigits(String(c.ward || "")).replace(/\D/g, "");
        const num = raw ? String(parseInt(raw, 10)) : "";
        if (!byNum.has(num)) return;
        const entry = byNum.get(num);
        entry.total++;
        if (c.gender === "পুরুষ") entry.male++;
        else if (c.gender === "মহিলা") entry.female++;
    });

    const maxTotal = Math.max(1, ...wards.map(w => w.total));
    const nonEmpty = wards.filter(w => w.total > 0);
    if (nonEmpty.length > 0) {
        const top = nonEmpty.reduce((a, b) => (b.total > a.total ? b : a), nonEmpty[0]);
        const low = nonEmpty.reduce((a, b) => (b.total < a.total ? b : a), nonEmpty[0]);
        if (summaryEl) {
            summaryEl.textContent = `সর্বোচ্চ: ওয়ার্ড ${toBanglaNums(top.ward)} (${toBanglaNums(top.total.toLocaleString("en-US"))} জন) • সর্বনিম্ন: ওয়ার্ড ${toBanglaNums(low.ward)} (${toBanglaNums(low.total.toLocaleString("en-US"))} জন)`;
        }
        if (topValEl) {
            topValEl.textContent = `শীর্ষ: ওয়ার্ড ${toBanglaNums(top.ward)}`;
        }
        if (topSubEl) {
            topSubEl.textContent = `${toBanglaNums(top.total.toLocaleString("en-US"))} জন • তুলনা দেখুন →`;
        }
    } else {
        if (summaryEl) summaryEl.textContent = "ওয়ার্ড ১–৯ এর মোট ও পুরুষ/মহিলা অনুপাত";
        if (topValEl) topValEl.textContent = "ওয়ার্ড ১–৯";
        if (topSubEl) topSubEl.textContent = "বিস্তারিত তুলনা দেখুন →";
    }

    if (!listEl) return;

    listEl.innerHTML = wards.map(w => {
        const maleWidth = (w.male / maxTotal) * 100;
        const femaleWidth = (w.female / maxTotal) * 100;
        return `
            <button type="button" class="ward-row" data-ward="${escapeHtml(w.ward)}" title="ওয়ার্ড ${toBanglaNums(w.ward)}: পুরুষ ${toBanglaNums(w.male)} • মহিলা ${toBanglaNums(w.female)}">
                <span class="ward-row-label">ওয়ার্ড ${toBanglaNums(w.ward)}</span>
                <div class="ward-bar-track" aria-hidden="true">
                    <div class="ward-bar-male" style="width: ${maleWidth.toFixed(1)}%;"></div>
                    <div class="ward-bar-female" style="width: ${femaleWidth.toFixed(1)}%;"></div>
                </div>
                <span class="ward-row-nums">
                    ${toBanglaNums(w.total.toLocaleString("en-US"))} জন
                    <span>প:${toBanglaNums(w.male)} • ম:${toBanglaNums(w.female)}</span>
                </span>
            </button>
        `;
    }).join("");

    listEl.querySelectorAll(".ward-row").forEach(btn => {
        btn.addEventListener("click", () => {
            const w = btn.getAttribute("data-ward") || "";
            closeWardCompareModal();
            const wardSelect = document.getElementById("filter-ward") || document.getElementById("search-ward");
            if (wardSelect) {
                wardSelect.value = w;
                wardSelect.dispatchEvent(new Event("change", { bubbles: true }));
            } else {
                state.searchPrefs.ward = w;
                renderVoterAreaCards(getVoterAreas());
            }
            const target = document.getElementById("voter-area-cards-grid") || document.getElementById("search-results-grid");
            if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    });
}

const OCCUPATION_DONUT_COLORS = [
    "#0f766e", // Deep Teal
    "#10b981", // Emerald
    "#0284c7", // Sky Blue
    "#4f46e5", // Indigo
    "#d97706", // Amber
    "#e11d48"  // Rose
];
const OCCUPATION_OTHER_COLOR = "#94a3b8";

let cachedOccupationStats = [];
let cachedOccupationTotal = 0;

function normalizeOccupationLabel(raw) {
    const cleaned = String(raw || "")
        .replace(/[\u200B-\u200D\uFEFF]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    if (!cleaned) return "অন্যান্য";

    const compact = cleaned.replace(/[.\-।,:;'"`]/g, "").toLowerCase();
    const aliases = [
        { rx: /^(গৃহিণী|গৃহিনি|গৃহীনি|গৃহিনী|গৃহিণি|গৃহকাজ|house\s*wife|housewife)$/i, label: "গৃহিণী" },
        { rx: /^(ছাত্র\/?ছাত্রী|ছাত্রছাত্রী|ছাত্র|ছাত্রী|শিক্ষার্থী|student)$/i, label: "ছাত্র/ছাত্রী" },
        { rx: /^(প্রবাসী|প্রবাসি|বিদেশ|বিদেশী|বিদেশি|expat|expatriate|remittance)$/i, label: "প্রবাসী" },
        { rx: /^(বেসরকারি\s*চাকু?রী?(?:জীবী|জীবি)?|বেসরকারী\s*চাকু?রী?(?:জীবী|জীবি)?|বেসরকারি)$/i, label: "বেসরকারি চাকরি" },
        { rx: /^(সরকারি\s*চাকু?রী?(?:জীবী|জীবি)?|সরকারী\s*চাকু?রী?(?:জীবী|জীবি)?|সরকারি)$/i, label: "সরকারি চাকরি" },
        { rx: /^(চাকু?রী?(?:জীবী|জীবি)?|চাকরি|চাকুরী|চাকুরি|service|job)$/i, label: "চাকুরিজীবী" },
        { rx: /^(ব্যবসায়ী|ব্যবসায়ি|ব্যবসা|ব্যাবসায়ী|ব্যাবসায়ি|ব্যাবসা|business)$/i, label: "ব্যবসায়ী" },
        { rx: /^(কৃষিজীবী|কৃষিজীবি|কৃষক|কৃষি|কৃষিকাজ|farmer|agriculture)$/i, label: "কৃষক" },
        { rx: /^(শ্রমিক|শ্রমজীবি|শ্রমজীবী|দিনমজুর|দিন\s*মজুর|worker|labour|labor)$/i, label: "শ্রমিক" },
        { rx: /^(অন্যান্য|অন্যান্ন|অন্য|other|others)$/i, label: "অন্যান্য" }
    ];
    for (const rule of aliases) {
        if (rule.rx.test(cleaned) || rule.rx.test(compact)) return rule.label;
    }
    return cleaned;
}

function formatBnPercent(count, total) {
    if (!total) return "০%";
    const pct = (count / total) * 100;
    const formatted = pct >= 10 || pct === 0 || Number.isInteger(pct)
        ? pct.toFixed(pct === 0 ? 0 : 1)
        : pct.toFixed(1);
    return `${toBanglaNums(formatted)}%`;
}

function renderProfessionChart() {
    const container = document.getElementById("profession-chart");
    if (!container) return;

    const groups = new Map();
    state.citizens.forEach(c => {
        const rawOcc = String(c.occupation || "").trim();
        const label = normalizeOccupationLabel(rawOcc);
        if (!groups.has(label)) {
            groups.set(label, { label, count: 0, rawValues: new Set() });
        }
        const entry = groups.get(label);
        entry.count++;
        if (rawOcc) entry.rawValues.add(rawOcc);
    });

    const sorted = Array.from(groups.values()).sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.label.localeCompare(b.label, "bn");
    });

    const total = state.citizens.length;
    cachedOccupationStats = sorted;
    cachedOccupationTotal = total;

    container.innerHTML = "";
    if (sorted.length === 0 || total === 0) {
        container.innerHTML = `<div class="no-data-state" style="padding: 1.5rem; width: 100%;"><p>কোনো তথ্য পাওয়া যায়নি</p></div>`;
        return;
    }

    const TOP_LIMIT = 6;
    const topItems = sorted.slice(0, TOP_LIMIT);
    const otherItems = sorted.slice(TOP_LIMIT);
    const segments = topItems.map((item, idx) => ({
        key: `seg-${idx}`,
        label: item.label,
        count: item.count,
        color: OCCUPATION_DONUT_COLORS[idx % OCCUPATION_DONUT_COLORS.length],
        isOther: false
    }));

    if (otherItems.length > 0) {
        const otherCount = otherItems.reduce((sum, item) => sum + item.count, 0);
        segments.push({
            key: "seg-other",
            label: `অন্যান্য (${toBanglaNums(otherItems.length)})`,
            count: otherCount,
            color: OCCUPATION_OTHER_COLOR,
            isOther: true
        });
    }

    const radius = 82;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const slicesSvg = segments.map(seg => {
        const frac = seg.count / total;
        const segLen = Math.max(frac * circumference, 1.5);
        const dashArray = `${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}`;
        const dashOffset = (-offset).toFixed(2);
        offset += frac * circumference;
        return `<circle class="occ-donut-slice" data-seg-key="${seg.key}" cx="110" cy="110" r="${radius}" stroke="${seg.color}" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}"></circle>`;
    }).join("");

    const legendHtml = segments.map(seg => `
        <button type="button" class="occ-legend-row" data-seg-key="${seg.key}" data-occ-label="${escapeHtml(seg.label)}" data-is-other="${seg.isOther ? "1" : "0"}">
            <span class="occ-legend-dot" style="background-color: ${seg.color};"></span>
            <span class="occ-legend-name">${escapeHtml(seg.label)}</span>
            <span class="occ-legend-count">${toBanglaNums(seg.count.toLocaleString("en-US"))}</span>
            <span class="occ-legend-pct">${formatBnPercent(seg.count, total)}</span>
        </button>
    `).join("");

    container.innerHTML = `
        <div class="occ-donut-layout">
            <div class="occ-donut-svg-wrap">
                <svg class="occ-donut-svg" viewBox="0 0 220 220" role="img" aria-label="পেশা ভিত্তিক জনশক্তি ডোনাট চার্ট">
                    ${slicesSvg}
                </svg>
                <div class="occ-donut-center">
                    <div class="occ-donut-center-value" id="occ-center-value">${toBanglaNums(total.toLocaleString("en-US"))}</div>
                    <div class="occ-donut-center-label" id="occ-center-label">মোট ভোটার</div>
                </div>
            </div>
            <div class="occ-legend-list">${legendHtml}</div>
        </div>
    `;

    const centerVal = container.querySelector("#occ-center-value");
    const centerLbl = container.querySelector("#occ-center-label");
    const allSlices = container.querySelectorAll(".occ-donut-slice");
    const allRows = container.querySelectorAll(".occ-legend-row");

    const highlightSeg = (key) => {
        if (!key) {
            allSlices.forEach(s => s.classList.remove("is-active", "is-dimmed"));
            allRows.forEach(r => r.classList.remove("is-active", "is-dimmed"));
            if (centerVal) centerVal.textContent = toBanglaNums(total.toLocaleString("en-US"));
            if (centerLbl) centerLbl.textContent = "মোট ভোটার";
            return;
        }
        const seg = segments.find(s => s.key === key);
        if (!seg) return;
        allSlices.forEach(s => {
            const match = s.dataset.segKey === key;
            s.classList.toggle("is-active", match);
            s.classList.toggle("is-dimmed", !match);
        });
        allRows.forEach(r => {
            const match = r.dataset.segKey === key;
            r.classList.toggle("is-active", match);
            r.classList.toggle("is-dimmed", !match);
        });
        if (centerVal) centerVal.textContent = toBanglaNums(seg.count.toLocaleString("en-US"));
        if (centerLbl) centerLbl.textContent = seg.label;
    };

    const handleSegClick = (seg) => {
        if (seg.isOther) {
            openAllOccupationsModal();
            return;
        }
        openAllOccupationsModal(seg.label);
    };

    allSlices.forEach(slice => {
        const key = slice.dataset.segKey;
        const seg = segments.find(s => s.key === key);
        slice.addEventListener("mouseenter", () => highlightSeg(key));
        slice.addEventListener("mouseleave", () => highlightSeg(null));
        slice.addEventListener("click", () => seg && handleSegClick(seg));
    });

    allRows.forEach(row => {
        const key = row.dataset.segKey;
        const seg = segments.find(s => s.key === key);
        row.addEventListener("mouseenter", () => highlightSeg(key));
        row.addEventListener("mouseleave", () => highlightSeg(null));
        row.addEventListener("focus", () => highlightSeg(key));
        row.addEventListener("blur", () => highlightSeg(null));
        row.addEventListener("click", () => seg && handleSegClick(seg));
    });
}

function openAllOccupationsModal(initialQuery = "") {
    const modal = document.getElementById("all-occupations-modal");
    if (!modal) return;
    if (!modal.dataset.boundClose) {
        modal.addEventListener("click", (e) => {
            if (e.target === modal) closeAllOccupationsModal();
        });
        modal.dataset.boundClose = "1";
    }
    const summary = document.getElementById("all-occupations-summary");
    const searchInput = document.getElementById("occ-modal-search");
    if (summary) {
        summary.textContent = `মোট ${toBanglaNums(cachedOccupationStats.length)}টি পেশা • ${toBanglaNums(cachedOccupationTotal.toLocaleString("en-US"))} জন ভোটার`;
    }
    if (searchInput) searchInput.value = initialQuery;
    renderAllOccupationsList(initialQuery);
    modal.classList.add("show");
}

function closeAllOccupationsModal() {
    const modal = document.getElementById("all-occupations-modal");
    if (modal) modal.classList.remove("show");
}

function renderAllOccupationsList(query = "") {
    const listEl = document.getElementById("all-occupations-list");
    if (!listEl) return;
    const q = String(query || "").trim().toLowerCase();
    const filtered = cachedOccupationStats.filter(item => !q || item.label.toLowerCase().includes(q));

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="no-data-state" style="padding: 1.5rem;"><p>কোনো পেশা খুঁজে পাওয়া যায়নি</p></div>`;
        return;
    }

    const maxCount = cachedOccupationStats[0] ? cachedOccupationStats[0].count : 1;
    listEl.innerHTML = filtered.map(item => {
        const widthPct = maxCount > 0 ? Math.max(2, (item.count / maxCount) * 100) : 0;
        const pctLabel = formatBnPercent(item.count, cachedOccupationTotal);
        return `
            <div class="occ-modal-row" role="listitem">
                <span class="occ-modal-name" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</span>
                <div class="occ-modal-bar-track">
                    <div class="occ-modal-bar-fill" style="width: ${widthPct.toFixed(1)}%;"></div>
                </div>
                <span class="occ-modal-meta">${toBanglaNums(item.count.toLocaleString("en-US"))} <span>(${pctLabel})</span></span>
            </div>
        `;
    }).join("");
}

function renderBloodGroupDistribution() {
    const container = document.getElementById("blood-distribution");
    if (!container) return;

    const bloods = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
    const counts = {};
    bloods.forEach(b => (counts[b] = 0));

    state.citizens.forEach(c => {
        if (c.bloodGroup && counts[c.bloodGroup] !== undefined) counts[c.bloodGroup]++;
    });

    container.innerHTML = "";
    const total = state.citizens.length;

    bloods.forEach(bg => {
        const count = counts[bg];
        const percentage = total > 0 ? Math.round((count / total) * 100) : 0;

        const item = document.createElement("div");
        item.className = "distribution-item";
        item.innerHTML = `
            <div class="dist-meta">
                <span class="dist-label">${escapeHtml(bg)}</span>
                <span class="dist-value">${toBanglaNums(percentage)}% (${toBanglaNums(count)} জন)</span>
            </div>
            <div class="progress-bar-bg">
                <div class="progress-bar-fill" style="width: ${percentage}%"></div>
            </div>
        `;
        container.appendChild(item);
    });
}

// =========================================================
// Level 1: Voter Area Cards
// =========================================================
function renderVoterAreaCards(areasList) {
    const grid = document.getElementById("voter-area-cards-grid");
    const countEl = document.getElementById("area-cards-count");
    if (!grid) return;

    const allAreas = areasList || getVoterAreas();
    const wardPref = state.searchPrefs.ward;
    const genderPref = state.searchPrefs.gender;
    const areas = allAreas.filter(a => {
        const wardOk = !wardPref || a.ward === wardPref;
        const genderOk = !genderPref || a.gender === genderPref;
        return wardOk && genderOk;
    });

    const prefLabels = [];
    if (wardPref) prefLabels.push(`ওয়ার্ড ${toBanglaNums(wardPref)}`);
    if (genderPref) prefLabels.push(genderPref);
    const prefix = prefLabels.length > 0 ? `${prefLabels.join(" • ")} — ` : "";

    if (countEl) countEl.textContent = `${prefix}${toBanglaNums(areas.length)} টি ভোটার এলাকা`;
    grid.innerHTML = "";

    if (allAreas.length === 0) {
        if (state.loadError) {
            grid.innerHTML = `
                <div class="card no-data-state" style="grid-column: 1 / -1;">
                    <div class="no-data-icon" style="color: var(--danger); background: var(--danger-bg);">
                        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                    </div>
                    <h3>তথ্য লোড করতে সমস্যা হয়েছে</h3>
                    <p>${escapeHtml(state.loadError)}</p>
                    <button type="button" class="btn-primary" onclick="retryLoadCitizens()">পুনরায় চেষ্টা করুন</button>
                </div>
            `;
            return;
        }
        grid.innerHTML = `
            <div class="card no-data-state" style="grid-column: 1 / -1;">
                <div class="no-data-icon">
                    <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
                </div>
                <h3>এখনো কোনো ভোটার এলাকা যুক্ত হয়নি</h3>
                <p>উপরে "নতুন নাগরিক" বাটনে ক্লিক করে PDF-এর ভোটার তথ্য যুক্ত করুন।</p>
                <button type="button" class="btn-primary" onclick="openAddModal()">+ প্রথম ভোটার যুক্ত করুন</button>
            </div>
        `;
        return;
    }

    if (areas.length === 0) {
        grid.innerHTML = `
            <div class="card no-data-state" style="grid-column: 1 / -1;">
                <h3>নির্বাচিত ওয়ার্ড বা লিঙ্গে কোনো ভোটার এলাকা পাওয়া যায়নি</h3>
                <p>উপরের সার্চ ফিল্টার থেকে ওয়ার্ড অথবা পুরুষ/মহিলা পরিবর্তন করে দেখুন।</p>
                <button type="button" class="btn-secondary" onclick="clearPersistentSearchPrefs()">সকল ওয়ার্ড ও লিঙ্গ দেখুন</button>
            </div>
        `;
        return;
    }

    areas.forEach(area => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "area-card";
        btn.addEventListener("click", () => openAreaDetail(area.key));

        const gClass = formatGenderBadgeClass(area.gender);
        const pendingInArea = area.citizens.filter(c => c.approved === false).length;

        btn.innerHTML = `
            <div class="area-card-top">
                <span class="area-card-code">এলাকা কোড: ${escapeHtml(area.code)}</span>
                <span class="area-card-gender ${gClass}">${escapeHtml(area.gender)}</span>
            </div>
            <div class="area-card-title-row">
                <div class="area-card-title">${escapeHtml(area.name)}</div>
                <span class="area-card-ward">ওয়ার্ড নং: ${escapeHtml(area.ward === "—" ? "—" : toBanglaNums(area.ward))}</span>
            </div>
            ${pendingInArea > 0 ? `<div class="area-card-meta"><span style="color: var(--warning); font-weight: 600;">অপেক্ষমান: ${toBanglaNums(pendingInArea)}</span></div>` : ""}
            <div class="area-card-footer">
                <span class="area-card-count">মোট ভোটার: ${toBanglaNums(area.citizens.length)} জন</span>
                <span class="area-card-cta">তালিকা দেখুন →</span>
            </div>
        `;
        grid.appendChild(btn);
    });
}

function syncAdminAreaUrl() {
    const url = new URL(window.location.href);
    if (state.selectedAreaKey) {
        url.searchParams.set("area", state.selectedAreaKey);
        if (state.currentPage > 1) {
            url.searchParams.set("page", String(state.currentPage));
        } else {
            url.searchParams.delete("page");
        }
    } else {
        url.searchParams.delete("area");
        url.searchParams.delete("page");
    }
    history.replaceState(null, "", url.pathname + url.search + url.hash);
}

function openAreaDetail(areaKey, initialPage = 1) {
    state.selectedAreaKey = areaKey;
    state.currentPage = Math.max(1, parseInt(initialPage, 10) || 1);
    state.filters.search = "";
    state.filters.occupation = "";
    state.filters.status = "all";

    const searchBox = document.getElementById("search-box");
    const occSelect = document.getElementById("filter-occupation");
    if (searchBox) searchBox.value = "";
    if (occSelect) occSelect.value = "";
    document.querySelectorAll(".seg-tab").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.status === "all");
    });

    const areasSection = document.getElementById("voter-areas-section");
    const detailSection = document.getElementById("area-detail-section");
    if (areasSection) areasSection.style.display = "none";
    if (detailSection) detailSection.style.display = "block";

    syncAdminAreaUrl();
    renderAreaDetail();
    if (detailSection && initialPage === 1) {
        detailSection.scrollIntoView({ behavior: "smooth", block: "start" });
    }
}

function closeAreaDetail() {
    state.selectedAreaKey = null;
    state.currentPage = 1;
    syncAdminAreaUrl();
    const areasSection = document.getElementById("voter-areas-section");
    const detailSection = document.getElementById("area-detail-section");
    if (detailSection) detailSection.style.display = "none";
    if (areasSection) areasSection.style.display = "block";
    renderVoterAreaCards();
}

function setAreaViewMode(mode) {
    state.viewMode = mode === "grid" ? "grid" : "table";
    const btnTable = document.getElementById("btn-view-table");
    const btnGrid = document.getElementById("btn-view-grid");
    const tableWrap = document.getElementById("area-table-wrap");
    const gridWrap = document.getElementById("voter-grid-container");

    if (btnTable) btnTable.classList.toggle("active", state.viewMode === "table");
    if (btnGrid) btnGrid.classList.toggle("active", state.viewMode === "grid");
    if (tableWrap) tableWrap.style.display = state.viewMode === "table" ? "block" : "none";
    if (gridWrap) gridWrap.style.display = state.viewMode === "grid" ? "grid" : "none";

    renderAreaDetail();
}

function filterByStatus(status) {
    state.filters.status = status;
    state.currentPage = 1;
    document.querySelectorAll(".seg-tab").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.status === status);
    });

    if (!state.selectedAreaKey && status === "pending") {
        const pendingArea = getVoterAreas().find(a => a.citizens.some(c => c.approved === false));
        if (pendingArea) {
            openAreaDetail(pendingArea.key);
            state.filters.status = "pending";
            document.querySelectorAll(".seg-tab").forEach(btn => {
                btn.classList.toggle("active", btn.dataset.status === "pending");
            });
        }
    }

    renderAreaDetail();
}

// =========================================================
// Level 2: Render Selected Area (PDF-only Table & Grid Views)
// =========================================================
function renderAreaDetail() {
    if (!state.selectedAreaKey) return;

    const areas = getVoterAreas();
    const area = areas.find(a => a.key === state.selectedAreaKey);
    if (!area) return;

    const titleEl = document.getElementById("selected-area-title");
    const metaEl = document.getElementById("selected-area-meta");
    if (titleEl) {
        titleEl.textContent = `${area.name} (${area.gender})`;
    }
    if (metaEl) {
        metaEl.textContent = `ভোটার এলাকা কোড: ${area.code} • ওয়ার্ড নং: ${area.ward === "—" ? "—" : toBanglaNums(area.ward)} • মোট ভোটার: ${toBanglaNums(area.citizens.length)} জন`;
    }

    const searchLower = state.filters.search.trim().toLowerCase();
    const searchNormDigits = normDigits(searchLower);
    const filtered = area.citizens.filter(c => {
        const matchesSearch =
            !searchLower ||
            (c.serialNo && (String(c.serialNo).toLowerCase().includes(searchLower) || normDigits(c.serialNo).includes(searchNormDigits))) ||
            (c.voterNo && (String(c.voterNo).toLowerCase().includes(searchLower) || normDigits(c.voterNo).includes(searchNormDigits))) ||
            (c.nameBn && c.nameBn.toLowerCase().includes(searchLower)) ||
            (c.nameEn && c.nameEn.toLowerCase().includes(searchLower)) ||
            (c.fatherName && c.fatherName.toLowerCase().includes(searchLower)) ||
            (c.motherName && c.motherName.toLowerCase().includes(searchLower)) ||
            (c.address && c.address.toLowerCase().includes(searchLower));

        const matchesOcc = !state.filters.occupation || c.occupation === state.filters.occupation;
        const isApproved = c.approved !== false;
        const matchesStatus =
            state.filters.status === "all" ||
            (state.filters.status === "approved" && isApproved) ||
            (state.filters.status === "pending" && !isApproved);

        return matchesSearch && matchesOcc && matchesStatus;
    });

    // Sort by serial number numerically when available
    filtered.sort((a, b) => {
        const toNum = v => {
            if (!v) return Number.MAX_SAFE_INTEGER;
            const en = String(v).replace(/[০-৯]/g, d => "০১২৩৪৫৬৭৮৯".indexOf(d));
            const n = parseInt(en.replace(/\D/g, ""), 10);
            return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
        };
        return toNum(a.serialNo) - toNum(b.serialNo);
    });

    const totalItems = filtered.length;
    const totalPages = Math.max(Math.ceil(totalItems / state.itemsPerPage), 1);
    if (state.currentPage > totalPages) state.currentPage = totalPages;

    const startIndex = (state.currentPage - 1) * state.itemsPerPage;
    const endIndex = Math.min(startIndex + state.itemsPerPage, totalItems);
    const paginated = filtered.slice(startIndex, endIndex);

    const countInfo = document.getElementById("table-count-info");
    const pageSummary = document.getElementById("table-page-summary");
    if (countInfo) {
        countInfo.textContent = totalItems === 0
            ? "০ জন ভোটার"
            : `মোট ${toBanglaNums(totalItems)} জনের মধ্যে ${toBanglaNums(startIndex + 1)}–${toBanglaNums(endIndex)}`;
    }
    if (pageSummary) {
        pageSummary.textContent = `পৃষ্ঠা ${toBanglaNums(state.currentPage)} / ${toBanglaNums(totalPages)}`;
    }

    const tableWrap = document.getElementById("area-table-wrap");
    const gridWrap = document.getElementById("voter-grid-container");
    if (tableWrap) tableWrap.style.display = state.viewMode === "table" ? "block" : "none";
    if (gridWrap) gridWrap.style.display = state.viewMode === "grid" ? "grid" : "none";

    renderAreaTable(paginated, startIndex);
    renderAreaGrid(paginated, startIndex);
    renderPagination(state.currentPage, totalPages);
}

function buildActionButtons(c) {
    const isAdmin = isAdminRole();
    const isPanel = isPanelRole();
    const isApproved = c.approved !== false;

    const actionsDiv = document.createElement("div");
    actionsDiv.className = "action-buttons";

    const viewBtn = document.createElement("button");
    viewBtn.type = "button";
    viewBtn.className = "btn-table-action view";
    viewBtn.title = "প্রোফাইল দেখুন";
    viewBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
    viewBtn.addEventListener("click", () => viewProfile(c.id));
    actionsDiv.appendChild(viewBtn);

    if (isAdmin && !isApproved) {
        const approveBtn = document.createElement("button");
        approveBtn.type = "button";
        approveBtn.className = "btn-table-action approve";
        approveBtn.title = "অনুমোদন করুন";
        approveBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        approveBtn.addEventListener("click", () => approveCitizen(c.id));
        actionsDiv.appendChild(approveBtn);
    }

    if (isPanel) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn-table-action edit";
        editBtn.title = "সম্পাদনা";
        editBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
        editBtn.addEventListener("click", () => openEditModal(c.id));
        actionsDiv.appendChild(editBtn);
    }

    if (isAdmin) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn-table-action delete";
        delBtn.title = "মুছে ফেলুন";
        delBtn.innerHTML = `<svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>`;
        delBtn.addEventListener("click", () => deleteCitizen(c.id));
        actionsDiv.appendChild(delBtn);
    }

    return actionsDiv;
}

function renderAreaTable(rows, startIndex) {
    const tbody = document.getElementById("citizen-table-body");
    if (!tbody) return;
    tbody.innerHTML = "";

    if (rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9">
                    <div class="no-data-state">
                        <h3>এই ফিল্টারে কোনো ভোটার পাওয়া যায়নি</h3>
                        <p>অনুগ্রহ করে অনুসন্ধান শব্দ পরিবর্তন করুন।</p>
                    </div>
                </td>
            </tr>
        `;
        return;
    }

    rows.forEach((c, index) => {
        const tr = document.createElement("tr");
        const serialText = c.serialNo ? c.serialNo : toBanglaNums(startIndex + index + 1);
        const profileHref = `/profile?id=${encodeURIComponent(c.id)}`;

        const tdSerial = document.createElement("td");
        tdSerial.className = "tabular-nums";
        tdSerial.style.fontWeight = "700";
        tdSerial.textContent = serialText;

        const tdVoterNo = document.createElement("td");
        tdVoterNo.className = "tabular-nums";
        tdVoterNo.textContent = c.voterNo || "—";

        const tdName = document.createElement("td");
        tdName.innerHTML = `<a href="${profileHref}" class="citizen-name-link" style="font-weight:700;">${escapeHtml(c.nameBn || "নামহীন")}</a>`;

        const tdFather = document.createElement("td");
        tdFather.textContent = c.fatherName || "—";

        const tdMother = document.createElement("td");
        tdMother.textContent = c.motherName || "—";

        const tdOcc = document.createElement("td");
        tdOcc.textContent = c.occupation || "—";

        const tdDob = document.createElement("td");
        tdDob.className = "tabular-nums";
        tdDob.textContent = c.dob || "—";

        const tdAddr = document.createElement("td");
        tdAddr.textContent = formatDisplayAddress(c);

        const tdActions = document.createElement("td");
        tdActions.appendChild(buildActionButtons(c));

        tr.append(tdSerial, tdVoterNo, tdName, tdFather, tdMother, tdOcc, tdDob, tdAddr, tdActions);
        tbody.appendChild(tr);
    });
}

function renderAreaGrid(rows, startIndex) {
    const grid = document.getElementById("voter-grid-container");
    if (!grid) return;
    grid.innerHTML = "";

    if (rows.length === 0) {
        grid.innerHTML = `
            <div class="no-data-state" style="grid-column: 1 / -1;">
                <h3>এই ফিল্টারে কোনো ভোটার পাওয়া যায়নি</h3>
                <p>অনুগ্রহ করে অনুসন্ধান শব্দ পরিবর্তন করুন।</p>
            </div>
        `;
        return;
    }

    rows.forEach((c, index) => {
        const serialText = c.serialNo ? c.serialNo : toBanglaNums(startIndex + index + 1);
        const profileHref = `/profile?id=${encodeURIComponent(c.id)}`;

        const card = document.createElement("div");
        card.className = "voter-card";

        card.innerHTML = `
            <div class="voter-card-top">
                <span class="voter-serial">ক্রমিক নং: ${escapeHtml(serialText)}</span>
                <span class="voter-no-value">${c.voterNo ? escapeHtml(c.voterNo) : "ভোটার নং নেই"}</span>
            </div>
            <a href="${profileHref}" class="voter-card-name">${escapeHtml(c.nameBn || "নামহীন")}</a>
            <div class="voter-card-fields">
                <div class="voter-card-split">
                    <div class="voter-card-parents">
                        <div>পিতার নাম: <strong>${escapeHtml(c.fatherName || "—")}</strong></div>
                        <div>মাতার নাম: <strong>${escapeHtml(c.motherName || "—")}</strong></div>
                    </div>
                    <div class="voter-card-area-right">
                        <div class="voter-card-area">${escapeHtml(c.voterAreaName || c.village || "—")}</div>
                        <div class="voter-card-area-code">এলাকা নং: ${escapeHtml(toBanglaNums(c.voterAreaCode || "—"))}</div>
                    </div>
                </div>
                <div>পেশা: <strong>${escapeHtml(c.occupation || "—")}</strong></div>
                <div>জন্ম তারিখ: <strong class="tabular-nums">${escapeHtml(c.dob || "—")}</strong></div>
                <div>ঠিকানা: <strong>${escapeHtml(formatDisplayAddress(c))}</strong></div>
            </div>
        `;

        const footer = document.createElement("div");
        footer.className = "voter-card-footer";
        const statusSpan = document.createElement("span");
        const isApproved = c.approved !== false;
        statusSpan.className = `status-label ${isApproved ? "verified" : "pending"}`;
        statusSpan.textContent = isApproved ? "যাচাইকৃত" : "অপেক্ষমান";

        footer.appendChild(statusSpan);
        footer.appendChild(buildActionButtons(c));
        card.appendChild(footer);
        grid.appendChild(card);
    });
}

function renderPagination(current, total) {
    const container = document.getElementById("table-pagination");
    if (!container) return;

    container.innerHTML = "";

    const goToPage = (p) => {
        state.currentPage = p;
        syncAdminAreaUrl();
        renderAreaDetail();
        const sec = document.getElementById("area-detail-section");
        if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "btn-page";
    prevBtn.innerHTML = "&laquo;";
    prevBtn.disabled = current === 1;
    prevBtn.onclick = () => {
        if (state.currentPage > 1) goToPage(state.currentPage - 1);
    };
    container.appendChild(prevBtn);

    for (let i = 1; i <= total; i++) {
        const pBtn = document.createElement("button");
        pBtn.type = "button";
        pBtn.className = `btn-page ${i === current ? "active" : ""}`;
        pBtn.textContent = toBanglaNums(i);
        pBtn.onclick = () => goToPage(i);
        container.appendChild(pBtn);
    }

    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "btn-page";
    nextBtn.innerHTML = "&raquo;";
    nextBtn.disabled = current === total;
    nextBtn.onclick = () => {
        if (state.currentPage < total) goToPage(state.currentPage + 1);
    };
    container.appendChild(nextBtn);
}

// =========================================================
// Persistent Ward + Gender + Name + Date of Birth Search
// =========================================================
const WARD_PREF_KEY = "union_voter_search_ward";
const GENDER_PREF_KEY = "union_voter_search_gender";

function loadPersistentSearchPrefs() {
    try {
        state.searchPrefs.ward = localStorage.getItem(WARD_PREF_KEY) || "";
        state.searchPrefs.gender = localStorage.getItem(GENDER_PREF_KEY) || "";
    } catch (e) {
        state.searchPrefs.ward = "";
        state.searchPrefs.gender = "";
    }

    const wardEl = document.getElementById("voter-search-ward");
    const genderEl = document.getElementById("voter-search-gender");
    if (wardEl) wardEl.value = state.searchPrefs.ward;
    if (genderEl) genderEl.value = state.searchPrefs.gender;
    updateActiveFilterIndicator();
}

function savePersistentSearchPrefs() {
    try {
        if (state.searchPrefs.ward) localStorage.setItem(WARD_PREF_KEY, state.searchPrefs.ward);
        else localStorage.removeItem(WARD_PREF_KEY);

        if (state.searchPrefs.gender) localStorage.setItem(GENDER_PREF_KEY, state.searchPrefs.gender);
        else localStorage.removeItem(GENDER_PREF_KEY);
    } catch (e) {
        // ignore storage errors
    }
    updateActiveFilterIndicator();
}

function updateActiveFilterIndicator() {
    const el = document.getElementById("active-filter-indicator");
    if (!el) return;
    const parts = [];
    if (state.searchPrefs.ward) parts.push(`ওয়ার্ড ${toBanglaNums(state.searchPrefs.ward)}`);
    if (state.searchPrefs.gender) parts.push(state.searchPrefs.gender);

    if (parts.length > 0) {
        el.textContent = `স্থায়ী ফিল্টার: ${parts.join(" • ")}`;
        el.style.display = "inline-flex";
    } else {
        el.style.display = "none";
    }
}

function clearPersistentSearchPrefs() {
    state.searchPrefs.ward = "";
    state.searchPrefs.gender = "";
    const wardEl = document.getElementById("voter-search-ward");
    const genderEl = document.getElementById("voter-search-gender");
    if (wardEl) wardEl.value = "";
    if (genderEl) genderEl.value = "";
    savePersistentSearchPrefs();
    renderVoterAreaCards();
    const wrap = document.getElementById("voter-search-results-wrap");
    if (wrap && wrap.style.display !== "none") {
        handleVoterSearch();
    }
}

function handleVoterSearch(e) {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    const wardEl = document.getElementById("voter-search-ward");
    const genderEl = document.getElementById("voter-search-gender");
    const nameInput = document.getElementById("voter-search-name");
    const wrap = document.getElementById("voter-search-results-wrap");
    const countEl = document.getElementById("voter-search-count");
    const grid = document.getElementById("voter-search-results");

    if (!wrap || !grid) return;

    const queryWard = wardEl ? wardEl.value.trim() : state.searchPrefs.ward;
    const queryGender = genderEl ? genderEl.value.trim() : state.searchPrefs.gender;
    const rawNameVal = nameInput ? nameInput.value : "";
    const rawQ = rawNameVal.trim().toLowerCase();
    const normQ = normalizeSearchName(rawNameVal);
    const coreQ = stripHonorifics(rawNameVal);
    const qTokens = (coreQ || normQ).split(/\s+/).filter(Boolean);

    // Keep ward & gender synced & persisted on every change/search
    state.searchPrefs.ward = queryWard;
    state.searchPrefs.gender = queryGender;
    savePersistentSearchPrefs();
    renderVoterAreaCards();

    if (!rawQ && !queryWard && !queryGender) {
        wrap.style.display = "none";
        return;
    }

    const ranked = [];
    for (const c of state.citizens) {
        if (queryWard && normDigits(c.ward) !== normDigits(queryWard)) continue;
        if (queryGender && (c.gender || "").trim() !== queryGender) continue;

        const score = rawQ ? scoreNameMatch(c, rawQ, normQ, coreQ, qTokens) : 0;
        if (score < 0) continue;

        ranked.push({ c, score });
    }

    ranked.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        const aLen = String(a.c.nameBn || a.c.nameEn || "").length;
        const bLen = String(b.c.nameBn || b.c.nameEn || "").length;
        if (rawQ && aLen !== bLen) return aLen - bLen;
        const aSer = parseInt(normDigits(a.c.serialNo), 10);
        const bSer = parseInt(normDigits(b.c.serialNo), 10);
        if (!Number.isNaN(aSer) && !Number.isNaN(bSer) && aSer !== bSer) return aSer - bSer;
        return String(a.c.nameBn || "").localeCompare(String(b.c.nameBn || ""), "bn");
    });

    const matches = ranked.map(r => r.c);

    wrap.style.display = "block";
    grid.innerHTML = "";
    const filterSummary = [];
    if (queryWard) filterSummary.push(`ওয়ার্ড ${toBanglaNums(queryWard)}`);
    if (queryGender) filterSummary.push(queryGender);
    const suffix = filterSummary.length > 0 ? ` (${filterSummary.join(", ")})` : "";
    if (countEl) {
        countEl.textContent = matches.length === 0
            ? `কোনো ভোটার পাওয়া যায়নি${suffix}`
            : `মোট ${toBanglaNums(matches.length)} জন ভোটার পাওয়া গেছে${suffix}`;
    }

    if (matches.length === 0) {
        grid.innerHTML = `
            <div class="no-data-state" style="grid-column: 1 / -1; padding: 1.75rem;">
                <h3>কোনো মিল পাওয়া যায়নি</h3>
                <p>সঠিক নাম অথবা ওয়ার্ড/লিঙ্গ নির্বাচন করে আবার চেষ্টা করুন।</p>
            </div>
        `;
        return;
    }

    matches.slice(0, 60).forEach(c => {
        const areaCode = (c.voterAreaCode || "—").trim();
        const areaName = (c.voterAreaName || c.village || "অনির্ধারিত এলাকা").trim();
        const ward = c.ward ? toBanglaNums(c.ward) : "—";
        const gender = c.gender || "অনির্ধারিত";
        const gClass = formatGenderBadgeClass(gender);
        const areaKey = getCitizenAreaKey(c);

        const areaLabel = areaCode && areaCode !== "—"
            ? `এলাকা: ${escapeHtml(areaName)} (${escapeHtml(toBanglaNums(areaCode))})`
            : `এলাকা: ${escapeHtml(areaName)}`;

        const card = document.createElement("div");
        card.className = "search-result-area-card";
        card.innerHTML = `
            <div class="result-area-top">
                <div>
                    <div class="result-area-title">${escapeHtml(c.nameBn || "—")}</div>
                    <div class="result-area-sub">${areaLabel}</div>
                </div>
                <span class="area-card-gender ${gClass}">${escapeHtml(gender)}</span>
            </div>
            <div class="result-highlight-nums">
                <div class="highlight-num-box">
                    <span class="highlight-num-label">ক্রমিক নং</span>
                    <span class="highlight-num-value tabular-nums">${escapeHtml(c.serialNo || "—")}</span>
                </div>
                <div class="highlight-num-box">
                    <span class="highlight-num-label">ভোটার নম্বর</span>
                    <span class="highlight-num-value tabular-nums">${escapeHtml(c.voterNo || "—")}</span>
                </div>
            </div>
            <div class="voter-card-fields">
                <div><strong>পিতা:</strong> ${escapeHtml(c.fatherName || "—")} • <strong>মাতা:</strong> ${escapeHtml(c.motherName || "—")}</div>
                <div><strong>জন্ম তারিখ:</strong> <span class="tabular-nums">${escapeHtml(c.dob || "—")}</span> • <strong>ওয়ার্ড:</strong> ${escapeHtml(ward)}</div>
            </div>
        `;

        const actions = document.createElement("div");
        actions.className = "voter-card-footer";

        const openAreaBtn = document.createElement("button");
        openAreaBtn.type = "button";
        openAreaBtn.className = "btn-secondary btn-small";
        openAreaBtn.textContent = "এলাকার সম্পূর্ণ তালিকা";
        openAreaBtn.addEventListener("click", () => openAreaDetail(areaKey));

        const profileLink = document.createElement("a");
        profileLink.href = `/profile?id=${encodeURIComponent(c.id)}`;
        profileLink.className = "btn-primary btn-small";
        profileLink.textContent = "পূর্ণ প্রোফাইল";

        actions.append(openAreaBtn, profileLink);
        card.appendChild(actions);
        grid.appendChild(card);
    });
}

function resetVoterSearch() {
    // Only reset Name — keep selected Ward and Gender persisted!
    const nameInput = document.getElementById("voter-search-name");
    const wrap = document.getElementById("voter-search-results-wrap");
    if (nameInput) nameInput.value = "";
    if (wrap) wrap.style.display = "none";
    if (nameInput) nameInput.focus();
}

// =========================================================
// Event Listeners & 4-Step Wizard Navigation
// =========================================================
function setupEventListeners() {
    const wardSearchEl = document.getElementById("voter-search-ward");
    if (wardSearchEl) {
        wardSearchEl.addEventListener("change", () => {
            handleVoterSearch();
        });
    }

    const genderSearchEl = document.getElementById("voter-search-gender");
    if (genderSearchEl) {
        genderSearchEl.addEventListener("change", () => {
            handleVoterSearch();
        });
    }

    const nameSearchEl = document.getElementById("voter-search-name");
    if (nameSearchEl) {
        nameSearchEl.addEventListener("input", () => {
            handleVoterSearch();
        });
    }

    const search = document.getElementById("search-box");
    if (search) {
        search.addEventListener("input", e => {
            state.filters.search = e.target.value;
            state.currentPage = 1;
            renderAreaDetail();
        });
    }

    const occ = document.getElementById("filter-occupation");
    if (occ) {
        occ.addEventListener("change", e => {
            state.filters.occupation = e.target.value;
            state.currentPage = 1;
            renderAreaDetail();
        });
    }

    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) themeBtn.addEventListener("click", toggleTheme);

    document.querySelectorAll(".modal-close, .btn-modal-close").forEach(btn => {
        btn.addEventListener("click", closeAllModals);
    });

    document.querySelectorAll(".modal").forEach(m => {
        m.addEventListener("click", e => {
            if (e.target === m) closeAllModals();
        });
    });

    // Modal wizard tabs
    document.querySelectorAll(".modal-tab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const stepNum = parseInt(btn.dataset.step || "1", 10);
            goToModalStep(stepNum);
        });
    });

    const form = document.getElementById("citizen-form");
    if (form) form.addEventListener("submit", handleFormSubmit);
}

function goToModalStep(stepNum) {
    const totalSteps = WIZARD_TABS.length;
    const clamped = Math.max(1, Math.min(totalSteps, stepNum));
    state.currentStep = clamped;
    const targetTabId = WIZARD_TABS[clamped - 1];

    document.querySelectorAll(".modal-tab-btn").forEach(b => {
        b.classList.toggle("active", b.dataset.tab === targetTabId);
    });
    document.querySelectorAll(".modal-tab-pane").forEach(p => {
        p.classList.toggle("active", p.id === targetTabId);
    });

    const badge = document.getElementById("modal-step-badge");
    const hint = document.getElementById("wizard-hint");
    const prevBtn = document.getElementById("btn-wizard-prev");
    const nextBtn = document.getElementById("btn-wizard-next");
    const saveNowBtn = document.getElementById("btn-wizard-save-now");
    const submitBtn = document.getElementById("btn-wizard-submit");

    if (badge) badge.textContent = `ধাপ ${toBanglaNums(clamped)} / ${toBanglaNums(totalSteps)}`;
    if (hint) hint.textContent = WIZARD_HINTS[clamped - 1] || "";
    if (prevBtn) prevBtn.style.display = clamped > 1 ? "inline-flex" : "none";
    if (nextBtn) nextBtn.style.display = clamped < totalSteps ? "inline-flex" : "none";
    if (saveNowBtn) saveNowBtn.style.display = clamped < totalSteps ? "inline-flex" : "none";
    if (submitBtn) submitBtn.style.display = clamped === totalSteps ? "inline-flex" : "none";

    // Scroll modal body back to top on step change
    const modalBody = document.querySelector("#form-modal .modal-body");
    if (modalBody) modalBody.scrollTop = 0;
}

function nextModalStep() {
    if (state.currentStep === 1) {
        const nameBn = getInputVal("c-nameBn");
        if (!nameBn) {
            showToast("পরবর্তী ধাপে যেতে অন্তত ভোটারের নাম (বাংলা) লিখুন।", "error");
            const el = document.getElementById("c-nameBn");
            if (el) el.focus();
            return;
        }
    }
    goToModalStep(state.currentStep + 1);
}

function prevModalStep() {
    goToModalStep(state.currentStep - 1);
}

function resetMediaState() {
    state.media = {
        photoUrl: "",
        nidFrontUrl: "",
        nidBackUrl: "",
        birthCertUrl: "",
        signatureUrl: ""
    };
    MEDIA_SLOTS.forEach(slot => {
        renderMediaPreview(slot, "");
        const input = document.getElementById(`file-${slot}`);
        if (input) input.value = "";
    });
}

function renderMediaPreview(slot, dataUrl) {
    const box = document.getElementById(`preview-${slot}`);
    if (!box) return;
    const safeUrl = safeImageUrl(dataUrl);
    if (safeUrl) {
        box.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(slot)}" referrerpolicy="no-referrer">`;
    } else {
        box.textContent = "কোনো ছবি নির্বাচন করা হয়নি";
    }
}

function clearMediaSlot(slot) {
    state.media[`${slot}Url`] = "";
    renderMediaPreview(slot, "");
    const input = document.getElementById(`file-${slot}`);
    if (input) input.value = "";
}

// Client-side Canvas Compression
function handleImageUpload(event, slot) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
        showToast("অনুগ্রহ করে একটি বৈধ ছবি (JPG/PNG/WebP) নির্বাচন করুন।", "error");
        event.target.value = "";
        return;
    }

    const reader = new FileReader();
    reader.onload = e => {
        const img = new Image();
        img.onload = () => {
            const maxDim = slot === "photo" || slot === "signature" ? 360 : 560;
            let width = img.width;
            let height = img.height;
            if (width > maxDim || height > maxDim) {
                if (width >= height) {
                    height = Math.round((height * maxDim) / width);
                    width = maxDim;
                } else {
                    width = Math.round((width * maxDim) / height);
                    height = maxDim;
                }
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL("image/jpeg", 0.72);
            state.media[`${slot}Url`] = compressed;
            renderMediaPreview(slot, compressed);
            showToast("ছবি যুক্ত হয়েছে। সংরক্ষণ করতে 'সংরক্ষণ করুন' বাটনে ক্লিক করুন।", "info");
        };
        img.onerror = () => showToast("ছবিটি পড়া যায়নি।", "error");
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

// PDF Import Modal
function openPdfImportModal() {
    const modal = document.getElementById("pdf-import-modal");
    if (!modal) return;
    const preview = document.getElementById("pdf-file-preview");
    const input = document.getElementById("pdf-file-input");
    if (preview) preview.style.display = "none";
    if (input) input.value = "";
    modal.classList.add("show");
}

function handlePdfFileSelect(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
        showToast("অনুগ্রহ করে একটি .pdf ফাইল নির্বাচন করুন।", "error");
        event.target.value = "";
        return;
    }
    const nameEl = document.getElementById("pdf-file-name");
    const sizeEl = document.getElementById("pdf-file-size");
    const preview = document.getElementById("pdf-file-preview");
    if (nameEl) nameEl.textContent = file.name;
    if (sizeEl) {
        const kb = file.size / 1024;
        sizeEl.textContent = kb > 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${Math.round(kb)} KB`;
    }
    if (preview) preview.style.display = "block";
    showToast("PDF ফাইল নির্বাচিত হয়েছে। ডাটাবেস যুক্ত হলে ইমপোর্ট চালু হবে।", "info");
}

function closeAllModals() {
    document.querySelectorAll(".modal").forEach(m => m.classList.remove("show"));
    state.currentEditingId = null;
    const form = document.getElementById("citizen-form");
    if (form) form.reset();
    resetMediaState();
    goToModalStep(1);
}

function setInputVal(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value !== undefined && value !== null ? value : "";
}

function getInputVal(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : "";
}

function openAddModal() {
    if (!isPanelRole()) {
        showToast("নতুন নাগরিক নিবন্ধন করতে লগইন করুন!", "error");
        return;
    }
    const form = document.getElementById("citizen-form");
    if (!form) {
        window.location.href = "/citizens?action=new";
        return;
    }
    document.getElementById("modal-form-title").textContent = "নতুন নাগরিক নিবন্ধন";
    form.reset();
    setInputVal("c-nationality", "বাংলাদেশী");
    setInputVal("c-role", "citizen");

    // Pre-fill voter area context if user is inside an area card view
    if (state.selectedAreaKey) {
        const area = getVoterAreas().find(a => a.key === state.selectedAreaKey);
        if (area) {
            if (area.code !== "—") setInputVal("c-voterAreaCode", area.code);
            if (area.name !== "অনির্ধারিত এলাকা") setInputVal("c-voterAreaName", area.name);
            if (area.ward !== "—") setInputVal("c-ward", area.ward);
            if (area.gender === "পুরুষ" || area.gender === "মহিলা") setInputVal("c-gender", area.gender);
        }
    }

    state.currentEditingId = null;
    resetMediaState();
    goToModalStep(1);
    document.getElementById("form-modal").classList.add("show");
}

async function openEditModal(id) {
    if (!isPanelRole()) {
        showToast("নাগরিক তথ্য সম্পাদন করতে লগইন করুন!", "error");
        return;
    }
    let citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    if (!state.loadedFullIds.has(id)) {
        const fetched = await fetchFullCitizenById(id);
        if (fetched) citizen = fetched;
    }

    state.currentEditingId = id;
    document.getElementById("modal-form-title").textContent = "নাগরিক তথ্য সম্পাদন";

    // Step 1: PDF fields
    setInputVal("c-voterAreaCode", citizen.voterAreaCode);
    setInputVal("c-voterAreaName", citizen.voterAreaName || citizen.village);
    setInputVal("c-ward", citizen.ward || "১");
    setInputVal("c-gender", citizen.gender || "পুরুষ");
    setInputVal("c-serialNo", citizen.serialNo);
    setInputVal("c-voterNo", citizen.voterNo);
    setInputVal("c-nameBn", citizen.nameBn);
    setInputVal("c-dob", citizen.dob);
    setInputVal("c-fatherName", citizen.fatherName);
    setInputVal("c-motherName", citizen.motherName);
    setInputVal("c-occupation", citizen.occupation || "কৃষিজীবী");
    setInputVal("c-address", citizen.address);

    // Step 2: Optional contact & address
    setInputVal("c-mobile", citizen.mobile);
    setInputVal("c-altMobile", citizen.altMobile);
    setInputVal("c-email", citizen.email);
    setInputVal("c-division", citizen.division);
    setInputVal("c-district", citizen.district);
    setInputVal("c-upazila", citizen.upazila);
    setInputVal("c-unionName", citizen.unionName);
    setInputVal("c-postOffice", citizen.postOffice);
    setInputVal("c-postcode", citizen.postcode);
    setInputVal("c-village", citizen.village);
    setInputVal("c-holding", citizen.holding);
    setInputVal("c-permanentAddress", citizen.permanentAddress);

    // Step 3: Optional identity, role, family & welfare
    setInputVal("c-nameEn", citizen.nameEn);
    setInputVal("c-nid", citizen.nid);
    setInputVal("c-smartNid", citizen.smartNid);
    setInputVal("c-birthReg", citizen.birthReg);
    setInputVal("c-passportNo", citizen.passportNo);
    setInputVal("c-tinNo", citizen.tinNo);
    setInputVal("c-spouseName", citizen.spouseName);
    setInputVal("c-marital", citizen.maritalStatus || "বিবাহিত");
    setInputVal("c-blood", citizen.bloodGroup || "");
    setInputVal("c-religion", citizen.religion || "ইসলাম");
    setInputVal("c-birthPlace", citizen.birthPlace);
    setInputVal("c-education", citizen.education);
    setInputVal("c-nationality", citizen.nationality || "বাংলাদেশী");
    setInputVal("c-disability", citizen.disability);
    setInputVal("c-role", citizen.role === "admin" ? "admin" : (citizen.role === "co_admin" || citizen.role === "staff" ? "co_admin" : "citizen"));
    setInputVal("c-familyHead", citizen.familyHead);
    setInputVal("c-familyMembersCount", citizen.familyMembersCount);
    setInputVal("c-welfare", citizen.socialWelfare || "None");
    setInputVal("c-allowanceCardNo", citizen.allowanceCardNo);
    setInputVal("c-notes", citizen.notes);

    // Step 4: Media
    state.media = {
        photoUrl: citizen.photoUrl || "",
        nidFrontUrl: citizen.nidFrontUrl || "",
        nidBackUrl: citizen.nidBackUrl || "",
        birthCertUrl: citizen.birthCertUrl || "",
        signatureUrl: citizen.signatureUrl || ""
    };
    MEDIA_SLOTS.forEach(slot => renderMediaPreview(slot, state.media[`${slot}Url`]));

    goToModalStep(1);
    document.getElementById("form-modal").classList.add("show");
}

async function handleFormSubmit(e) {
    e.preventDefault();
    if (!isPanelRole()) {
        showToast("তথ্য সংরক্ষণ করতে লগইন করুন!", "error");
        return;
    }

    const voterAreaName = getInputVal("c-voterAreaName");
    const village = getInputVal("c-village") || voterAreaName;

    const record = {
        voterAreaCode: getInputVal("c-voterAreaCode"),
        voterAreaName: voterAreaName || village,
        ward: getInputVal("c-ward"),
        gender: getInputVal("c-gender") || "পুরুষ",
        serialNo: getInputVal("c-serialNo"),
        voterNo: getInputVal("c-voterNo"),
        nameBn: getInputVal("c-nameBn"),
        dob: getInputVal("c-dob"),
        fatherName: getInputVal("c-fatherName"),
        motherName: getInputVal("c-motherName"),
        occupation: getInputVal("c-occupation"),
        address: getInputVal("c-address"),
        mobile: getInputVal("c-mobile"),
        altMobile: getInputVal("c-altMobile"),
        email: getInputVal("c-email"),
        division: getInputVal("c-division"),
        district: getInputVal("c-district"),
        upazila: getInputVal("c-upazila"),
        unionName: getInputVal("c-unionName"),
        postOffice: getInputVal("c-postOffice"),
        postcode: getInputVal("c-postcode"),
        village: village,
        holding: getInputVal("c-holding"),
        permanentAddress: getInputVal("c-permanentAddress"),
        nameEn: getInputVal("c-nameEn"),
        nid: getInputVal("c-nid"),
        smartNid: getInputVal("c-smartNid"),
        birthReg: getInputVal("c-birthReg"),
        passportNo: getInputVal("c-passportNo"),
        tinNo: getInputVal("c-tinNo"),
        spouseName: getInputVal("c-spouseName"),
        maritalStatus: getInputVal("c-marital"),
        bloodGroup: getInputVal("c-blood"),
        religion: getInputVal("c-religion"),
        birthPlace: getInputVal("c-birthPlace"),
        education: getInputVal("c-education"),
        nationality: getInputVal("c-nationality") || "বাংলাদেশী",
        disability: getInputVal("c-disability"),
        familyHead: getInputVal("c-familyHead"),
        familyMembersCount: getInputVal("c-familyMembersCount"),
        socialWelfare: getInputVal("c-welfare") || "None",
        allowanceCardNo: getInputVal("c-allowanceCardNo"),
        notes: getInputVal("c-notes"),
        photoUrl: state.media.photoUrl,
        nidFrontUrl: state.media.nidFrontUrl,
        nidBackUrl: state.media.nidBackUrl,
        birthCertUrl: state.media.birthCertUrl,
        signatureUrl: state.media.signatureUrl
    };

    if (isAdminRole()) {
        record.role = getInputVal("c-role") || "citizen";
    }

    if (!record.nameBn) {
        goToModalStep(1);
        showToast("অনুগ্রহ করে অন্তত ভোটারের নাম (বাংলা) লিখুন।", "error");
        return;
    }

    if (record.nid && record.nid.length !== 10 && record.nid.length !== 17) {
        goToModalStep(3);
        showToast("এনআইডি নম্বর ১০ অথবা ১৭ ডিজিটের হতে হবে।", "error");
        return;
    }

    if (record.birthReg && record.birthReg.length !== 17) {
        goToModalStep(3);
        showToast("জন্ম নিবন্ধন নম্বর ১৭ ডিজিটের হতে হবে।", "error");
        return;
    }

    if (record.mobile && (record.mobile.length !== 11 || !record.mobile.startsWith("01"))) {
        goToModalStep(2);
        showToast("সঠিক মোবাইল নম্বর (১১ ডিজিট, 01 দিয়ে শুরু) দিন।", "error");
        return;
    }

    const isAdmin = isAdminRole();
    const editingId = state.currentEditingId;
    const prevCitizen = editingId ? state.citizens.find(c => c.id === editingId) : null;
    const submitId = editingId || ("citizen-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6));

    const payloadRecord = {
        ...record,
        id: submitId,
        approved: editingId ? (isAdmin ? (prevCitizen ? prevCitizen.approved !== false : true) : false) : isAdmin
    };
    if (!isAdmin) delete payloadRecord.role;

    try {
        const res = await fetch("/api/citizens/upsert", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(payloadRecord)
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showToast(data.error || "সার্ভারে ডাটা সংরক্ষণ করা যায়নি!", "error");
            return;
        }
        const savedCitizen = data.citizen ? { ...data.citizen, approved: data.citizen.approved !== false } : payloadRecord;
        state.loadedFullIds.add(savedCitizen.id);
        const existingIdx = state.citizens.findIndex(c => c.id === savedCitizen.id);
        if (existingIdx !== -1) state.citizens[existingIdx] = toSummarySnapshot(savedCitizen);
        else state.citizens.unshift(toSummarySnapshot(savedCitizen));
        syncCitizensCache();
    } catch (err) {
        showToast("সার্ভার সংযোগে সমস্যা হয়েছে!", "error");
        return;
    }

    showToast(
        editingId
            ? isAdmin
                ? "তথ্য সফলভাবে আপডেট হয়েছে।"
                : "তথ্য হালনাগাদ হয়েছে (অনুমোদনের অপেক্ষায়)।"
            : isAdmin
                ? "নতুন ভোটার সফলভাবে সংরক্ষিত হয়েছে।"
                : "খসড়া হিসেবে সংরক্ষিত হয়েছে (অনুমোদনের অপেক্ষায়)।",
        "success"
    );

    closeAllModals();
    renderDashboard();
}

// Reusable Confirmation Modal
function showConfirmModal({ title, message, onConfirm, confirmText = "নিশ্চিত করুন", cancelText = "বাতিল", isDanger = false }) {
    const existing = document.getElementById("custom-confirm-modal");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.className = "modal";
    modal.id = "custom-confirm-modal";
    modal.style.zIndex = "1200";

    const btnClass = isDanger ? "btn-danger" : "btn-primary";
    const iconColor = isDanger ? "var(--danger)" : "var(--warning)";
    const iconBg = isDanger ? "var(--danger-bg)" : "var(--warning-bg)";

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 440px; text-align: center; padding: 2rem;">
            <div style="margin: 0 auto 1.25rem; width: 56px; height: 56px; background-color: ${iconBg}; color: ${iconColor}; border-radius: 50%; display: flex; align-items: center; justify-content: center;">
                <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" style="width: 28px; height: 28px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            </div>
            <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-primary); margin-bottom: 0.6rem;">${escapeHtml(title)}</h3>
            <p style="font-size: 0.94rem; color: var(--text-secondary); margin-bottom: 1.75rem; line-height: 1.6;">${escapeHtml(message)}</p>
            <div style="display: flex; gap: 0.65rem; justify-content: center;">
                <button type="button" class="btn-secondary" id="confirm-btn-cancel">${escapeHtml(cancelText)}</button>
                <button type="button" class="${btnClass}" id="confirm-btn-ok">${escapeHtml(confirmText)}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    setTimeout(() => modal.classList.add("show"), 10);

    const closeConfirm = () => {
        modal.classList.remove("show");
        setTimeout(() => modal.remove(), 220);
    };

    modal.querySelector("#confirm-btn-cancel").onclick = closeConfirm;
    modal.querySelector("#confirm-btn-ok").onclick = () => {
        closeConfirm();
        if (onConfirm) onConfirm();
    };
    modal.onclick = e => {
        if (e.target === modal) closeConfirm();
    };
}

window.deleteCitizen = function (id) {
    if (!isAdminRole()) {
        showToast("শুধুমাত্র অ্যাডমিন তথ্য মুছে ফেলতে পারবেন!", "error");
        return;
    }
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    showConfirmModal({
        title: "ভোটার তথ্য মুছে ফেলুন",
        message: `আপনি কি নিশ্চিত যে "${citizen.nameBn}"-এর সকল তথ্য স্থায়ীভাবে মুছে ফেলতে চান?`,
        confirmText: "হ্যাঁ, মুছে ফেলুন",
        cancelText: "বাতিল",
        isDanger: true,
        onConfirm: async () => {
            try {
                const res = await fetch("/api/citizens/delete", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "same-origin",
                    body: JSON.stringify({ id })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showToast(data.error || "তথ্য মুছে ফেলা যায়নি।", "error");
                    return;
                }
                state.citizens = state.citizens.filter(c => c.id !== id);
                state.loadedFullIds.delete(id);
                syncCitizensCache();
                renderDashboard();
                showToast("তথ্য সফলভাবে মুছে ফেলা হয়েছে।", "success");
            } catch (err) {
                showToast("সার্ভার সংযোগে সমস্যা হয়েছে।", "error");
            }
        }
    });
};

window.approveCitizen = function (id) {
    if (!isAdminRole()) {
        showToast("শুধুমাত্র অ্যাডমিন অনুমোদন করতে পারবেন!", "error");
        return;
    }
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    showConfirmModal({
        title: "নাগরিক তথ্য অনুমোদন",
        message: `"${citizen.nameBn}"-এর তথ্য যাচাইকৃত হিসেবে অনুমোদন করতে চান?`,
        confirmText: "অনুমোদন করুন",
        cancelText: "বাতিল",
        isDanger: false,
        onConfirm: async () => {
            try {
                const res = await fetch("/api/citizens/approve", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "same-origin",
                    body: JSON.stringify({ id })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showToast(data.error || "অনুমোদন করা যায়নি।", "error");
                    return;
                }
                citizen.approved = true;
                syncCitizensCache();
                renderDashboard();
                showToast(`"${citizen.nameBn}"-এর তথ্য অনুমোদিত হয়েছে।`, "success");
            } catch (err) {
                showToast("সার্ভার সংযোগে সমস্যা হয়েছে।", "error");
            }
        }
    });
};

window.approveAllPendingCitizens = function () {
    if (!isAdminRole()) {
        showToast("শুধুমাত্র অ্যাডমিন সব তথ্য অনুমোদন করতে পারবেন!", "error");
        return;
    }
    const pendingCount = state.citizens.filter(c => c.approved === false).length;
    if (pendingCount === 0) {
        showToast("অনুমোদনের জন্য কোনো অপেক্ষমাণ তথ্য নেই।", "info");
        return;
    }

    showConfirmModal({
        title: "সবগুলো তথ্য অনুমোদন করুন",
        message: `অপেক্ষমাণ থাকা ${toBanglaNums(pendingCount)} জন নাগরিকের তথ্য একসাথে অনুমোদন করতে চান?`,
        confirmText: "সবগুলো অনুমোদন করুন",
        cancelText: "বাতিল",
        isDanger: false,
        onConfirm: async () => {
            try {
                const res = await fetch("/api/citizens/approve-all", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "same-origin"
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    showToast(data.error || "অনুমোদন করা যায়নি।", "error");
                    return;
                }
                state.citizens.forEach(c => {
                    c.approved = true;
                });
                syncCitizensCache();
                renderDashboard();
                showToast(`${toBanglaNums(data.count ?? pendingCount)} জন নাগরিকের তথ্য অনুমোদিত হয়েছে।`, "success");
            } catch (e) {
                showToast("সার্ভার সংযোগে সমস্যা হয়েছে।", "error");
            }
        }
    });
};

// Quick View Modal
window.viewProfile = function (id) {
    const summary = state.citizens.find(c => c.id === id);
    if (!summary) return;

    const renderModal = (citizen) => {
        const age = calculateAge(citizen.dob);
        const body = document.getElementById("profile-detail-body");
        const fullLink = document.getElementById("profile-full-link");
        if (!body) return;
        if (fullLink) fullLink.href = `/profile?id=${encodeURIComponent(citizen.id)}`;

        const field = (label, val, mono = false) => `
            <div class="profile-detail-item">
                <span class="profile-label">${escapeHtml(label)}</span>
                <span class="profile-value ${mono ? "tabular-nums" : ""}">${escapeHtml(val || "—")}</span>
            </div>
        `;

        const photoSrc = safeImageUrl(citizen.photoUrl);
        const docThumb = (label, src) => {
            const clean = safeImageUrl(src);
            if (!clean) return "";
            return `
                <div style="border: 1px solid var(--card-border); border-radius: var(--radius-sm); overflow: hidden; background: var(--bg-subtle);">
                    <img src="${escapeHtml(clean)}" alt="${escapeHtml(label)}" referrerpolicy="no-referrer" style="width: 100%; height: 110px; object-fit: cover; display: block;">
                    <div style="padding: 0.35rem 0.5rem; font-size: 0.78rem; color: var(--text-secondary); font-weight: 600;">${escapeHtml(label)}</div>
                </div>
            `;
        };

        const docsHtml = [
            docThumb("NID সামনের অংশ", citizen.nidFrontUrl),
            docThumb("NID পিছনের অংশ", citizen.nidBackUrl),
            docThumb("জন্ম নিবন্ধন", citizen.birthCertUrl),
            docThumb("স্বাক্ষর", citizen.signatureUrl)
        ].filter(Boolean).join("");

        const roleLabel = citizen.role === "admin" ? "অ্যাডমিন" : (citizen.role === "co_admin" || citizen.role === "staff" ? "কো-অ্যাডমিন" : "নাগরিক");

        body.innerHTML = `
            <div style="display: flex; align-items: center; gap: 1rem; margin-bottom: 1.25rem; padding-bottom: 1rem; border-bottom: 1px solid var(--divider-color);">
                <div class="citizen-avatar" style="width: 60px; height: 60px; font-size: 1.2rem;">
                    ${photoSrc ? `<img src="${escapeHtml(photoSrc)}" alt="${escapeHtml(citizen.nameBn || "")}" referrerpolicy="no-referrer">` : escapeHtml((citizen.nameBn || "না").charAt(0))}
                </div>
                <div>
                    <div style="font-size: 1.2rem; font-weight: 700; color: var(--text-primary);">${escapeHtml(citizen.nameBn || "—")}</div>
                    <div style="font-size: 0.86rem; color: var(--text-secondary);">${escapeHtml(citizen.nameEn || "")}</div>
                    <span class="status-label ${citizen.approved !== false ? "verified" : "pending"}" style="margin-top: 0.25rem;">
                        ${citizen.approved !== false ? "যাচাইকৃত" : "অপেক্ষমান"} • ${escapeHtml(roleLabel)}
                    </span>
                </div>
            </div>
            <div class="profile-detail-grid">
                ${field("ভোটার এলাকা কোড", citizen.voterAreaCode, true)}
                ${field("ভোটার এলাকা / গ্রাম", citizen.voterAreaName || citizen.village)}
                ${field("ওয়ার্ড নং", citizen.ward ? toBanglaNums(citizen.ward) : "—")}
                ${field("লিঙ্গ", citizen.gender)}
                ${field("ক্রমিক নং", citizen.serialNo, true)}
                ${field("ভোটার নম্বর", citizen.voterNo, true)}
                ${field("পিতার নাম", citizen.fatherName)}
                ${field("মাতার নাম", citizen.motherName)}
                ${field("পেশা", citizen.occupation)}
                ${field("জন্ম তারিখ ও বয়স", citizen.dob ? `${citizen.dob}${age !== null ? ` (${toBanglaNums(age)} বছর)` : ""}` : "—")}
                ${field("ঠিকানা", formatDisplayAddress(citizen))}
                ${field("মোবাইল নম্বর", citizen.mobile, true)}
                ${field("এনআইডি (NID)", citizen.nid, true)}
                ${field("রক্তের গ্রুপ", citizen.bloodGroup)}
            </div>
            ${docsHtml ? `<div class="form-section-title" style="margin-top: 1.25rem;">সংযুক্ত ডকুমেন্টসমূহ</div><div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0.75rem;">${docsHtml}</div>` : ""}
        `;

        const modal = document.getElementById("profile-modal");
        if (modal) modal.classList.add("show");
    };

    renderModal(summary);
    if (!state.loadedFullIds.has(id)) {
        fetchFullCitizenById(id).then((full) => {
            if (full) renderModal(full);
        });
    }
};

// Exports & Backups
async function exportJSON() {
    let dataset = state.citizens;
    if (dataset.length > 0 && dataset.some(c => !state.loadedFullIds.has(c.id))) {
        showToast("সম্পূর্ণ JSON ব্যাকআপ প্রস্তুত করা হচ্ছে...", "info");
        try {
            const fullItems = [];
            const chunk = 2000;
            let offset = 0;
            let hasMore = true;
            while (hasMore) {
                const res = await fetch(`${API_URL}?full=1&limit=${chunk}&offset=${offset}&envelope=1`, {
                    method: "GET",
                    credentials: "same-origin",
                    cache: "no-store"
                });
                if (!res.ok) throw new Error("EXPORT_FAILED");
                const json = await res.json();
                const items = Array.isArray(json && json.items) ? json.items : (Array.isArray(json) ? json : []);
                for (const item of items) fullItems.push(item);
                hasMore = Boolean(json && json.hasMore && items.length > 0);
                offset += items.length;
            }
            if (fullItems.length > 0) dataset = fullItems;
        } catch (_) {
            showToast("পূর্ণ ব্যাকআপ আনতে সমস্যা হয়েছে; তালিকাভুক্ত তথ্য ডাউনলোড হচ্ছে।", "error");
        }
    }
    const blob = new Blob([JSON.stringify(dataset, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const dl = document.createElement("a");
    dl.href = url;
    dl.download = `union_citizen_backup_${Date.now()}.json`;
    document.body.appendChild(dl);
    dl.click();
    document.body.removeChild(dl);
    URL.revokeObjectURL(url);
    showToast("JSON ব্যাকআপ ডাউনলোড হয়েছে।", "success");
}

function exportCSV() {
    let csvContent = "\uFEFF";
    const headers = ["ID", "Area Code", "Voter Area", "Ward", "Gender", "Serial No", "Voter No", "Name (Bangla)", "Name (English)", "Father", "Mother", "Occupation", "DOB", "Address", "NID", "Smart NID", "Birth Reg", "Mobile", "Blood Group", "Role", "Approved"];
    csvContent += headers.join(",") + "\n";

    const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;

    state.citizens.forEach(c => {
        const row = [
            esc(c.id), esc(c.voterAreaCode), esc(c.voterAreaName || c.village), esc(c.ward), esc(c.gender),
            esc(c.serialNo), esc(c.voterNo ? `'${c.voterNo}` : ""), esc(c.nameBn), esc(c.nameEn),
            esc(c.fatherName), esc(c.motherName), esc(c.occupation), esc(c.dob), esc(formatDisplayAddress(c)),
            esc(c.nid ? `'${c.nid}` : ""), esc(c.smartNid ? `'${c.smartNid}` : ""), esc(c.birthReg ? `'${c.birthReg}` : ""),
            esc(c.mobile ? `'${c.mobile}` : ""), esc(c.bloodGroup), esc(c.role || "citizen"), esc(c.approved !== false ? "Yes" : "No")
        ];
        csvContent += row.join(",") + "\n";
    });

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `union_voter_database_${Date.now()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("CSV এক্সপোর্ট সম্পন্ন হয়েছে।", "success");
}

function triggerImport() {
    if (!isAdminRole()) {
        showToast("শুধুমাত্র অ্যাডমিন ব্যাকআপ রিস্টোর করতে পারবেন!", "error");
        return;
    }
    const input = document.getElementById("import-file-input");
    if (input) input.click();
}

function handleImport(e) {
    if (!isAdminRole()) {
        showToast("অ্যাডমিন সুবিধা না থাকায় ইম্পোর্ট সম্ভব নয়!", "error");
        return;
    }
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async function (evt) {
        try {
            const imported = JSON.parse(evt.target.result);
            if (Array.isArray(imported) && imported.every(c => c && c.nameBn)) {
                const prev = [...state.citizens];
                state.citizens = imported;
                if (await saveCitizens()) {
                    renderDashboard();
                    showToast("ডাটাবেস সফলভাবে রিস্টোর হয়েছে।", "success");
                } else {
                    state.citizens = prev;
                }
            } else {
                showToast("ফাইলের ফরম্যাট সঠিক নয়।", "error");
            }
        } catch (err) {
            showToast("ফাইল পড়তে ত্রুটি হয়েছে।", "error");
        }
    };
    reader.onloadend = () => {
        e.target.value = "";
    };
    reader.readAsText(file);
}

// Toast Notifications
function showToast(message, type = "success") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;

    let icon = "";
    if (type === "success") {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" style="width:19px;height:19px;flex-shrink:0;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
    } else if (type === "error") {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" style="width:19px;height:19px;flex-shrink:0;"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    } else {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--secondary)" stroke-width="2" style="width:19px;height:19px;flex-shrink:0;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }

    const span = document.createElement("span");
    span.className = "toast-text";
    span.textContent = message;

    toast.innerHTML = icon;
    toast.appendChild(span);
    container.appendChild(toast);

    setTimeout(() => toast.classList.add("show"), 10);
    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 260);
    }, 3400);
}

async function adminLogout() {
    if (window.UnionUI && typeof window.UnionUI.clearAuth === "function") {
        window.UnionUI.clearAuth();
    } else {
        ["admin_logged_in", "admin_role", "admin_name", "admin_username", "citizen_logged_in"].forEach(k => {
            localStorage.removeItem(k);
            sessionStorage.removeItem(k);
        });
    }
    try {
        await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    } catch (e) {}
    window.location.href = "/login";
}

// Expose global handlers
window.openAddModal = openAddModal;
window.openEditModal = openEditModal;
window.openPdfImportModal = openPdfImportModal;
window.handlePdfFileSelect = handlePdfFileSelect;
window.handleImageUpload = handleImageUpload;
window.clearMediaSlot = clearMediaSlot;
window.filterByStatus = filterByStatus;
window.openAreaDetail = openAreaDetail;
window.closeAreaDetail = closeAreaDetail;
window.setAreaViewMode = setAreaViewMode;
window.handleVoterSearch = handleVoterSearch;
window.resetVoterSearch = resetVoterSearch;
window.clearPersistentSearchPrefs = clearPersistentSearchPrefs;
window.nextModalStep = nextModalStep;
window.prevModalStep = prevModalStep;
window.exportJSON = exportJSON;
window.exportCSV = exportCSV;
window.triggerImport = triggerImport;
window.handleImport = handleImport;
window.retryLoadCitizens = retryLoadCitizens;
window.adminLogout = adminLogout;
