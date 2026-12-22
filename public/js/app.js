// ==============================================================================
// WINDOWS TWEAKS - CLIENT APPLICATION LOGIC
// High-Speed REST Client & Real-time Canvas Latency Monitor
// ==============================================================================

// In Electron the UI loads from file:// so location.origin is "null" —
// probe the real backend instead (packaged port, page origin, fallbacks).
let API_BASE = 'http://127.0.0.1:48921';

// -----------------------------------------------------------------------------
// API TOKEN
// -----------------------------------------------------------------------------
// The backend used to serve "Access-Control-Allow-Origin: *" on every route, so
// any web page could POST to 127.0.0.1:48921 and change system settings. It now
// requires a per-process token in X-WT-Token, which only this renderer can obtain
// (via preload, from the backend's stdout). Wrapping window.fetch once covers
// every call site in this file — there are dozens, and missing one would have been
// a silent 403 rather than an obvious break.
let API_TOKEN = '';

async function fetchApiToken() {
    try {
        if (window.electronAPI && window.electronAPI.getApiToken) {
            API_TOKEN = (await window.electronAPI.getApiToken()) || '';
        }
    } catch (_) { API_TOKEN = ''; }
}

(function installTokenFetch() {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
        let url = (typeof input === 'string') ? input : (input && input.url) || '';
        if (/^(https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?|\/api)/i.test(url)) {
            if (!API_TOKEN && window.electronAPI && window.electronAPI.getApiToken) {
                try { API_TOKEN = (await window.electronAPI.getApiToken()) || ''; } catch (_) {}
            }
            const doFetch = (token) => {
                const opts = init ? { ...init } : {};
                const headers = new Headers(opts.headers || undefined);
                if (token) headers.set('X-WT-Token', token);
                opts.headers = headers;
                return nativeFetch(input, opts);
            };
            let res = await doFetch(API_TOKEN);
            // If backend restarted with new token, refresh and retry once
            if (res.status === 403 && window.electronAPI && window.electronAPI.getApiToken) {
                try {
                    API_TOKEN = (await window.electronAPI.getApiToken()) || '';
                    if (API_TOKEN) res = await doFetch(API_TOKEN);
                } catch (_) {}
            }
            return res;
        }
        return nativeFetch(input, init);
    };
})();

async function probeBase(url) {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 1500);
        const res = await fetch(`${url}/api/metrics`, { signal: ctrl.signal });
        clearTimeout(t);
        return res.ok;
    } catch (_) { return false; }
}

async function initApiBase() {
    // Token first: probeBase hits /api/metrics, which now demands it.
    await fetchApiToken();
    const candidates = [];
    try {
        if (window.electronAPI && window.electronAPI.getPort) {
            const p = await window.electronAPI.getPort();
            if (p) candidates.push(`http://127.0.0.1:${p}`);
        }
    } catch (_) {}
    if (window.location.protocol && window.location.protocol.indexOf('http') === 0) {
        candidates.push(window.location.origin);
    }
    candidates.push('http://127.0.0.1:48921', 'http://127.0.0.1:48922');
    for (const c of candidates) {
        if (await probeBase(c)) { API_BASE = c; return; }
    }
}

let pingHistory = [];
const MAX_PING_HISTORY = 40;
let pingInterval = null;
let statusInterval = null;

// Initialize on DOM Ready
document.addEventListener("DOMContentLoaded", async () => {
    initTabs();
    initCanvas();
    bindEvents();
    initBootOverlay();
    initThemeToggle();

    await initApiBase(); // find the backend before the first fetch

    initUpdaterFeed();
    initBackendRecovery();
        
    // Initial Data Fetch
    fetchSystemStatus();
    fetchNetworkStatus();
    startPingStream();
    fetchCatalog();
    refreshProfiles();
    loadPlans();

    // Poll only the visible counters. Full audits run on entry, after edits and
    // once a minute to pick up changes made by other programs.
    statusInterval = setInterval(() => {
        if (document.hidden) return;
        const overview = byId('tab-overview').classList.contains('active');
        if (sampleRun || overview) fetchSystemStatus(!!sampleRun || Date.now() - lastFullAudit < 60000);
    }, 2000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && byId('tab-overview').classList.contains('active')) fetchSystemStatus();
    });
});

// -----------------------------------------------------------------------------
// THEME WHEEL — radial theme picker (replaces the old Mono/Obsidian toggle)
// Palettes come from js/themes.js; the wheel is drawn here from that same
// list, so a new theme appears in the picker with no code in this file.
// The choice persists in localStorage and is applied before first paint by
// js/themes.js + the inline snippet in index.html (no flash of the wrong theme).
// -----------------------------------------------------------------------------
const SVG_NS = "http://www.w3.org/2000/svg";
const WHEEL_GEO = { cx: 280, cy: 280, rOut: 252, rIn: 168, gapDeg: 2.0 };

const wheelState = { built: false, open: false, index: 0, segs: [], lastFocus: null };

function wheelPoint(radius, angleDeg) {
    const a = (angleDeg - 90) * Math.PI / 180;
    return {
        x: (WHEEL_GEO.cx + radius * Math.cos(a)).toFixed(2),
        y: (WHEEL_GEO.cy + radius * Math.sin(a)).toFixed(2)
    };
}

function wheelGlow(hexColor, alpha) {
    const h = String(hexColor).replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
    return "rgba(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + alpha + ")";
}

function themeIndexOf(id) {
    const list = WTTheme.list();
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return i;
    return 0;
}

function syncThemeButton() {
    const label = document.getElementById("themeToggleLabel");
    if (label) {
        const list = WTTheme.list();
        const t = list.find((x) => x.id === WTTheme.current()) || list[0];
        label.textContent = t.name;
    }
    const btn = document.getElementById("btnThemeToggle");
    if (btn) btn.setAttribute("aria-expanded", wheelState.open ? "true" : "false");
}

function markCurrentSegment(id) {
    wheelState.segs.forEach((seg) => seg.classList.toggle("is-current", seg.dataset.themeId === id));
}

function previewTheme(index) {
    const list = WTTheme.list();
    const n = list.length;
    if (!n) return;
    wheelState.index = ((index % n) + n) % n;
    const theme = list[wheelState.index];
    wheelState.segs.forEach((seg, i) => seg.classList.toggle("is-hot", i === wheelState.index));
    const name = document.getElementById("wheelName");
    const hexEl = document.getElementById("wheelHex");
    const action = document.getElementById("wheelAction");
    const swatches = document.querySelectorAll("#wheelSwatches i");
    if (name) name.textContent = theme.name;
    if (hexEl) hexEl.textContent = theme.primary + " · " + theme.accent;
    if (action) action.textContent = theme.id === WTTheme.current() ? "Current theme" : "Click to apply";
    const center = document.querySelector(".wheel-center");
    if (center) center.style.setProperty("--wheel-glow", wheelGlow(theme.highlight, 0.26));
    if (swatches.length === 2) {
        swatches[0].style.background = theme.primary;
        swatches[1].style.background = theme.accent;
    }
}

function applyThemeById(id, announce) {
    const theme = WTTheme.apply(id);
    wheelState.index = themeIndexOf(theme.id);
    markCurrentSegment(theme.id);
    syncThemeButton();
    if (announce) showToast(theme.name + " theme applied", "info");
}

function buildThemeWheel() {
    const segsGroup = document.getElementById("wheelSegs");
    const defs = document.getElementById("wheelDefs");
    if (!segsGroup || !defs) return;
    const themes = WTTheme.list();
    const n = themes.length;
    if (!n) return;
    const ang = 360 / n;
    const half = WHEEL_GEO.gapDeg / 2;

    themes.forEach((theme, i) => {
        const a0 = i * ang + half;
        const a1 = (i + 1) * ang - half;
        const mid = i * ang + ang / 2;

        const p1 = wheelPoint(WHEEL_GEO.rOut, a0);
        const p2 = wheelPoint(WHEEL_GEO.rOut, a1);
        const p3 = wheelPoint(WHEEL_GEO.rIn, a1);
        const p4 = wheelPoint(WHEEL_GEO.rIn, a0);
        const d = "M " + p1.x + " " + p1.y +
            " A " + WHEEL_GEO.rOut + " " + WHEEL_GEO.rOut + " 0 0 1 " + p2.x + " " + p2.y +
            " L " + p3.x + " " + p3.y +
            " A " + WHEEL_GEO.rIn + " " + WHEEL_GEO.rIn + " 0 0 0 " + p4.x + " " + p4.y + " Z";

        // One gradient per wedge: the pair's dark tone at the inner edge,
        // the highlight through the body, and a lifted gloss on the outer rim
        // — the ramp that reads as depth instead of a flat crayon stroke.
        const gid = "wg-" + theme.id;
        const gi = wheelPoint(WHEEL_GEO.rIn + 8, mid);
        const go = wheelPoint(WHEEL_GEO.rOut - 6, mid);
        const gradient = document.createElementNS(SVG_NS, "linearGradient");
        gradient.setAttribute("id", gid);
        gradient.setAttribute("gradientUnits", "userSpaceOnUse");
        gradient.setAttribute("x1", gi.x); gradient.setAttribute("y1", gi.y);
        gradient.setAttribute("x2", go.x); gradient.setAttribute("y2", go.y);
        const stops = [
            [0, theme.core],
            [0.52, theme.highlight],
            [1, theme.gloss]
        ];
        stops.forEach(([offset, color]) => {
            const stop = document.createElementNS(SVG_NS, "stop");
            stop.setAttribute("offset", String(offset));
            stop.setAttribute("stop-color", color);
            gradient.appendChild(stop);
        });
        defs.appendChild(gradient);

        const seg = document.createElementNS(SVG_NS, "path");
        seg.setAttribute("d", d);
        seg.setAttribute("fill", "url(#" + gid + ")");
        // Same-paint stroke with a round join softens every corner — the
        // difference between "painted shard" and "cut glass".
        seg.setAttribute("stroke", "url(#" + gid + ")");
        seg.setAttribute("stroke-width", "2.5");
        seg.setAttribute("stroke-linejoin", "round");
        // Real translucency: the blurred app stays faintly visible through the
        // colour instead of a matte fill sitting on top of it.
        seg.setAttribute("fill-opacity", "0.78");
        seg.setAttribute("stroke-opacity", "0.85");
        seg.setAttribute("class", "wheel-seg");
        seg.dataset.themeId = theme.id;
        // Each wedge carries its own colour as a glow token so hover/hot
        // states light up in the theme's colour instead of a generic white.
        seg.style.setProperty("--seg-glow", wheelGlow(theme.highlight, 0.5));
        seg.addEventListener("mouseenter", () => previewTheme(i));
        seg.addEventListener("click", () => {
            applyThemeById(theme.id, true);
            closeThemeWheel();
        });
        segsGroup.appendChild(seg);
        wheelState.segs.push(seg);
    });
    wheelState.built = true;
    markCurrentSegment(WTTheme.current());
}

function openThemeWheel() {
    const overlay = document.getElementById("themeWheel");
    const panel = document.getElementById("wheelPanel");
    if (!overlay || !panel) return;
    if (!wheelState.built) buildThemeWheel();
    wheelState.lastFocus = document.activeElement;
    wheelState.open = true;
    previewTheme(themeIndexOf(WTTheme.current()));
    overlay.hidden = false;
    void overlay.offsetWidth;           // flush layout so the open transition runs
    overlay.classList.add("open");
    panel.focus({ preventScroll: true });
    syncThemeButton();
}

function closeThemeWheel() {
    const overlay = document.getElementById("themeWheel");
    if (!overlay || !wheelState.open) return;
    wheelState.open = false;
    overlay.classList.remove("open");
    overlay.classList.add("closing");
    window.setTimeout(() => {
        overlay.hidden = true;
        overlay.classList.remove("closing");
    }, 220);
    wheelState.segs.forEach((seg) => seg.classList.remove("is-hot"));
    if (wheelState.lastFocus && typeof wheelState.lastFocus.focus === "function") {
        wheelState.lastFocus.focus({ preventScroll: true });
    }
    syncThemeButton();
}

