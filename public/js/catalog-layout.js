// How General tweaks is laid out. The server owns what a setting does; this file
// only decides where it is shown, so every setting stays reachable and reversible.

const RARE_CATEGORY = "Rarely needed";

// Settings that do one job together share a single switch.
const CATALOG_BUNDLES = [
    { id: "ads", category: "Privacy", label: "Turn off Windows ads and suggestions",
      desc: "Removes promoted apps, tips, setup nags and suggestions from Start, Search, Settings, Share and Explorer.",
      members: ["silentApps", "consumerFeatures", "preinstalled", "startPromos", "settingsPromos", "sharePromos", "storeSearch",
                "searchHighlights", "syncPromos", "getTips", "tipAlerts", "accountAlerts", "welcomeOff", "setupOff", "feedbackNotif", "tailoredExp"] },
    { id: "diagnostics", category: "Privacy", label: "Send less diagnostic data",
      desc: "Uses the lowest diagnostic level your Windows edition allows and stops extra log collection.",
      members: ["allowTelemetry", "diagLogs"] },
    { id: "cloudSearch", category: "Privacy", label: "Keep cloud files out of Windows Search",
      desc: "Search shows what is on this PC, not files from your personal or work account.",
      members: ["cloudPersonal", "cloudWork"] },
    { id: "recentFiles", category: "Explorer", label: "Hide recent files and folders",
      desc: "Explorer Home stops listing recent files, frequent folders and cloud files.",
      members: ["hideRecent", "hideFrequent", "hideCloudFiles"] },
    { id: "animations", category: "Interface", label: "Turn off animations",
      desc: "Windows and taskbar buttons open and close without animating.",
      members: ["winAnimations", "taskbarAnim"] },
    { id: "edgeAi", category: "Browser", label: "Turn off AI in Edge",
      desc: "Turns off writing prompts, AI history search, page sharing with Copilot and other AI features in Edge.",
      members: ["edgeCompose", "edgeHistoryAI", "edgeContext", "aiEdgeFeatures"] },
    { id: "copilot", category: "AI Features", label: "Turn off Copilot",
      desc: "Blocks Copilot in Windows and removes its taskbar button and prompts.",
      members: ["copilotPolicy", "aiCopilotApp", "taskbarCopilot", "aiCopilotTips"] },
    { id: "recall", category: "AI Features", label: "Turn off Recall and Click to Do",
      desc: "Stops Windows saving snapshots of your screen and offering AI actions on them.",
      caution: "Windows may delete Recall snapshots it already saved. Turning this back off does not bring them back.",
      confirm: true,
      members: ["aiDataAnalysis", "recallSnapshots", "recallEnable", "aiClickToDo"] },
    { id: "webSearch", category: "AI Features", label: "Turn off web results in Start",
      desc: "Start and taskbar search only show apps, files and settings on this PC.",
      members: ["bingSearch", "aiBingSearch", "aiSearchWeb"] },
    { id: "paintNotepad", category: "AI Features", label: "Turn off AI in Paint and Notepad",
      desc: "Removes the AI image and writing tools from both apps.",
      members: ["notepadAI", "paintCreator", "paintCocreator", "paintFill", "paintErase"] }
];

// Niche, cosmetic or outdated settings. Shown last, in a category of their own.
const RARE_TWEAKS = [
    "explorerIsolation", "noPreview", "noInfoTips", "selection", "iconShadow", "iconsOnly",
    "scrollbars", "logonBlur", "dragWindows", "startupDelay", "thumbCache", "lowDiskCheck", "taskbarChat", "taskbarSmall", "aeroPeek", "verboseBoot",
    "languagePrivacy", "webSearchPerms", "activityFeed", "contentDelivery",
    "lastAccess", "shortNames", "storageOff", "noAppArchive",
    "aiCortana", "aiTeamsChat", "aiStudioEffects",
    "restartAlert", "otherUpdates", "deliveryOptBandwidth"
];

const catalogOpen = new Set();
const bundlesBusy = new Set();

function applyCatalogLayout(list) {
    for (const t of list) {
        const bundle = CATALOG_BUNDLES.find(b => b.members.includes(t.id));
        if (bundle) { t.bundle = bundle.id; t.category = bundle.category; }
        else if (RARE_TWEAKS.includes(t.id)) t.category = RARE_CATEGORY;
    }
    return list;
}

function bundleMembers(id) {
    return cachedCatalogList.filter(t => t.bundle === id);
}

function bundleLabel(id) {
    return id ? CATALOG_BUNDLES.find(b => b.id === id).label : "";
}

function catalogNarrowed() {
    return ["catalogSearch", "categoryFilter", "stateFilter"].some(id => byId(id).value.trim());
}

// A bundle is On only when every part is on. The count shows a partial state.
function syncBundles() {
    for (const input of document.querySelectorAll("input[data-bundle]")) {
        const parts = bundleMembers(input.dataset.bundle);
        const on = parts.filter(t => tweakState(t.id)).length;
        input.checked = parts.length > 0 && on === parts.length;
        input.disabled = bundlesBusy.has(input.dataset.bundle);
        const count = document.querySelector(`[data-bundle-count="${input.dataset.bundle}"]`);
        if (count) count.textContent = `${on} of ${parts.length} on`;
    }
    for (const el of document.querySelectorAll("[data-category-count]")) {
        const box = el.closest("details");
        const cards = [...box.querySelectorAll(":scope > .tweak-list > .tweak-item")];
        const on = cards.filter(card => card.querySelector("input[data-tweak]:checked")).length;
        el.textContent = on ? `${cards.length} · ${on} in use` : `${cards.length}`;
    }
}

async function setBundle(id, on) {
    const bundle = CATALOG_BUNDLES.find(b => b.id === id);
    if (bundlesBusy.has(id)) return;
    if (on && bundle.confirm && !confirm(`${bundle.label}\n\n${bundle.caution}\n\nApply this change?`)) {
        syncBundles();
        return;
    }
    bundlesBusy.add(id);
    syncBundles();
    showToast(`${on ? "Applying" : "Restoring default"}: ${bundle.label}`, "info");
    const failed = [];
    let reboot = false;
    for (const part of bundleMembers(id).filter(t => tweakState(t.id) !== on)) {
        try {
            const res = await fetch(`${API_BASE}/api/tweak/set`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: part.id, enabled: on })
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || "change failed");
            part.active = lastCatalog[part.id] = on;
            reboot = reboot || !!data.reboot;
            appendLog(`[OK] ${part.label} ${on ? "applied" : "restored to Windows default"}.`, "ok");
        } catch (e) {
            failed.push(part.label);
            appendLog(`[ERR] ${part.label}: ${e.message}`, "err");
        }
    }
    bundlesBusy.delete(id);
    if (failed.length) showToast(`${bundle.label}: ${failed.length} part(s) failed. See the activity log.`, "error");
    else showToast(`${on ? "Applied" : "Restored"}: ${bundle.label}${reboot ? " (restart needed)" : ""}`, "success");
    renderCatalog();
}
