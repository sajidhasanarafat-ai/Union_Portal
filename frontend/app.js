// Session check for admin pages
if (sessionStorage.getItem("admin_logged_in") !== "true") {
    window.location.href = "admin_login.html";
}

// Mock initial data to populate the dashboard on first load
const MOCK_CITIZENS = [
    {
        id: "citizen-1",
        nameBn: "মোঃ আব্দুর রহমান",
        nameEn: "Md. Abdur Rahman",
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
    },
    {
        id: "citizen-3",
        nameBn: "মোঃ সাইদুল ইসলাম",
        nameEn: "Md. Saidul Islam",
        nid: "9876543210",
        birthReg: "19959876543210123",
        mobile: "01934567890",
        dob: "1995-11-03",
        gender: "পুরুষ",
        bloodGroup: "B+",
        ward: "১",
        village: "পূর্ব পাড়া",
        holding: "৮৭",
        occupation: "ব্যবসায়ী",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ সাইদুল ইসলাম",
        socialWelfare: "None"
    },
    {
        id: "citizen-4",
        nameBn: "ফাতেমা খাতুন",
        nameEn: "Fatema Khatun",
        nid: "4567890123",
        birthReg: "20024567890123456",
        mobile: "01545678901",
        dob: "2002-01-15",
        gender: "মহিলা",
        bloodGroup: "AB+",
        ward: "৩",
        village: "উত্তরপাড়া",
        holding: "২৩/খ",
        occupation: "ছাত্র/ছাত্রী",
        maritalStatus: "অবিবাহিত",
        familyHead: "মোঃ রফিকুল ইসলাম",
        socialWelfare: "None"
    },
    {
        id: "citizen-5",
        nameBn: "মোঃ লুৎফর রহমান",
        nameEn: "Md. Lutfar Rahman",
        nid: "3210987654",
        birthReg: "19603210987654321",
        mobile: "01656789012",
        dob: "1960-06-20",
        gender: "পুরুষ",
        bloodGroup: "O-",
        ward: "৭",
        village: "দক্ষিণপাড়া",
        holding: "৩০২",
        occupation: "অবসরপ্রাপ্ত",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ লুৎফর রহমান",
        socialWelfare: "বয়স্ক ভাতা"
    },
    {
        id: "citizen-6",
        nameBn: "সালমা আক্তার",
        nameEn: "Salma Akter",
        nid: "7890123456",
        birthReg: "19987890123456789",
        mobile: "01367890123",
        dob: "1998-09-09",
        gender: "মহিলা",
        bloodGroup: "A-",
        ward: "২",
        village: "পশ্চিমপাড়া",
        holding: "৫৬",
        occupation: "চাকুরীজীবী",
        maritalStatus: "অবিবাহিত",
        familyHead: "মোঃ খলিলুর রহমান",
        socialWelfare: "None"
    },
    {
        id: "citizen-7",
        nameBn: "আবুল কালাম আজাদ",
        nameEn: "Abul Kalam Azad",
        nid: "6543210987",
        birthReg: "19756543210987654",
        mobile: "01723456780",
        dob: "1975-03-30",
        gender: "পুরুষ",
        bloodGroup: "B-",
        ward: "৯",
        village: "সীমান্তবর্তী এলাকা",
        holding: "৯",
        occupation: "দিনমজুর",
        maritalStatus: "বিবাহিত",
        familyHead: "মৃত তমিজ উদ্দিন",
        socialWelfare: "None"
    },
    {
        id: "citizen-8",
        nameBn: "মোসাঃ পারভীন সুলতানা",
        nameEn: "Most. Parvin Sultana",
        nid: "8901234567",
        birthReg: "19888901234567890",
        mobile: "01834567891",
        dob: "1988-12-12",
        gender: "মহিলা",
        bloodGroup: "O+",
        ward: "৪",
        village: "টেকপাড়া",
        holding: "৮৮",
        occupation: "গৃহিণী",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ শাহজাহান আলী",
        socialWelfare: "ভিজিডি (VGD)"
    },
    {
        id: "citizen-9",
        nameBn: "মোঃ শামীম আহমেদ",
        nameEn: "Md. Shamim Ahmed",
        nid: "2345678901",
        birthReg: "19932345678901234",
        mobile: "01945678902",
        dob: "1993-07-07",
        gender: "পুরুষ",
        bloodGroup: "A+",
        ward: "৬",
        village: "নতুন বাজার",
        holding: "১২/ক",
        occupation: "ব্যবসায়ী",
        maritalStatus: "বিবাহিত",
        familyHead: "মোঃ আশরাফ আলী",
        socialWelfare: "None"
    },
    {
        id: "citizen-10",
        nameBn: "তাসলিমা নাসরিন",
        nameEn: "Taslima Nasrin",
        nid: "8765432109",
        birthReg: "20048765432109876",
        mobile: "01556789013",
        dob: "2004-05-18",
        gender: "মহিলা",
        bloodGroup: "B+",
        ward: "৮",
        village: "বড়বাড়ী",
        holding: "৪৫",
        occupation: "ছাত্র/ছাত্রী",
        maritalStatus: "অবিবাহিত",
        familyHead: "মোঃ আব্দুল মজিদ",
        socialWelfare: "None"
    }
];