function initThemeToggle() {
    const btn = document.getElementById("btnThemeToggle");
    const overlay = document.getElementById("themeWheel");
    const panel = document.getElementById("wheelPanel");
    const closeBtn = document.getElementById("wheelClose");

    WTTheme.applySaved();               // re-assert the pre-paint choice
    wheelState.index = themeIndexOf(WTTheme.current());
    syncThemeButton();

    if (!btn || !overlay) return;
    btn.addEventListener("click", () => {
        if (wheelState.open) closeThemeWheel();
        else openThemeWheel();
    });
    overlay.addEventListener("click", (e) => { if (e.target === overlay) closeThemeWheel(); });
    if (closeBtn) closeBtn.addEventListener("click", closeThemeWheel);
    if (panel) {
        panel.addEventListener("keydown", (e) => {
            if (e.key === "Escape") { e.preventDefault(); closeThemeWheel(); }
            else if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); previewTheme(wheelState.index + 1); }
            else if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); previewTheme(wheelState.index - 1); }
            else if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                const theme = WTTheme.list()[wheelState.index];
                if (theme) { applyThemeById(theme.id, true); closeThemeWheel(); }
            }
        });
    }
}

// -----------------------------------------------------------------------------
// AUTO-UPDATE FEED â€” main process pushes status here (toast + terminal)
// -----------------------------------------------------------------------------
function setUpdatesButton(label, busy) {
    const btn = document.getElementById("btnCheckUpdates");
    btn.disabled = busy;
    btn.style.opacity = busy ? "0.55" : "";
    btn.title = label;
    document.getElementById("updateButtonLabel").textContent = label;
}

function initUpdaterFeed() {
    const btn = document.getElementById("btnCheckUpdates");
    if (!btn) return;
    const api = window.electronAPI;
    let readyToInstall = false;
    let lastProgress = 0;
    btn.addEventListener('click', () => {
        if (!api?.checkUpdates) {
            showToast('Update checks need the desktop app.', 'warn');
            return;
        }
        if (readyToInstall) {
            api.installUpdate();
            return;
        }
        setUpdatesButton('Checking…', true);
        api.checkUpdates();
    });
    api?.onUpdater((status, message, percent) => {
        if (status === 'checking') setUpdatesButton('Checking…', true);
        if (status === 'available') {
            lastProgress = 0;
            setUpdatesButton('Downloading…', true);
        }
        if (status === 'downloaded') readyToInstall = true;
        if (status === 'idle' || status === 'downloaded' || status === 'error' || status === 'retry') {
            setUpdatesButton(readyToInstall ? 'Restart to install' : 'Check for Updates', false);
        }
        if (status === 'progress') {
            setUpdatesButton(`Downloading ${percent}%`, true);
            if (percent - lastProgress < 20 && percent !== 100) return;
            if (percent === lastProgress) return;
            lastProgress = percent;
        }
        appendLog(`[UPDATE] ${message || status}`);
        if (status === 'progress') return; // progress lives in the terminal, not toasts
        showToast(message || status, status === 'error' ? 'error' : status === 'downloaded' || status === 'available' ? 'success' : 'info');
    });
}
// -----------------------------------------------------------------------------
// BACKEND RECOVERY FEED
// The PowerShell backend can die and be restarted under us (main.js retries a
// bounded number of times). A restarted backend always prints a NEW token and
// can land on the fallback port, so on 'ready' both are re-resolved and the
// dashboard refreshes instead of 403ing until the app is relaunched.
// -----------------------------------------------------------------------------
function initBackendRecovery() {
    if (!window.electronAPI || !window.electronAPI.onBackendStatus) return;
    window.electronAPI.onBackendStatus(async (state, message) => {
        if (!message) return;
        if (state === "ready") {
            API_TOKEN = "";
            await initApiBase();
            appendLog(`[BACKEND] ${message}`, "warn");
            showToast(message, "info");
            fetchSystemStatus();
            fetchNetworkStatus();
        } else if (state === "failed") {
            appendLog(`[BACKEND] ${message}`, "err");
            showToast(message, "error");
        } else {
            appendLog(`[BACKEND] ${message}`, "warn");
        }
    });
}
// -----------------------------------------------------------------------------
// BOOT OVERLAY — hide once live data arrives (failsafe 8s)
// -----------------------------------------------------------------------------
let bootHidden = false;
function hideBootOverlay() {
    if (bootHidden) return;
    bootHidden = true;
    const el = document.getElementById("bootOverlay");
    if (el) {
        // Settle the logo shimmer to its final static state before the fade, so the
        // sweep is never still moving behind the fade-out. The animation already
        // has a finite iteration count, but that only bounds it in time - this
        // makes the end state explicit rather than dependent on when we get here.
        el.classList.add("boot-settled");
        el.classList.add("hidden");
        setTimeout(() => el.remove(), 600);
    }
}
function initBootOverlay() {
    const lines = ["Connecting to Windows…", "Reading hardware details…", "Loading settings…"];
    let i = 0;
    const el = document.getElementById("bootStatus");
    const rot = setInterval(() => {
        if (bootHidden || !el) { clearInterval(rot); return; }
        i = (i + 1) % lines.length;
        el.textContent = lines[i];
    }, 1400);
    setTimeout(hideBootOverlay, 8000); // failsafe: never trap the user
}

// -----------------------------------------------------------------------------
// TAB NAVIGATION
// -----------------------------------------------------------------------------
function initTabs() {
    const tabs = document.querySelectorAll(".nav-tab");
    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
            
            tab.classList.add("active");
            const targetId = tab.getAttribute("data-tab");
            const pane = document.getElementById(targetId);
            if (pane) pane.classList.add("active");

            document.querySelector('.main-container').scrollTop = 0;
            tabs.forEach(entry => entry.setAttribute('aria-current', entry === tab ? 'page' : 'false'));
            if (targetId === 'tab-overview') {
                resizeCanvas();
                loadPlans();
                refreshProfiles();
                fetchSystemStatus();
            }
            if (['tab-system','tab-network','tab-advanced','tab-routing'].includes(targetId) && Date.now() - lastFullAudit > 20000) fetchSystemStatus();
            if (targetId === 'tab-services') fetchServices();
            if (targetId === 'tab-startup') fetchStartupApps();
            if (targetId === 'tab-processes') {
                fetchProcesses();
                fetchTasks();
            }
            if (targetId === 'tab-network') {
                loadBindings();
                fetchNetworkStatus();
            }
            const catalogs = {
                'tab-advanced': ['performance', 'advGroups'],
                'tab-routing': ['all', 'gamingGroups'],
                'tab-network': ['cat:Network', 'networkGroups']
            };
            if (catalogs[targetId]) {
                [catalogFilter, catalogHostId] = catalogs[targetId];
                renderCatalog();
                if (!cachedCatalogList.length) fetchCatalog();
            }
        });
    });
}

// -----------------------------------------------------------------------------
// TOAST NOTIFICATIONS
// -----------------------------------------------------------------------------
// Human requirements (2026-10-02): each toast lives at most ONE SECOND, fades in
// and out, is click-through, and must not pile up when many toggles fire at once.
//
// Measured before this change: appendChild was unbounded, the dwell was 3800ms,
// the fade was scheduled at 300ms, and .toast set pointer-events:auto which
// re-armed hit-testing on top of the container's pointer-events:none - that last
// one is why a toast could sit over a control and swallow the click.
//
// The cap is the fix for stacking, not a debounce. Debouncing would drop toasts
// the user asked for; capping keeps the newest MAX_TOASTS and lets the overflow
// age out on its own timer. A duplicate guard collapses an identical repeat
// within a short window, so toggling one tweak ten times yields one toast.
const TOAST_MAX_MS = 1000;   // hard ceiling on total lifetime, per the human
const TOAST_FADE_MS = 220;   // fade-out, inside that 1000ms budget
const TOAST_MAX_VISIBLE = 3; // never more than this on screen
const TOAST_DEDUPE_MS = 700; // same message inside this window refreshes, not duplicates

const TOAST_STATE = { nodes: [], recent: new Map() };

function showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) return;
    const text = String(message);

    // Collapse an identical repeat inside the dedupe window.
    const lastSeen = TOAST_STATE.recent.get(text);
    const now = Date.now();
    if (lastSeen !== undefined && now - lastSeen < TOAST_DEDUPE_MS) return;
    TOAST_STATE.recent.set(text, now);
    if (TOAST_STATE.recent.size > 40) {
        // Keep the map from growing without bound over a long session.
        for (const [k, t] of TOAST_STATE.recent) {
            if (now - t > TOAST_DEDUPE_MS * 4) TOAST_STATE.recent.delete(k);
        }
    }

    const toast = document.createElement("div");
    toast.className = "toast";

    // Icon colours come from CSS custom properties so they follow the active
    // theme; the inline fallbacks only apply if the vars are missing.
    const infoC = "var(--accent-cyan, #ffffff)";
    const okC = "var(--accent-emerald, #ffffff)";
    const errC = "var(--text-muted, #8e8e93)";
    const warnC = "var(--accent-amber, #c7c7cc)";

    let icon = `<span class="pulse-dot" style="color:${infoC};"></span>`;
    if (type === "success") icon = `<span class="pulse-dot" style="color:${okC};"></span>`;
    if (type === "error") icon = `<span class="pulse-dot" style="color:${errC};"></span>`;
    if (type === "warn") icon = `<span class="pulse-dot" style="color:${warnC};"></span>`;

    toast.innerHTML = `${icon} <span></span>`;
    // textContent, not innerHTML for the message: it is interpolated from tweak
    // ids and labels, and this is the one place a stray < or & would become
    // markup. The icon above is our own literal, so it stays in innerHTML.
    toast.lastElementChild.textContent = text;
    container.appendChild(toast);
    TOAST_STATE.nodes.push(toast);

    // Fade out inside the budget, then remove. Total lifetime is
    // TOAST_MAX_MS; the fade runs in the last TOAST_FADE_MS of it.
    setTimeout(() => {
        toast.classList.add("toast--out");
        setTimeout(() => {
            toast.remove();
            const i = TOAST_STATE.nodes.indexOf(toast);
            if (i !== -1) TOAST_STATE.nodes.splice(i, 1);
        }, TOAST_FADE_MS);
    }, Math.max(0, TOAST_MAX_MS - TOAST_FADE_MS));

    // Hard ceiling on how many can be visible at once. Oldest goes first.
    while (TOAST_STATE.nodes.length > TOAST_MAX_VISIBLE) {
        const oldest = TOAST_STATE.nodes[0];
        TOAST_STATE.nodes.shift();
        oldest.classList.add("toast--out");
        setTimeout(() => oldest.remove(), TOAST_FADE_MS);
    }
}

// -----------------------------------------------------------------------------
// LOG TERMINAL
// -----------------------------------------------------------------------------
// Severity table for the bracketed status tokens server.ps1 emits. The list was
// derived by counting tokens in server.ps1, not by guessing: [OK] x25, [FAIL]
// x12, [PARTIAL] x2, [SKIP] x2, [WARN] x2. [ERR] is emitted by the frontend.
//
// The old chain of `if (text.includes(...))` statements only knew [OK], [WARN]
// and [ERR], so [FAIL], [PARTIAL] and [SKIP] fell through to log-entry-info -
// dim grey, the least prominent style in the terminal. A failed read-back was
// rendered as less important than a passing one.
//
// It also had a second bug the same test caught: the chain was last-wins, not
// worst-wins, so a line reading "[OK] applied [FAIL] one value" rendered green.
// Severity is now resolved by rank, so the worst token on the line decides.
const LOG_SEVERITY = [
    { token: "[ERR]", rank: 6, cls: "log-entry-err" },
    { token: "[FAIL]", rank: 5, cls: "log-entry-fail" },
    { token: "[PARTIAL]", rank: 4, cls: "log-entry-partial" },
    { token: "[WARN]", rank: 3, cls: "log-entry-warn" },
    { token: "[SKIP]", rank: 2, cls: "log-entry-skip" },
    { token: "[OK]", rank: 1, cls: "log-entry-ok" },
];

// Callers that pass an explicit type with no token in the text (cache-flush
// notes, fetch failures) still get the class they always did.
const LOG_TYPE_CLASS = {
    ok: "log-entry-ok",
    warn: "log-entry-warn",
    err: "log-entry-err",
    info: "log-entry-info",
};

function classifyLogLine(text, type) {
    let best = null;
    for (const entry of LOG_SEVERITY) {
        if (text.includes(entry.token) && (!best || entry.rank > best.rank)) {
            best = entry;
        }
    }
    // A token in the text is stronger evidence than the caller's default type,
    // but an explicit non-default type still wins when the text has no token.
    if (best) return best.cls;
    return LOG_TYPE_CLASS[type] || "log-entry-info";
}

