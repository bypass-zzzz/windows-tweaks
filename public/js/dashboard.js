const byId = id => document.getElementById(id);

async function dashboardRequest(path, payload) {
    const response = await fetch(API_BASE + path, payload ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    } : {});
    if (!response.ok) throw new Error('Could not reach the Windows backend.');
    const data = await response.json();
    if (data.error) throw new Error(data.error);
    return data;
}

async function loadPlans() {
    const picker = byId('planPicker');
    try {
        const { plans } = await dashboardRequest('/api/power-plans');
        const active = plans.find(plan => plan.Active);
        if (!active) throw new Error('No active power plan was reported.');
        picker.replaceChildren(...plans.map(plan => new Option(plan.Name, plan.Guid, false, plan.Active)));
        picker.disabled = false;
        picker.onchange = () => { byId('setPlan').disabled = picker.value === active.Guid; };
        picker.onchange();
    } catch (error) {
        picker.replaceChildren(new Option('Unavailable'));
        picker.disabled = byId('setPlan').disabled = true;
        appendLog(error.message, 'err');
    }
}

byId('setPlan').onclick = async () => {
    const picker = byId('planPicker');
    const name = picker.selectedOptions[0].text;
    if (!confirm('Switch to ' + name + '? High performance plans can increase heat and battery use.')) return;
    picker.disabled = byId('setPlan').disabled = true;
    try {
        await dashboardRequest('/api/power-plans', { id: picker.value });
        appendLog('Active power plan changed to ' + name);
        showToast('Power plan applied', 'success');
        fetchSystemStatus();
    } catch (error) {
        showToast(error.message, 'error');
        appendLog(error.message, 'err');
    } finally {
        loadPlans();
    }
};


async function refreshProfiles() {
    try {
        const profileInfo = await dashboardRequest('/api/profile');
        byId('undoChanges').disabled = !profileInfo.saved.length;
        for (const button of document.querySelectorAll('[data-profile]')) {
            button.disabled = false;
        }
    } catch (error) {
        appendLog('Could not read profiles. ' + error.message, 'err');
        byId('engineState').textContent = 'Profiles unavailable';
    }
}

const review = byId('reviewDialog');
const selection = byId('reviewList');
const actionButton = byId('applySelected');
const checkedSettings = () => Array.from(selection.querySelectorAll('input:checked:enabled'), el => el.value);

function updateSelection() {
    const count = checkedSettings().length;
    actionButton.disabled = count === 0;
    actionButton.textContent = (review.dataset.undo === 'true' ? 'Restore' : 'Apply') + ' selected (' + count + ')';
}

const profileLabels = {};
const profileName = id => profileLabels[id] || tweakName(id);

async function showProfile(name) {
    const undo = !name;
    const title = undo ? 'Undo profile changes' : name + ' profile';
    review.dataset.undo = String(undo);
    byId('reviewTitle').textContent = title;
    byId('reviewIcon').innerHTML = wtIcon(undo ? 'undo' : { Everyday: 'desktop', Gaming: 'gaming', Privacy: 'privacy' }[name]);
    byId('reviewDetail').textContent = undo
        ? 'Restore selected values to their state before you applied a profile. Newer changes are preserved.'
        : 'Choose what to apply. Original values are saved on this PC for undo. Items marked Risky start unchecked. Some changes need a restart or a new sign-in.';
    selection.replaceChildren();
    byId('reviewStatus').textContent = 'Checking current settings…';
    actionButton.disabled = true;
    review.showModal();
    try {
        const info = await dashboardRequest('/api/profile', undo ? { action: 'preview' } : { action: 'preview', group: name });
        if (!review.open || byId('reviewTitle').textContent !== title) return;
        let pendingRestart = false;
        for (const item of info.items) {
            profileLabels[item.id] = item.label;
            const label = document.createElement('label');
            label.className = 'choice' + (item.risk ? ' is-risky' : '');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.value = item.id;
            const unavailable = !undo && item.available === false;
            checkbox.disabled = !undo && (item.active || unavailable);
            checkbox.checked = undo || item.active || (!item.optIn && !unavailable);
            if (!undo && !checkbox.disabled && checkbox.checked && item.reboot) pendingRestart = true;
            const text = document.createElement('span');
            if (item.risk) {
                const tag = document.createElement('b');
                tag.className = 'risk-tag';
                tag.textContent = 'Risky';
                text.append(tag, ' ');
            }
            const suffix = item.active && !undo ? ' · Already applied' : unavailable ? ' · Not available on this PC' : item.reboot && !undo ? ' · Restart needed' : '';
            text.append(item.label + suffix);
            const detail = document.createElement('small');
            detail.textContent = undo ? 'Restore the saved value' : item.desc + (item.note ? ' ' + item.note : '');
            text.append(detail);
            label.append(checkbox, text);
            selection.append(label);
        }
        byId('reviewStatus').textContent = info.dryRun ? 'Dry run · Changes are blocked' : pendingRestart ? 'Restart after applying for every change to take effect.' : '';
        updateSelection();
    } catch (error) {
        byId('reviewStatus').textContent = error.message;
    }
}

