# Windows Tweaks

**Find what’s busy, change the settings you choose, and compare the results.**

Windows Tweaks is a Windows 10 and 11 desktop app with live resource graphs, guided profiles and 155 searchable settings. Start with a baseline, review one profile, then run the same workload again. A quieter desktop, fewer background processes and higher frame rates are different goals. Results depend on the apps, hardware and Windows build.

[Download v3.4.0](https://github.com/bypass-zzzz/windows-tweaks/releases/tag/v3.4.0) · [Latest installer and portable build](https://github.com/bypass-zzzz/windows-tweaks/releases/latest)

**Stuck on an old version?** Builds before v3.1.5 checked a private update feed that has since been retired, so they can never see or fetch newer releases on their own. If no update has arrived in a while, install the [latest release](https://github.com/bypass-zzzz/windows-tweaks/releases/latest) once - that re-points the app at the public feed, and every update after that arrives automatically.

## Contents

- [What the app does, tab by tab](#what-the-app-does-tab-by-tab)
- [The tweak engine](#the-tweak-engine)
- [Safety model](#safety-model)
- [Under the hood](#under-the-hood)
- [Verification tooling](#verification-tooling)
- [Build from source](#build-from-source)
- [Theming](#theming)
- [Notable design decisions](#notable-design-decisions)
- [Requirements](#requirements)

## What the app does, tab by tab

### 1. Overview

- **Live charts** show CPU usage, memory, process count and latency to Cloudflare. Hardware details and installed power plans are on the same page. High-performance plans can increase heat and battery use.
- **Find slowdowns** samples processes for four seconds, groups them by name, and links to the largest CPU and memory users and your startup entries. A busy foreground app may be doing exactly what you intended.
- **Everyday** and **Privacy** cover user preferences. **Gaming** offers 27 choices, including Game Mode, recording, graphics, Edge background activity, scheduling and power plans. Ten choices start selected when available. Review the rest for hardware requirements, battery use and security trade-offs. Machine-wide settings need administrator rights. Some settings need a restart.
- **Undo changes** restores selected profile values exactly, including settings that were previously absent, and switches back to the power plan that was active before the Gaming profile. The app keeps the first backup across launches under `HKCU\Software\WindowsTweaks\GuidedChanges`. If another app changed a value, review the warning in the activity log. Manual tweaks and power plans changed outside a profile are not covered.
- **Compare performance** averages ten readings per run. Record a baseline, make one change and repeat with the same apps and workload. The baseline and latest averages stay on this PC across restarts until you select Clear or record a new baseline. CPU differences use percentage points. Missing latency measurements are excluded. These readings cannot establish an FPS gain.
- **Ctrl+K** searches the settings catalog and jumps to a control. General tweaks also has category and state filters.

### 2. Network and Ping Lab

- **MTU** - locks the active subinterface to the standard 1500. (A previous version forced 1280; see [Notable design decisions](#notable-design-decisions).)
- **DNS benchmark and switcher** - measures Cloudflare / Google / Quad9 resolution latency side by side and applies the winner in one click.
- **Network Components** - everything the active adapter is bound to, with "Keep IPv4 and QoS" (fenced with an honest warning that disabling IPv6 breaks Steam, parts of Windows Update and some VPNs) and a one-click **Restore** that puts back exactly what was changed. IPv4 and the QoS Packet Scheduler binding are never touched.
- **TCP/IP stack and NIC offloads** - Nagle's algorithm (`TCPNoDelay`), delayed ACKs (`TcpAckFrequency`), Windows network throttling, receive-side scaling, NIC checksum offload and Energy-Efficient Ethernet, QoS reserved bandwidth, and an ephemeral-port / TIME_WAIT expansion.
- **Network and Ping settings** - the catalog's network group (LLMNR, WPAD auto-proxy, SMB1, Teredo/ISATAP/6to4 tunnels, TCP receive window, NCSI probes, and more).

### 3. Kernel and Latency Tuning

- **GPU and display latency** - Hardware-Accelerated GPU Scheduling (HAGS), windowed-game flip-model optimizations, GameDVR / background capture off, and GPU MSI interrupt priority raised to High.
- **CPU timers and memory latency** - dynamic ticks disabled (`disabledynamictick`), native invariant TSC enforced (`useplatformtick`), the kernel pinned in RAM (`DisablePagingExecutive`), and the Hybrid Low Latency power plan with USB selective-suspend off (carries a "not for laptops with bad cooling" warning, because it keeps the CPU out of idle states by design).
- **Windows Gaming and Responsiveness** - Game Mode, transparency/Acrylic off, instant menus (`MenuShowDelay = 0`), raw mouse input (no pointer acceleration), memory compression off, CPU min/max frequency pinned at 100%, and on NVIDIA machines the low-latency driver flag.

### 4. Processes and Debloater

- **Live process manager** shows recent CPU usage and working-set memory. Search by name or PID and sort by usage. CPU percentages appear after a second reading. Ending a process requires a matching start time and PID. Protected processes and session-zero services are excluded.
- **Standby RAM purge.**
- **Scheduled telemetry tasks** - the Windows tasks that phone home on a schedule (compatibility telemetry, CEIP uploads), each individually switchable plus "Disable All". The app tracks the real task names Windows uses across builds and falls back to the legacy name where needed.

### 5. Startup Apps

Review sign-in entries sorted by the current working sets of apps with matching executable paths. Filter to enabled apps or running matches. A dash means no exact match was available. Changing a switch affects the next sign-in.

### 6. Windows Services

Every service on the machine (270-plus on a typical install), grouped into a spectrum from "obvious background consumer junk" to "things Windows cannot boot without": Telemetry, Windows Update, Xbox and gaming, consumer bloatware, cloud integration, printing/media, search and indexing, Bluetooth and device discovery, vendor/driver services, security, networking, and Windows core.

- A switch that is **on** means Windows can run the service. **Off** means it is stopped and stays off. Scheduled tasks work the same way.
- Start type and live status are read from the **Service Control Manager**, never assumed.
- Only the groups it is safe to bulk-disable offer a bulk button, and even then each write is gated by a per-service allow-list of vetted services.
- **Vendor, Security, Networking and Core groups are read-only** - the note on each explains why (vendor services belong to your drivers; core services keep the machine bootable).
- Windows' own description text is used for most services (it is Microsoft's text and therefore honest); the app only overrides descriptions where Windows is vague about what turning the service off actually does.

### 7. Performance Tweaks Catalog

Review warnings before changing advanced settings. Some affect security, battery life or stability. A successful read-back confirms the configured value. Support and performance effects depend on the Windows edition, hardware, drivers and policy.

Entries that need a reboot are marked. The catalog includes dropdown-style tweaks (currently 6) such as the SysMain mode and the MMCSS scheduling categories, which read a single named value and render "Windows default" honestly when the value has never been written - because 0 is often a real, deliberate choice and must not collapse into "unset".

### 8. General Tweaks

Categories start collapsed and show how many settings each holds and how many are in use. Search, or filter by category or current state.

Settings that do one job together share one switch, such as **Turn off Windows ads and suggestions**, with each part still available under "Choose one by one". Niche, cosmetic and outdated settings sit in **Rarely needed** at the bottom. The grouping lives in `public/js/catalog-layout.js` and does not change what any setting writes.

- **Browser** covers Edge startup boost, background mode, sleeping tabs and sidebar features.
- **Explorer** covers Home, previews, navigation and compact layout.
- **Notifications** covers sounds, lock-screen alerts, startup warnings and setup prompts.

- **Privacy** - telemetry off, advertising ID, tailored experiences, activity history, location sensors, feedback prompts, typing personalization, recent-document tracking.
- **AI features** - Recall / AI data analysis, Copilot (user and machine-policy routes), Cortana, Edge AI features, Copilot in Microsoft 365, Teams chat AI, Click to Do, Studio Effects, and web results in Start search.
- **Updates** - no forced reboots after updates, driver updates off, Delivery Optimization capped or disabled, consumer bloat-reinstall blocking, OneDrive file sync off.
- **Interface** - window/taskbar animations, Aero Peek and Shake, file extensions and hidden files, snap assist, lock-screen skip, widgets/chat/Copilot taskbar removals, dark mode, small or never-combined taskbar buttons, Explorer to This PC, thumbnail cache.
- **System** - power throttling, 8.3 short names, long paths, last-access tracking, fast startup, timer resolution, CPU side-channel mitigations and VBS/HVCI (both PERF-marked), SysMain mode, MPO, background apps and more.

### 9. Engine Activity Stream

A live console of engine activity - applies, verifications and reverts as they happen - plus a Clear Log button. This is an activity feed for transparency, not a command shell.

**Header actions** include search, restore point creation, reset defaults, update checks and theme selection.

## The tweak engine

The **155 entries** in v3.2.0 share a definition for display, write and read-back. The 61 additions draw on settings in [Chris Titus Tech’s WinUtil](https://github.com/ChrisTitusTech/winutil/blob/acfebe02169612602b6a8c4713e52d2bf108596a/config/tweaks.json) and [Winhance](https://github.com/memstechtips/Winhance/tree/05c24aeecb9cd225ad359558399e5e14d023a8a6/src/Winhance.Core/Features/Optimize/Catalogs). Windows Tweaks implements these controls locally. It does not run external tweak scripts.

| Category | Entries |
|---|---:|
| Interface | 29 |
| Privacy | 23 |
| System | 21 |
| AI Features | 20 |
| Gaming | 15 |
| Explorer | 13 |
| Updates | 10 |
| Network | 9 |
| Notifications | 8 |
| Browser | 7 |

Semantics that matter:

- ON requests the behavior named on the card. OFF uses the catalog’s defined reset value. Only guided profile undo restores a saved personal preference.
- An OFF value of `__REMOVE__` means Windows ships the value **absent**, so turning the tweak off deletes it rather than writing a zero.
- Some values are machine-dependent (for example thresholds Windows itself derives from installed RAM); those are resolved live instead of being hard-coded.
- Enum tweaks read a single named value; "never written" is rendered as "Windows default" and stays distinct from 0.
- Every toggle write is followed by a **read-back**: the API returns the measured result, and "applied" is only claimed when the machine confirms it. A write that silently did nothing (a refused BCD edit, a wrong registry hive, a `powercfg` that needed elevation) reports failure instead of a success toast. In dry-run mode a blocked write reports "blocked", which is deliberately distinct from "failed".

## Safety model

The app edits the registry, BCD store, services, scheduled tasks, power schemes and adapter configuration, so the safety model is the feature:

- **Read-back verification.** "Measured, not asserted" is the core rule: no success is reported without reading the value back from the machine. This replaced an earlier design that returned success unconditionally.
- **Dry-run mode (`server.ps1 -DryRun`).** Every mutation is blocked while all reads still execute, so the whole app can be exercised end-to-end without touching the machine; blocked calls are written to `dry-run-blocked.log`.
  - Cmdlets are intercepted with `$WhatIfPreference` (covering ~118 mutating call sites such as `Set-ItemProperty`, `New-Item`, `Remove-Item`). The few cmdlets that do not declare `WhatIf` support (ScheduledTask/MMAgent set/disable/enable) are explicitly shadowed, and `tools/test-dryrun-guard.ps1` re-derives that list from the source and fails if a new unshadowed mutator is ever added.
  - External tools (`netsh`, `powercfg`, `bcdedit`, `sc.exe`, `reg.exe` - 85+ call sites) ignore `$WhatIfPreference` because they are separate processes, so they are shadowed by PowerShell functions of the same name. The guard is **default-deny**: only known-safe read verbs pass through. That is not style - an earlier verb-based classifier waved through real mutations such as `bcdedit /deletevalue useplatformclock` and `powercfg /hibernate off`.
- **Restore point** requests a Windows restore point. **Reset defaults** applies the app’s defaults and can overwrite custom settings. Use **Undo changes** for a guided profile.
- **Guardrails by construction.** The Core service group is read-only; the IPv4 binding is never touched; bulk service disable only ever touches individually vetted services; and each setting has a single writer (the Services tab is the only home for service switches, `SystemResponsiveness` has one owner) so two controls can never fight over one value.
- **Trade-offs are disclosed, not buried.** CPU side-channel mitigations, VBS/HVCI, the Hybrid Low Latency plan, disabling the print spooler - each one states its cost and who should skip it.

## Under the hood

The Electron interface and the PowerShell engine handle settings locally. Network diagnostics contact external hosts and update checks contact GitHub.

```
+--------------------------------------------------------------+
| Electron main process (main.js)                              |
|  - single-instance lock, UAC elevation hand-off              |
|  - spawns the backend, lifts the API token off its stdout    |
|  - splash -> main window, electron-updater (auto-update)     |
+-----------------------------+--------------------------------+
                              | spawn: powershell -File server.ps1
                              v
+--------------------------------------------------------------+
| PowerShell backend (server.ps1)                              |
|  - System.Net.HttpListener on 127.0.0.1:48921, falling       |
|    back to 48922 when the port is taken                      |
|  - serves public/ (the UI) + /api/* JSON endpoints           |
|  - registry / BCD / services / tasks / netsh / powercfg      |
+-----------------------------+--------------------------------+
                              ^ HTTP from the renderer; every
                              | request carries the per-process
                              | token in X-WT-Token; CORS is
                              | restricted to the app origin
+-----------------------------+--------------------------------+
| Renderer UI (public/: index.html, js/, css/)                 |
|  - vanilla HTML/CSS/JS, no framework, CSP locked to the      |
|    two loopback ports                                        |
+--------------------------------------------------------------+
```

- **The backend** uses PowerShell and `System.Net.HttpListener`. It serves the UI, exposes 29 JSON endpoints and owns system writes. Background pings reuse the hardware and registry cache.
- **Auth is a per-process token.** Each launch generates a cryptographically random token (CSPRNG - not `Get-Random`), prints it on a marker line that the shell lifts off stdout, and requires it on every API request. It cannot be replayed across restarts, and an origin allow-list stops random web pages from poking the local API (this closed a real CORS hole in v3.1.7, where any visited web page could have posted registry writes to the local backend).
- **Live counters** use a small metrics request every two seconds while Overview is visible. Full settings audits run separately on opening, after edits and once per minute on the dashboard.
- **Elevation without duplicate prompts.** The installer ships a `requireAdministrator` manifest; portable and dev runs re-prompt via UAC, and the process holds the single-instance lock until the elevated copy is on its way so a burst of launches cannot each spawn its own UAC prompt.
- **Single instance.** Spam-clicking the exe focuses the existing window instead of opening another.
- **Auto-update.** `electron-updater` checks GitHub Releases (`latest.yml` + installer + blockmap) on launch and through **Check for Updates**. The header shows download progress and offers **Restart to install** when the update is ready.
- **Dev hot reload.** Edits under `public/` hot-reload while the app is running in dev.
- **Browser fallback.** `start.bat` prefers the installed app, then `dist\win-unpacked`, then the portable exe. With none present it runs the backend directly and opens the UI in the browser (Brave app-mode when available), self-elevating first.

### API surface (29 endpoints)

| Area | Endpoints |
|---|---|
| Profiles and plans | `/api/profile`, `/api/power-plans` |
| Dashboards | `/api/metrics`, `/api/status`, `/api/network`, `/api/processes` |
| Network lab | `/api/ping`, `/api/dns-benchmark`, `/api/apply-dns`, `/api/mtu-test`, `/api/apply-mtu`, `/api/network/bindings` |
| Toggles | `/api/tweak/set`, `/api/tweak/catalog`, `/api/tweak/network`, `/api/tweak/system`, `/api/tweak/all` |
| Services | `/api/services`, `/api/services/set`, `/api/services/group`, `/api/services/optimize` |
| Tasks and startup | `/api/tasks`, `/api/tasks/set`, `/api/startup`, `/api/startup/set` |
| Process actions | `/api/processes/kill`, `/api/processes/clean-ram` |
| Safety | `/api/restore-point`, `/api/revert-defaults` |

## Verification tooling

The repo carries the harnesses that were used to prove the app's behavior, so future changes can be checked the same way:

| Tool | What it proves |
|---|---|
| `tools/test-profiles.ps1` | Tests every profile item (preview, backups, retry, exact undo, newer values kept, 3.2.0 backups) plus 149 catalog toggles in temporary HKCU keys, with powercfg replaced by a stand-in. |
| `tools/test-endpoints-dryrun.ps1` | Exercises the endpoint surface in dry-run mode, including 74 checks on this build. |
| `tools/test-list-truth.ps1` | Compares services, scheduled tasks and startup entries with independent readings after verifying dry-run mode. |
| `tools/test-dryrun-guard.ps1` | Checks that mutating cmdlets without WhatIf support have a matching guard. |
| `tools/test-main-resilience.js` | Node harness that loads the real `main.js` with Electron stubbed and a fake clock, then checks backend crash recovery, update retries and restart-to-install behavior. No window, port, or registry access. |
| `tools/test-themes.js` | Checks text contrast in all 13 themes, that every icon used exists in the shared set, and that every CSS variable used is defined. |
| `tools/mutation-inventory.ps1` | Inventories every mutation call site in `server.ps1` (cmdlets and external tools) to keep the dry-run guard complete. |
| `tools/release.ps1` | The gated release runbook: branch and clean-tree check, `GH_TOKEN` validation, push main, create and push the version tag, then `npm run release`. |

## Build from source

Prerequisites: Windows 10/11 x64, PowerShell 5.1 (built in), Node.js and npm for building.

```
npm install
npm start              # dev: Electron app with live-reloading UI
npm run build          # NSIS installer + portable + latest.yml in dist\
npm run build-portable # portable exe only
npm run release        # build + publish to GitHub (requires GH_TOKEN)
```

The installer, portable exe and unpacked build all carry the app icon and version resources, and the build generates the auto-update metadata (`latest.yml`) that ships with each release. `tools/release.ps1` wraps the release flow with the guardrails (tag-first publish, token validation).

## Theming

Aurora is the default for new installs. The app remembers your previous selection. Pick from 13 themes using the theme wheel. Pointing at a theme or using the arrow keys previews it live, a click or Enter keeps it, and Escape goes back to the theme you had.

Themes are defined in `public/js/themes.js`, and every icon comes from the shared set in `public/js/icons.js`.

## Notable design decisions

- **MTU stays at 1500.** The app used to force 1280 on the belief that a smaller packet always means less latency; 1280 is the IPv6 minimum, not an optimization, and the runtime fragmentation probe that "decided" it was unreliable. 1500 is the standard Ethernet MTU and the fastest setting.
- **"Keep IPv4 and QoS" is offered but fenced** with explicit warnings and a precise undo, because disabling IPv6 genuinely breaks real software (Steam, parts of Windows Update, some VPN clients).
- **The Hybrid Low Latency power plan keeps the CPU out of idle and boost ramp-down states by design** - excellent for frame pacing, at the cost of idle heat and fan noise. Laptops with poor cooling are told to skip it.
- **Honest defaults.** Where Windows already enables something (Game Mode, windowed flip model, RSS), the switch says exactly that instead of pretending to add magic; OFF explicitly disables it.
- **One writer per setting.** `SystemResponsiveness` has a single owner; service switches live only on the Services tab; static tweak definitions feed both the write path and the read-back.
- **Separate preferences from performance.** Privacy controls and interface changes can improve how Windows feels without changing benchmark scores.

## Requirements

- Windows 10 or Windows 11, x64.
- Administrator rights for full effect - registry, service, BCD, power and adapter writes need elevation. Without it the app still runs and reports honestly what it cannot change.
- At runtime, the app needs nothing beyond what Windows ships (PowerShell 5.1) and its own bundled Electron runtime.