function appendLog(text, type = "info") {
    const term = document.getElementById("terminalLog");
    const time = new Date().toLocaleTimeString();
    const prefixClass = classifyLogLine(text, type);

    const line = document.createElement("div");
    line.className = prefixClass;
    line.textContent = `[${time}] ${text}`;
    term.appendChild(line);
    term.scrollTop = term.scrollHeight;
}

// -----------------------------------------------------------------------------
// SYSTEM STATUS AUDIT
// -----------------------------------------------------------------------------
let statusPending = false;
let lastFullAudit = 0;
let refreshRequested = false;
async function fetchSystemStatus(light = false) {
    if (statusPending) {
        if (!light) refreshRequested = true;
        return;
    }
    statusPending = true;
    try {
        const res = await fetch(API_BASE + (light ? '/api/metrics' : '/api/status'));
        if (!res.ok) throw new Error("Status unavailable");
        const data = await res.json();
        recordMetrics(data);
        hideBootOverlay();

        if (!light) {
            lastFullAudit = Date.now();
            // Hardware Specs Header. A failed query renders "Unavailable" instead of leaving
            // "Detecting..." up forever as though it were still working, and the GPU refresh
            // rate is omitted when WMI does not report one - this used to print the
            // placeholder "60Hz" for every GPU without a rate (iGPU, virtual adapter).
            if (data.cpu) document.getElementById("specCpu").textContent = data.cpu;
            else document.getElementById("specCpu").textContent = "Unavailable";
            if (data.gpus && data.gpus.length > 0) {
                const gpu = data.gpus[0];
                document.getElementById("specGpu").textContent = gpu.RefreshRate ? `${gpu.Name} (${gpu.RefreshRate})` : gpu.Name;
            } else {
                document.getElementById("specGpu").textContent = "Unavailable";
            }
            if (data.os) document.getElementById("specOs").textContent = data.os;
            else document.getElementById("specOs").textContent = "Unavailable";

        }
        // Metric Tiles. null now means "the machine did not answer" and renders as a dash.
        // Three falsy-zero bugs lived in this block: `data.cpuLoad || 4` turned a genuine
        // 0% reading into 4% (and Math.max(5, ...) then drew it as a 5% bar, so an idle
        // CPU never showed as idle), `data.ram.speed || 6000` did the same to the memory
        // clock, and `if (data.processCount)` silently skipped a count of zero.
        const numOrNull = (v) => (typeof v === "number" && isFinite(v) ? v : null);

        const cpuLoad = numOrNull(data.cpuLoad);
        document.getElementById("valCpu").textContent = cpuLoad === null ? "\u2014" : cpuLoad;

        if (data.ram) {
            const ram = data.ram;
            const ramUsed = numOrNull(ram.used);
            const ramTotal = numOrNull(ram.total);
            const ramSpeed = numOrNull(ram.speed);
            const ramSticks = numOrNull(ram.sticks);
            document.getElementById("valRam").textContent = ramUsed === null ? "\u2014" : ramUsed;
            document.getElementById("valRamTotal").textContent = ramTotal === null ? "/ \u2014 GB" : `/ ${ramTotal} GB`;
            if (!light) document.getElementById("valRamSpeed").textContent =
                (ramSpeed === null ? "\u2014 MT/s" : `${ramSpeed} MT/s`) + (ramSticks ? ` (${ramSticks} modules)` : "");
        }

        const procCount = numOrNull(data.processCount);
        if (procCount !== null) {
            document.getElementById("valProcesses").textContent = procCount;
        }

        // Quick Audit Checklist + live switch state (skip re-render if unchanged)
        if (data.tweaks) {
            lastTweaks = data.tweaks;
            for (const item of cachedCatalogList) {
                if (typeof data.tweaks[item.id] === "boolean") {
                    item.active = lastCatalog[item.id] = data.tweaks[item.id];
                }
            }
            const auditJson = JSON.stringify(data.tweaks);
            if (auditJson !== lastAuditJson) {
                lastAuditJson = auditJson;
                renderQuickAudit(data.tweaks);
            }
            syncSwitches();
            updateBadge("badgeHagsOverall", data.tweaks.hags, "HAGS Active", "HAGS Off");

            const nvRow = document.getElementById("tweakRowNvidia");
            if (nvRow) nvRow.style.display = data.tweaks.nvidiaAvailable ? "" : "none";
        }

    } catch (e) {
        byId("engineState").textContent = "Disconnected";
        byId("engineState").classList.remove("online");
        console.error("fetchSystemStatus error", e);
    } finally {
        statusPending = false;
        if (refreshRequested) {
            refreshRequested = false;
            fetchSystemStatus();
        }
    }
}

function renderQuickAudit(tweaks) {
    if (!tweaks) return;
    const container = document.getElementById("quickAuditList");
    if (!container) return;

    const items = [
        { id: 'gameMode', label: 'Game Mode', active: tweaks.gameMode, desc: 'Let Windows prioritize a running game.' },
        { id: 'transparency', label: 'Reduce transparency', active: tweaks.transparencyOff, desc: 'Use opaque backgrounds in the Windows shell.' },
        { id: 'mousePrecision', label: 'Disable mouse acceleration', active: tweaks.precisionOff, desc: 'Use a consistent pointer response.' },
        { id: 'menuDelay', label: 'Open menus instantly', active: tweaks.menuFast, desc: 'Remove the delay before submenus appear.' }
    ];

    container.innerHTML = items.map(item => `
        <div class="tweak-item" style="padding:10px 14px;">
            <div class="tweak-left">
                <div class="tweak-name" style="font-size:0.8rem;">
                    ${item.label}
                </div>
                <div class="tweak-desc" style="font-size:0.7rem;">${item.desc}</div>
            </div>
            <label class="switch">
                <input type="checkbox" aria-label="${item.label}" data-tweak="${item.id}" ${item.active ? 'checked' : ''}>
                <span class="slider"></span>
            </label>
        </div>
    `).join("");
}

// -----------------------------------------------------------------------------
// TOGGLE SWITCHES — live system state, flippable both ways
// -----------------------------------------------------------------------------
let lastTweaks = null;
let lastTcp = null;
let lastAuditJson = "";
let lastCatalog = {};
let cachedCatalogList = [];
let cachedStartupApps = [];

function escapeHtml(str) {
// `if (!str) return ""` treated 0 as falsy, so any numeric zero rendered as an
// empty string. That silently produced <option value=""> for the many catalog
// values that are legitimately 0, and the select could never be set to them.
if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function tweakState(id) {
    if (id === "tcpNoDelay") return !!(lastTcp && lastTcp.tcpNoDelay);
    if (id === "tcpAckFreq") return !!(lastTcp && lastTcp.tcpAckFrequency);
    if (id === "rss") return !!(lastTcp && lastTcp.rss);
    if (id === "qosLimit") return !!(lastTcp && lastTcp.qosLimit);
    if (id === "tcpPorts") return !!(lastTcp && lastTcp.tcpPorts);
    if (lastTweaks) {
        switch (id) {
            case "hags": return !!lastTweaks.hags;
            case "gameOpt": return !!lastTweaks.gameOptimizations;
            case "dynamicTick": return !!lastTweaks.dynamicTickDisabled;
            case "platformTick": return !!lastTweaks.platformTick;
            case "kernelRamLock": return !!lastTweaks.kernelRamLock;
            case "netThrottle": return !!lastTweaks.networkThrottlingDisabled;
            case "gameDvr": return !!lastTweaks.gameDvrDisabled;
            case "deliveryOpt": return !!lastTweaks.deliveryOptimizationDisabled;
            case "powerPlan": return !!lastTweaks.ultimatePowerPlan;
            case "gameMode": return !!lastTweaks.gameMode;
            case "transparency": return !!lastTweaks.transparencyOff;
            case "menuDelay": return !!lastTweaks.menuFast;
            case "mousePrecision": return !!lastTweaks.precisionOff;
            case "memCompression": return !!lastTweaks.memDecompressed;
            case "cpuBoost": return !!lastTweaks.cpuBoost;
            case "nvidiaRid": return !!lastTweaks.nvidiaRid;
            case "hibernate": return !!lastTweaks.hibernate;
            case "netbios": return !!lastTweaks.netbios;
            case "teredo": return !!lastTweaks.teredo;
            case "isatap": return !!lastTweaks.isatap;
            case "sixtofour": return !!lastTweaks.sixtofour;
        }
    }
    return !!lastCatalog[id];
}

// Sync every static switch (network/system tabs) to the real probed state
// A row is either a boolean toggle or, when the server marks it type="enum", a
// dropdown. The server sends the current value plus an options list, so nothing
// here is hardcoded.
//
// The "Windows default" sentinel is the STRING "unset", not a number. It used to
// be -1, which is wrong: GPUPriority and Taskscheduler use the signed SFIO scale
// where negative is the elevated end (-2 Critical, -1 High, 0 Normal, 1 Low,
// 2 Idle). Treating -1 as "unset" made High unreachable - selecting it deleted
// the value - and the dropdown then had to label 2 as "High", which Windows reads
// as Idle. Values are therefore compared as STRINGS throughout, and 0 is kept
// distinct from "no value".
const UNSET = "unset";
function enumControlHtml(t) {
    const cur = (t.value === null || t.value === undefined) ? UNSET : String(t.value);
    const list = t.options || [];
    // A <select> with no matching option renders its FIRST option as selected, so a
    // registry value that is not one of the presets was displayed as though it were
    // the first preset. The app can only ever write a preset,
    // so a non-preset value is Windows' own and saying so is the honest thing - it is also the difference between "did my choice apply?" and a wrong
    // answer either way.
    const matches = list.some(o => String(o.v) === cur);
    const extra = matches ? "" : (cur === UNSET
        ? `<option value="" selected disabled>No value set (Windows default)</option>`
        : `<option value="${escapeHtml(cur)}" selected>Windows value: ${escapeHtml(cur)} - not a preset</option>`);
    const opts = extra + list.map(o =>
        `<option value="${escapeHtml(o.v)}"${String(o.v) === cur ? " selected" : ""}>${escapeHtml(o.l)}</option>`
    ).join("");

    return `<div style="display:flex; flex-direction:column; align-items:flex-end; gap:5px; flex-shrink:0;">
        <select data-enum-tweak="${escapeHtml(t.id)}" title="Choose a value">${opts}</select>
            </div>`;
}

async function setEnumTweak(id, value) {
    const entry = (cachedCatalogList || []).find(t => t.id === id);
    const name = entry ? entry.label : id;
    const chosen = entry ? ((entry.options || []).find(o => String(o.v) === String(value)) || {}).l : value;
    const isDefault = String(value) === UNSET;
    showToast(`${name} -> ${chosen}`, "info");
    appendLog(`[TWEAK] ${name} = ${chosen}${isDefault ? " (removes the value, Windows default)" : ""}...`);
    // MMCSS has textual values too - "Scheduling Category" is literally the
    // string High/Medium/Low. Number("High") is NaN, so anything non-numeric has
    // to be sent as text. The "unset" sentinel must survive as a string too:
    // JSON.stringify turns NaN into null, and a null also means "delete", which
    // would hide the very distinction the sentinel exists to make.
    const numeric = Number(value);
    const payloadValue = (!isNaN(numeric) && String(value).trim() !== "") ? numeric : String(value);
    // Declared out here, not inside the try. `const data` inside the block made the
    // reconcile below - which runs after the try - throw "data is not defined" on
    // EVERY successful change, so the dropdown snapped back and logged an unhandled
    // rejection even though the registry write had already landed.
    let data = null;
    try {
        const res = await fetch(`${API_BASE}/api/tweak/set`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id, value: payloadValue })
        });
        data = await res.json();
        if (data.success) {
            appendLog(`[OK] ${name} set to ${chosen}.${data.reboot ? " Reboot recommended." : ""}`);
            showToast(`${name}: ${chosen}`, "success");
        } else {
            appendLog(`[ERR] ${name} failed: ${data.error || "unknown error"}`, "err");
            showToast(data.error || `${name} failed`, "error");
        }
    } catch (e) {
        appendLog(`[ERR] ${name} failed: ${e.message}`, "err");
        showToast(`${name} failed`, "error");
        fetchCatalog();
    }
    // On success, do NOT refetch. fetchCatalog() re-renders the whole tab by
    // replacing host.innerHTML, which destroys and rebuilds every row - that is
    // what made the screen flicker, and what made the select appear to snap back
    // to its previous value mid-change. The server already returned the value it
    // actually wrote, so reconcile against that instead: patch the cached entry
    // and the control's own value. Only a failure refetches, because that is the
    // one case where the server contradicts what is on screen.
    if (data && data.success) {
        const applied = (data.value === null || data.value === undefined) ? UNSET : String(data.value);
        const cached = (cachedCatalogList || []).find(t => t.id === id);
        if (cached) cached.value = applied;
        const sel = document.querySelector(`select[data-enum-tweak="${id}"]`);
        if (sel) sel.value = String(applied);
    }
}
function syncSwitches() {
    document.querySelectorAll('input[data-tweak]').forEach(el => {

        el.checked = tweakState(el.getAttribute('data-tweak'));
    });
    syncBundles();
}

