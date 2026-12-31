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
                const fallbackAuth = getAuth("admin_logged_in") === "true" || Boolean(getAuth("citizen_logged_in"));
                const fallbackRole = getAuth("admin_role") || (getAuth("citizen_logged_in") ? "citizen" : null);
                const fallback = { authenticated: fallbackAuth, role: fallbackRole, citizenId: getAuth("citizen_logged_in") || null };
                syncAuthVisibility(fallback);
                setupMobileBottomNav(fallback);
                updatePublicDrawerAuth(fallback);
                return fallback;
            }
            const info = await res.json();
            if (info && info.authenticated) {
                setAuth(info);
                syncUserBadges();
                syncAuthVisibility(info);
                setupMobileBottomNav(info);
                updatePublicDrawerAuth(info);
                if (info.role === "co_admin") {
                    document.querySelectorAll(".admin-only").forEach((el) => {
                        el.style.display = "none";
                    });
                }
            } else {
                clearAuth();
                syncUserBadges();
                syncAuthVisibility({ authenticated: false });
                setupMobileBottomNav({ authenticated: false });
                updatePublicDrawerAuth({ authenticated: false });
            }
            return info;
        } catch (e) {
            const fallbackAuth = getAuth("admin_logged_in") === "true" || Boolean(getAuth("citizen_logged_in"));
            const fallbackRole = getAuth("admin_role") || (getAuth("citizen_logged_in") ? "citizen" : null);
            const fallback = { authenticated: fallbackAuth, role: fallbackRole, citizenId: getAuth("citizen_logged_in") || null };
            syncAuthVisibility(fallback);
            setupMobileBottomNav(fallback);
            updatePublicDrawerAuth(fallback);
            return fallback;
        }
    }

    function syncAuthVisibility(info) {
        const isAuth = Boolean(info && info.authenticated);
        const isPanel = isAuth && (info.role === "admin" || info.role === "co_admin");
        const isAdmin = isAuth && info.role === "admin";
        const isCitizen = isAuth && !isPanel;
        document.querySelectorAll("[data-auth-only]").forEach((el) => {
            el.style.display = isAuth ? "" : "none";
        });
        document.querySelectorAll("[data-guest-only]").forEach((el) => {
            el.style.display = isAuth ? "none" : "";
        });
        document.querySelectorAll("[data-panel-only]").forEach((el) => {
            el.style.display = isPanel ? "" : "none";
        });
        document.querySelectorAll("[data-citizen-only]").forEach((el) => {
            el.style.display = isCitizen ? "" : "none";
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
        document.querySelectorAll("[data-set-theme]").forEach((btn) => {
            const active = btn.getAttribute("data-set-theme") === (isDark ? "dark" : "light");
            btn.classList.toggle("active", active);
            btn.setAttribute("aria-pressed", String(active));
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
                if ((window.location.pathname === "/citizens" || window.location.pathname === "/dashboard") && citizenNameInput) {
                    citizenNameInput.value = q;
                    citizenNameInput.focus();
                    citizenNameInput.dispatchEvent(new Event("input", { bubbles: true }));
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
        if (!document.body.dataset.themeDelegated) {
            document.body.dataset.themeDelegated = "true";
            document.addEventListener("click", (e) => {
                const setBtn = e.target.closest("[data-set-theme]");
                if (setBtn) {
                    applyTheme(setBtn.getAttribute("data-set-theme"));
                    return;
                }
                const toggleBtn = e.target.closest("[data-toggle-theme]");
                if (toggleBtn) {
                    toggleTheme();
                }
            });
        }
    }

    function updatePublicDrawerAuth(info) {
        const drawer = document.getElementById("public-mobile-drawer");
        if (!drawer) return;
        const isAuth = Boolean(info && info.authenticated);
        const isPanel = isAuth && (info.role === "admin" || info.role === "co_admin");
        const isAdmin = isAuth && info.role === "admin";
        drawer.querySelectorAll("[data-pd-auth]").forEach((el) => {
            el.style.display = isAuth ? "flex" : "none";
        });
        drawer.querySelectorAll("[data-pd-panel]").forEach((el) => {
            el.style.display = isPanel ? "flex" : "none";
        });
        drawer.querySelectorAll("[data-pd-admin]").forEach((el) => {
            el.style.display = isAdmin ? "flex" : "none";
        });
        drawer.querySelectorAll("[data-pd-guest]").forEach((el) => {
            el.style.display = isAuth ? "none" : "flex";
        });
        const profLink = drawer.querySelector("[data-pd-profile-link]");
        if (profLink && isAuth) {
            profLink.setAttribute(
                "href",
                info.role === "citizen" && info.citizenId
                    ? `/profile?id=${encodeURIComponent(info.citizenId)}`
                    : "/profile"
            );
        }
    }

    function setupPublicMobileDrawer() {
        const triggers = document.querySelectorAll("[data-public-menu-open]");
        if (!triggers.length) return;
        let drawer = document.getElementById("public-mobile-drawer");
        let backdrop = document.getElementById("public-drawer-backdrop");

        if (!drawer) {
            backdrop = document.createElement("div");
            backdrop.id = "public-drawer-backdrop";
            backdrop.className = "public-drawer-backdrop";
            document.body.appendChild(backdrop);

            const path = (window.location.pathname || "/").replace(/\/+$/, "") || "/";
            const chevron = `<svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"></polyline></svg>`;
            const sunIcon = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="m4.93 4.93 1.41 1.41"></path><path d="m17.66 17.66 1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="m6.34 17.66-1.41 1.41"></path><path d="m19.07 4.93-1.41 1.41"></path></svg>`;
            const moonIcon = `<svg viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>`;

            drawer = document.createElement("aside");
            drawer.id = "public-mobile-drawer";
            drawer.className = "public-drawer";
            drawer.setAttribute("aria-label", "মোবাইল মেনু");
            drawer.innerHTML = `
                <div class="public-drawer-header">
                    <a href="/" class="public-drawer-brand" aria-label="ইউনিয়ন পোর্টাল">
                        <img src="/logo.png" alt="ইউনিয়ন পোর্টাল" class="brand-logo-img">
                    </a>
                    <button type="button" class="public-drawer-close" data-public-menu-close aria-label="মেনু বন্ধ করুন">
                        <svg viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>
                <nav class="public-drawer-nav">
                    <a href="/" class="public-drawer-link${path === "/" ? " active" : ""}">হোম ${chevron}</a>
                    <a href="/voters" class="public-drawer-link${path === "/voters" || path === "/voter-list" ? " active" : ""}">ভোটার তালিকা ${chevron}</a>
                    <a href="/services" class="public-drawer-link${path === "/services" ? " active" : ""}">সেবাসমূহ ${chevron}</a>
                    <a href="/profile" class="public-drawer-link${path === "/profile" ? " active" : ""}" data-pd-auth data-pd-profile-link style="display: none;">প্রোফাইল ${chevron}</a>
                    <a href="/dashboard" class="public-drawer-link" data-pd-panel style="display: none;">ড্যাশবোর্ড ${chevron}</a>
                    <a href="/admin" class="public-drawer-link" data-pd-admin style="display: none;">অ্যাডমিন ও রোল ${chevron}</a>
                </nav>
                <div class="public-drawer-footer">
                    <div class="theme-seg-group" role="group" aria-label="থিম নির্বাচন">
                        <button type="button" class="theme-seg-btn" data-set-theme="light">${sunIcon} লাইট</button>
                        <button type="button" class="theme-seg-btn" data-set-theme="dark">${moonIcon} ডার্ক</button>
                    </div>
                    <a href="/login" class="public-drawer-auth-btn" data-pd-guest>
                        <svg viewBox="0 0 24 24"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"></path><polyline points="10 17 15 12 10 7"></polyline><line x1="15" y1="12" x2="3" y2="12"></line></svg>
                        লগইন
                    </a>
                    <button type="button" class="public-drawer-auth-btn danger" data-pd-auth style="display: none;" onclick="window.UnionUI.portalLogout()">
                        <svg viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                        লগআউট
                    </button>
                </div>
            `;
            document.body.appendChild(drawer);
            updateThemeControls(getSavedTheme());
        }

        const setOpen = (isOpen) => {
            drawer.classList.toggle("open", isOpen);
            if (backdrop) backdrop.classList.toggle("show", isOpen);
            document.documentElement.classList.toggle("modal-open", isOpen);
            document.body.classList.toggle("modal-open", isOpen);
            triggers.forEach((b) => b.setAttribute("aria-expanded", String(isOpen)));
        };

        triggers.forEach((btn) => {
            if (btn.dataset.pdBound === "true") return;
            btn.dataset.pdBound = "true";
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                setOpen(!drawer.classList.contains("open"));
            });
        });

        drawer.querySelectorAll("[data-public-menu-close]").forEach((btn) => {
            if (btn.dataset.pdCloseBound === "true") return;
            btn.dataset.pdCloseBound = "true";
            btn.addEventListener("click", () => setOpen(false));
        });

        if (backdrop && backdrop.dataset.pdBound !== "true") {
            backdrop.dataset.pdBound = "true";
            backdrop.addEventListener("click", () => setOpen(false));
        }

        drawer.querySelectorAll("a.public-drawer-link").forEach((link) => {
            if (link.dataset.pdNavBound === "true") return;
            link.dataset.pdNavBound = "true";
            link.addEventListener("click", () => setOpen(false));
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && drawer.classList.contains("open")) {
                setOpen(false);
            }
        });
    }

    function setupLinkPrefetching() {
        const prefetched = new Set();
        const maybePrefetch = (e) => {
            const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
            if (!link) return;
            const raw = link.getAttribute("href");
            if (!raw || raw.startsWith("#") || raw.startsWith("javascript:") || raw.startsWith("mailto:") || raw.startsWith("tel:")) return;
            if (link.target === "_blank" || link.hasAttribute("download")) return;
            try {
                const url = new URL(link.href, window.location.origin);
                if (url.origin !== window.location.origin) return;
                if (url.pathname === window.location.pathname && url.search === window.location.search) return;
                if (url.pathname.startsWith("/api/")) return;
                const key = url.pathname + url.search;
                if (prefetched.has(key)) return;
                prefetched.add(key);
                const el = document.createElement("link");
                el.rel = "prefetch";
                el.href = key;
                document.head.appendChild(el);
            } catch (_) {
                // ignore invalid URLs
            }
        };
        document.addEventListener("pointerenter", maybePrefetch, { capture: true, passive: true });
        document.addEventListener("touchstart", maybePrefetch, { capture: true, passive: true });
    }

    async function portalLogout() {
        clearAuth();
        try {
            if (typeof indexedDB !== "undefined") {
                indexedDB.deleteDatabase("union_citizens_cache_v1");
            }
        } catch (e) {}
        try {
            await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
        } catch (e) {
            // ignore network error on logout
        }
        window.location.href = "/login";
    }

    function setupMobileDrawer() {
        const sidebar = document.querySelector(".sidebar");
        if (!sidebar) return;
        const menuBtns = document.querySelectorAll("#mobile-menu-btn, [data-mobile-menu-open]");
        const closeBtns = document.querySelectorAll("#sidebar-close-btn, [data-sidebar-close]");
        const backdrop = document.getElementById("sidebar-backdrop");

        const setOpen = (isOpen) => {
            sidebar.classList.toggle("open", isOpen);
            if (backdrop) backdrop.classList.toggle("show", isOpen);
            menuBtns.forEach((b) => b.setAttribute("aria-expanded", String(isOpen)));
        };

        menuBtns.forEach((btn) => {
            if (btn.dataset.drawerBound === "true") return;
            btn.dataset.drawerBound = "true";
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                setOpen(!sidebar.classList.contains("open"));
            });
        });

        closeBtns.forEach((btn) => {
            if (btn.dataset.closeBound === "true") return;
            btn.dataset.closeBound = "true";
            btn.addEventListener("click", () => setOpen(false));
        });

        if (backdrop && backdrop.dataset.drawerBound !== "true") {
            backdrop.dataset.drawerBound = "true";
            backdrop.addEventListener("click", () => setOpen(false));
        }

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && sidebar.classList.contains("open")) {
                setOpen(false);
            }
        });

        sidebar.querySelectorAll("a.nav-item, button.nav-item:not(.dropdown-toggle)").forEach((item) => {
            if (item.dataset.closeOnNav === "true") return;
            item.dataset.closeOnNav = "true";
            item.addEventListener("click", () => {
                if (window.innerWidth <= 900) setOpen(false);
            });
        });
    }

    function setupSidebarProfileLink() {
        document.querySelectorAll(".sidebar .user-profile").forEach((el) => {
            if (el.dataset.profileBound === "true") return;
            el.dataset.profileBound = "true";
            el.style.cursor = "pointer";
            el.setAttribute("title", "আমার প্রোফাইল");
            el.addEventListener("click", () => {
                window.location.href = "/profile";
            });
        });
    }

    function setupMobileBottomNav(authInfo) {
        const hasSidebar = Boolean(document.querySelector(".sidebar"));
        const isPanelUser = Boolean(
            authInfo &&
            authInfo.authenticated &&
            (authInfo.role === "admin" || authInfo.role === "co_admin")
        );
        const existing = document.getElementById("mobile-bottom-nav");

        if (!hasSidebar && !isPanelUser) {
            if (existing) existing.remove();
            document.body.classList.remove("has-mobile-bottom-nav");
            return;
        }
        if (existing) return;

        const path = (window.location.pathname || "/").replace(/\/+$/, "") || "/";
        const params = new URLSearchParams(window.location.search);
        const isAddNew = path === "/citizens" && params.get("action") === "new";
        const activeKey = isAddNew
            ? "new"
            : path === "/"
                ? "home"
                : path === "/dashboard"
                    ? "dashboard"
                    : (path === "/citizens" || path === "/voters" || path === "/voter-list")
                        ? "voters"
                        : (path === "/profile" || path === "/admin")
                            ? "profile"
                            : "dashboard";

        const nav = document.createElement("nav");
        nav.id = "mobile-bottom-nav";
        nav.className = "mobile-bottom-nav";
        nav.setAttribute("aria-label", "মোবাইল নেভিগেশন");

        const items = [
            {
                key: "home",
                label: "হোম",
                href: "/",
                icon: `<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"></path><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"></path></svg>`
            },
            {
                key: "new",
                label: "নতুন নিবন্ধন",
                href: "/citizens?action=new",
                action: () => {
                    openQuickAddModal();
                    return true;
                },
                icon: `<svg viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><line x1="20" y1="8" x2="20" y2="14"></line><line x1="23" y1="11" x2="17" y2="11"></line></svg>`
            },
            {
                key: "dashboard",
                label: "ড্যাশবোর্ড",
                href: "/dashboard",
                center: true,
                icon: `<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1"></rect><rect x="14" y="3" width="7" height="5" rx="1"></rect><rect x="14" y="12" width="7" height="9" rx="1"></rect><rect x="3" y="16" width="7" height="5" rx="1"></rect></svg>`
            },
            {
                key: "voters",
                label: "ভোটার তালিকা",
                href: "/citizens",
                icon: `<svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>`
            },
            {
                key: "profile",
                label: "প্রোফাইল",
                href: "/profile",
                profile: true,
                icon: `<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"></circle><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"></path></svg>`
            }
        ];

        items.forEach((item) => {
            const el = document.createElement(item.action ? "button" : "a");
            el.className = `mobile-bottom-item${item.center ? " center-item" : ""}${activeKey === item.key ? " active" : ""}`;
            if (item.action) {
                el.type = "button";
                el.addEventListener("click", () => {
                    if (!item.action()) {
                        window.location.href = item.href;
                    }
                });
            } else {
                el.setAttribute("href", item.href);
                if (item.profile) el.setAttribute("data-profile-link", "");
            }
            if (activeKey === item.key) el.setAttribute("aria-current", "page");
            el.innerHTML = `<span class="mobile-bottom-icon">${item.icon}</span><span class="mobile-bottom-label">${item.label}</span>`;
            nav.appendChild(el);
        });

        document.body.appendChild(nav);
        document.body.classList.add("has-mobile-bottom-nav");
    }

    function syncModalScrollLock() {
        const hasOpen = Boolean(document.querySelector(".modal.show"));
        document.documentElement.classList.toggle("modal-open", hasOpen);
        document.body.classList.toggle("modal-open", hasOpen);
    }

    function setupModalScrollLock() {
        syncModalScrollLock();
        const observer = new MutationObserver(() => syncModalScrollLock());
        observer.observe(document.body, {
            subtree: true,
            attributes: true,
            attributeFilter: ["class"],
            childList: true
        });
    }

    function showGlobalToast(msg, type = "info") {
        if (typeof window.showToast === "function") {
            window.showToast(msg, type);
            return;
        }
        let wrap = document.getElementById("global-toast-wrap");
        if (!wrap) {
            wrap = document.createElement("div");
            wrap.id = "global-toast-wrap";
            wrap.className = "toast-container";
            document.body.appendChild(wrap);
        }
        const el = document.createElement("div");
        el.className = `toast ${type}`;
        el.textContent = msg;
        wrap.appendChild(el);
        setTimeout(() => el.remove(), 3500);
    }

    function ensureQuickAddModal() {
        let modal = document.getElementById("quick-add-modal");
        if (modal) return modal;

        modal = document.createElement("div");
        modal.id = "quick-add-modal";
        modal.className = "modal";
        modal.innerHTML = `
            <form id="quick-citizen-form" class="modal-content" novalidate>
                <div class="modal-header">
                    <div>
                        <h3 class="modal-title">নতুন নাগরিক নিবন্ধন</h3>
                    </div>
                    <button type="button" class="modal-close" data-qa-close aria-label="বন্ধ করুন">&times;</button>
                </div>
                <div class="modal-tabs" role="tablist">
                    <button type="button" class="modal-tab-btn active" data-qa-step="1">১. ভোটার তথ্য</button>
                    <button type="button" class="modal-tab-btn" data-qa-step="2">২. যোগাযোগ ও ঠিকানা</button>
                    <button type="button" class="modal-tab-btn" data-qa-step="3">৩. পরিচয় ও পরিবার</button>
                </div>
                <div class="modal-body">
                    <div class="modal-tab-pane active" data-qa-pane="1">
                        <div class="form-section-note">ভোটার তালিকা PDF-এর তথ্য দিয়ে সরাসরি সংরক্ষণ করতে পারেন। বাকি তথ্যগুলো ঐচ্ছিক।</div>
                        <div class="form-section-title">ভোটার এলাকা ও তালিকার ধরন</div>
                        <div class="form-grid-3">
                            <div class="form-group">
                                <label class="form-label" for="qa-voterAreaCode">ভোটার এলাকা নম্বর</label>
                                <input type="text" id="qa-voterAreaCode" class="form-control tabular-nums" placeholder="উদাঃ ০১৭৪">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-voterAreaName">ভোটার এলাকা / গ্রাম</label>
                                <input type="text" id="qa-voterAreaName" class="form-control" placeholder="উদাঃ জয়গীর ভুগলী">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-ward">ওয়ার্ড নম্বর</label>
                                <select id="qa-ward" class="form-control">
                                    <option value="১">ওয়ার্ড নং ১</option>
                                    <option value="২">ওয়ার্ড নং ২</option>
                                    <option value="৩">ওয়ার্ড নং ৩</option>
                                    <option value="৪">ওয়ার্ড নং ৪</option>
                                    <option value="৫">ওয়ার্ড নং ৫</option>
                                    <option value="৬">ওয়ার্ড নং ৬</option>
                                    <option value="৭">ওয়ার্ড নং ৭</option>
                                    <option value="৮">ওয়ার্ড নং ৮</option>
                                    <option value="৯">ওয়ার্ড নং ৯</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-section-title" style="margin-top: 1.15rem;">ভোটারের মূল তথ্যসমূহ</div>
                        <div class="form-grid-3">
                            <div class="form-group">
                                <label class="form-label" for="qa-gender">পুরুষ / মহিলা</label>
                                <select id="qa-gender" class="form-control">
                                    <option value="পুরুষ">পুরুষ</option>
                                    <option value="মহিলা">মহিলা</option>
                                    <option value="অন্যান্য">অন্যান্য</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-serialNo">ক্রমিক নং</label>
                                <input type="text" id="qa-serialNo" class="form-control tabular-nums" placeholder="উদাঃ ০০১">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-voterNo">ভোটার নম্বর</label>
                                <input type="text" id="qa-voterNo" class="form-control tabular-nums" placeholder="১২ ডিজিটের ভোটার নং">
                            </div>
                        </div>
                        <div class="form-grid" style="margin-top: 1rem;">
                            <div class="form-group">
                                <label class="form-label" for="qa-nameBn">নাম (বাংলা) <span>*</span></label>
                                <input type="text" id="qa-nameBn" class="form-control" placeholder="উদাঃ মোঃ আব্দুর রহমান">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-dob">জন্ম তারিখ</label>
                                <input type="date" id="qa-dob" class="form-control">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-fatherName">পিতার নাম</label>
                                <input type="text" id="qa-fatherName" class="form-control" placeholder="পিতার নাম লিখুন">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-motherName">মাতার নাম</label>
                                <input type="text" id="qa-motherName" class="form-control" placeholder="মাতার নাম লিখুন">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-occupation">পেশা</label>
                                <select id="qa-occupation" class="form-control">
                                    <option value="কৃষিজীবী">কৃষিজীবী</option>
                                    <option value="কৃষক">কৃষক</option>
                                    <option value="ব্যবসায়ী">ব্যবসায়ী</option>
                                    <option value="চাকুরীজীবী">চাকুরীজীবী</option>
                                    <option value="ছাত্র/ছাত্রী">ছাত্র/ছাত্রী</option>
                                    <option value="গৃহিণী">গৃহিণী</option>
                                    <option value="দিনমজুর">দিনমজুর</option>
                                    <option value="শ্রমিক">শ্রমিক</option>
                                    <option value="প্রবাসী">প্রবাসী</option>
                                    <option value="বেকার">বেকার</option>
                                    <option value="অন্যান্য">অন্যান্য</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-address">ঠিকানা</label>
                                <input type="text" id="qa-address" class="form-control" placeholder="বাড়ি/পাড়া, গ্রাম, ডাকঘর">
                            </div>
                        </div>
                    </div>
                    <div class="modal-tab-pane" data-qa-pane="2">
                        <div class="form-section-note">এই ধাপের সব তথ্য ঐচ্ছিক।</div>
                        <div class="form-grid">
                            <div class="form-group">
                                <label class="form-label" for="qa-mobile">মোবাইল নম্বর</label>
                                <input type="text" id="qa-mobile" class="form-control tabular-nums" placeholder="017XXXXXXXX" maxlength="11">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-email">ইমেইল</label>
                                <input type="email" id="qa-email" class="form-control" placeholder="example@gmail.com">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-holding">হোল্ডিং নম্বর</label>
                                <input type="text" id="qa-holding" class="form-control tabular-nums" placeholder="উদাঃ ১৪৫/ক">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-postOffice">ডাকঘর</label>
                                <input type="text" id="qa-postOffice" class="form-control" placeholder="ডাকঘরের নাম">
                            </div>
                            <div class="form-group full-width">
                                <label class="form-label" for="qa-permanentAddress">স্থায়ী ঠিকানা</label>
                                <input type="text" id="qa-permanentAddress" class="form-control" placeholder="স্থায়ী ঠিকানা">
                            </div>
                        </div>
                    </div>
                    <div class="modal-tab-pane" data-qa-pane="3">
                        <div class="form-section-note">এই ধাপের সব তথ্য ঐচ্ছিক।</div>
                        <div class="form-grid">
                            <div class="form-group">
                                <label class="form-label" for="qa-nameEn">নাম (ইংরেজি)</label>
                                <input type="text" id="qa-nameEn" class="form-control" placeholder="Md. Abdur Rahman">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-nid">এনআইডি নম্বর</label>
                                <input type="text" id="qa-nid" class="form-control tabular-nums" placeholder="জাতীয় পরিচয়পত্র নম্বর">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-birthReg">জন্ম নিবন্ধন নম্বর</label>
                                <input type="text" id="qa-birthReg" class="form-control tabular-nums" placeholder="১৭ ডিজিটের জন্ম নিবন্ধন">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-bloodGroup">রক্তের গ্রুপ</label>
                                <select id="qa-bloodGroup" class="form-control">
                                    <option value="">নির্ধারণ করুন</option>
                                    <option value="A+">A+</option><option value="A-">A-</option>
                                    <option value="B+">B+</option><option value="B-">B-</option>
                                    <option value="AB+">AB+</option><option value="AB-">AB-</option>
                                    <option value="O+">O+</option><option value="O-">O-</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-familyHead">পরিবার প্রধানের নাম</label>
                                <input type="text" id="qa-familyHead" class="form-control" placeholder="পিতার/স্বামীর নাম">
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="qa-socialWelfare">সামাজিক সুবিধা</label>
                                <select id="qa-socialWelfare" class="form-control">
                                    <option value="None">কোনো সুবিধা পান না</option>
                                    <option value="বয়স্ক ভাতা">বয়স্ক ভাতা</option>
                                    <option value="বিধবা ভাতা">বিধবা ভাতা</option>
                                    <option value="প্রতিবন্ধী ভাতা">প্রতিবন্ধী ভাতা</option>
                                    <option value="ভিজিডি (VGD)">ভিজিডি (VGD)</option>
                                    <option value="ভিজিএফ (VGF)">ভিজিএফ (VGF)</option>
                                </select>
                            </div>
                            <div class="form-group full-width">
                                <label class="form-label" for="qa-notes">মন্তব্য / নোট</label>
                                <textarea id="qa-notes" class="form-control" rows="2" placeholder="প্রয়োজনীয় নোট..."></textarea>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="modal-footer modal-footer-wizard">
                    <div class="modal-footer-buttons-row">
                        <button type="button" class="btn-primary" id="qa-btn-prev" style="display: none;">← পূর্ববর্তী</button>
                        <button type="button" class="btn-secondary" data-qa-close>বাতিল</button>
                        <button type="submit" class="btn-secondary" id="qa-btn-save-now">সরাসরি সংরক্ষণ</button>
                        <button type="button" class="btn-primary" id="qa-btn-next">পরবর্তী →</button>
                        <button type="submit" class="btn-primary" id="qa-btn-submit" style="display: none;">সংরক্ষণ করুন</button>
                    </div>
                </div>
            </form>
        `;
        document.body.appendChild(modal);

        let step = 1;
        const setStep = (nextStep) => {
            step = Math.max(1, Math.min(3, nextStep));
            modal.querySelectorAll("[data-qa-step]").forEach((b) => {
                b.classList.toggle("active", Number(b.dataset.qaStep) === step);
            });
            modal.querySelectorAll("[data-qa-pane]").forEach((p) => {
                p.classList.toggle("active", Number(p.dataset.qaPane) === step);
            });
            const prevBtn = modal.querySelector("#qa-btn-prev");
            const nextBtn = modal.querySelector("#qa-btn-next");
            const saveNowBtn = modal.querySelector("#qa-btn-save-now");
            const submitBtn = modal.querySelector("#qa-btn-submit");
            if (prevBtn) prevBtn.style.display = step > 1 ? "inline-flex" : "none";
            if (nextBtn) nextBtn.style.display = step < 3 ? "inline-flex" : "none";
            if (saveNowBtn) saveNowBtn.style.display = step < 3 ? "inline-flex" : "none";
            if (submitBtn) submitBtn.style.display = step === 3 ? "inline-flex" : "none";
            const body = modal.querySelector(".modal-body");
            if (body) body.scrollTop = 0;
        };

        modal.querySelectorAll("[data-qa-step]").forEach((b) => {
            b.addEventListener("click", () => setStep(Number(b.dataset.qaStep)));
        });
        modal.querySelector("#qa-btn-prev").addEventListener("click", () => setStep(step - 1));
        modal.querySelector("#qa-btn-next").addEventListener("click", () => {
            if (step === 1 && !modal.querySelector("#qa-nameBn").value.trim()) {
                showGlobalToast("পরবর্তী ধাপে যেতে অন্তত ভোটারের নাম (বাংলা) লিখুন।", "error");
                modal.querySelector("#qa-nameBn").focus();
                return;
            }
            setStep(step + 1);
        });

        const closeModal = () => {
            modal.classList.remove("show");
            syncModalScrollLock();
        };
        modal.querySelectorAll("[data-qa-close]").forEach((btn) => btn.addEventListener("click", closeModal));
        modal.addEventListener("click", (e) => {
            if (e.target === modal) closeModal();
        });

        modal.querySelector("#quick-citizen-form").addEventListener("submit", async (e) => {
            e.preventDefault();
            const val = (id) => (modal.querySelector(`#${id}`)?.value || "").trim();
            const nameBn = val("qa-nameBn");
            if (!nameBn) {
                showGlobalToast("অনুগ্রহ করে নাগরিকের নাম (বাংলা) লিখুন।", "error");
                setStep(1);
                modal.querySelector("#qa-nameBn").focus();
                return;
            }
            const submitBtns = modal.querySelectorAll("button[type='submit']");
            submitBtns.forEach((b) => (b.disabled = true));
            try {
                const areaName = val("qa-voterAreaName");
                const newCitizen = {
                    id: `citizen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    voterAreaCode: val("qa-voterAreaCode"),
                    voterAreaName: areaName,
                    village: areaName,
                    ward: val("qa-ward") || "১",
                    gender: val("qa-gender") || "পুরুষ",
                    serialNo: val("qa-serialNo"),
                    voterNo: val("qa-voterNo"),
                    nameBn,
                    dob: val("qa-dob"),
                    fatherName: val("qa-fatherName"),
                    motherName: val("qa-motherName"),
                    occupation: val("qa-occupation") || "কৃষিজীবী",
                    address: val("qa-address"),
                    mobile: val("qa-mobile"),
                    email: val("qa-email"),
                    holding: val("qa-holding"),
                    postOffice: val("qa-postOffice"),
                    permanentAddress: val("qa-permanentAddress"),
                    nameEn: val("qa-nameEn"),
                    nid: val("qa-nid"),
                    birthReg: val("qa-birthReg"),
                    bloodGroup: val("qa-bloodGroup"),
                    nationality: "বাংলাদেশী",
                    familyHead: val("qa-familyHead"),
                    socialWelfare: val("qa-socialWelfare") || "None",
                    notes: val("qa-notes"),
                    sourceType: "manual",
                    approved: getAuth("admin_role") === "admin"
                };
                const saveRes = await fetch("/api/citizens/upsert", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "same-origin",
                    body: JSON.stringify(newCitizen)
                });
                const saveData = await saveRes.json().catch(() => ({}));
                if (!saveRes.ok || !saveData.success) {
                    throw new Error(saveData.error || "নাগরিক সংরক্ষণ করা যায়নি।");
                }
                showGlobalToast("নতুন নাগরিক সফলভাবে সংরক্ষিত হয়েছে!", "success");
                modal.querySelector("#quick-citizen-form").reset();
                setStep(1);
                closeModal();
            } catch (err) {
                showGlobalToast(err.message || "সংরক্ষণ করতে সমস্যা হয়েছে।", "error");
            } finally {
                submitBtns.forEach((b) => (b.disabled = false));
            }
        });

        modal._setStep = setStep;
        return modal;
    }

    function openQuickAddModal() {
        if (typeof window.openAddModal === "function" && document.getElementById("citizen-form")) {
            window.openAddModal();
            return;
        }
        const modal = ensureQuickAddModal();
        const form = modal.querySelector("#quick-citizen-form");
        if (form) form.reset();
        if (typeof modal._setStep === "function") modal._setStep(1);
        modal.classList.add("show");
        syncModalScrollLock();
    }

    function interceptNewRegistrationLinks() {
        document.addEventListener("click", (e) => {
            const link = e.target.closest('a[href="/citizens?action=new"]');
            if (!link) return;
            const role = getAuth("admin_role");
            const isPanel = getAuth("admin_logged_in") === "true" && (role === "admin" || role === "co_admin");
            if (!isPanel) return;
            e.preventDefault();
            openQuickAddModal();
        });
    }

    function setupCustomizationSubmenu() {
        document.querySelectorAll('.sidebar-nav a.nav-item[href="/settings"]').forEach((link) => {
            if (link.closest('.sidebar-dropdown')) return;
            const path = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
            const params = new URLSearchParams(window.location.search);
            const activeType = path === '/cert-settings' ? (params.get('type') || 'citizenship') : '';
            const isSettingsActive = path === '/settings';
            const isGroupActive = isSettingsActive || path === '/cert-settings';
            const isAdminOnly = link.classList.contains('admin-only');

            const wrap = document.createElement('div');
            wrap.className = `sidebar-dropdown${isGroupActive ? ' open' : ''}${isAdminOnly ? ' admin-only' : ''}`;

            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.className = `nav-item dropdown-toggle${isGroupActive ? ' active' : ''}`;
            toggleBtn.setAttribute('aria-expanded', String(isGroupActive));
            toggleBtn.innerHTML = `
                <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
                <span>কাস্টমাইজেশন</span>
                <svg class="dropdown-arrow" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"></polyline></svg>
            `;

            const submenu = document.createElement('div');
            submenu.className = 'sidebar-submenu';
            const subItems = [
                { href: '/settings', label: 'সাধারণ সেটিংস', active: isSettingsActive },
                { href: '/cert-settings?type=citizenship', label: 'নাগরিকত্ব সনদ', active: activeType === 'citizenship' },
                { href: '/cert-settings?type=birth_death', label: 'মৃত্যু নিবন্ধন সনদ', active: activeType === 'birth_death' },
                { href: '/cert-settings?type=warish_character', label: 'ওয়ারিশিয়ান ও চারিত্রিক সনদ', active: activeType === 'warish_character' }
            ];
            submenu.innerHTML = subItems.map((item) => `
                <a href="${item.href}" class="nav-item${item.active ? ' active' : ''}">
                    <span class="nav-sub-dot"></span>
                    <span>${item.label}</span>
                </a>
            `).join('');

            toggleBtn.addEventListener('click', (e) => {
                e.preventDefault();
                const sb = toggleBtn.closest('.sidebar');
                if (sb && sb.classList.contains('collapsed')) {
                    window.location.href = '/cert-settings?type=citizenship';
                    return;
                }
                const nextOpen = !wrap.classList.contains('open');
                wrap.classList.toggle('open', nextOpen);
                toggleBtn.setAttribute('aria-expanded', String(nextOpen));
            });

            wrap.appendChild(toggleBtn);
            wrap.appendChild(submenu);
            link.replaceWith(wrap);
        });
    }

    document.addEventListener("DOMContentLoaded", () => {
        applyTheme(getSavedTheme());
        syncUserBadges();
        setupCustomizationSubmenu();
        setupSidebarCollapse();
        setupMobileDrawer();
        setupPublicMobileDrawer();
        setupSidebarProfileLink();
        setupMobileBottomNav();
        setupProfileMenus();
        setupTopbarSearch();
        setupThemeButtons();
        setupModalScrollLock();
        interceptNewRegistrationLinks();
        setupLinkPrefetching();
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
        openQuickAddModal,
        portalLogout
    };
})();