selection.onchange = updateSelection;
review.oncancel = event => { if (review.dataset.busy) event.preventDefault(); };
actionButton.onclick = async () => {
    const ids = checkedSettings();
    if (!ids.length || review.dataset.busy) return;
    const undo = review.dataset.undo === 'true';
    review.dataset.busy = 'true';
    actionButton.disabled = true;
    review.querySelector('.close-dialog').disabled = true;
    selection.inert = true;
    byId('reviewStatus').textContent = 'Verifying changes…';
    try {
        const result = await dashboardRequest('/api/profile', { ids, action: undo ? 'undo' : 'apply' });
        const message = result.changed.length + (undo ? ' settings restored' : ' settings applied');
        appendLog(message + ' · ' + result.changed.map(profileName).join(', '));
        for (const error of result.failed) appendLog(error, 'err');
        if (!result.failed.length) {
            review.close();
            showToast(message, 'success');
        } else {
            byId('reviewStatus').textContent = message + '. ' + result.failed.join(' ');
            for (const box of selection.querySelectorAll('input')) {
                if (result.changed.includes(box.value)) box.disabled = true;
            }
        }
    } catch (error) {
        byId('reviewStatus').textContent = error.message;
    } finally {
        delete review.dataset.busy;
        review.querySelector('.close-dialog').disabled = false;
        selection.inert = false;
        updateSelection();
        refreshProfiles();
        if (ids.includes('pfPowerPlan')) loadPlans();
        fetchSystemStatus();
        fetchCatalog();
    }
};

for (const button of document.querySelectorAll('[data-profile]')) {
    button.onclick = () => showProfile(button.dataset.profile);
}
byId('undoChanges').onclick = () => showProfile();
for (const close of document.querySelectorAll('.close-dialog')) {
    close.onclick = () => close.closest('dialog').close();
}

function openTab(id) {
    document.querySelector('.nav-tab[data-tab="' + id + '"]').click();
}
for (const link of document.querySelectorAll('[data-open]')) link.onclick = () => openTab(link.dataset.open);