// Human-readable name for a tweak. Tweak labels are imperative ("Disable X",
// "Remove Y", "Add Z"), so the switch being ON means that action is being
// APPLIED. The old code showed a generic "Enabling <id>" with the raw id
// (vbsOff), which contradicted the label and told the user nothing.
const STATIC_TWEAK_LABELS = {
    hags: "Hardware-Accelerated GPU Scheduling",
    gameOpt: "Windowed Game Flip Optimizations",
    dynamicTick: "Disable Dynamic Ticks",
    platformTick: "Enforce Platform Timer",
    kernelRamLock: "Lock Kernel in Physical RAM",
    netThrottle: "Disable Network Throttling",
    gameDvr: "Disable GameDVR Background Capture",
    deliveryOpt: "Block Delivery Optimization P2P",
    powerPlan: "High Performance Power Scheme",
    gameMode: "Windows Game Mode",
    transparency: "Disable Window Transparency",
    menuDelay: "Instant Menus",
    mousePrecision: "Disable Pointer Precision",
    memCompression: "Disable Memory Compression",
    cpuBoost: "Lock CPU to Max Frequency",
    nvidiaRid: "NVIDIA Ultra-Low-Latency Flag",
    tcpNoDelay: "Disable Nagle's Algorithm (TCPNoDelay)",
    tcpAckFreq: "Disable Delayed ACKs",
    rss: "Receive Side Scaling (RSS)",
    qosLimit: "Remove QoS Reserved Bandwidth",
    tcpPorts: "Expand Ephemeral Ports + Fast Recycle",
    hibernate: "Disable Hibernation",
    netbios: "Disable NetBIOS",
    teredo: "Disable Teredo Tunneling",
    isatap: "Disable ISATAP",
    sixtofour: "Disable 6to4 Tunneling"
};
function tweakName(id) {
    if (STATIC_TWEAK_LABELS[id]) return STATIC_TWEAK_LABELS[id];
    const row = (cachedCatalogList || []).find(t => t.id === id);
    return (row && row.label) ? row.label : id;
}