// App State
let state = {
    citizens: [],
    currentPage: 1,
    itemsPerPage: 10,
    filters: {
        search: "",
        ward: "",
        bloodGroup: "",
        occupation: "",
        village: ""
    },
    currentEditingId: null
};

// Storage Configuration
let storageMode = "local";
const API_URL = "/api/citizens";

// Initialize App
document.addEventListener("DOMContentLoaded", async () => {
    initTheme();
    setupRolePermissions();
    await loadCitizens();
    renderDashboard();
    setupEventListeners();
    populateVillageFilter();

    // Check if new citizen modal needs to be opened immediately or if print/export/backup actions need to be triggered
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('action') === 'new') {
        openAddModal();
    } else if (urlParams.get('action') === 'print') {
        setTimeout(() => {
            window.print();
        }, 800);
    } else if (urlParams.get('action') === 'exportCSV') {
        exportCSV();
    } else if (urlParams.get('action') === 'exportJSON') {
        exportJSON();
    } else if (urlParams.get('action') === 'import') {
        triggerImport();
    }
});

function setupRolePermissions() {
    const role = sessionStorage.getItem("admin_role");
    const name = sessionStorage.getItem("admin_name") || (role === "staff" ? "ইউনিয়ন সহকারী" : "ইউনিয়ন সচিব");
    const nameEl = document.getElementById("current-user-name");
    const roleEl = document.getElementById("current-user-role");
    const avatarEl = document.getElementById("current-user-avatar");
    
    if (role === "staff") {
        if (nameEl) nameEl.innerText = name;
        if (roleEl) roleEl.innerText = "তথ্য অপারেটর (ডাটা এন্ট্রি)";
        if (avatarEl) avatarEl.innerText = name.substring(0, 2);
        
        // Hide all admin-only elements
        const adminElements = document.querySelectorAll(".admin-only");
        adminElements.forEach(el => {
            el.style.display = "none";
        });
    } else {
        if (nameEl) nameEl.innerText = name;
        if (roleEl) roleEl.innerText = "অ্যাডমিন প্যানেল";
        if (avatarEl) avatarEl.innerText = name.substring(0, 2);
    }
}

// Load citizens from API or localStorage fallback
async function loadCitizens() {
    try {
        const response = await fetch(API_URL, { method: 'GET', credentials: 'same-origin' });
        if (response.ok) {
            const data = await response.json();
            state.citizens = data.map(c => {
                if (c.approved === undefined) c.approved = true;
                return c;
            });
            storageMode = "api";
            console.log("Database Mode: Server-side JSON file (citizens.json)");
            return;
        }
    } catch (e) {
        console.warn("Server API not reachable, falling back to LocalStorage:", e.message);
    }

    // Fallback to LocalStorage
    storageMode = "local";
    console.log("Database Mode: Browser LocalStorage");
    const stored = localStorage.getItem("union_citizens");
    if (stored) {
        state.citizens = JSON.parse(stored).map(c => {
            if (c.approved === undefined) c.approved = true;
            return c;
        });
    } else {
        state.citizens = MOCK_CITIZENS.map(c => {
            if (c.approved === undefined) c.approved = true;
            return c;
        });
        await saveCitizens();
    }
}

// Save citizens to API or localStorage
async function saveCitizens() {
    if (storageMode === "api") {
        try {
            const response = await fetch(API_URL, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "same-origin",
                body: JSON.stringify(state.citizens)
            });
            if (response.ok) {
                console.log("Saved to citizens.json successfully");
                return;
            }
        } catch (e) {
            console.error("Failed to save to citizens.json API:", e);
            showToast("সার্ভারে ডাটা সংরক্ষণ করা যায়নি!", "error");
        }
    }
    
    // Always backup in localStorage
    localStorage.setItem("union_citizens", JSON.stringify(state.citizens));
}

// Init Theme settings
function initTheme() {
    const currentTheme = localStorage.getItem("theme") || "light";
    document.documentElement.setAttribute("data-theme", currentTheme);
    updateThemeIcon(currentTheme);
}

// Toggle Dark/Light Theme
function toggleTheme() {
    const activeTheme = document.documentElement.getAttribute("data-theme");
    const newTheme = activeTheme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
    updateThemeIcon(newTheme);
    showToast(`থিম পরিবর্তন করা হয়েছে: ${newTheme === "dark" ? "ডার্ক মোড" : "লাইট মোড"}`, "info");
}