function showSearchResults() {
    const query = byId('globalSearch').value.toLowerCase().trim();
    const results = byId('findResults');
    results.replaceChildren();
    const items = cachedCatalogList.map(t => ({
        id: t.id, label: t.label, group: t.category, detail: t.desc,
        tab: t.perf ? 'tab-advanced' : t.category === 'Network' ? 'tab-network' : 'tab-routing'
    }));
    if (items.length) items.unshift(...CATALOG_BUNDLES.map(b => ({ id: b.id, label: b.label, group: b.category, detail: b.desc, tab: 'tab-routing' })));
    for (const input of document.querySelectorAll('#tab-system [data-tweak], #tab-network [data-tweak]')) {
        if (!items.some(item => item.id === input.dataset.tweak)) {
            items.push({ id: input.dataset.tweak, label: tweakName(input.dataset.tweak), group: 'Quick setting', tab: input.closest('.tab-pane').id });
        }
    }
    for (const item of items) {
        if (![item.label, item.id, item.detail, item.group].join(' ').toLowerCase().includes(query)) continue;
        const button = document.createElement('button');
        button.className = 'find-result';
        button.innerHTML = wtIcon(WTIcons.category(item.group)) + '<span></span>';
        button.lastChild.textContent = item.label;
        const tag = document.createElement('small');
        tag.textContent = item.group;
        button.append(tag);
        button.onclick = () => {
            byId('findDialog').close();
            for (const id of ['catalogSearch','advSearch','networkSearch','categoryFilter','stateFilter']) byId(id).value = '';
            openTab(item.tab);
            const control = byId(item.tab).querySelector('[data-tweak="' + CSS.escape(item.id) + '"], [data-enum-tweak="' + CSS.escape(item.id) + '"], [data-bundle="' + CSS.escape(item.id) + '"]');
            if (control) {
                for (let box = control.closest('details'); box; box = box.parentElement.closest('details')) box.open = true;
                control.closest('.tweak-item')?.scrollIntoView({ block: 'center' });
                control.focus({ preventScroll: true });
            }
        };
        results.append(button);
    }
    if (!results.childElementCount) results.innerHTML = '<div class="empty">' + wtIcon('search') + '<strong>No settings found</strong>Try a shorter search.</div>';
}
byId('globalSearch').oninput = showSearchResults;
byId('findButton').onclick = () => {
    byId('globalSearch').value = '';
    showSearchResults();
    byId('findDialog').showModal();
    byId('globalSearch').focus();
};
document.addEventListener('keydown', event => {
    if (event.ctrlKey && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        byId('findButton').click();
    }
});

const trends = { cpu: [], ram: [], proc: [], ping: [] };
function drawTrend(id, value) {
    if (!Number.isFinite(value)) return;
    trends[id].push(value);
    if (trends[id].length > 32) trends[id].shift();
    paintTrend(id);
}
function paintTrend(id) {
    const values = trends[id];
    const canvas = byId(id + 'Trend');
    const width = canvas.clientWidth;
    if (!width || values.length < 2) return;
    const height = canvas.clientHeight;
    canvas.width = width * 2;
    canvas.height = height * 2;
    const pen = canvas.getContext('2d');
    pen.scale(2, 2);
    const high = Math.max(...values);
    const low = Math.min(...values);
    // The tile sets its ink as the CSS colour, which resolves theme variables.
    const [r, g, b] = getComputedStyle(canvas).color.match(/[\d.]+/g);
    const ink = alpha => `rgba(${r}, ${g}, ${b}, ${alpha})`;
    const fill = pen.createLinearGradient(0, 0, 0, height);
    fill.addColorStop(0, ink(.3));
    fill.addColorStop(1, ink(0));
    const range = Math.max(high - low, id === 'ram' ? .5 : 3);
    const points = values.map((sample, i) => ({
        x: i * width / (values.length - 1),
        y: height / 2 - (sample - (high + low) / 2) / range * (height - 12)
    }));
    pen.beginPath();
    traceCurve(pen, points);
    pen.strokeStyle = ink(1);
    pen.lineWidth = 1.8;
    pen.stroke();
    pen.lineTo(width, height);
    pen.lineTo(0, height);
    pen.fillStyle = fill;
    pen.fill();
}