async function setTweak(id, enabled) {
    const name = tweakName(id);
    const entry = cachedCatalogList.find(t => t.id === id);
    if (enabled && entry?.advanced && entry.caution && !confirm(name + "\n\n" + entry.caution + "\n\nApply this change?")) {
        syncSwitches();
        return;
    }
    showToast(enabled ? `Applying: ${name}` : `Restoring default: ${name}`, "info");
    appendLog(`[TWEAK] ${name} \u2192 ${enabled ? 'APPLYING' : 'RESTORING WINDOWS DEFAULT'}...`);
    // Optimistic update so the switch doesn't flicker back
    const TWEAK_MAP = {
        hags: 'hags', gameOpt: 'gameOptimizations', dynamicTick: 'dynamicTickDisabled',
        platformTick: 'platformTick', kernelRamLock: 'kernelRamLock',
        netThrottle: 'networkThrottlingDisabled', gameDvr: 'gameDvrDisabled',
        deliveryOpt: 'deliveryOptimizationDisabled', powerPlan: 'ultimatePowerPlan',
        gameMode: 'gameMode', transparency: 'transparencyOff', menuDelay: 'menuFast',
        mousePrecision: 'precisionOff', memCompression: 'memDecompressed',
        cpuBoost: 'cpuBoost', nvidiaRid: 'nvidiaRid', hibernate: 'hibernate',
        netbios: 'netbios', teredo: 'teredo', isatap: 'isatap', sixtofour: 'sixtofour'
    };
    const TCP_MAP = {
        tcpNoDelay: 'tcpNoDelay',
        tcpAckFreq: 'tcpAckFrequency',
        rss: 'rss',
        qosLimit: 'qosLimit',
        tcpPorts: 'tcpPorts'
    };
    lastCatalog[id] = !!enabled;
    const cachedEntry = (cachedCatalogList || []).find(t => t.id === id);
    if (cachedEntry) cachedEntry.active = !!enabled;
    if (lastTweaks && TWEAK_MAP[id]) lastTweaks[TWEAK_MAP[id]] = !!enabled;
    if (lastTcp && TCP_MAP[id]) lastTcp[TCP_MAP[id]] = !!enabled;
    syncSwitches();
    try {
        const postHeaders = { "Content-Type": "application/json" };
        if (API_TOKEN) postHeaders["X-WT-Token"] = API_TOKEN;
        const res = await fetch(`${API_BASE}/api/tweak/set`, {
            method: "POST",
            headers: postHeaders,
            body: JSON.stringify({ id, enabled })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] ${name} ${enabled ? 'applied' : 'restored to Windows default'}.${data.reboot ? ' Reboot recommended.' : ''}`, "ok");
            showToast(enabled ? `Applied: ${name}${data.reboot ? ' (reboot)' : ''}` : `Restored: ${name}`, "success");
            if (id === "powerPlan") loadPlans();
            if (byId("stateFilter").value && catalogHostId === "gamingGroups") renderCatalog();
            if (id === 'hags' && lastTweaks) updateBadge('badgeHagsOverall', enabled, 'HAGS Active', 'HAGS Off');
        } else {
            appendLog(`[ERR] ${data.error || 'tweak failed'}`, "err");
            showToast(data.error || "Tweak failed", "error");
            // Revert optimistic update
            lastCatalog[id] = !enabled;
            if (lastTweaks && TWEAK_MAP[id]) lastTweaks[TWEAK_MAP[id]] = !enabled;
            if (lastTcp && TCP_MAP[id]) lastTcp[TCP_MAP[id]] = !enabled;
            syncSwitches();
            fetchSystemStatus();
            fetchCatalog();
        }
    } catch (e) {
        appendLog(`[ERR] Tweak ${id} failed: ${e.message}`, "err");
        showToast(`Tweak failed: ${e.message}`, "error");
        lastCatalog[id] = !enabled;
        if (lastTweaks && TWEAK_MAP[id]) lastTweaks[TWEAK_MAP[id]] = !enabled;
        if (lastTcp && TCP_MAP[id]) lastTcp[TCP_MAP[id]] = !enabled;
        syncSwitches();
        fetchSystemStatus();
        fetchCatalog();
    }
}

// -----------------------------------------------------------------------------
// ADVANCED CATALOG — 50+ data-driven tweaks rendered from the backend
// -----------------------------------------------------------------------------
// "performance" = only entries with a real, audited performance mechanism (the
// Performance Tweaks tab). "all" = every catalog entry grouped by category.
let catalogFilter = "performance";
let catalogHostId = "advGroups";

// Is this tweak's feature backed by a cloud service?
//
// The badge used to be keyed on `c === "AI Features"`, i.e. on the tweak's
// CATEGORY, which is the wrong axis twice over. It was false for members of that
// same category - aiStudioEffects runs on the local NPU, aiBingSearch forces the
// local index (its desc says "No query ever leaves the machine"), and
// aiDataAnalysis is on-device - and it missed genuinely cloud-backed features
// filed elsewhere, e.g. copilotPolicy under Gaming and oneDriveSync under Updates.
//
// Keyed on tweak id, so this needs no server.ps1 change and stays out of the
// dispatcher and the RegTweaks zones.
//
// A first attempt derived this by keyword-matching desc/caution prose. It was run
// against the real 88-entry catalog and rejected, because matching prose cannot
// tell "this needs a cloud service" from "this stops needing one":
//   - copilotPolicy: desc is "Turns off the Copilot assistant and its background
//     hooks." No cloud wording anywhere, yet unambiguously cloud-backed.
//   - aiBingSearch: desc says results "stop waiting on a web round-trip", so a
//     naive /web/ match flags the one tweak whose entire point is that no query
//     ever leaves the machine.
// A curated list is auditable and cannot invert like that. Each entry carries its
// own reason, so a reviewer can check the claim instead of trusting a regex.
// An entry mapped to null is a deliberate, documented non-cloud decision.
const CLOUD_BACKED = {
    copilotPolicy:       "Copilot is a cloud service with no offline mode",
    bingSearch:          "Bing answers in the Start box are fetched from Microsoft",
    aiBingSearch:        "Bing answers in the Start box are fetched from Microsoft",
    aiSearchWeb:         "web results in search are fetched from Microsoft",
    aiCopilotApp:        "Copilot is a cloud service with no offline mode",
    aiCopilotTips:       "Copilot prompts are served by the Copilot service",
    aiCortana:           "Cortana's answer and voice pipeline is server-side",
    aiOfficeCopilot:     "Copilot in Microsoft 365 runs server-side",
    aiTeamsChat:         "Teams chat payloads are downloaded from Microsoft",
    aiEdgeFeatures:      "Copilot sidebar and page summary are server-side",
    oneDriveSync:        "your files are stored on Microsoft's servers",
    activityFeed:        "activity history is uploaded to your Microsoft account",
    adId:                "advertising ID is resolved by Microsoft's ad services",
    tailoredExp:         "tailored experiences are computed from uploaded diagnostics",
    allowTelemetry:      "diagnostic data is uploaded to Microsoft",
    diagLogs:            "extended diagnostic logs are gathered and sent to Microsoft",
    inputPersonalization: "typed words and clipboard history are sent to Microsoft",
    ipv6Tunnels:         "Teredo/ISATAP/6to4 relay IPv6 through public relays",
    nssiProbeOff:        "Windows polls a Microsoft endpoint to decide online status",
    // Deliberately NOT cloud-backed, mapped to null so the decision is visible
    // rather than an omission. These are the ones the old category-wide badge got
    // wrong, so they are the ones most likely to be "corrected" back by mistake:
    aiDataAnalysis:      null, // on-device analysis pipeline
    aiClickToDo:         null, // its own caution says on-device models
    aiStudioEffects:     null, // runs on the local NPU
};

// Excluded with reasons, so a later reader does not read the gap as an oversight:
//   deliveryOptOff   P2P payload exchange between PCs, not a Microsoft cloud service
//   remoteAssist     inbound only - nothing leaves this machine
//   consumerFeatures, lockAds, searchHighlights   ad content, no service dependency
//   contentDelivery  ad/telemetry toggles already covered by the entries above

function cloudReason(t) {
    if (!t || !t.id) return null;
    return Object.prototype.hasOwnProperty.call(CLOUD_BACKED, t.id)
        ? CLOUD_BACKED[t.id]
        : null;
}

function isCloudDependent(t) {
    return cloudReason(t) !== null;
}

// One switch or dropdown row.
function catalogRowHtml(t) {
    return `<div class="tweak-item${t.advanced ? ' is-advanced' : ''}">
                        <div class="tweak-left">
                            <div class="tweak-name">${escapeHtml(t.label)}${t.advanced ? ' <span class="badge badge-warning" title="Real performance effect - read the guidance, some trade security or battery">PERF</span>' : ''}${isCloudDependent(t) ? ` <span class="badge badge-neutral" title="${escapeHtml(cloudReason(t))}">cloud</span>` : ''}${t.reboot ? ' <span class="badge badge-neutral" title="Needs reboot">↻</span>' : ''}${t.needsVerify ? ' <span class="badge badge-danger" title="Registry value not independently verified">unverified</span>' : ''}</div>
                            <div class="tweak-desc">${escapeHtml(t.desc)}</div>
                            ${t.caution ? `<div class="tweak-caution"><span class="tweak-caution-tag">${t.advanced ? 'Before you enable' : 'Note'}</span> ${escapeHtml(t.caution)}</div>` : ''}
                        </div>
                        ${t.type === "enum" ? enumControlHtml(t) : `<label class="switch">
                            <input type="checkbox" aria-label="${escapeHtml(t.label)}" data-tweak="${escapeHtml(t.id)}" ${t.active ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>`}
                    </div>`;
}

// Settings that belong to a bundle render inside one card, at the position of the
// bundle's first member. Search and filters narrow the members, never the switch.
function renderCatalogRows(items) {
    const drawn = new Set();
    return items.map(t => {
        if (!t.bundle) return catalogRowHtml(t);
        if (drawn.has(t.bundle)) return "";
        drawn.add(t.bundle);
        const b = CATALOG_BUNDLES.find(x => x.id === t.bundle);
        return `
        <div class="tweak-item tweak-bundle">
            <div class="tweak-left">
                <div class="tweak-name">${escapeHtml(b.label)}</div>
                <div class="tweak-desc">${escapeHtml(b.desc)}</div>
                ${b.caution ? `<div class="tweak-caution"><span class="tweak-caution-tag">Note</span> ${escapeHtml(b.caution)}</div>` : ""}
            </div>
            <label class="switch">
                <input type="checkbox" aria-label="${escapeHtml(b.label)}" data-bundle="${b.id}">
                <span class="slider"></span>
            </label>
            <details class="bundle-parts" data-open-key="bundle:${b.id}"${catalogOpen.has("bundle:" + b.id) ? " open" : ""}>
                <summary>Choose one by one (<span data-bundle-count="${b.id}"></span>)</summary>
                <div class="tweak-list">${items.filter(x => x.bundle === b.id).map(catalogRowHtml).join("")}</div>
            </details>
        </div>`;
    }).join("");
}

function renderCatalog() {
    const search = { advGroups: "advSearch", networkGroups: "networkSearch", gamingGroups: "catalogSearch" };
    const q = byId(search[catalogHostId]).value.trim().toLowerCase();
    const countId = catalogHostId === "gamingGroups" ? "gamingCount"
                  : catalogHostId === "networkGroups" ? "networkTweakCount"
                  : "advCount";
    const countEl = document.getElementById(countId);
    const host = document.getElementById(catalogHostId);
    if (!host) return;

    const all = cachedCatalogList || [];
    // Three views over one catalog: the 11 audited performance entries, the
    // Network category (rendered inside the Network & Ping Lab), or everything
    // else grouped (Gaming Tweaks).
    //
    // Network is EXCLUDED from the Gaming Tweaks view on purpose - it has its own
    // tab now, and showing it in both places was the bug the human reported.
    const NETWORK_TAB_CATEGORIES = ["Network"];
    let list;
    if (catalogFilter === "performance") {
        list = all.filter(t => t.perf === true);
    } else if (catalogFilter.startsWith("cat:")) {
        const want = catalogFilter.slice(4);
        list = all.filter(t => t.category === want);
    } else {
        // General Tweaks = everything EXCEPT the Network tab and EXCEPT the
        // audited performance set, which has its own tab. Excluding only Network
        // left the 10 performance tweaks rendering in both tabs at once.
        list = all.filter(t => !NETWORK_TAB_CATEGORIES.includes(t.category) && t.perf !== true);
    }
    if (!list || list.length === 0) {
        host.innerHTML = `<div style="color:var(--text-muted); font-size:0.8rem; padding:16px;">Loading catalog…</div>`;
        return;
    }

    const order = ["Gaming", "Network", "Browser", "Privacy", "Notifications", "Explorer", "Interface", "System", "Updates", "AI Features", RARE_CATEGORY];
    if (catalogHostId === "gamingGroups") {
        const category = byId("categoryFilter").value;
        const state = byId("stateFilter").value;
        list = list.filter(item => {
            if (category && item.category !== category) return false;
            if (state === 'active') return item.active;
            if (state === 'inactive') return !item.active;
            if (state === 'reboot') return item.reboot;
            return true;
        });
    }
    const groups = {};
    const uncategorised = [];
    let totalMatching = 0;

    list.forEach(t => {
        lastCatalog[t.id] = !!t.active;
        const matchesQuery = !q || (
            (t.label || "").toLowerCase().includes(q) ||
            (t.desc || "").toLowerCase().includes(q) ||
            (t.caution || "").toLowerCase().includes(q) ||
            (t.id || "").toLowerCase().includes(q) ||
            (t.category || "").toLowerCase().includes(q) ||
            bundleLabel(t.bundle).toLowerCase().includes(q)
        );
        if (matchesQuery) {
            totalMatching++;
            // A row with a missing or empty category used to key the group on the
            // literal string "undefined" (JS coerces the key), which rendered a
            // group literally titled "undefined" with no signal anything was wrong.
            // Collect those separately and name them honestly instead.
            const cat = (t.category || "").trim();
            if (!cat) { uncategorised.push(t); return; }
            (groups[cat] = groups[cat] || []).push(t);
        }
    });

    if (countEl) {
        countEl.textContent = q ? `${totalMatching} of ${list.length}` : `${list.length}`;
    }

    const matchingCategories = order.filter(c => groups[c] && groups[c].length > 0);
    // Any tweak the server sent in a category not in `order` still needs rendering,
    // otherwise a new category would silently vanish from the UI. GAMMA is right
    // that the fallback is correct and the SILENCE is the defect: keep the data,
    // leave a breadcrumb.
    const unknownCats = Object.keys(groups).filter(c => !order.includes(c)).sort();
    const renderOrder = matchingCategories.concat(unknownCats);

    const anomalies = unknownCats.length + (uncategorised.length ? 1 : 0);
    if (anomalies > 0) {
        const bits = [];
        if (unknownCats.length) bits.push(`unrecognised category: ${unknownCats.join(", ")}`);
        if (uncategorised.length) bits.push(`${uncategorised.length} tweak(s) with no category`);
        appendLog(`[WARN] catalog sent ${bits.join("; ")} — not in the UI's category list`, "err");
    }

    // Both conditions must be empty. Testing renderOrder alone silently dropped
    // every row when the whole catalog was uncategorised, because uncategorised
    // rows live in their own array and never reach renderOrder. Found by GAMMA.
    if (renderOrder.length === 0 && uncategorised.length === 0) {
        host.innerHTML = `
            <div style="text-align:center; padding:36px 16px; color:var(--text-muted);">
                <div style="font-size:0.92rem; font-weight:600; margin-bottom:6px; color:var(--text-secondary);">No settings match your filters</div>
                <div style="font-size:0.78rem;">Clear a filter or try another search.</div>
            </div>`;
    } else {
        const collapsible = catalogHostId === "gamingGroups";
        const narrowed = collapsible && catalogNarrowed();

        const groupsHtml = renderOrder.map(c => `
            <${collapsible ? `details data-open-key="${escapeHtml(c)}"${narrowed || catalogOpen.has(c) ? " open" : ""}` : "div"} class="adv-group">
                <${collapsible ? "summary" : "div"} class="adv-group-title">${escapeHtml(c)} <span class="adv-group-n">${collapsible ? `<span data-category-count="${escapeHtml(c)}"></span>` : groups[c].length}</span></${collapsible ? "summary" : "div"}>
                ${c === "Explorer" ? `<p class="tweak-desc">Reopen Explorer or sign out if a change does not show up.</p>` : ""}
                <div class="tweak-list">
                ${renderCatalogRows(groups[c])}
                </div>
            </${collapsible ? "details" : "div"}>`).join("");

        const uncategorisedHtml = uncategorised.length ? `
            <div class="adv-group">
                <div class="adv-group-title">Uncategorised <span class="adv-group-n">${uncategorised.length}</span>
                    <span class="badge badge-danger" title="The server sent these without a category">no category</span></div>
                <div class="tweak-list">
                ${uncategorised.map(t => `
                    <div class="tweak-item is-advanced">
                        <div class="tweak-left">
                            <div class="tweak-name">${escapeHtml(t.label)} <span class="badge badge-danger">no category</span></div>
                            <div class="tweak-desc">${escapeHtml(t.desc || "")}</div>
                        </div>
                        ${t.type === "enum" ? enumControlHtml(t) : `<label class="switch">
                            <input type="checkbox" aria-label="${escapeHtml(t.label)}" data-tweak="${escapeHtml(t.id)}" ${t.active ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>`}
                    </div>`).join("")}
                </div>
            </div>` : "";

        host.innerHTML = groupsHtml + uncategorisedHtml;
        if (countEl && collapsible && !q) countEl.textContent = host.querySelectorAll(".adv-group > .tweak-list > .tweak-item").length;
    }
    syncSwitches();
}

async function fetchCatalog() {
    try {
        const res = await fetch(`${API_BASE}/api/tweak/catalog`);
        if (!res.ok) return;
        cachedCatalogList = applyCatalogLayout(await res.json());
        const filter = byId('categoryFilter');
        const previousCategory = filter.value;
        const categories = cachedCatalogList.filter(t => !t.perf && t.category !== 'Network').map(t => t.category);
        const byName = (a, b) => (a === RARE_CATEGORY) - (b === RARE_CATEGORY) || a.localeCompare(b);
        filter.replaceChildren(new Option('All categories', ''), ...Array.from(new Set(categories)).sort(byName).map(name => new Option(name, name)));
        filter.value = previousCategory;
        for (const item of cachedCatalogList) lastCatalog[item.id] = item.active;
        if (byId('findDialog').open) showSearchResults();
        renderCatalog();
    } catch (e) {
        console.error("fetchCatalog error", e);
    }
}

// On = the service can run, Off = stopped and disabled. The API still speaks in
// terms of "optimized" (= disabled), so the flag is inverted once, here.
async function setService(name, on) {
    showToast(`Turning ${on ? 'on' : 'off'} ${name}...`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/services/set`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, optimized: !on })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] Service '${name}' ${on ? 'turned on' : 'stopped and turned off'}.`, "ok");
            showToast(`${name} turned ${on ? 'on' : 'off'}`, "success");
            fetchServices();
        } else {
            appendLog(`[ERR] ${data.error || 'service change failed'}`, "err");
            showToast(data.error || "Service change failed", "error");
            fetchServices();
        }
    } catch (e) {
        appendLog(`[ERR] Service ${name} failed: ${e.message}`, "err");
        showToast(`Service change failed: ${e.message}`, "error");
        renderServiceGroups();
    }
}

// -----------------------------------------------------------------------------
// NETWORK STATUS & MTU
// -----------------------------------------------------------------------------
async function fetchNetworkStatus() {
    try {
        const res = await fetch(`${API_BASE}/api/network`);
        if (!res.ok) return;
        const data = await res.json();

        if (data.interfaceDescription) {
            // The link speed is omitted when unknown. It used to be filled in with the
            // placeholder "2.5 Gbps" for every adapter that did not report one.
            document.getElementById("specNic").textContent = data.linkSpeed
                ? `${data.interfaceDescription} (${data.linkSpeed})`
                : data.interfaceDescription;
        } else {
            document.getElementById("specNic").textContent = "Unavailable";
        }

        {
            // The slider and its label were removed from index.html when MTU was
            // fixed at 1500. Writing to them threw on null and killed the rest of
            // this update. applyMtu() refreshes the same badge directly.
            // An unreadable MTU shows a dash rather than leaving the last value up
            // looking current.
            const mtuBadge = document.getElementById("currentMtuDisplay");
            if (mtuBadge) mtuBadge.textContent = data.mtu ? String(data.mtu) : "\u2014";
        }
        // Update TCP switches from live state
        if (data.tcpSettings) {
            lastTcp = data.tcpSettings;
            syncSwitches();
        }

    } catch (e) {
        console.error("fetchNetworkStatus error", e);
    }
}

// Legacy badge helper kept for any remaining static badges
function updateBadge(id, isActive, activeText = "Active", inactiveText = "Disabled") {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.matches && el.matches('input[type="checkbox"]')) {
        el.checked = !!isActive;
        return;
    }
    // null means the state could not be read. Rendering the inactive text for it would be
    // a claim about the machine, so it renders a neutral dash instead.
    if (isActive === null || isActive === undefined) {
        el.className = "badge badge-neutral";
        el.textContent = "\u2014";
        return;
    }
    if (isActive) {
        el.className = "badge badge-active";
        el.textContent = activeText;
    } else {
        el.className = "badge badge-inactive";
        el.textContent = inactiveText;
    }
}