function updateThemeIcon(theme) {
    const btn = document.getElementById("theme-toggle");
    if (!btn) return;
    if (theme === "dark") {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px;height:20px;"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`;
    } else {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:20px;height:20px;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>`;
    }
}

// Calculate Citizen Age based on DOB
function calculateAge(dobString) {
    if (!dobString) return 0;
    const today = new Date();
    const birthDate = new Date(dobString);
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        age--;
    }
    return age;
}

// Convert English numbers to Bengali numerals
function toBanglaNums(num) {
    if (num === undefined || num === null) return "";
    const banglaDigits = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];
    return num.toString().replace(/\d/g, d => banglaDigits[d]);
}

// Render Dashboard Data & Charts
function renderDashboard() {
    const totalCitizens = state.citizens.length;
    let maleCount = 0;
    let femaleCount = 0;
    let otherGenderCount = 0;
    let pensionCount = 0;
    let youthCount = 0;

    // Toggle pending verification alert banner for Admin
    const pendingCount = state.citizens.filter(c => c.approved === false).length;
    const pendingBanner = document.getElementById("pending-alert-banner");
    const pendingAlertText = document.getElementById("pending-alert-text");
    
    if (pendingBanner) {
        const isAdmin = sessionStorage.getItem("admin_role") === "admin";
        if (pendingCount > 0 && isAdmin) {
            pendingBanner.style.display = "flex";
            if (pendingAlertText) {
                pendingAlertText.innerText = `অনুমোদনের জন্য ${toBanglaNums(pendingCount)} টি নাগরিকের তথ্য অপেক্ষমাণ রয়েছে। অনুগ্রহ করে পর্যালোচনা করে অনুমোদন করুন।`;
            }
        } else {
            pendingBanner.style.display = "none";
        }
    }

    state.citizens.forEach(c => {
        if (c.gender === "পুরুষ") maleCount++;
        else if (c.gender === "মহিলা") femaleCount++;
        else otherGenderCount++;

        if (c.socialWelfare && c.socialWelfare !== "None") {
            pensionCount++;
        }

        const age = calculateAge(c.dob);
        if (age >= 18 && age <= 35) {
            youthCount++;
        }
    });

    // Populate stat values (Null-safe)
    const elTotal = document.getElementById("stat-total");
    const elMale = document.getElementById("stat-male");
    const elFemale = document.getElementById("stat-female");
    const elPension = document.getElementById("stat-pension");

    if (elTotal) elTotal.innerText = toBanglaNums(totalCitizens);
    if (elMale) elMale.innerText = toBanglaNums(maleCount);
    if (elFemale) elFemale.innerText = toBanglaNums(femaleCount);
    if (elPension) elPension.innerText = toBanglaNums(pensionCount);

    // Dynamic Chart rendering
    renderAgeChart(youthCount, totalCitizens);
    renderProfessionChart();
    renderBloodGroupDistribution();
    
    // Render the Table
    renderTable();
}

// Age demographics indicator (youth proportion)
function renderAgeChart(youthCount, total) {
    const percentage = total > 0 ? Math.round((youthCount / total) * 100) : 0;
    const fill = document.getElementById("age-progress-fill");
    const label = document.getElementById("age-progress-label");
    
    if (fill && label) {
        fill.style.width = `${percentage}%`;
        label.innerText = `${toBanglaNums(percentage)}% (${toBanglaNums(youthCount)} জন)`;
    }
}

// Professional CSS bar charts generator
function renderProfessionChart() {
    const container = document.getElementById("profession-chart");
    if (!container) return;

    // Calculate occupation frequencies
    const counts = {};
    state.citizens.forEach(c => {
        const occ = c.occupation || "অন্যান্য";
        counts[occ] = (counts[occ] || 0) + 1;
    });

    // Clear previous
    container.innerHTML = "";

    const occupations = Object.keys(counts);
    if (occupations.length === 0) {
        container.innerHTML = `<div class="no-data-state" style="padding: 2rem;"><p>কোনো তথ্য পাওয়া যায়নি</p></div>`;
        return;
    }

    const maxCount = Math.max(...Object.values(counts));

    occupations.forEach(occ => {
        const count = counts[occ];
        const heightPercent = maxCount > 0 ? (count / maxCount) * 80 : 0; // max 80% height

        const bar = document.createElement("div");
        bar.className = "bar-chart-bar";
        bar.style.height = `${Math.max(heightPercent, 10)}%`; // minimum height for visibility

        bar.innerHTML = `
            <span class="bar-value">${toBanglaNums(count)}</span>
            <span class="bar-label">${occ}</span>
        `;
        container.appendChild(bar);
    });
}

// Generate blood group stats distribution
function renderBloodGroupDistribution() {
    const container = document.getElementById("blood-distribution");
    if (!container) return;

    const bloods = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
    const counts = {};
    bloods.forEach(b => counts[b] = 0);

    state.citizens.forEach(c => {
        if (c.bloodGroup && counts[c.bloodGroup] !== undefined) {
            counts[c.bloodGroup]++;
        }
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
                <span class="dist-label">${bg}</span>
                <span class="dist-value">${toBanglaNums(percentage)}% (${toBanglaNums(count)} জন)</span>
            </div>
            <div class="progress-bar-bg">
                <div class="progress-bar-fill" style="width: ${percentage}%"></div>
            </div>
        `;
        container.appendChild(item);
    });
}

// Populate the Village Filter list dynamically
function populateVillageFilter() {
    const select = document.getElementById("filter-village");
    if (!select) return;

    // Get unique villages
    const villages = new Set();
    state.citizens.forEach(c => {
        if (c.village) villages.add(c.village.trim());
    });

    // Reset keeping first "সকল গ্রাম" option
    select.innerHTML = '<option value="">সকল গ্রাম</option>';
    
    villages.forEach(v => {
        const opt = document.createElement("option");
        opt.value = v;
        opt.innerText = v;
        select.appendChild(opt);
    });
}