let sampleRun = null;
let previous = null;
let latest = null;
const comparisonKey = 'wt.performance.v1';
try {
    const saved = JSON.parse(localStorage.getItem(comparisonKey));
    const valid = run => Array.isArray(run) && run.length === 4 && run.every(v => v === null || Number.isFinite(v));
    if (valid(saved?.before) && Number.isFinite(saved.time)) {
        previous = saved.before;
        latest = valid(saved.after) ? saved.after : null;
        byId('sampleStatus').textContent = 'Baseline from ' + new Date(saved.time).toLocaleString();
    }
} catch { /* Storage can be unavailable in a private browser window. */ }
byId('clearComparison').onclick = () => {
    previous = latest = null;
    try { localStorage.removeItem(comparisonKey); } catch { /* Session only. */ }
    byId('sampleStatus').textContent = 'Ready to measure';
    showComparison();
};
let recentPing = null;
const metrics = [['CPU usage','%'], ['Memory','GB'], ['Processes',''], ['Latency','ms']];
function showComparison() {
    const table = document.createElement('table');
    const header = table.insertRow();
    for (const title of ['Average', 'Baseline', 'After', 'Change']) header.insertCell().textContent = title;
    metrics.forEach(([name, unit], i) => {
        const row = table.insertRow();
        const before = previous?.[i];
        const after = latest?.[i];
        const delta = Number.isFinite(before) && Number.isFinite(after) ? after - before : null;
        const format = (value, suffix) => Number.isFinite(value) ? Number(value.toFixed(2)) + ' ' + suffix : '—';
        for (const cell of [name,format(before,unit),format(after,unit),format(delta,i === 0 ? 'pp' : unit)]) row.insertCell().textContent = cell;
    });
    byId('comparison').replaceChildren(table);
    byId('clearComparison').hidden = !!sampleRun || !previous;
    byId('sampleButton').textContent = sampleRun ? 'Cancel run' : latest ? 'New baseline' : previous ? 'Record again' : 'Record baseline';
}
byId('compareBtn').onclick = () => {
    showComparison();
    byId('compareDialog').showModal();
};
byId('sampleButton').onclick = () => {
    if (sampleRun) {
        sampleRun = null;
        byId('sampleStatus').textContent = 'Run cancelled';
    } else {
        sampleRun = [];
        recentPing = null;
        byId('sampleStatus').textContent = 'Collecting samples…';
    }
    showComparison();
};
function recordMetrics(data) {
    const state = byId('engineState');
    state.textContent = data.dryRun ? 'Dry run' : 'Live';
    state.classList.toggle('online', !data.dryRun);
    const values = [data.cpuLoad, data.ram?.used, data.processCount, recentPing];
    drawTrend('cpu', values[0]);
    drawTrend('ram', values[1]);
    drawTrend('proc', values[2]);
    if (!sampleRun) return;
    sampleRun.push(values);
    recentPing = null;
    byId('sampleStatus').textContent = sampleRun.length + ' of 10 samples';
    if (sampleRun.length < 10) return;
    const averages = metrics.map((_, i) => {
        const valid = sampleRun.map(row => row[i]).filter(Number.isFinite);
        return valid.length ? valid.reduce((total, n) => total + n, 0) / valid.length : null;
    });
    if (!previous || latest) {
        previous = averages;
        latest = null;
    } else {
        latest = averages;
    }
    sampleRun = null;
    const sampleStatus = byId('sampleStatus');
    try {
        const time = latest ? JSON.parse(localStorage.getItem(comparisonKey))?.time : Date.now();
        localStorage.setItem(comparisonKey, JSON.stringify({ before: previous, after: latest, time }));
        sampleStatus.textContent = latest ? 'CPU change is in percentage points (pp).' : 'Baseline saved on this PC across restarts.';
    } catch {
        sampleStatus.textContent = 'Results available for this session only.';
    }
    showComparison();
}