// -----------------------------------------------------------------------------
// LIVE PING RADAR & CANVAS SPARKLINE
// -----------------------------------------------------------------------------
let canvas, ctx;

function initCanvas() {
    canvas = document.getElementById("pingCanvas");
    if (!canvas) return;
    ctx = canvas.getContext("2d");
    resizeCanvas();
    new ResizeObserver(resizeCanvas).observe(canvas.parentElement);
}

function resizeCanvas() {
    if (!canvas) return;
    canvas.width = canvas.parentElement.clientWidth;
    canvas.height = canvas.parentElement.clientHeight;
    drawPingChart();
}

function startPingStream() {
    executePing();
    pingInterval = setInterval(() => {
        if (!document.hidden && (byId("tab-overview").classList.contains("active") || sampleRun)) executePing();
    }, 2000);
}

let pingPending = false;
async function executePing(target = "1.1.1.1") {
    if (pingPending) return;
    pingPending = true;
    try {
        const res = await fetch(`${API_BASE}/api/ping`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ target })
        });
        if (!res.ok) return;
        const data = await res.json();

        if (!data.success) {
            recentPing = null;
            // No fake numbers — show the gap honestly
            document.getElementById("valPing").textContent = "--";
            document.getElementById("valJitter").textContent = "Jitter: --";
            return;
        }

        if (Number.isFinite(data.avg)) {
            recentPing = data.avg;
            drawTrend("ping", data.avg);
            document.getElementById("valPing").textContent = data.avg;
            document.getElementById("valJitter").textContent = `Jitter: ${data.jitter}ms`;
            
            pingHistory.push(data.avg);
            if (pingHistory.length > MAX_PING_HISTORY) pingHistory.shift();

            // Calculate metrics
            const min = Math.min(...pingHistory);
            const max = Math.max(...pingHistory);
            const avg = Math.round((pingHistory.reduce((a, b) => a + b, 0) / pingHistory.length) * 10) / 10;
            
            document.getElementById("pingMin").textContent = min;
            document.getElementById("pingAvg").textContent = avg;
            document.getElementById("pingMax").textContent = max;
            document.getElementById("pingJitter").textContent = Math.round((max - min) * 10) / 10;

            drawPingChart();
        }
    } catch (e) {
        recentPing = null;
        console.error("executePing error", e);
    } finally {
        pingPending = false;
    }
}

function drawPingChart() {
    if (!ctx || !canvas || !canvas.width || !canvas.height) return;
    if (pingHistory.length < 2) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.textAlign = "center";
        ctx.fillStyle = "#9caabb";
        ctx.font = "13px Segoe UI";
        ctx.fillText("Waiting for latency samples…", canvas.width / 2, canvas.height / 2);
        return;
    }
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    const maxVal = Math.max(...pingHistory) + 3;
    const minVal = Math.max(0, Math.min(...pingHistory) - 3);
    const stepX = w / (pingHistory.length - 1);

    // Gradient fill under the line — monochrome iOS
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, "rgba(87, 183, 255, 0.35)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0.0)");

    ctx.beginPath();
    pingHistory.forEach((val, i) => {
        const x = i * stepX;
        const norm = (val - minVal) / (maxVal - minVal);
        const y = h - (norm * (h - 24)) - 12;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });

    ctx.lineTo((pingHistory.length - 1) * stepX, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();

    // Draw the bright stroke
    ctx.beginPath();
    pingHistory.forEach((val, i) => {
        const x = i * stepX;
        const norm = (val - minVal) / (maxVal - minVal);
        const y = h - (norm * (h - 24)) - 12;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });

    ctx.strokeStyle = "#60baff";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Draw pulse dot on last point
    const lastVal = pingHistory[pingHistory.length - 1];
    const lastX = (pingHistory.length - 1) * stepX;
    const lastNorm = (lastVal - minVal) / (maxVal - minVal);
    const lastY = h - (lastNorm * (h - 24)) - 12;

    ctx.beginPath();
    ctx.arc(lastX, lastY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#60baff";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lastX, lastY, 8, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
}

// -----------------------------------------------------------------------------
// EVENT BINDINGS & ACTIONS
// -----------------------------------------------------------------------------
function bindEvents() {
    // Toggle switches (event delegation — rows re-render, so bind once globally)
    if (!bindEvents.switchesBound) {
        bindEvents.switchesBound = true;
        document.addEventListener("change", (e) => {
            const t = e.target;
            if (t && t.matches && t.matches('select[data-enum-tweak]')) {
                setEnumTweak(t.getAttribute("data-enum-tweak"), t.value);
            } else if (t && t.matches && t.matches('input[data-tweak]')) {
                setTweak(t.getAttribute("data-tweak"), t.checked);
            } else if (t && t.matches && t.matches('input[data-bundle]')) {
                setBundle(t.dataset.bundle, t.checked);
            } else if (t && t.matches && t.matches('input[data-service]')) {
                setService(t.getAttribute("data-service"), t.checked);
            } else if (t && t.matches && t.matches('input[data-task]')) {
                setTask(t.getAttribute("data-task"), t.checked);
            } else if (t && t.matches && t.matches('input[data-startup]')) {
                t.disabled = true;
                toggleStartupApp(t.dataset.startup, t.dataset.scope, t.checked);
            }
        });
    }

    // Remember which categories and bundles are open. "toggle" does not bubble.
    byId("gamingGroups").addEventListener("toggle", e => {
        const key = e.target.dataset.openKey;
        if (!key || !e.target.isConnected || catalogNarrowed()) return;
        if (e.target.open) catalogOpen.add(key); else catalogOpen.delete(key);
    }, true);

    // Restore Point
    const btnRestore = document.getElementById("btnCreateRestore");
    if (btnRestore) btnRestore.addEventListener("click", createRestorePoint);

    // Revert Defaults
    const btnRevert = document.getElementById("btnRevertDefaults");
    if (btnRevert) btnRevert.addEventListener("click", revertDefaults);

    // Manual Ping
    const btnPing = document.getElementById("btnManualPing");
    if (btnPing) btnPing.addEventListener("click", () => {
        btnPing.disabled = true;
        executePing().finally(() => { btnPing.disabled = false; });
    });

    // Standby RAM Purge
    const btnPurge2 = document.getElementById("btnPurgeRamTab");
    if (btnPurge2) btnPurge2.addEventListener("click", purgeStandbyRam);

    // MTU is fixed at 1500. The slider, the fragmentation test button and the second
// 1500 button were all removed from index.html, so their wiring goes with them.
// 1500 is the standard Ethernet MTU; 1280 is the IPv6 minimum and was never an
// optimisation, it just cost throughput.
const TARGET_MTU = 1500;
const btnApplyGamingMtu = document.getElementById("btnApplyGamingMtu");
if (btnApplyGamingMtu) btnApplyGamingMtu.addEventListener("click", () => applyMtu(TARGET_MTU));

    // Network component bindings (keep IPv4 + QoS / restore)
    const btnBindCore = document.getElementById("btnKeepCore");
    if (btnBindCore) btnBindCore.addEventListener("click", () => setBindings(true));
    const btnBindRestore = document.getElementById("btnRestoreBindings");
    if (btnBindRestore) btnBindRestore.addEventListener("click", () => setBindings(false));
    const btnBindRefresh = document.getElementById("btnRefreshBindings");
    if (btnBindRefresh) btnBindRefresh.addEventListener("click", loadBindings);

    // DNS Benchmark
    const btnDns = document.getElementById("btnBenchmarkDns");
    if (btnDns) btnDns.addEventListener("click", runDnsBenchmark);

    // Network Tweaks
    const btnNet = document.getElementById("btnApplyNetworkTweaks");
    if (btnNet) btnNet.addEventListener("click", applyNetworkTweaks);

    // System Tweaks
    const btnSys = document.getElementById("btnApplySystemTweaks");
    if (btnSys) btnSys.addEventListener("click", applySystemTweaks);

    // Debloat Services
    const btnDebloat = document.getElementById("btnDebloatServices");
    if (btnDebloat) btnDebloat.addEventListener("click", debloatServices);

    // Services tab: manual refresh (start type / status are read live from SCM)
    const btnRefSvc = document.getElementById("btnRefreshServices");
    if (btnRefSvc) btnRefSvc.addEventListener("click", fetchServices);

    // Services tab filter: 273 rows needs a way to narrow it down.
    const svcSearch = document.getElementById("servicesSearch");
    if (svcSearch) svcSearch.addEventListener("input", renderServiceGroups);

    // Per-group bulk buttons are delegated, because the group markup is rebuilt
    // on every refresh and on every filter keystroke.
    const svcHost = document.getElementById("servicesGroups");
    if (svcHost) {
        svcHost.addEventListener("click", ev => {
            const btn = ev.target.closest("[data-group-bulk]");
            if (!btn) return;
            ev.preventDefault();
            bulkServiceGroup(btn.getAttribute("data-group-bulk"), btn.getAttribute("data-bulk-restore") === "1");
        });
    }

    // Scheduled tasks: refresh + disable-all
    const btnRefTasks = document.getElementById("btnRefreshTasks");
    if (btnRefTasks) btnRefTasks.addEventListener("click", fetchTasks);
    const btnDisableTasks = document.getElementById("btnDisableAllTasks");
    if (btnDisableTasks) btnDisableTasks.addEventListener("click", disableAllTasks);

    // Advanced catalog search - instant client-side filtering
    for (const id of ["advSearch", "catalogSearch", "networkSearch", "categoryFilter", "stateFilter"]) {
        byId(id).addEventListener("input", renderCatalog);
    }

    // Startup Apps Search & Refresh
    const startupSearch = document.getElementById("startupSearch");
    if (startupSearch) startupSearch.addEventListener("input", renderStartupApps);
    byId("startupFilter").onchange = renderStartupApps;

    const btnRefStartup = document.getElementById("btnRefreshStartup");
    if (btnRefStartup) btnRefStartup.addEventListener("click", fetchStartupApps);

    byId("processSearch").oninput = renderProcesses;
    byId("processSort").onchange = renderProcesses;
    setInterval(() => {
        if (!document.hidden && byId("tab-processes").classList.contains("active")) fetchProcesses();
    }, 3000);

    // Refresh Processes
    const btnRefProc = document.getElementById("btnRefreshProcesses");
    if (btnRefProc) btnRefProc.addEventListener("click", fetchProcesses);

    // Clear Terminal
    const btnClearTerm = document.getElementById("btnClearTerminal");
    if (btnClearTerm) btnClearTerm.addEventListener("click", () => {
        document.getElementById("terminalLog").innerHTML = "";
        appendLog("Terminal cleared.");
    });
}

// -----------------------------------------------------------------------------
// API CALLS: BACKUP / REVERT
// -----------------------------------------------------------------------------
async function createRestorePoint() {
    showToast("Creating Windows System Restore Point...", "info");
    appendLog("[BACKUP] Requesting Windows Checkpoint-Computer...");

    try {
        const res = await fetch(`${API_BASE}/api/restore-point`, { method: "POST" });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] ${data.message}`, "ok");
            showToast("Safety Restore Point Created Successfully!", "success");
        } else {
            appendLog(`[WARN] ${data.message}`, "warn");
            showToast("Could not create restore point (check system protection).", "warn");
        }
    } catch (e) {
        appendLog(`[ERROR] Restore point failed: ${e.message}`, "err");
    }
}

async function revertDefaults() {
    if (!confirm("Reset the entire tweak catalog, network, power, services and timer settings? This can overwrite custom settings. Use Undo changes for guided profiles.")) return;

    showToast("Reverting tweaks to factory defaults...", "warn");
    appendLog(">>> REVERTING SETTINGS TO WINDOWS DEFAULTS <<<");

    try {
        const res = await fetch(`${API_BASE}/api/revert-defaults`, { method: "POST" });
        const data = await res.json();
        if (data.success && data.logs) {
            data.logs.forEach(l => appendLog(l, "warn"));
            showToast("Defaults restored successfully.", "info");
            fetchSystemStatus();
            fetchNetworkStatus();
            loadPlans();
            refreshProfiles();
            fetchCatalog(); // refresh General Tweaks switches to reflect reverted state
        }
    } catch (e) {
        appendLog(`[ERROR] Revert failed: ${e.message}`, "err");
    }
}

async function purgeStandbyRam() {
    showToast("Purging Working Sets & Standby Memory...", "info");
    try {
        const res = await fetch(`${API_BASE}/api/processes/clean-ram`, { method: "POST" });
        const data = await res.json();
        appendLog(`[OK] Emptied process working sets. Freed ~${data.freedMB} MB RAM. New free: ${data.newFreeGB} GB.`, "ok");
        showToast(`Freed ~${data.freedMB} MB RAM instantly!`, "success");
        fetchSystemStatus();
    } catch (e) {
        console.error("purgeStandbyRam error", e);
    }
}

// -----------------------------------------------------------------------------
// MTU & DNS API CALLS
// -----------------------------------------------------------------------------
async function applyMtu(val) {
    showToast(`Setting Subinterface MTU to ${val}...`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/apply-mtu`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mtu: val })
        });
        const data = await res.json();
        if (data.success) {
            document.getElementById("currentMtuDisplay").textContent = val;
            appendLog(`[OK] Subinterface persistent MTU set to ${val}.`, "ok");
            showToast(`MTU updated to ${val}`, "success");
        }
    } catch (e) {
        appendLog(`[ERR] Setting MTU failed: ${e.message}`, "err");
    }
}