// Table rendering with filtering and pagination
function renderTable() {
    const tbody = document.getElementById("citizen-table-body");
    const countInfo = document.getElementById("table-count-info");
    if (!tbody) return;

    // Filter citizen list
    const filtered = state.citizens.filter(c => {
        const searchLower = state.filters.search.toLowerCase();
        const matchesSearch = !searchLower || 
            (c.nameBn && c.nameBn.toLowerCase().includes(searchLower)) ||
            (c.nameEn && c.nameEn.toLowerCase().includes(searchLower)) ||
            (c.nid && c.nid.includes(searchLower)) ||
            (c.birthReg && c.birthReg.includes(searchLower)) ||
            (c.mobile && c.mobile.includes(searchLower));

        const matchesWard = !state.filters.ward || c.ward === state.filters.ward;
        const matchesBlood = !state.filters.bloodGroup || c.bloodGroup === state.filters.bloodGroup;
        const matchesOcc = !state.filters.occupation || c.occupation === state.filters.occupation;
        const matchesVillage = !state.filters.village || c.village === state.filters.village;

        return matchesSearch && matchesWard && matchesBlood && matchesOcc && matchesVillage;
    });

    // Pagination calculations
    const totalItems = filtered.length;
    const totalPages = Math.max(Math.ceil(totalItems / state.itemsPerPage), 1);
    
    if (state.currentPage > totalPages) {
        state.currentPage = totalPages;
    }

    const startIndex = (state.currentPage - 1) * state.itemsPerPage;
    const endIndex = Math.min(startIndex + state.itemsPerPage, totalItems);
    
    const paginated = filtered.slice(startIndex, endIndex);

    // Clear body
    tbody.innerHTML = "";

    if (paginated.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8">
                    <div class="no-data-state">
                        <div class="no-data-icon">
                            <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
                        </div>
                        <h3>কোনো নাগরিকের তথ্য পাওয়া যায়নি</h3>
                        <p>অনুগ্রহ করে তথ্য পরিবর্তন করুন অথবা নতুন নাগরিক যোগ করুন।</p>
                    </div>
                </td>
            </tr>
        `;
        if (countInfo) countInfo.innerText = "০ জন নাগরিক";
        renderPagination(1, 1);
        return;
    }

    // Display page counts
    if (countInfo) {
        countInfo.innerText = `মোট ${toBanglaNums(totalItems)} জনের মধ্যে ${toBanglaNums(startIndex + 1)}-${toBanglaNums(endIndex)} নম্বর তথ্য দেখানো হচ্ছে`;
    }

    // Render table rows
    paginated.forEach((c, index) => {
        const tr = document.createElement("tr");
        const rowNum = startIndex + index + 1;

        // Avatar label
        const nameInitial = c.nameBn ? c.nameBn.trim().split(" ").pop().charAt(0) : "না";

        const isAdmin = sessionStorage.getItem("admin_role") === "admin";
        const isStaff = sessionStorage.getItem("admin_role") === "staff";

        // Show edit button for both admin and staff
        const editButton = (isAdmin || isStaff)
            ? `<button class="btn-table-action edit" onclick="openEditModal('${c.id}')" title="সম্পাদনা">
                   <svg viewBox="0 0 24 24"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
               </button>`
            : '';

        // Show delete button only for admin
        const deleteButton = isAdmin
            ? `<button class="btn-table-action delete" onclick="deleteCitizen('${c.id}')" title="মুছে ফেলুন">
                   <svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>
               </button>`
            : '';

        // Show approve button only for admin and if citizen is pending (not yet approved)
        const isApproved = c.approved !== false;
        const approveButton = (isAdmin && !isApproved)
            ? `<button class="btn-table-action approve" onclick="approveCitizen('${c.id}')" title="অনুমোদন করুন">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
               </button>`
            : '';

        const statusBadge = isApproved 
            ? `<span class="badge badge-success">যাচাইকৃত</span>` 
            : `<span class="badge badge-warning">অপেক্ষমান</span>`;

        tr.innerHTML = `
            <td style="font-family: var(--font-english); font-weight: 500;">${toBanglaNums(rowNum)}</td>
            <td>
                <div class="avatar-cell">
                    <div class="citizen-avatar">${nameInitial}</div>
                    <div>
                        <a href="profile.html?id=${c.id}" class="citizen-name-link" title="প্রোফাইল দেখুন">
                            <div class="citizen-name">${c.nameBn}</div>
                        </a>
                        <div class="citizen-meta">${c.nameEn}</div>
                    </div>
                </div>
            </td>
            <td style="font-family: var(--font-english); font-weight: 500;">${toBanglaNums(c.nid || "N/A")}</td>
            <td style="font-family: var(--font-english); font-weight: 500;">${toBanglaNums(c.mobile || "N/A")}</td>
            <td>ওয়ার্ড নং ${toBanglaNums(c.ward)}, ${c.village}</td>
            <td><span class="badge ${c.bloodGroup.includes('-') ? 'badge-danger' : 'badge-primary'}">${c.bloodGroup}</span></td>
            <td>${c.occupation}</td>
            <td>${statusBadge}</td>
            <td>
                <div class="action-buttons">
                    <button class="btn-table-action view" onclick="viewProfile('${c.id}')" title="বিস্তারিত">
                        <svg viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                    </button>
                    ${approveButton}
                    ${editButton}
                    ${deleteButton}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });

    renderPagination(state.currentPage, totalPages);
}

