// Checks the look of the app without starting it:
//   - every theme keeps text, accents and button labels readable
//   - every icon a screen asks for exists in public/js/icons.js, and no screen
//     draws its own one-off icon or uses a text glyph as an icon
//   - css/style.css only reads variables that something defines
// Run with: node tools/test-themes.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const read = (...parts) => fs.readFileSync(path.join(PUBLIC, ...parts), 'utf8');

let passed = 0;
let failed = 0;
function Check(name, ok, detail) {
    if (ok) { passed++; console.log('  PASS  ' + name); return; }
    failed++;
    console.log('  FAIL  ' + name + (detail ? '\n        ' + detail : ''));
}

const root = { style: { setProperty() {} }, setAttribute() {} };
const window = { dispatchEvent() {} };
const sandbox = {
    window, document: { documentElement: root, body: null }, CustomEvent: class {},
    localStorage: { getItem: () => null, setItem() {} }
};
vm.runInNewContext(read('js', 'themes.js'), sandbox);
vm.runInNewContext(read('js', 'icons.js'), sandbox);
const { WTTheme, WTIcons } = window;

console.log('\n--- themes ---');
const themes = WTTheme.list();
Check('13 themes with unique ids', new Set(themes.map(t => t.id)).size === 13);
Check('Aurora is the default', WTTheme.current() === 'aurora');
const pairs = [
    // text, background, minimum contrast (WCAG AA is 4.5 for normal text)
    ['--text-primary', '--surface', 10], ['--text-secondary', '--surface', 5.5],
    ['--text-muted', '--surface', 4.5], ['--text-muted', '--bg-surface', 4.5], ['--text-muted', '--bg-base', 4.5],
    ['--text-secondary', '--surface-high', 4.5],
    ['--accent', '--surface', 4.5], ['--accent', '--bg-surface', 4.5], ['--accent', '--bg-base', 4.5],
    ['--accent-2', '--surface', 4.5], ['--accent-3', '--surface', 4.5], ['--accent-4', '--surface', 4.5],
    ['--on-accent', '--accent', 4.5], ['--on-accent', '--accent-hover', 4.5]
];
for (const theme of themes) {
    const low = pairs
        .map(([fg, bg, min]) => ({ fg, bg, min, got: WTTheme.contrast(theme.vars[fg], theme.vars[bg]) }))
        .filter(p => !(p.got >= p.min))
        .map(p => `${p.fg} on ${p.bg} is ${p.got.toFixed(2)}, needs ${p.min}`);
    Check(theme.name + ' is readable', low.length === 0, low.join('; '));
}

console.log('\n--- icons ---');
const screens = {
    'index.html': read('index.html'), 'splash.html': read('splash.html'),
    'app.js': read('js', 'app.js'), 'dashboard.js': read('js', 'dashboard.js')
};
const known = new Set(WTIcons.names);
for (const [name, source] of Object.entries(screens)) {
    const used = [...source.matchAll(/href="#i-([a-z]+)"|wtIcon\(["']([a-z]+)["']/g)].map(m => m[1] || m[2]);
    const missing = used.filter(icon => !known.has(icon));
    Check(name + ' only uses icons from the set (' + used.length + ')', missing.length === 0, missing.join(', '));
    // The window buttons keep the plain Windows glyphs, the theme wheel is a control.
    const own = [...source.matchAll(/<svg(?![^>]*class="(?:icon|wheel-graph|win-glyph)[ "])[^>]*>/g)].map(m => m[0].slice(0, 80));
    Check(name + ' draws no one-off icons', own.length === 0, own.join('\n        '));
    const glyphs = source.replace(/\/\/.*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '').match(/[\u2190-\u21ff\u2600-\u27bf\u00d7]/g) || [];
    Check(name + ' uses no text glyphs as icons', glyphs.length === 0, glyphs.join(' '));
}
const categories = [...fs.readFileSync(path.join(__dirname, '..', 'server.ps1'), 'utf8')
    .matchAll(/@\{ *id="[^"]+"; *category="([^"]+)"/g)].map(m => m[1]);
const plain = [...new Set(categories)].filter(c => WTIcons.category(c) === 'sliders' || !known.has(WTIcons.category(c)));
Check('every catalog category has its own icon', categories.length > 100 && plain.length === 0, plain.join(', '));

console.log('\n--- stylesheet ---');
const css = read('css', 'style.css');
const defined = new Set([...(css + screens['index.html'] + screens['app.js']).matchAll(/(--[a-z0-9-]+)["']?\s*[:,]/g)].map(m => m[1]));
Object.keys(themes[0].vars).forEach(name => defined.add(name));
for (const [name, source] of Object.entries({ ...screens, 'style.css': css })) {
    const unknown = [...source.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1]).filter(v => !defined.has(v));
    Check(name + ' reads only defined variables', unknown.length === 0, [...new Set(unknown)].join(', '));
}

console.log('\n=== RESULT ===\n  passed: ' + passed + '\n  failed: ' + failed);
process.exit(failed ? 1 : 0);
