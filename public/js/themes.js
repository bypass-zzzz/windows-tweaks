/* ==============================================================================
   WINDOWS TWEAKS — THEME ENGINE (js/themes.js)

   Loaded by index.html and splash.html before first paint. The active theme is
   written as CSS custom properties on <html>; css/style.css reads only those
   variables, so adding a theme = ONE entry in THEMES below.

   A theme is authored as:
     inks   four colours that belong together. inks[0] is the accent (buttons,
            switches, links, active page). All four colour the live graphs, the
            profile artwork and the logo, so the whole screen changes together.
     hue    tint of the backgrounds, as an OKLCH hue angle
     tint   strength of that tint
     lift   optional: raises (or lowers) the background brightness

   Backgrounds and text are placed on a fixed OKLCH lightness scale, and accents
   are lightened until they are readable. A dark accent such as Oxblood's red can
   therefore never end up as dark text on a dark panel. tools/test-themes.js
   checks the contrast of every theme.
   ============================================================================== */
(function () {
    "use strict";

    var STORE_KEY = "wt.theme";
    var DEFAULT_ID = "aurora";   // fresh installs, and saved ids that no longer exist
    var MIN_CONTRAST = 5.2;      // inks against the raised panel colour

    var THEMES = [
        { id: "aurora",   name: "Aurora",   note: "Mint and violet on midnight navy", inks: ["#60e8c2", "#af94ff", "#60baff", "#f8b965"], hue: 258, tint: 0.018,
          surfaces: { base: "#0b0f15", panel: "#10151d", raised: "#131922", text: "#f4f7fc", soft: "#aab5c6", quiet: "#96a4b9" } },
        { id: "obsidian", name: "Obsidian", note: "Neon rose on black glass",         inks: ["#ff4d6d", "#ff9166", "#d58bff", "#ffc56e"], hue: 10,  tint: 0.007, lift: -0.035 },
        { id: "oxblood",  name: "Oxblood",  note: "Deep wine and warm leather",       inks: ["#ee6158", "#e6a17c", "#d98cab", "#e5c48f"], hue: 18,  tint: 0.030 },
        { id: "midnight", name: "Midnight", note: "Periwinkle on deep indigo",        inks: ["#8f9dff", "#6cc4ff", "#bd9bff", "#8ee3e4"], hue: 277, tint: 0.045 },
        { id: "amethyst", name: "Amethyst", note: "Orchid and rose quartz",           inks: ["#c489ff", "#f48cd0", "#8fa5ff", "#ffba90"], hue: 306, tint: 0.036 },
        { id: "copper",   name: "Copper",   note: "Warm metal with a patina edge",    inks: ["#e49b60", "#86c7b2", "#dc8674", "#dfc582"], hue: 50,  tint: 0.013 },
        { id: "forest",   name: "Forest",   note: "Fern and moss under the canopy",   inks: ["#6dd38d", "#c6d870", "#5fcbb8", "#e8c670"], hue: 155, tint: 0.020 },
        { id: "prussian", name: "Prussian", note: "Blueprint blue and drafting ink",  inks: ["#62aeea", "#72d6d8", "#a0b5ff", "#e8cc90"], hue: 240, tint: 0.038 },
        { id: "azure",    name: "Azure",    note: "Electric sky on graphite",         inks: ["#2ec6ff", "#7ea5ff", "#5fe8da", "#ffd36b"], hue: 230, tint: 0.010 },
        { id: "molten",   name: "Molten",   note: "Lava orange over cooled rock",     inks: ["#ff7b47", "#ffb54d", "#ff6680", "#ffdc90"], hue: 38,  tint: 0.013 },
        { id: "gold",     name: "Gold",     note: "Brushed gold on warm charcoal",    inks: ["#e4bf52", "#f1dca0", "#dd9f56", "#bccc8e"], hue: 88,  tint: 0.011 },
        { id: "platinum", name: "Platinum", note: "Pure monochrome",                  inks: ["#f3f3f5", "#c0c2ca", "#dcdde2", "#a6a9b3"], hue: 270, tint: 0.002, lift: -0.02 },
        { id: "slate",    name: "Slate",    note: "Soft steel blue, lower contrast",  inks: ["#afc3d9", "#94d3d8", "#beb9e8", "#e2d2aa"], hue: 250, tint: 0.022, lift: 0.055 }
    ];

    /* ---------- colour math ---------- */
    function parse(value) {
        var n = parseInt(String(value).replace("#", ""), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function hex(rgb) {
        return "#" + rgb.map(function (v) {
            return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
        }).join("");
    }
    function rgba(value, alpha) { return "rgba(" + parse(value).join(", ") + ", " + alpha + ")"; }
    function mix(a, b, t) {
        var x = parse(a), y = parse(b);
        return hex(x.map(function (v, i) { return v + (y[i] - v) * t; }));
    }
    function linear(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    function gamma(v) {
        v = Math.max(0, Math.min(1, v));
        return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    }
    function toOklch(value) {
        var c = parse(value).map(linear);
        var l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
        var m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
        var s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
        var a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
        var b = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
        return { l: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, c: Math.hypot(a, b), h: Math.atan2(b, a) * 180 / Math.PI };
    }
    function oklch(L, C, H) {
        var a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180);
        var l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
        var m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
        var s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
        return hex([
            gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
            gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
            gamma(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
        ]);
    }
    /* The same colour at another lightness. `chroma` scales how vivid it is. */
    function shade(value, L, chroma) {
        var c = toOklch(value);
        return oklch(L, c.c * (chroma === undefined ? 1 : chroma), c.h);
    }
    function luminance(value) {
        var c = parse(value).map(linear);
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    function contrast(a, b) {
        var x = luminance(a), y = luminance(b);
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    }
    function readable(value, background) {
        var c = toOklch(value);
        while (contrast(value, background) < MIN_CONTRAST && c.l < 0.97) {
            c.l += 0.01;
            value = oklch(c.l, c.c, c.h);
        }
        return value;
    }

    /* ---------- one theme -> every CSS variable ---------- */
    function derive(theme) {
        var lift = theme.lift || 0;
        var given = theme.surfaces || {};
        function surface(name, L, strength) { return given[name] || oklch(L, theme.tint * strength, theme.hue); }

        var base = surface("base", 0.168 + lift, 0.75);
        var panel = surface("panel", 0.196 + lift, 0.95);
        var raised = surface("raised", 0.213 + lift, 1.05);
        var high = surface("high", 0.255 + lift, 1.2);
        var text = surface("text", 0.975, 0.3);
        var soft = surface("soft", 0.79 + lift * 0.6, 1);
        var quiet = surface("quiet", 0.705 + lift * 0.8, 1.1);
        var inks = theme.inks.map(function (ink) { return readable(ink, raised); });
        var accent = inks[0];
        var onAccent = oklch(0.19, Math.min(toOklch(accent).c, 0.045), toOklch(accent).h);

        return {
            "--bg-base": base,
            "--bg-surface": panel,
            "--surface": raised,
            "--surface-high": high,
            "--text-primary": text,
            "--text-secondary": soft,
            "--text-muted": quiet,
            "--line": rgba(mix(accent, "#ffffff", 0.72), 0.085),
            "--line-strong": rgba(mix(accent, "#ffffff", 0.72), 0.17),
            "--hover": rgba(mix(accent, "#ffffff", 0.72), 0.05),
            "--accent": accent,
            "--accent-2": inks[1],
            "--accent-3": inks[2],
            "--accent-4": inks[3],
            "--accent-hover": mix(accent, "#ffffff", 0.18),
            "--accent-soft": rgba(accent, 0.12),
            "--accent-line": rgba(accent, 0.34),
            "--on-accent": onAccent,
            "--wash": rgba(accent, 0.075),
            "--wash-2": rgba(inks[1], 0.055),
            "--bolt-top": mix(accent, "#ffffff", 0.82)
        };
    }

    function byId(id) {
        for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
        return null;
    }

    function paint(theme) {
        var root = document.documentElement;
        var vars = derive(theme);
        for (var name in vars) root.style.setProperty(name, vars[name]);
        root.setAttribute("data-theme", theme.id);
        // Canvases cannot read CSS variables on their own, so they redraw on this.
        window.dispatchEvent(new CustomEvent("wt-theme", { detail: theme.id }));
    }

    function savedId() {
        try {
            var stored = localStorage.getItem(STORE_KEY);
            if (byId(stored)) return stored;
        } catch (_) { /* file:// storage may be unavailable */ }
        return DEFAULT_ID;
    }

    function describe(theme) {
        var vars = derive(theme);
        return {
            id: theme.id, name: theme.name, note: theme.note, vars: vars,
            inks: [vars["--accent"], vars["--accent-2"], vars["--accent-3"], vars["--accent-4"]]
        };
    }

    window.WTTheme = {
        KEY: STORE_KEY,
        list: function () { return THEMES.map(describe); },
        current: savedId,
        shade: shade,
        contrast: contrast,
        /* Show a theme without saving it. The picker uses this while browsing. */
        preview: function (id) { paint(byId(id) || byId(DEFAULT_ID)); },
        apply: function (id) {
            var theme = byId(id) || byId(DEFAULT_ID);
            paint(theme);
            try { localStorage.setItem(STORE_KEY, theme.id); } catch (_) { /* file:// storage may be unavailable */ }
            return describe(theme);
        },
        applySaved: function () { paint(byId(savedId())); }
    };
})();