// Render Table Pagination buttons
function renderPagination(current, total) {
    const container = document.getElementById("table-pagination");
    if (!container) return;

    container.innerHTML = "";

    // Prev Button
    const prevBtn = document.createElement("button");
    prevBtn.className = "btn-page";
    prevBtn.innerHTML = "&laquo;";
    prevBtn.disabled = current === 1;
    prevBtn.onclick = () => {
        if (state.currentPage > 1) {
            state.currentPage--;
            renderTable();
        }
    };
    container.appendChild(prevBtn);

    // Page number buttons
    for (let i = 1; i <= total; i++) {
        const pBtn = document.createElement("button");
        pBtn.className = `btn-page ${i === current ? 'active' : ''}`;
        pBtn.innerText = toBanglaNums(i);
        pBtn.onclick = () => {
            state.currentPage = i;
            renderTable();
        };
        container.appendChild(pBtn);
    }

    // Next Button
    const nextBtn = document.createElement("button");
    nextBtn.className = "btn-page";
    nextBtn.innerHTML = "&raquo;";
    nextBtn.disabled = current === total;
    nextBtn.onclick = () => {
        if (state.currentPage < total) {
            state.currentPage++;
            renderTable();
        }
    };
    container.appendChild(nextBtn);
}

// Setup App-wide UI Event Listeners
function setupEventListeners() {
    // Search listener
    const search = document.getElementById("search-box");
    if (search) {
        search.addEventListener("input", (e) => {
            state.filters.search = e.target.value;
            state.currentPage = 1;
            renderTable();
        });
    }

    // Dropdown filters
    const filterIds = ["filter-ward", "filter-blood", "filter-occupation", "filter-village"];
    filterIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("change", (e) => {
            const filterKey = id.replace("filter-", "").replace("blood", "bloodGroup");
            state.filters[filterKey] = e.target.value;
            state.currentPage = 1;
            renderTable();
        });
    });

    // Theme Toggle click
    const themeBtn = document.getElementById("theme-toggle");
    if (themeBtn) {
        themeBtn.addEventListener("click", toggleTheme);
    }

    // Modals open/close setup
    const modalCloses = document.querySelectorAll(".modal-close, .btn-modal-close");
    modalCloses.forEach(c => {
        c.addEventListener("click", () => {
            closeAllModals();
        });
    });

    // Close on overlay click
    const modals = document.querySelectorAll(".modal");
    modals.forEach(m => {
        m.addEventListener("click", (e) => {
            if (e.target === m) {
                closeAllModals();
            }
        });
    });

    // Registration Form Submit Handler
    const form = document.getElementById("citizen-form");
    if (form) {
        form.addEventListener("submit", handleFormSubmit);
    }
}

// Close all active modals
function closeAllModals() {
    const modals = document.querySelectorAll(".modal");
    modals.forEach(m => m.classList.remove("show"));
    state.currentEditingId = null;
    document.getElementById("citizen-form").reset();
}

// Open registration modal in Add mode
function openAddModal() {
    const role = sessionStorage.getItem("admin_role");
    if (role !== "admin" && role !== "staff") {
        showToast("নতুন নাগরিক নিবন্ধন করতে অনুগ্রহ করে লগইন করুন!", "error");
        return;
    }
    document.getElementById("modal-form-title").innerText = "নতুন নাগরিক নিবন্ধন";
    document.getElementById("citizen-form").reset();
    state.currentEditingId = null;
    document.getElementById("form-modal").classList.add("show");
}

// Open registration modal in Edit mode
function openEditModal(id) {
    const role = sessionStorage.getItem("admin_role");
    if (role !== "admin" && role !== "staff") {
        showToast("নাগরিক তথ্য সম্পাদন করতে অনুগ্রহ করে লগইন করুন!", "error");
        return;
    }
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    state.currentEditingId = id;
    document.getElementById("modal-form-title").innerText = "নাগরিক তথ্য সম্পাদন";

    // Populate form inputs
    document.getElementById("c-nameBn").value = citizen.nameBn || "";
    document.getElementById("c-nameEn").value = citizen.nameEn || "";
    document.getElementById("c-fatherName").value = citizen.fatherName || "";
    document.getElementById("c-motherName").value = citizen.motherName || "";
    document.getElementById("c-nid").value = citizen.nid || "";
    document.getElementById("c-birthReg").value = citizen.birthReg || "";
    document.getElementById("c-mobile").value = citizen.mobile || "";
    document.getElementById("c-dob").value = citizen.dob || "";
    document.getElementById("c-gender").value = citizen.gender || "";
    document.getElementById("c-blood").value = citizen.bloodGroup || "";
    document.getElementById("c-ward").value = citizen.ward || "";
    document.getElementById("c-village").value = citizen.village || "";
    document.getElementById("c-holding").value = citizen.holding || "";
    document.getElementById("c-occupation").value = citizen.occupation || "";
    document.getElementById("c-marital").value = citizen.maritalStatus || "";
    document.getElementById("c-familyHead").value = citizen.familyHead || "";
    document.getElementById("c-welfare").value = citizen.socialWelfare || "";

    // Show modal
    document.getElementById("form-modal").classList.add("show");
}