async function runDnsBenchmark() {
    const btn = document.getElementById("btnBenchmarkDns");
    btn.textContent = "Benchmarking...";
    showToast("Benchmarking DNS resolvers...", "info");
    appendLog("[DNS] Testing ICMP latency to Cloudflare, Google, Quad9, AdGuard...");

    try {
        const res = await fetch(`${API_BASE}/api/dns-benchmark`);
        const list = await res.json();

        const tbody = document.getElementById("dnsBenchmarkBody");
        tbody.innerHTML = list.map(item => `
            <tr>
                <td><strong>${item.name}</strong><br><span style="font-size:0.68rem; color:var(--text-muted);">${item.provider}</span></td>
                <td style="font-family:var(--font-mono); font-size:0.74rem;">${item.primary}<br>${item.secondary}</td>
                <td><span class="badge ${item.latency < 25 ? 'badge-active' : item.latency < 999 ? 'badge-neutral' : 'badge-inactive'}">${item.latency < 999 ? item.latency + ' ms' : 'Timeout'}</span></td>
                <td><button class="btn btn-secondary btn-sm" onclick="applyDns(['${item.primary}', '${item.secondary}'])">Apply</button></td>
            </tr>
        `).join("");

        // Rows sort ascending by latency, so untested providers (latency 999,
        // status "Timeout") sink to the tail. That means list[0] is a genuinely
        // measured resolver whenever ANY row measured - but if the deadline
        // expired before a single probe landed, every row is 999 and list[0]
        // would still name a "winner" that was never tested, while claiming
        // success. Gate on status so a total timeout reports as one.
        const winner = list[0];
        if (winner && winner.status === "Online") {
            appendLog(`[OK] DNS Benchmark complete. Lowest latency: ${winner.name} (${winner.latency} ms)`, "ok");
            showToast(`Fastest DNS: ${winner.name} (${winner.latency}ms)`, "success");
        } else {
            appendLog(`[ERR] DNS benchmark timed out - no resolver responded within the time budget. Results discarded.`, "err");
            showToast("DNS benchmark timed out - no resolver responded", "error");
        }
    } catch (e) {
        appendLog(`[ERR] DNS benchmark failed: ${e.message}`, "err");
    } finally {
        btn.textContent = "Benchmark DNS";
    }
}

window.applyDns = async function(dnsArray) {
    showToast(`Applying DNS (${dnsArray.join(", ")})...`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/apply-dns`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dns: dnsArray })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] DNS assigned: ${dnsArray.join(", ")}. Cache flushed.`, "ok");
            showToast("DNS Assigned & Cache Flushed!", "success");
            fetchNetworkStatus();
        }
    } catch (e) {
        appendLog(`[ERR] Assigning DNS failed: ${e.message}`, "err");
    }
};

async function applyNetworkTweaks() {
    if (!confirm("Apply all network tweaks? Windows will change adapter and TCP settings. This can interrupt your connection.")) return;
    showToast("Applying TCP & NIC Network Optimizations...", "info");
    try {
        const res = await fetch(`${API_BASE}/api/tweak/network`, { method: "POST" });
        const data = await res.json();
        if (data.success && data.logs) {
            data.logs.forEach(l => appendLog(l, "ok"));
            showToast("Network changes applied.", "success");
            fetchNetworkStatus();
        } else {
            // Previously silent: the "if" had no else, so a failure left the user
            // staring at the original "Applying..." toast that never resolved.
            const why = data.error || "backend reported no result";
            appendLog(`[ERR] Network tweaks failed: ${why}`, "err");
            showToast(`Network tweaks failed: ${why}`, "error");
        }
    } catch (e) {
        appendLog(`[ERR] Network tweaks failed: ${e.message}`, "err");
        showToast(`Network tweaks failed: ${e.message}`, "error");
    }
}

async function applySystemTweaks() {
    if (!confirm("Apply all system tweaks, including boot timers, power settings, game capture and memory changes? These can increase heat or reduce stability. A restart may be required.")) return;
    showToast("Applying Kernel & Latency Optimizations...", "info");
    try {
        const res = await fetch(`${API_BASE}/api/tweak/system`, { method: "POST" });
        const data = await res.json();
        // Render the log first, whatever the verdict: the backend now reads every
        // section back and tags each line with its own severity, which
        // classifyLogLine already colors. The old code dropped the logs entirely
        // when success was false, hiding exactly the lines that explain why.
        if (data.logs) {
            data.logs.forEach(l => appendLog(l, "ok"));
        }
        if (data.success) {
            showToast("Kernel & Timers Tuned! (Restart recommended)", "success");
        } else {
            const why = data.error || "backend reported no result";
            appendLog(`[ERR] System tweaks failed: ${why}`, "err");
            showToast(`System tweaks failed: ${why}`, "error");
        }
        fetchSystemStatus();
    } catch (e) {
        appendLog(`[ERR] System tweaks failed: ${e.message}`, "err");
        showToast(`System tweaks failed: ${e.message}`, "error");
    }
}

// -----------------------------------------------------------------------------
// SERVICES & PROCESSES
// -----------------------------------------------------------------------------
let cachedServices = [];

async function fetchServices() {
    try {
        const res = await fetch(`${API_BASE}/api/services`);
        if (!res.ok) return;
        cachedServices = await res.json();
        renderServiceGroups();
    } catch (e) {
        console.error("fetchServices error", e);
    }
}

// Services render as ordered groups rather than one flat list, running from
// obvious background-consumer junk down to the components Windows cannot start
// without. A group's bulk button only ever acts on services that are individually
// curated AND sit in a group the server marked modifiable, so Core / Security /
// Network get no bulk action. That is enforced server-side too - the endpoint
// rejects a non-modifiable group outright - so this is not merely hidden here.
function renderServiceGroups() {
    const host = document.getElementById("servicesGroups");
    if (!host) return;

    const q = ((document.getElementById("servicesSearch") || {}).value || "").trim().toLowerCase();
    const countEl = document.getElementById("servicesCount");

    const match = s => {
        if (!q) return true;
        return (s.name + " " + (s.displayName || "") + " " + (s.description || "") + " " + (s.groupTitle || "")).toLowerCase().indexOf(q) !== -1;
    };
    // The services payload already contains only changeable services, so the
    // text filter is the only gate the list needs.

    // Keep the server's group ordering (it already sorts by its own group table),
    // so group here without re-sorting the groups themselves.
    const groups = [];
    const seen = {};
    cachedServices.forEach(s => {
        if (!seen[s.group]) {
            seen[s.group] = { id: s.group, title: s.groupTitle, modifiable: s.groupModifiable, desc: s.groupDesc || "", items: [] };
            groups.push(seen[s.group]);
        }
        if (s.groupDesc) seen[s.group].desc = s.groupDesc;
        seen[s.group].items.push(s);
    });

    let shown = 0;
    const html = groups.map(g => {
        const items = g.items.filter(match);
        if (!items.length) return "";
        shown += items.length;
        const cur = items.filter(s => s.curated);
        // Both actions are always offered as separate buttons. An earlier single
        // button flipped between "Disable group" and "Restore group" based on
        // current state, so a group where everything was already off offered no
        // way to express "disable all" - which is the action that was asked for.
        // The button that would be a no-op is disabled instead of hidden.
        const canBulk = g.modifiable && cur.length > 0;
        const allOff = canBulk && cur.every(s => s.isOptimized);
        const noneOff = canBulk && cur.every(s => !s.isOptimized);
        return `
        <div class="adv-group" data-group="${escapeHtml(g.id)}">
            <div class="adv-group-title">
                ${escapeHtml(g.title)}
                <span class="adv-group-n">${items.length}</span>
                ${canBulk
                    ? `<span style="display:inline-flex; gap:6px;">
                        <button class="btn btn-primary btn-sm" data-group-bulk="${escapeHtml(g.id)}" data-bulk-restore="0" ${allOff ? "disabled" : ""}>Turn all off</button>
                        <button class="btn btn-secondary btn-sm" data-group-bulk="${escapeHtml(g.id)}" data-bulk-restore="1" ${noneOff ? "disabled" : ""}>Restore defaults</button>
                    </span>`
                    : `<span class="badge badge-neutral" title="No bulk action for this group">no bulk action</span>`}
            </div>
            <p style="font-size:0.76rem; color:var(--text-secondary); margin:2px 0 10px;">
                ${escapeHtml(g.desc || "")}
            </p>
            <div class="tweak-list">
                ${items.map(s => `
                <div class="tweak-item">
                    <div class="tweak-left">
                        <div class="tweak-name">
                            ${escapeHtml(s.name)}
                            <span class="badge badge-neutral">${escapeHtml(s.startType || "?")}</span>
                            ${s.status ? `<span class="badge ${s.status === "Running" ? "badge-active" : "badge-neutral"}">${escapeHtml(s.status)}</span>` : ""}
                        </div>
                        <div class="tweak-desc">${escapeHtml(s.displayName || "")}</div>
                        ${s.description ? `<div class="tweak-desc" style="opacity:0.75;">${escapeHtml(s.description)}</div>` : ""}
                    </div>
                    <label class="switch">
                        <input type="checkbox" aria-label="${escapeHtml(s.displayName || s.name)}" data-service="${escapeHtml(s.name)}" ${s.isOptimized ? "" : "checked"}>
                        <span class="slider"></span>
                    </label>
                </div>`).join("")}
            </div>
        </div>`;
    }).join("");

    host.innerHTML = html || `<p style="color:var(--text-muted); font-size:0.78rem;">No services match that filter.</p>`;
    if (countEl) countEl.textContent = `${shown} of ${cachedServices.length}`;
}

// Set of group ids with a bulk request in flight. Without it the two buttons stay
// enabled while the POST is outstanding, so a double-click fires the same bulk
// change twice - which for a restore means restoring over a disable.
const bulkInFlight = new Set();

async function bulkServiceGroup(groupId, restore) {
    if (bulkInFlight.has(groupId)) return;
    bulkInFlight.add(groupId);
    const btns = [...document.querySelectorAll(`[data-group-bulk="${groupId}"]`)];
    btns.forEach(b => { b.disabled = true; });
    const g = cachedServices.find(s => s.group === groupId);
    const title = g ? g.groupTitle : groupId;
    showToast(restore ? `Restoring ${title}…` : `Turning off ${title}…`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/services/group`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ group: groupId, optimize: !restore })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] ${title}: ${data.changed} service(s) ${restore ? "restored to default" : "turned off"}.`, "ok");
            showToast(`${data.changed} service(s) ${restore ? "restored to default" : "turned off"}`, "success");
        } else {
            // The server reports per-service failures as strings in `failed`, not as a
            // single `error` field, so falling back to data.error alone showed
            // "Bulk change failed" and hid the reason - which is the one thing worth
            // showing when the Service Control Manager refuses a change.
            const why = data.error
                || (Array.isArray(data.failed) && data.failed.length ? data.failed.join("; ") : "unknown error");
            appendLog(`[ERR] ${title}: ${why}`, "err");
            showToast(`${title}: ${why}`, "error");
        }
    } catch (e) {
        appendLog(`[ERR] ${title}: ${e.message}`, "err");
        showToast(`Bulk change failed: ${e.message}`, "error");
    } finally {
        bulkInFlight.delete(groupId);
        btns.forEach(b => { b.disabled = false; });
    }
    fetchServices();
}