// Drawn once per theme, in that profile's own colour from the theme. The fixed
// seed keeps the landscape the same every time.
function paintProfile(canvas, scene) {
    const context = canvas.getContext('2d');
    const width = 420;
    const height = 230;
    canvas.width = width * 2;
    canvas.height = height * 2;
    context.scale(2, 2);
    let seed = 934;
    function random() {
        seed = seed * 16807 % 2147483647;
        return seed / 2147483647;
    }
    const city = scene === 'Gaming';
    const night = scene === 'Privacy';
    // Everything in the scene is one of the theme's colours at another depth.
    const theme = getComputedStyle(document.documentElement);
    const ink = n => theme.getPropertyValue(n === 1 ? '--accent' : '--accent-' + n).trim();
    const tone = ink(city ? 2 : night ? 3 : 1);
    const light = ink(night ? 1 : 4);
    const shade = WTTheme.shade;
    const palette = [shade(tone,.23,.55), shade(tone,.55,.95), shade(city ? light : tone,.8,.85),
        shade(tone,.37,.7), shade(tone,.27,.6), shade(tone,.19,.4)];
    const sun = shade(light,.9,.5);
    const glint = shade(tone,.9,.45);
    const sky = context.createLinearGradient(0,0,0,175);
    sky.addColorStop(0,palette[0]);
    sky.addColorStop(.63,palette[1]);
    sky.addColorStop(1,palette[2]);
    context.fillStyle = sky;
    context.fillRect(0,0,width,height);
    for (let i = 0; i < 175; i++) {
        context.fillStyle = 'rgba(255,255,255,' + random() * .8 + ')';
        context.fillRect(random()*width,random()*132,random()*1.6,.9);
    }
    const x = night ? 328 : 321;
    const y = night ? 65 : city ? 115 : 112;
    const radius = night ? 25 : city ? 55 : 36;
    context.save();
    context.beginPath();
    context.arc(x,y,radius,0,Math.PI*2);
    if (night) context.clip();
    if (night) context.arc(x-8,y-6,radius-2,0,Math.PI*2,true);
    context.shadowBlur = 56;
    context.shadowColor = palette[2];
    context.fillStyle = night ? glint : sun;
    context.fill('evenodd');
    if (city) {
        context.clip();
        for (let j=0; j<12; j++) {
            context.fillStyle = shade(tone,.55,1);
            context.fillRect(x-radius, y-22+j*7, radius*2, 1+j*.45);
        }
    }
    context.restore();

    if (city) {
        for (let layer=0; layer<3; layer++) {
            for (let left=0; left<width;) {
                const size = 6 + random()*17;
                const top = 143 + layer*21 - random() * (Math.min(110,Math.abs(left-x))*.62+14);
                context.fillStyle = palette[3+layer];
                context.fillRect(left,top,size,height-top);
                if (random()>.6) context.fillRect(left+size/2,top-11,1,15);
                context.fillStyle = random()>.5 ? shade(tone,.78) : shade(light,.85);
                for (let row=top+5; row<176; row+=5) {
                    for (let col=left+2; col<left+size-2; col+=4) {
                        if (random()>.71) context.fillRect(col,row,2,1.4);
                    }
                }
                left += size+1;
            }
        }
        context.fillStyle = shade(tone,.2,.5);
        context.fillRect(0,173,width,57);
        context.beginPath();
        for (let j=-18;j<16;j++) {
            context.moveTo(x+j*4,173);
            context.lineTo(x+j*46,height);
        }
        for (let j=0;j<9;j++) {
            context.moveTo(0,173+j*j);
            context.lineTo(width,173+j*j);
        }
        context.strokeStyle = shade(tone,.62) + 'ac';
        context.lineWidth = .8;
        context.stroke();
    } else {
        for (let layer=0; layer<3; layer++) {
            let roughness = 0;
            const ridge = [];
            for (let i=0; i<=width; i++) {
                roughness = roughness*.94 + (random()-.5)*4;
                const peak = Math.max(0, 1 - Math.abs(i - (night ? 363 : 392) + layer*38)/66);
                ridge.push(138 + layer*31 + 13*Math.sin(i/35+layer*3) + roughness - peak*(night?83:36));
            }
            context.fillStyle = palette[3+layer];
            context.beginPath();
            context.moveTo(0,height);
            ridge.forEach((level,i)=>context.lineTo(i,level));
            context.lineTo(width,height);
            context.fill();
            if (night && layer===0) {
                context.fillStyle = glint + 'b0';
                for (let i=0; i<width; i++) {
                    if (ridge[i]<110) context.fillRect(i,ridge[i],1,(110-ridge[i])*(.3+random()*.33));
                }
            }
            if (layer>0) {
                context.fillStyle = palette[3+layer];
                for (let i=0; i<width; i+=2) {
                    const size = (random()*23+3) * layer;
                    context.beginPath();
                    context.moveTo(i,ridge[i]-size);
                    context.lineTo(i+size/6,ridge[i]+5);
                    context.lineTo(i-size/6,ridge[i]+5);
                    context.fill();
                }
            }
        }
    }
}
function paintTheme() {
    for (const card of document.querySelectorAll('.profile')) paintProfile(card.querySelector('canvas'), card.dataset.profile);
    for (const id of Object.keys(trends)) paintTrend(id);
}
paintTheme();
let themeFrame = 0;
window.addEventListener('wt-theme', () => {
    // One repaint per frame, however fast someone sweeps across the theme wheel.
    cancelAnimationFrame(themeFrame);
    themeFrame = requestAnimationFrame(paintTheme);
});