// Form Validation and submission handler
async function handleFormSubmit(e) {
    e.preventDefault();
    const role = sessionStorage.getItem("admin_role");
    if (role !== "admin" && role !== "staff") {
        showToast("তথ্য সংরক্ষণ করতে অনুগ্রহ করে লগইন করুন!", "error");
        return;
    }

    const nameBn = document.getElementById("c-nameBn").value.trim();
    const nameEn = document.getElementById("c-nameEn").value.trim();
    const fatherName = document.getElementById("c-fatherName").value.trim();
    const motherName = document.getElementById("c-motherName").value.trim();
    const nid = document.getElementById("c-nid").value.trim();
    const birthReg = document.getElementById("c-birthReg").value.trim();
    const mobile = document.getElementById("c-mobile").value.trim();
    const dob = document.getElementById("c-dob").value;
    const gender = document.getElementById("c-gender").value;
    const bloodGroup = document.getElementById("c-blood").value;
    const ward = document.getElementById("c-ward").value;
    const village = document.getElementById("c-village").value.trim();
    const holding = document.getElementById("c-holding").value.trim();
    const occupation = document.getElementById("c-occupation").value;
    const maritalStatus = document.getElementById("c-marital").value;
    const familyHead = document.getElementById("c-familyHead").value.trim();
    const socialWelfare = document.getElementById("c-welfare").value;

    // Standard validation
    if (!nameBn || !mobile || !ward || !village || !fatherName || !motherName) {
        showToast("অনুগ্রহ করে তারকাচিহ্নিত (*) আবশ্যিক ক্ষেত্রগুলো পূরণ করুন!", "error");
        return;
    }

    if (nid && nid.length !== 10 && nid.length !== 17) {
        showToast("এনআইডি ১০ অথবা ১৭ ডিজিটের হতে হবে!", "error");
        return;
    }

    if (birthReg && birthReg.length !== 17) {
        showToast("জন্ম নিবন্ধন নম্বর ১৭ ডিজিটের হতে হবে!", "error");
        return;
    }

    if (mobile.length !== 11 || !mobile.startsWith("01")) {
        showToast("সঠিক মোবাইল নম্বর (১১ ডিজিট) প্রদান করুন!", "error");
        return;
    }

    if (state.currentEditingId) {
        // Edit Citizen Info
        const index = state.citizens.findIndex(c => c.id === state.currentEditingId);
        if (index !== -1) {
            const previousApproved = state.citizens[index].approved;
            state.citizens[index] = {
                id: state.currentEditingId,
                nameBn, nameEn, fatherName, motherName, nid, birthReg, mobile, dob, gender,
                bloodGroup, ward, village, holding, occupation,
                maritalStatus, familyHead, socialWelfare,
                // Admin editing preserves or verifies; Staff editing resets to pending
                approved: role === "admin" ? (previousApproved !== false) : false
            };
            showToast(role === "admin" ? "নাগরিকের তথ্য সফলভাবে আপডেট করা হয়েছে।" : "নাগরিকের তথ্য আপডেট করে খসড়া হিসেবে সংরক্ষণ করা হয়েছে (অনুমোদনের অপেক্ষায়)।", "success");
        }
    } else {
        // New Citizen Registration
        const newCitizen = {
            id: "citizen-" + Date.now(),
            nameBn, nameEn, fatherName, motherName, nid, birthReg, mobile, dob, gender,
            bloodGroup, ward, village, holding, occupation,
            maritalStatus, familyHead, socialWelfare,
            // Admin registered is approved automatically; Staff registered needs approval
            approved: role === "admin" ? true : false
        };
        state.citizens.push(newCitizen);
        showToast(role === "admin" ? "নতুন নাগরিক সফলভাবে নিবন্ধন করা হয়েছে।" : "নতুন নাগরিক তথ্য খসড়া হিসেবে সংরক্ষিত হয়েছে (অনুমোদনের অপেক্ষায়)।", "success");
    }

    await saveCitizens();
    closeAllModals();
    populateVillageFilter();
    renderDashboard();
}

// Reusable Custom Confirmation Modal
function showConfirmModal({ title, message, onConfirm, confirmText = "হ্যাঁ, নিশ্চিত করুন", cancelText = "বাতিল", isDanger = false }) {
    // Check if modal already exists, remove it
    const existing = document.getElementById("custom-confirm-modal");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.className = "modal";
    modal.id = "custom-confirm-modal";
    modal.style.zIndex = "1200";

    const iconColor = isDanger ? "var(--danger)" : "var(--warning)";
    const iconBg = isDanger ? "rgba(239, 68, 68, 0.1)" : "rgba(202, 138, 4, 0.1)";
    const btnBg = isDanger ? "var(--danger)" : "var(--warning)";

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 450px; text-align: center; padding: 2.5rem; border-radius: 20px;">
            <div style="margin: 0 auto 1.5rem; width: 64px; height: 64px; background-color: ${iconBg}; color: ${iconColor}; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 12px ${iconBg};">
                <svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" fill="none" style="width: 32px; height: 32px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="17"></line></svg>
            </div>
            <h3 style="font-size: 1.35rem; font-weight: 800; color: var(--text-primary); margin-bottom: 0.75rem;">${title}</h3>
            <p style="font-size: 0.95rem; color: var(--text-secondary); margin-bottom: 2rem; line-height: 1.6; padding: 0 10px;">${message}</p>
            <div style="display: flex; gap: 0.75rem; justify-content: center;">
                <button type="button" class="btn-secondary" id="confirm-btn-cancel" style="padding: 0.75rem 1.5rem; border-radius: 10px; font-weight: 600;">${cancelText}</button>
                <button type="button" class="btn-primary" id="confirm-btn-ok" style="background-color: ${btnBg}; border-color: ${btnBg}; padding: 0.75rem 1.5rem; border-radius: 10px; font-weight: 600;">${confirmText}</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    setTimeout(() => {
        modal.classList.add("show");
    }, 10);

    const closeConfirm = () => {
        modal.classList.remove("show");
        setTimeout(() => {
            modal.remove();
        }, 300);
    };

    modal.querySelector("#confirm-btn-cancel").onclick = () => {
        closeConfirm();
    };

    modal.querySelector("#confirm-btn-ok").onclick = () => {
        closeConfirm();
        if (onConfirm) onConfirm();
    };

    modal.onclick = (e) => {
        if (e.target === modal) {
            closeConfirm();
        }
    };
}