async function debloatServices() {
    showToast("Disabling Telemetry & Bloatware Services...", "info");
    try {
        const res = await fetch(`${API_BASE}/api/services/optimize`, { method: "POST" });
        const data = await res.json();
        if (data.success && data.logs) {
            data.logs.forEach(l => appendLog(l, "ok"));
            showToast("Telemetry Services Disabled!", "success");
            fetchServices();
        }
    } catch (e) {
        appendLog(`[ERR] Service debloat failed: ${e.message}`, "err");
    }
}

async function fetchTasks() {
    try {
        const res = await fetch(`${API_BASE}/api/tasks`);
        if (!res.ok) return;
        const list = await res.json();

        const tbody = document.getElementById("tasksTableBody");
        if (!tbody) return;

        tbody.innerHTML = list.map(t => `
            <tr>
                <td><strong>${t.displayName}</strong><br><span style="font-size:0.68rem; color:var(--text-muted); font-family:var(--font-mono);">${t.path}</span></td>
                <td><span class="badge ${t.state === 'Disabled' || t.state === 'NotFound' ? 'badge-neutral' : 'badge-active'}">${t.state === 'NotFound' ? 'NOT ON THIS PC' : t.state.toUpperCase()}</span></td>
                <td><span class="badge ${t.impact === 'High' ? 'badge-warning' : 'badge-neutral'}">${t.impact}</span></td>
                <td>
                    <label class="switch switch-sm">
                        <input type="checkbox" aria-label="${escapeHtml(t.displayName)}" data-task="${t.path}" ${t.isOptimized ? '' : 'checked'} ${t.state === 'NotFound' ? 'disabled' : ''}>
                        <span class="slider"></span>
                    </label>
                </td>
            </tr>
        `).join("");
    } catch (e) {
        console.error("fetchTasks error", e);
    }
}

async function setTask(path, on) {
    const disabled = !on;
    showToast(`Turning scheduled task ${disabled ? 'off' : 'on'}...`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/tasks/set`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path, disabled })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] Task '${path}' ${disabled ? 'disabled' : 're-enabled'}.`, "ok");
            showToast(`Task turned ${disabled ? 'off' : 'on'}`, "success");
            fetchTasks();
        } else {
            appendLog(`[ERR] ${data.error || 'task change failed'}`, "err");
            showToast(data.error || "Task change failed", "error");
            fetchTasks();
        }
    } catch (e) {
        appendLog(`[ERR] Task change failed: ${e.message}`, "err");
        showToast(`Task change failed: ${e.message}`, "error");
        fetchTasks();
    }
}

async function disableAllTasks() {
    showToast("Disabling all telemetry tasks...", "info");
    try {
        const res = await fetch(`${API_BASE}/api/tasks`);
        const list = await res.json();
        for (const t of list.filter(t => !t.isOptimized)) {
            await fetch(`${API_BASE}/api/tasks/set`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ path: t.path, disabled: true })
            });
        }
        appendLog("[OK] All telemetry scheduled tasks disabled.", "ok");
        showToast("All telemetry tasks disabled!", "success");
        fetchTasks();
    } catch (e) {
        appendLog(`[ERR] Disable-all tasks failed: ${e.message}`, "err");
    }
}

let processRows = [];
let processesPending = false;

function renderProcesses() {
    const query = byId('processSearch').value.trim().toLowerCase();
    const sort = byId('processSort').value;
    const list = processRows.filter(p => p.name.toLowerCase().includes(query) || String(p.id) === query);
    list.sort((a,b) => (b[sort] ?? -1) - (a[sort] ?? -1));
    const body = byId('processTableBody');
    const fragment = document.createDocumentFragment();
    for (const p of list) {
        const row = document.createElement('tr');
        for (const value of [p.name, p.id, p.memoryMB + ' MB', p.cpuPercent == null ? '—' : p.cpuPercent + '%']) {
            row.insertCell().textContent = value;
        }
        const cell = row.insertCell();
        if (p.protected) {
            cell.textContent = 'Protected';
        } else {
            const button = document.createElement('button');
            button.className = 'btn btn-secondary btn-sm';
            button.textContent = 'End task';
            button.onclick = () => killProcess(p);
            cell.append(button);
        }
        fragment.append(row);
    }
    body.replaceChildren(fragment);
    if (!list.length) body.insertRow().insertCell().textContent = 'No matching processes';
}

async function fetchProcesses() {
    if (processesPending) return;
    processesPending = true;
    try {
        const data = await dashboardRequest('/api/processes');
        processRows = Array.isArray(data) ? data : [data];
        if (!byId('processTableBody').contains(document.activeElement)) renderProcesses();
    } catch (error) {
        appendLog('Process list unavailable. ' + error.message, 'err');
    } finally {
        processesPending = false;
    }
}

async function killProcess({ id: pid, name, identity }) {
    if (!confirm('End ' + name + ' (PID ' + pid + ')? Unsaved work may be lost.')) return;
    try {
        const result = await dashboardRequest('/api/processes/kill', { pid, identity });
        if (!result.success) throw new Error('Could not stop this process.');
        appendLog('Stopped ' + name + ' (' + pid + ')', 'ok');
        byId('processSearch').focus();
        fetchProcesses();
        fetchSystemStatus();
    } catch (error) {
        appendLog(error.message, 'err');
        showToast(error.message, 'error');
    }
}

// -----------------------------------------------------------------------------
// STARTUP APPLICATIONS MANAGER
// -----------------------------------------------------------------------------
function renderStartupApps() {
    const tbody = document.getElementById("startupTableBody");
    const countEl = document.getElementById("startupCount");
    if (!tbody) return;

    const q = ((document.getElementById("startupSearch") || {}).value || "").trim().toLowerCase();
    const list = cachedStartupApps || [];

    const mode = byId('startupFilter').value;
    const filtered = list.filter(item => {
        if (mode === 'disabled' && item.enabled) return false;
        if (mode === 'enabled' && !item.enabled) return false;
        if (mode === 'running' && (!item.enabled || !Number.isFinite(item.memoryMB))) return false;
        if (!q) return true;
        return (
            (item.name || "").toLowerCase().includes(q) ||
            (item.publisher || "").toLowerCase().includes(q) ||
            (item.location || "").toLowerCase().includes(q) ||
            (item.command || "").toLowerCase().includes(q)
        );
    });

    if (countEl) {
        countEl.textContent = `${filtered.length} of ${list.length} apps`;
    }

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:32px 16px; color:var(--text-muted); font-size:0.82rem;">${q ? `No startup apps match "${escapeHtml(q)}"` : 'No startup applications found.'}</td></tr>`;
        return;
    }

    filtered.sort((a,b) => (b.memoryMB ?? -1) - (a.memoryMB ?? -1));
    tbody.innerHTML = filtered.map(app => {
        const memory = Number.isFinite(app.memoryMB) ? app.memoryMB + ' MB' : '—';
        const safeName = escapeHtml(app.name);
        const safePublisher = escapeHtml(app.publisher || 'Unknown');
        const safeLocation = escapeHtml(app.location || 'Registry');
        const safeCommand = escapeHtml(app.command || '');
        const attrName = safeName;
        const attrScope = (app.scope || 'User').replace(/"/g, '&quot;');

        return `
            <tr>
                <td>
                    <div style="font-weight:600; color:var(--text-primary); font-size:0.84rem;">${safeName}</div>
                    <div style="font-size:0.7rem; color:var(--text-muted); font-family:var(--font-mono); max-width:320px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${safeCommand}">${safeCommand}</div>
                </td>
                <td style="color:var(--text-secondary); font-size:0.8rem;">${safePublisher}</td>
                <td><span class="badge badge-neutral" style="font-size:0.7rem;">${safeLocation}</span></td>
                <td>${memory}</td>
                <td>
                    <label class="switch" title="${app.scope === 'Inventory' ? 'Managed externally' : app.enabled ? 'Enabled at startup — click to disable' : 'Disabled — click to enable'}">
                        <input type="checkbox" aria-label="Run ${attrName} at sign-in" ${app.scope === "Inventory" ? "disabled" : ""} data-startup="${attrName}" data-scope="${attrScope}" ${app.enabled ? 'checked' : ''}>
                        <span class="slider"></span>
                    </label>
                </td>
            </tr>
        `;
    }).join("");
}

async function fetchStartupApps() {
    const tbody = document.getElementById("startupTableBody");
    if (tbody && (!cachedStartupApps || cachedStartupApps.length === 0)) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">Probing startup applications…</td></tr>`;
    }
    try {
        const res = await fetch(`${API_BASE}/api/startup`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        cachedStartupApps = await res.json();
        renderStartupApps();
        appendLog(`[STARTUP] Loaded ${cachedStartupApps.length} startup items.`);
    } catch (e) {
        console.error("fetchStartupApps error", e);
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:20px; color:#ff453a;">Failed to load startup apps: ${escapeHtml(e.message)}</td></tr>`;
    }
}

async function toggleStartupApp(name, scope, enabled) {
    showToast(`${enabled ? 'Enabling' : 'Disabling'} startup app ${name}...`, "info");
    try {
        const res = await fetch(`${API_BASE}/api/startup/set`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, scope, enabled })
        });
        const data = await res.json();
        if (data.success) {
            appendLog(`[OK] Startup application '${name}' set to ${enabled ? 'ENABLED' : 'DISABLED'}.`, "ok");
            showToast(`${name} ${enabled ? 'enabled' : 'disabled'} at startup`, "success");
            const found = cachedStartupApps.find(a => a.name === name && a.scope === scope);
            if (found) found.enabled = enabled;
            renderStartupApps();
        } else {
            appendLog(`[ERR] Failed to change ${name}: ${data.error || 'Unknown error'}`, "err");
            showToast(data.error || "Failed to change startup app", "error");
            fetchStartupApps();
        }
    } catch (e) {
        appendLog(`[ERR] Failed to toggle startup app ${name}: ${e.message}`, "err");
        showToast("Startup toggle failed: " + e.message, "error");
        fetchStartupApps();
    }
}

// ---------------------------------------------------------------------------
// NETWORK COMPONENT BINDINGS
// Every component the active adapter is bound to, and whether it is enabled.
// coreOnly=true disables everything except the backend's keep list (ms_tcpip +
// ms_pacer, i.e. IPv4 and the QoS Packet Scheduler). false restores exactly what
// the disable path recorded, so this is not a guess at a "default" set.
// ---------------------------------------------------------------------------
async function loadBindings() {
    const host = document.getElementById("bindingsList");
    if (!host) return;
    try {
        const res = await fetch(`${API_BASE}/api/network/bindings`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const rows = Array.isArray(data.bindings) ? data.bindings : [];
        if (!rows.length) {
            host.innerHTML = `<span style="color:var(--text-muted);">No adapter bindings reported.</span>`;
            return;
        }
        host.innerHTML = rows.map(r => {
            const on = !!r.enabled;
            const col = on ? "var(--text-primary)" : "var(--text-muted)";
            const mark = on
                ? `<span style="color:#ff6b6b; font-weight:700;">ON</span>`
                : `<span style="opacity:0.55;">off</span>`;
            return `<div style="display:flex; justify-content:space-between; gap:12px; padding:4px 0; border-bottom:1px solid var(--border-subtle);">
                <span style="color:${col}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.display || r.component)}</span>
                <span style="font-family:var(--font-mono); flex-shrink:0;">${mark}</span>
            </div>`;
        }).join("");
    } catch (e) {
        host.innerHTML = `<span style="color:#ff6b6b;">Could not read bindings: ${escapeHtml(e.message)}</span>`;
    }
}

async function setBindings(coreOnly) {
    const label = coreOnly ? "Disabling every component except IPv4 and QoS" : "Restoring components";
    showToast(label + "...", "info");
    appendLog(`[NET-BIND] ${label}...`);
    try {
        const res = await fetch(`${API_BASE}/api/network/bindings`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ coreOnly })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        (data.logs || []).forEach(l => appendLog(`[NET-BIND] ${l}`, "info"));
        showToast(coreOnly ? "IPv4 + QoS mode applied" : "Components restored", "success");
        await loadBindings();
    } catch (e) {
        appendLog(`[ERR] Network components failed: ${e.message}`, "err");
        showToast("Network component change failed", "error");
    }
}