const scanDialog = byId('scanDialog');
let scanGeneration = 0;
scanDialog.onclose = () => { scanGeneration++; };

function scanFinding(label, detail, action, onClick) {
    const row = document.createElement('div');
    row.className = 'scan-row';
    const title = document.createElement('strong');
    title.textContent = label;
    const description = document.createElement('small');
    description.textContent = detail;
    title.append(description);
    const button = document.createElement('button');
    button.className = 'text-action';
    button.innerHTML = '<span></span>' + wtIcon('arrow');
    button.firstChild.textContent = action;
    button.onclick = () => {
        scanDialog.close();
        onClick();
    };
    row.append(title, button);
    byId('scanResults').append(row);
}

function showScanFindings(processes, startup) {
    const groups = new Map();
    for (const process of processes) {
        if (!process.id || !process.name || process.isBackend) continue;
        const key = process.name.toLowerCase();
        const group = groups.get(key) || { name: process.name, memory: 0, cpu: null, count: 0 };
        group.count++;
        group.memory += process.memoryMB;
        if (Number.isFinite(process.cpuPercent)) group.cpu = (group.cpu ?? 0) + process.cpuPercent;
        groups.set(key, group);
    }
    const apps = Array.from(groups.values());
    const memory = value => value >= 1024 ? (value / 1024).toFixed(1) + ' GB' : Math.round(value) + ' MB';
    for (const key of ['cpu','memory']) {
        const isCpu = key === 'cpu';
        const top = apps.sort((a,b) => (b[key] ?? -1) - (a[key] ?? -1))[0];
        if (!top || !top[key]) continue;
        const reading = isCpu ? top.cpu.toFixed(1) + '% CPU' : memory(top.memory) + ' working set';
        scanFinding(top.name + ' · ' + reading,
            (isCpu ? 'Highest recent CPU use' : 'Largest memory use') + ' across ' + top.count + (top.count === 1 ? ' process' : ' processes'),
            'Inspect', () => {
                byId('processSearch').value = top.name;
                byId('processSort').value = isCpu ? 'cpuPercent' : 'memoryMB';
                openTab('tab-processes');
                renderProcesses();
            });
    }
    const enabled = startup.filter(item => item.enabled && item.scope !== 'Inventory');
    const running = enabled.filter(item => Number.isFinite(item.memoryMB));
    scanFinding(enabled.length + ' enabled startup entries',
        running.length + ' matched running apps. Turn off optional launches to reduce work at sign-in.',
        'Review', () => {
            byId('startupSearch').value = '';
            byId('startupFilter').value = 'enabled';
            openTab('tab-startup');
        });
}

async function scanPerformance() {
    const generation = ++scanGeneration;
    const status = byId('scanStatus');
    byId('scanAgain').disabled = true;
    byId('scanResults').replaceChildren();
    status.textContent = 'Sampling CPU and memory for four seconds…';
    try {
        await dashboardRequest('/api/processes');
        if (generation !== scanGeneration) return;
        const [startup] = await Promise.all([
            dashboardRequest('/api/startup'),
            new Promise(resolve => setTimeout(resolve, 4000))
        ]);
        if (generation !== scanGeneration) return;
        const processes = await dashboardRequest('/api/processes');
        if (generation !== scanGeneration) return;
        processRows = Array.isArray(processes) ? processes : [processes];
        showScanFindings(processRows, startup);
        status.textContent = 'Grouped by process name. High usage can be normal for an active game or app. Shared memory may be counted more than once.';
    } catch (error) {
        if (generation === scanGeneration) status.textContent = 'Scan interrupted. ' + error.message;
    } finally {
        if (generation === scanGeneration) byId('scanAgain').disabled = false;
    }
}

byId('scanBtn').onclick = () => {
    scanDialog.showModal();
    scanPerformance();
};
byId('scanAgain').onclick = scanPerformance;