// Delete a citizen with confirmation
window.deleteCitizen = async function(id) {
    if (sessionStorage.getItem("admin_role") !== "admin") {
        showToast("শুধুমাত্র অ্যাডমিন নাগরিক তথ্য মুছে ফেলতে পারবেন!", "error");
        return;
    }
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    showConfirmModal({
        title: "নাগরিক তথ্য মুছে ফেলুন",
        message: `আপনি কি নিশ্চিত যে আপনি "${citizen.nameBn}" এর সকল নাগরিক তথ্য চিরতরে মুছে ফেলতে চান? এটি আর ফিরিয়ে আনা সম্ভব নয়।`,
        confirmText: "হ্যাঁ, মুছে ফেলুন",
        cancelText: "বাতিল করুন",
        isDanger: true,
        onConfirm: async () => {
            state.citizens = state.citizens.filter(c => c.id !== id);
            await saveCitizens();
            populateVillageFilter();
            renderDashboard();
            showToast("নাগরিক তথ্য সফলভাবে মুছে ফেলা হয়েছে।", "success");
        }
    });
}

// Approve a citizen (admin-only)
window.approveCitizen = async function(id) {
    if (sessionStorage.getItem("admin_role") !== "admin") {
        showToast("শুধুমাত্র অ্যাডমিন নাগরিক তথ্য অনুমোদন করতে পারবেন!", "error");
        return;
    }
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    showConfirmModal({
        title: "নাগরিক তথ্য অনুমোদন",
        message: `আপনি কি নিশ্চিত যে আপনি "${citizen.nameBn}" এর নাগরিক তথ্য অনুমোদন করতে চান? অনুমোদিত হলে এটি সম্পূর্ণ যাচাইকৃত হিসেবে গণ্য হবে।`,
        confirmText: "হ্যাঁ, অনুমোদন করুন",
        cancelText: "বাতিল করুন",
        isDanger: false,
        onConfirm: async () => {
            citizen.approved = true;
            await saveCitizens();
            populateVillageFilter();
            renderDashboard();
            showToast(`নাগরিক "${citizen.nameBn}" এর তথ্য সফলভাবে অনুমোদন করা হয়েছে।`, "success");
        }
    });
}


// View profile details
window.viewProfile = function(id) {
    const citizen = state.citizens.find(c => c.id === id);
    if (!citizen) return;

    const age = calculateAge(citizen.dob);

    const body = document.getElementById("profile-detail-body");
    body.innerHTML = `
        <div class="profile-detail-grid">
            <div class="profile-detail-item">
                <span class="profile-label">নাম (বাংলা)</span>
                <span class="profile-value">${citizen.nameBn || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">Name (English)</span>
                <span class="profile-value" style="font-family: var(--font-english);">${citizen.nameEn || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">পিতার নাম</span>
                <span class="profile-value">${citizen.fatherName || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">মাতার নাম</span>
                <span class="profile-value">${citizen.motherName || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">এনআইডি (NID)</span>
                <span class="profile-value" style="font-family: var(--font-english);">${toBanglaNums(citizen.nid || "N/A")}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">জন্ম নিবন্ধন নম্বর</span>
                <span class="profile-value" style="font-family: var(--font-english);">${toBanglaNums(citizen.birthReg || "N/A")}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">মোবাইল নম্বর</span>
                <span class="profile-value" style="font-family: var(--font-english);">${toBanglaNums(citizen.mobile || "N/A")}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">জন্ম তারিখ (বয়স)</span>
                <span class="profile-value">${toBanglaNums(citizen.dob || "N/A")} (${toBanglaNums(age)} বছর)</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">লিঙ্গ</span>
                <span class="profile-value">${citizen.gender || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">রক্তের গ্রুপ</span>
                <span class="profile-value"><span class="badge badge-primary">${citizen.bloodGroup || "N/A"}</span></span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">ওয়ার্ড নম্বর</span>
                <span class="profile-value">ওয়ার্ড নং ${toBanglaNums(citizen.ward || "N/A")}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">গ্রাম/এলাকা</span>
                <span class="profile-value">${citizen.village || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">হোল্ডিং নম্বর</span>
                <span class="profile-value">${citizen.holding || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">পেশা</span>
                <span class="profile-value">${citizen.occupation || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">বৈবাহিক অবস্থা</span>
                <span class="profile-value">${citizen.maritalStatus || "N/A"}</span>
            </div>
            <div class="profile-detail-item">
                <span class="profile-label">পরিবার প্রধানের নাম</span>
                <span class="profile-value">${citizen.familyHead || "N/A"}</span>
            </div>
            <div class="profile-detail-item" style="grid-column: span 2;">
                <span class="profile-label">সামাজিক সুবিধা / কার্ডের বিবরণ</span>
                <span class="profile-value">${citizen.socialWelfare === "None" ? "কোনো সুবিধা পান না" : citizen.socialWelfare}</span>
            </div>
        </div>
    `;

    document.getElementById("profile-modal").classList.add("show");
}

