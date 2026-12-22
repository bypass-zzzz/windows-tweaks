/* ==============================================================================
   WINDOWS TWEAKS — ICON SET (js/icons.js)

   Every icon in the app comes from this file. They share one grid (24x24), one
   line weight (1.75, round caps) and one two-tone treatment: a soft fill layer
   under the line work. Both layers use currentColor, so an icon always follows
   the text colour around it and therefore the active theme.

   In HTML:  <svg class="icon" aria-hidden="true"><use href="#i-shield"/></svg>
   In JS:    wtIcon("shield")            -> the same markup as a string

   To add one, add an entry below: [fill layer, line layer, dots]. The first two
   are SVG path data, dots are [x, y] pairs. tools/test-themes.js fails if any
   screen uses a name that is missing here.
   ============================================================================== */
(function () {
    "use strict";

    var circle = function (x, y, r) {
        return "M" + (x - r) + " " + y + "a" + r + " " + r + " 0 1 0 " + 2 * r + " 0a" + r + " " + r + " 0 1 0 " + -2 * r + " 0Z";
    };
    var rect = function (x, y, w, h, r) {
        return "M" + (x + r) + " " + y + "h" + (w - 2 * r) + "a" + r + " " + r + " 0 0 1 " + r + " " + r +
            "v" + (h - 2 * r) + "a" + r + " " + r + " 0 0 1 " + -r + " " + r +
            "h" + -(w - 2 * r) + "a" + r + " " + r + " 0 0 1 " + -r + " " + -r +
            "v" + -(h - 2 * r) + "a" + r + " " + r + " 0 0 1 " + r + " " + -r + "Z";
    };
    var DISC = circle(12, 12, 9);
    var WINDOW = rect(3, 4, 18, 16, 3);
    var SHIELD = "M12 2.8 4.5 5.6v5.6c0 4.6 3 8.1 7.5 10 4.5-1.9 7.5-5.4 7.5-10V5.6Z";

    var ICONS = {
        /* Pages */
        overview:    [rect(3.5, 3.5, 7, 7, 2) + rect(13.5, 13.5, 7, 7, 2), rect(3.5, 3.5, 7, 7, 2) + rect(13.5, 3.5, 7, 7, 2) + rect(13.5, 13.5, 7, 7, 2) + rect(3.5, 13.5, 7, 7, 2)],
        tweaks:      [rect(3, 4, 18, 7, 3.5) + rect(3, 13, 18, 7, 3.5), rect(3, 4, 18, 7, 3.5) + rect(3, 13, 18, 7, 3.5), [[17.3, 7.5, 1.7], [6.7, 16.5, 1.7]]],
        performance: ["M4.2 18.5a9 9 0 1 1 15.6 0Z", "M4.2 18.5a9 9 0 1 1 15.6 0ZM12 14l3.8-4.6", [[12, 14, 1.7]]],
        chip:        [rect(5.5, 5.5, 13, 13, 2.5), rect(5.5, 5.5, 13, 13, 2.5) + rect(9.7, 9.7, 4.6, 4.6, 1) + "M9.5 2.5v3M14.5 2.5v3M9.5 18.5v3M14.5 18.5v3M2.5 9.5h3M2.5 14.5h3M18.5 9.5h3M18.5 14.5h3"],
        network:     [DISC, DISC + "M3.2 12h17.6M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9c-2.6-2.6-3.9-5.6-3.9-9S9.4 5.6 12 3Z"],
        processes:   [WINDOW, WINDOW + "M6.3 12.5h2.3l2.1-4.5 2.9 8 1.8-3.5h2.3"],
        startup:     [circle(12, 12.8, 8.2), "M12 3v8.5M7.4 6a8.2 8.2 0 1 0 9.2 0"],
        services:    ["M10.1 5.6L10.4 2.9L13.6 2.9L13.9 5.6L15.2 6.1L17.3 4.5L19.5 6.7L17.9 8.8L18.4 10.1L21.1 10.4L21.1 13.6L18.4 13.9L17.9 15.2L19.5 17.3L17.3 19.5L15.2 17.9L13.9 18.4L13.6 21.1L10.4 21.1L10.1 18.4L8.8 17.9L6.7 19.5L4.5 17.3L6.1 15.2L5.6 13.9L2.9 13.6L2.9 10.4L5.6 10.1L6.1 8.8L4.5 6.7L6.7 4.5L8.8 6.1Z", "M10.1 5.6L10.4 2.9L13.6 2.9L13.9 5.6L15.2 6.1L17.3 4.5L19.5 6.7L17.9 8.8L18.4 10.1L21.1 10.4L21.1 13.6L18.4 13.9L17.9 15.2L19.5 17.3L17.3 19.5L15.2 17.9L13.9 18.4L13.6 21.1L10.4 21.1L10.1 18.4L8.8 17.9L6.7 19.5L4.5 17.3L6.1 15.2L5.6 13.9L2.9 13.6L2.9 10.4L5.6 10.1L6.1 8.8L4.5 6.7L6.7 4.5L8.8 6.1Z" + circle(12, 12, 2.9)],
        log:         [WINDOW, WINDOW + "M7 9.3l3 2.7-3 2.7M12.7 15H17"],

        /* Readings and hardware */
        memory:      [rect(2.5, 6, 19, 10, 2), rect(2.5, 6, 19, 10, 2) + "M7.2 9.7v2.6M12 9.7v2.6M16.8 9.7v2.6M6 16v2.5M10 16v2.5M14 16v2.5M18 16v2.5"],
        activity:    [DISC, DISC + "M6.3 12.3h2.3l2.1-4.3 2.8 8 1.9-3.7h2.3"],
        latency:     ["M12 20 2.5 9.2a14 14 0 0 1 19 0Z", "M2.5 9.2a14 14 0 0 1 19 0M5.7 12.8a9.3 9.3 0 0 1 12.6 0M8.9 16.3a4.6 4.6 0 0 1 6.2 0", [[12, 19.4, 1.3]]],
        gpu:         [rect(4, 6.5, 17.5, 10.5, 2), rect(4, 6.5, 17.5, 10.5, 2) + circle(14.7, 11.75, 2.9) + "M2 4v16M8 9.8v3.9M8 17v2.5M12 17v2.5"],
        clock:       [DISC, DISC + "M12 7v5.2l3.4 2"],
        calendar:    [rect(3.5, 5, 17, 15.5, 3), rect(3.5, 5, 17, 15.5, 3) + "M3.5 10h17M8 3v4M16 3v4m-7 8.2 2.1 2 3.9-4"],
        packet:      ["M12 2.8 20 7.2v9.6l-8 4.4-8-4.4V7.2Z", "M12 2.8 20 7.2v9.6l-8 4.4-8-4.4V7.2ZM4.3 7.4 12 11.7l7.7-4.3M12 11.7v9.2"],
        route:       [circle(6, 18.5, 2.5) + circle(18, 5.5, 2.5), circle(6, 18.5, 2.5) + circle(18, 5.5, 2.5) + "M8.5 18.5h6a3.25 3.25 0 0 0 0-6.5h-5a3.25 3.25 0 0 1 0-6.5h6"],
        layers:      ["M12 3 21 7.8 12 12.6 3 7.8Z", "M12 3 21 7.8 12 12.6 3 7.8ZM3 12.2l9 4.8 9-4.8M3 16.5l9 4.8 9-4.8"],
        transfer:    [rect(3, 3, 18, 18, 4), rect(3, 3, 18, 18, 4) + "M9 16.5v-9M6.5 10 9 7.5l2.5 2.5M15 7.5v9M12.5 14l2.5 2.5 2.5-2.5"],
        sliders:     [circle(14.5, 7, 2.6) + circle(9.5, 17, 2.6), circle(14.5, 7, 2.6) + circle(9.5, 17, 2.6) + "M3.5 7h8.4M17.1 7h3.4M3.5 17h3.4M12.1 17h8.4"],

        /* Profiles and setting categories */
        desktop:     [rect(2.5, 4, 19, 12.5, 2.5), rect(2.5, 4, 19, 12.5, 2.5) + "M12 16.5V20M8 20h8"],
        gaming:      ["M7.5 6.5h9a5 5 0 0 1 4.9 4l.9 4.6a2.9 2.9 0 0 1-5.1 2.3l-1.8-1.9H8.6l-1.8 1.9a2.9 2.9 0 0 1-5.1-2.3l.9-4.6a5 5 0 0 1 4.9-4Z", "M7.5 6.5h9a5 5 0 0 1 4.9 4l.9 4.6a2.9 2.9 0 0 1-5.1 2.3l-1.8-1.9H8.6l-1.8 1.9a2.9 2.9 0 0 1-5.1-2.3l.9-4.6a5 5 0 0 1 4.9-4ZM8 9.5v3M6.5 11h3", [[14.8, 12.2, 1.05], [17, 10, 1.05]]],
        privacy:     [SHIELD, SHIELD + "M8.6 11.9l2.4 2.4 4.4-4.7"],
        browser:     [WINDOW, WINDOW + "M3 9h18", [[6.4, 6.5, .85], [9.2, 6.5, .85]]],
        bell:        ["M6 10a6 6 0 1 1 12 0c0 4.5 1.2 5.6 2 6.8H4c.8-1.2 2-2.3 2-6.8Z", "M6 10a6 6 0 1 1 12 0c0 4.5 1.2 5.6 2 6.8H4c.8-1.2 2-2.3 2-6.8ZM9.8 19.9a2.4 2.4 0 0 0 4.4 0"],
        folder:      ["M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2.4 2.7h7a2.5 2.5 0 0 1 2.5 2.5V17a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17Z", "M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6l2.4 2.7h7a2.5 2.5 0 0 1 2.5 2.5V17a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17ZM3 11.5h18"],
        taskbar:     [WINDOW, WINDOW + "M3 15h18M10 17.5h4"],
        sparkle:     ["M10.5 3.5c.9 4.7 2.8 6.6 7.5 7.5-4.7.9-6.6 2.8-7.5 7.5-.9-4.7-2.8-6.6-7.5-7.5 4.7-.9 6.6-2.8 7.5-7.5Z", "M10.5 3.5c.9 4.7 2.8 6.6 7.5 7.5-4.7.9-6.6 2.8-7.5 7.5-.9-4.7-2.8-6.6-7.5-7.5 4.7-.9 6.6-2.8 7.5-7.5ZM18.5 15.5v5M16 18h5"],

        /* Actions */
        search:      [circle(10.8, 10.8, 6.8), circle(10.8, 10.8, 6.8) + "M15.9 15.9l4.6 4.6"],
        scan:        [rect(3, 3, 18, 18, 3), "M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M6.5 12.4h2.2l2-4.3 2.9 8 1.8-3.7h2.1"],
        compare:     [rect(10, 4, 4, 16, 1.4), rect(3.5, 11.5, 4, 8.5, 1.4) + rect(10, 4, 4, 16, 1.4) + rect(16.5, 8, 4, 12, 1.4)],
        shield:      [SHIELD, SHIELD + "M12 8.7v6M9 11.7h6"],
        reset:       [circle(12, 12, 8.3), "M4 4v5.3h5.3M4.4 9.3a8.3 8.3 0 1 1-.5 4.2"],
        undo:        [circle(12, 12, 8.3), "M4 4v5.3h5.3M4.4 9.3a8.3 8.3 0 1 1-.5 4.2M12 8v4.3l2.9 1.7"],
        refresh:     [circle(12, 12, 8), "M20 4.3v5h-5M4 19.7v-5h5M19.4 9.3A8 8 0 0 0 5.6 7.2M4.6 14.7a8 8 0 0 0 13.8 2.1"],
        restart:     [circle(12, 12, 8.3), "M20 4v5.3h-5.3M19.6 9.3a8.3 8.3 0 1 0 .5 4.2"],
        update:      [DISC, DISC + "M12 7.3v8.9M8.4 12.7 12 16.3l3.6-3.6"],
        palette:     ["M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-1.3-1-1.6-1-2.8 0-1 .8-1.8 1.9-1.8H17a4 4 0 0 0 4-4C21 6.3 17 3 12 3Z", "M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.9 0-1.3-1-1.6-1-2.8 0-1 .8-1.8 1.9-1.8H17a4 4 0 0 0 4-4C21 6.3 17 3 12 3Z", [[7.4, 12.4, 1.2], [9.4, 8, 1.2], [14.4, 7.4, 1.2]]],
        trash:       ["M5 7h14l-1 11.5a2.2 2.2 0 0 1-2.2 2H8.2A2.2 2.2 0 0 1 6 18.5Z", "M5 7h14l-1 11.5a2.2 2.2 0 0 1-2.2 2H8.2A2.2 2.2 0 0 1 6 18.5ZM3.5 7h17M9 7V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v2M10 11v5.5M14 11v5.5"],
        arrow:       ["", "M5 12h14M13 6l6 6-6 6"],
        close:       ["", "M6 6l12 12M18 6 6 18"],

        /* Status */
        success:     [DISC, DISC + "M8.2 12.3l2.6 2.6 5-5.3"],
        info:        [DISC, DISC + "M12 11.2v5.3", [[12, 7.7, 1.1]]],
        error:       [DISC, DISC + "M9 9l6 6M15 9l-6 6"],
        warning:     ["M10.3 4.2 2.7 17.5a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z", "M10.3 4.2 2.7 17.5a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0ZM12 9.3v4.3", [[12, 16.9, 1.1]]],
        cloud:       ["M7 19a4.6 4.6 0 0 1-.6-9.2 6 6 0 0 1 11.5 1.3A4 4 0 0 1 17.5 19Z", "M7 19a4.6 4.6 0 0 1-.6-9.2 6 6 0 0 1 11.5 1.3A4 4 0 0 1 17.5 19Z"]
    };

    /* The app's mark. Filled with the theme's own colours, so it is the one icon
       that does not use currentColor. */
    var BOLT = "M13.6 2 4.4 13.4a.9.9 0 0 0 .7 1.5h5.3l-1.5 6.5c-.2 1 .9 1.5 1.5.8l9.3-11.6a.9.9 0 0 0-.7-1.5h-5.3l1.4-6.3c.2-.9-.9-1.5-1.5-.8Z";

    /* Which icon stands for each catalog category. */
    var CATEGORIES = {
        "Gaming": "gaming", "Network": "network", "Browser": "browser", "Privacy": "privacy",
        "Notifications": "bell", "Explorer": "folder", "Interface": "taskbar", "System": "chip",
        "Updates": "update", "AI Features": "sparkle"
    };

    function symbol(name) {
        var def = ICONS[name];
        return '<symbol id="i-' + name + '" viewBox="0 0 24 24">' +
            (def[0] ? '<path d="' + def[0] + '" fill="currentColor" fill-opacity=".2"/>' : "") +
            '<path d="' + def[1] + '" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>' +
            (def[2] || []).map(function (d) {
                return '<circle cx="' + d[0] + '" cy="' + d[1] + '" r="' + d[2] + '" fill="currentColor"/>';
            }).join("") + "</symbol>";
    }

    /* Injected rather than kept as an .svg file: the app loads from file://, where
       Chromium refuses <use> references into another document. */
    function mount() {
        if (document.getElementById("iconSprite")) return;
        var holder = document.createElement("div");
        holder.innerHTML = '<svg id="iconSprite" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
            '<linearGradient id="boltInk" x1=".75" y1="0" x2=".25" y2="1">' +
            '<stop offset="0" style="stop-color:var(--bolt-top)"/><stop offset=".5" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-3)"/>' +
            "</linearGradient></defs>" +
            Object.keys(ICONS).map(symbol).join("") +
            '<symbol id="i-bolt" viewBox="0 0 24 24"><path d="' + BOLT + '" fill="url(#boltInk)"/></symbol></svg>';
        document.body.insertBefore(holder.firstChild, document.body.firstChild);
    }

    window.wtIcon = function (name, className) {
        return '<svg class="icon' + (className ? " " + className : "") + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
    };
    window.WTIcons = {
        names: Object.keys(ICONS).concat("bolt"),
        category: function (name) { return CATEGORIES[name] || "sliders"; },
        mount: mount
    };
    if (document.body) mount();
})();
