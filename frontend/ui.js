/* Shared UI & persistent auth helpers: localStorage + /api/me cookie sync, Profile Dropdown, Theme toggle, Logout */
(function () {
    const AUTH_KEYS = [
        "admin_logged_in",
        "admin_role",
        "admin_name",
        "admin_username",
        "citizen_logged_in"
    ];

    function getAuth(key) {
        return localStorage.getItem(key) || sessionStorage.getItem(key) || "";
    }

    function setAuth(data) {
        if (!data) return;
        if (data.role === "admin" || data.role === "co_admin") {
            localStorage.setItem("admin_logged_in", "true");
            localStorage.setItem("admin_role", data.role);
            if (data.name) localStorage.setItem("admin_name", data.name);
            if (data.username) localStorage.setItem("admin_username", data.username);
        }
        if (data.citizenId) {
            localStorage.setItem("citizen_logged_in", data.citizenId);
        }
    }

    function clearAuth() {
        AUTH_KEYS.forEach((k) => {
            localStorage.removeItem(k);
            sessionStorage.removeItem(k);
        });
    }

    async function syncSessionFromServer() {
        try {
            const res = await fetch("/api/me", { credentials: "same-origin" });
            if (!res.ok) {
                syncAuthVisibility({ authenticated: false });
                return { authenticated: false };
            }
            const info = await res.json();
            if (info && info.authenticated) {
                setAuth(info);
                syncUserBadges();
                syncAuthVisibility(info);
                if (info.role === "co_admin") {
                    document.querySelectorAll(".admin-only").forEach((el) => {
                        el.style.display = "none";
                    });
                }
            } else {
                clearAuth();
                syncUserBadges();
                syncAuthVisibility({ authenticated: false });
            }
            return info;
        } catch (e) {
            const fallbackAuth = getAuth("admin_logged_in") === "true" || Boolean(getAuth("citizen_logged_in"));
            const fallbackRole = getAuth("admin_role") || (getAuth("citizen_logged_in") ? "citizen" : null);
            const fallback = { authenticated: fallbackAuth, role: fallbackRole };
            syncAuthVisibility(fallback);
            return fallback;
        }
    }

    function syncAuthVisibility(info) {
        const isAuth = Boolean(info && info.authenticated);
        const isPanel = isAuth && (info.role === "admin" || info.role === "co_admin");
        const isAdmin = isAuth && info.role === "admin";
        document.querySelectorAll("[data-auth-only]").forEach((el) => {
            el.style.display = isAuth ? "" : "none";
        });
        document.querySelectorAll("[data-guest-only]").forEach((el) => {
            el.style.display = isAuth ? "none" : "";
        });
        document.querySelectorAll("[data-panel-only]").forEach((el) => {
            el.style.display = isPanel ? "" : "none";
        });
        document.querySelectorAll("[data-admin-only]").forEach((el) => {
            el.style.display = isAdmin ? "" : "none";
        });
        const profileLinkTargets = document.querySelectorAll("[data-profile-link]");
        profileLinkTargets.forEach((a) => {
            if (isAuth) {
                if (info.role === "citizen" && info.citizenId) {
                    a.setAttribute("href", `/profile?id=${encodeURIComponent(info.citizenId)}`);
                } else {
                    a.setAttribute("href", "/profile");
                }
            }
        });
    }

    function getSavedTheme() {
        return localStorage.getItem("theme") || "light";
    }

    function applyTheme(theme) {
        const next = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", next);
        localStorage.setItem("theme", next);
        updateThemeControls(next);
    }

    function updateThemeControls(theme) {
        const isDark = theme === "dark";
        const sunSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:17px;height:17px;flex-shrink:0;"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`;
        const moonSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:17px;height:17px;flex-shrink:0;"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>`;

        document.querySelectorAll("[data-theme-label]").forEach((el) => {
            el.textContent = isDark ? "লাইট মোড" : "ডার্ক মোড";
        });
        document.querySelectorAll("[data-theme-icon]").forEach((el) => {
            el.innerHTML = isDark ? sunSvg : moonSvg;
        });
        document.querySelectorAll("#theme-toggle, .theme-toggle-btn").forEach((btn) => {
            if (!btn.hasAttribute("data-keep-label")) {
                btn.innerHTML = isDark ? sunSvg : moonSvg;
            }
        });
    }

    function toggleTheme() {
        const current = document.documentElement.getAttribute("data-theme") || getSavedTheme();
        applyTheme(current === "dark" ? "light" : "dark");
    }

    function syncUserBadges() {
        const isLoggedIn = getAuth("admin_logged_in") === "true";
        const citizenId = getAuth("citizen_logged_in");
        const role = getAuth("admin_role");
        const isCoAdmin = role === "co_admin" || role === "staff";
        const displayName =
            getAuth("admin_name") ||
            (isLoggedIn ? (isCoAdmin ? "কো-অ্যাডমিন" : "ইউনিয়ন সচিব") : (citizenId ? "নাগরিক" : "অতিথি"));
        const initials = displayName.trim().slice(0, 2) || "ইউ";
        const roleLabel = isLoggedIn ? (isCoAdmin ? "কো-অ্যাডমিন" : "অ্যাডমিন") : "নাগরিক";
        const roleShort = isLoggedIn ? (isCoAdmin ? "CO-ADMIN" : "ADMIN") : "CITIZEN";

        document.querySelectorAll("[data-user-name]").forEach((el) => {
            el.textContent = displayName;
        });
        document.querySelectorAll("[data-user-avatar]").forEach((el) => {
            el.textContent = initials;
        });
        document.querySelectorAll("[data-user-role]").forEach((el) => {
            el.textContent = roleLabel;
        });
        document.querySelectorAll("[data-user-role-short]").forEach((el) => {
            el.textContent = roleShort;
        });

        const legacyName = document.getElementById("current-user-name");
        const legacyAvatar = document.getElementById("current-user-avatar");
        const legacyRole = document.getElementById("current-user-role");
        if (legacyName) legacyName.textContent = displayName;
        if (legacyAvatar) legacyAvatar.textContent = initials;
        if (legacyRole) legacyRole.textContent = roleLabel;
    }

    function closeAllProfileMenus() {
        document.querySelectorAll(".profile-dropdown-menu.show").forEach((menu) => {
            menu.classList.remove("show");
        });
        document.querySelectorAll("[data-profile-menu-trigger]").forEach((btn) => {
            btn.setAttribute("aria-expanded", "false");
        });
    }

    function closeAllPopovers() {
        closeAllProfileMenus();
        document.querySelectorAll(".notif-dropdown-menu.show").forEach((menu) => {
            menu.classList.remove("show");
        });
        document.querySelectorAll("[data-notif-trigger]").forEach((btn) => {
            btn.setAttribute("aria-expanded", "false");
        });
    }

    function setupProfileMenus() {
        document.querySelectorAll("[data-profile-menu-trigger]").forEach((btn) => {
            if (btn.dataset.menuBound === "true") return;
            btn.dataset.menuBound = "true";
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const wrap = btn.closest(".profile-menu-wrap");
                const menu = wrap ? wrap.querySelector(".profile-dropdown-menu") : null;
                if (!menu) return;
                const willOpen = !menu.classList.contains("show");
                closeAllPopovers();
                if (willOpen) {
                    menu.classList.add("show");
                    btn.setAttribute("aria-expanded", "true");
                }
            });
        });

        document.querySelectorAll("[data-notif-trigger]").forEach((btn) => {
            if (btn.dataset.notifBound === "true") return;
            btn.dataset.notifBound = "true";
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const wrap = btn.closest(".notif-menu-wrap");
                const menu = wrap ? wrap.querySelector(".notif-dropdown-menu") : null;
                if (!menu) return;
                const willOpen = !menu.classList.contains("show");
                closeAllPopovers();
                if (willOpen) {
                    menu.classList.add("show");
                    btn.setAttribute("aria-expanded", "true");
                }
            });
        });

        document.addEventListener("click", (e) => {
            if (!e.target.closest(".profile-menu-wrap") && !e.target.closest(".notif-menu-wrap")) {
                closeAllPopovers();
            }
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape") {
                closeAllPopovers();
            }
        });
    }

    function setupSidebarCollapse() {
        const sidebars = document.querySelectorAll(".sidebar");
        if (!sidebars.length) return;
        const isCollapsed = localStorage.getItem("sidebar_collapsed") === "true";
        sidebars.forEach((sb) => {
            sb.classList.toggle("collapsed", isCollapsed);
        });
        document.querySelectorAll("[data-sidebar-collapse]").forEach((btn) => {
            if (btn.dataset.collapseBound === "true") return;
            btn.dataset.collapseBound = "true";
            btn.setAttribute("aria-expanded", String(!isCollapsed));
            btn.setAttribute("title", isCollapsed ? "মেনু প্রসারিত করুন" : "মেনু ছোট করুন");
            btn.addEventListener("click", () => {
                const nextCollapsed = !sidebars[0].classList.contains("collapsed");
                sidebars.forEach((sb) => sb.classList.toggle("collapsed", nextCollapsed));
                localStorage.setItem("sidebar_collapsed", String(nextCollapsed));
                document.querySelectorAll("[data-sidebar-collapse]").forEach((b) => {
                    b.setAttribute("aria-expanded", String(!nextCollapsed));
                    b.setAttribute("title", nextCollapsed ? "মেনু প্রসারিত করুন" : "মেনু ছোট করুন");
                });
            });
        });
    }

    function setupTopbarSearch() {
        document.querySelectorAll("[data-topbar-search]").forEach((form) => {
            if (form.dataset.searchBound === "true") return;
            form.dataset.searchBound = "true";
            form.addEventListener("submit", (e) => {
                e.preventDefault();
                const input = form.querySelector("input");
                const q = input ? input.value.trim() : "";
                const citizenNameInput = document.getElementById("voter-search-name");
                const areaSearchInput = document.getElementById("search-box");
                if (window.location.pathname === "/citizens" && citizenNameInput) {
                    citizenNameInput.value = q;
                    citizenNameInput.focus();
                    const qForm = document.getElementById("voter-quick-search-form");
                    if (qForm && typeof qForm.requestSubmit === "function") {
                        qForm.requestSubmit();
                    }
                    return;
                }
                if (areaSearchInput) {
                    areaSearchInput.value = q;
                    areaSearchInput.dispatchEvent(new Event("input", { bubbles: true }));
                    return;
                }
                window.location.href = q ? `/citizens?q=${encodeURIComponent(q)}` : "/citizens";
            });
        });
    }

    function setupThemeButtons() {
        document.querySelectorAll("[data-toggle-theme]").forEach((btn) => {
            if (btn.dataset.themeBound === "true") return;
            btn.dataset.themeBound = "true";
            btn.addEventListener("click", () => {
                toggleTheme();
            });
        });
    }

    async function portalLogout() {
        clearAuth();
        try {
            await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
        } catch (e) {
            // ignore network error on logout
        }
        window.location.href = "/login";
    }

    document.addEventListener("DOMContentLoaded", () => {
        applyTheme(getSavedTheme());
        syncUserBadges();
        setupSidebarCollapse();
        setupProfileMenus();
        setupTopbarSearch();
        setupThemeButtons();
        syncSessionFromServer();
    });

    window.UnionUI = {
        getAuth,
        setAuth,
        clearAuth,
        syncSessionFromServer,
        syncAuthVisibility,
        applyTheme,
        toggleTheme,
        updateThemeControls,
        syncUserBadges,
        closeAllProfileMenus,
        portalLogout
    };
})();