// Export Database as JSON Backup
function exportJSON() {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state.citizens, null, 4));
    const dlAnchorElem = document.createElement('a');
    dlAnchorElem.setAttribute("href", dataStr);
    dlAnchorElem.setAttribute("download", `union_citizen_backup_${Date.now()}.json`);
    dlAnchorElem.click();
    showToast("JSON ব্যাকআপ সফলভাবে ডাউনলোড করা হয়েছে।", "success");
}

// Export Database to CSV format
function exportCSV() {
    let csvContent = "data:text/csv;charset=utf-8,\uFEFF"; // Include BOM for proper Bangla character encoding in Excel
    
    // Headers
    csvContent += "ID,Name (Bangla),Name (English),Father's Name,Mother's Name,NID,Birth Reg,Mobile,DOB,Gender,Blood Group,Ward,Village,Holding,Occupation,Marital Status,Family Head,Social Welfare\n";
    
    state.citizens.forEach(c => {
        const row = [
            c.id,
            `"${c.nameBn || ''}"`,
            `"${c.nameEn || ''}"`,
            `"${c.fatherName || ''}"`,
            `"${c.motherName || ''}"`,
            `'${c.nid || ''}`, // Prepend apostrophe to prevent NID truncation in Excel
            `'${c.birthReg || ''}`,
            `'${c.mobile || ''}`,
            c.dob || '',
            c.gender || '',
            c.bloodGroup || '',
            c.ward || '',
            `"${c.village || ''}"`,
            `"${c.holding || ''}"`,
            c.occupation || '',
            c.maritalStatus || '',
            `"${c.familyHead || ''}"`,
            c.socialWelfare || ''
        ].join(",");
        csvContent += row + "\n";
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `union_citizen_database_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast("CSV এক্সপোর্ট সফলভাবে সম্পন্ন হয়েছে।", "success");
}

// Import JSON database backup
function triggerImport() {
    if (sessionStorage.getItem("admin_role") !== "admin") {
        showToast("শুধুমাত্র অ্যাডমিন ব্যাকআপ রিস্টোর করতে পারবেন!", "error");
        return;
    }
    document.getElementById("import-file-input").click();
}

function handleImport(e) {
    if (sessionStorage.getItem("admin_role") !== "admin") {
        showToast("অ্যাডমিন সুবিধা না থাকায় ইম্পোর্ট সম্ভব নয়!", "error");
        return;
    }
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            const imported = JSON.parse(evt.target.result);
            if (Array.isArray(imported)) {
                // simple schema check
                const isValid = imported.every(c => c.nameBn && c.mobile && c.ward);
                if (isValid) {
                    state.citizens = imported;
                    saveCitizens();
                    populateVillageFilter();
                    renderDashboard();
                    showToast("ডাটাবেস সফলভাবে রিস্টোর করা হয়েছে!", "success");
                } else {
                    showToast("ফাইলের ফরম্যাট সঠিক নয়!", "error");
                }
            } else {
                showToast("ফাইলের গঠন ডাটাবেসের সাথে মিলে না!", "error");
            }
        } catch (err) {
            showToast("ফাইল পড়তে ত্রুটি হয়েছে!", "error");
        }
    };
    reader.onloadend = () => {
        // Reset file input
        e.target.value = "";
    };
    reader.readAsText(file);
}

// Toast Notifications System
function showToast(message, type = "success") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    
    let icon = "";
    if (type === "success") {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2" style="width:20px;height:20px;"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
    } else if (type === "error") {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2" style="width:20px;height:20px;"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    } else {
        icon = `<svg viewBox="0 0 24 24" fill="none" stroke="var(--secondary)" stroke-width="2" style="width:20px;height:20px;"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`;
    }

    toast.innerHTML = `
        ${icon}
        <span class="toast-text">${message}</span>
    `;

    container.appendChild(toast);
    
    // Animate in
    setTimeout(() => {
        toast.classList.add("show");
    }, 10);

    // Remove toast after 3.5s
    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 3500);
}

// Admin Logout function
async function adminLogout() {
    sessionStorage.removeItem("admin_logged_in");
    sessionStorage.removeItem("admin_role");
    try {
        await fetch("/api/admin/logout", { method: 'POST', credentials: 'same-origin' });
    } catch(e) {}
    window.location.href = "admin_login.html";
}

// Global functions exposed to inline html events
window.openAddModal = openAddModal;
window.openEditModal = openEditModal;
window.exportJSON = exportJSON;
window.exportCSV = exportCSV;
window.triggerImport = triggerImport;
window.handleImport = handleImport;
window.adminLogout = adminLogout;
