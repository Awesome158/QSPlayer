# QSPlayer

A cross-platform player for **QSP (Quest Soft Player)** text games. It runs the official libqsp engine, compiled to WebAssembly, inside an Electron desktop app for Windows, macOS and Linux. It also runs in a normal web browser.

QSPlayer ships two engines, **QSP 5.9.5** (the default) and **QSP 5.9.6**. It renders game text with full HTML5, CSS, images, audio and video, and every panel can be moved, docked, floated or popped out into its own window.

---

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Using the player](#using-the-player)
- [How it works](#how-it-works)
- [License](#license)

---

## Features

**Playing games**
- Open a `.qsp` or `.gam` file, or a whole game folder, from the Open menu or by dragging it onto the window. Media paths are matched case-insensitively, so games written on Windows work on Linux and macOS.
- A built-in demo game shows off images, sound, video, CSS and inline scripts.

**Rendering**
- Main description and stats are rendered in sandboxed iframes with full HTML5 and CSS support, including images, `<video>`, canvas, inline scripts and external stylesheets.
- `exec:` links, anchors and external links (opened in your system browser) all work.
- **Image panel**: the Image / Video panel shows the game's current picture or video. Click any image, in the panel or in the game text, to view it full-window; click again or press Esc to close it.
- **Fullscreen**: press F11 to make the whole player fullscreen.
- Optional "auto-play fix" adds autoplay and loop to `<video>` tags that lack them.
- Text appearance overrides: custom font, font size, background, text and link colours.
- Light, dark, or follow-system theme.

**Audio**
- Plays the game's sounds and music (`play` / `close` commands) with per-sound volume and a master volume slider in Settings.
- Common formats are supported: MP3, OGG/Opus, WAV, FLAC, M4A/AAC.
- Audio that the system blocks before the first click resumes automatically on your first interaction.

**Layouts**
- Panels: Main description, Stats, Actions, Inventory, Input, Image / Video, Rollback, and Console.
- Drag a panel's tab to rearrange, split, stack, float, or pop it out into a separate window.
- Three presets (**Classic**, **Reader**, **Sidebars**), plus your own named layouts that you can save, load and delete.
- Lock the layout to stop accidental changes. The current layout is remembered between sessions.
- Show or hide any panel from the Panels menu.

**Saves and history**
- 10 save slots, quick save and quick load (F5 / F9), and automatic saves at a configurable interval.
- **Rename saves** with the ✎ button in the Saves dialog.
- Import and export `.sav` files.
- **Save converter** for saves from other QSP versions.
- **Rollback and redo** (Ctrl+Z / Ctrl+Y) with a Rollback panel that lets you jump to any earlier step. Depth and memory budget are configurable.

**Built for big games**
Engine work runs in a Web Worker and never blocks the UI, snapshots are compressed off the main thread, and rendering is incremental.

---

## Quick start

You need [Node.js](https://nodejs.org/) 22 or newer (the CI uses 22).

```bash
npm install
npm start                    # build the front end and launch the desktop app
npm start -- path/to/game    # launch straight into a game file or folder
```

To run in a web browser instead:

```bash
npm run web                          # serves on http://127.0.0.1:8080
node tools/serve.mjs path/to/game    # serve a game folder so its media loads
PORT=9000 npm run web                # use another port
```

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run build` | Bundle `src/` into `public/dist/` (minified) with esbuild |
| `npm run dev` | Unminified build with source maps, then launch Electron |
| `npm test` | Unit tests (engine, demo game, utilities, save converter) |
| `npm run test:e2e` | End-to-end tests against the real Electron app |
| `npm run pack` | Build an unpacked app in `dist/` (fast, no installer) |
| `npm run dist` | Build installers for the current OS |
| `npm run engine` | Rebuild both WebAssembly engines |

---

## Using the player

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| 1 to 9 | Run action 1 to 9 |
| `/` or Enter | Focus the input line |
| Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) | Roll back / redo |
| F5 / F9 | Quick save / quick load |
| Ctrl+S | Open saved games |
| Ctrl+O | Open a game |
| F11 | Fullscreen |
| Esc | Close a dialog or the full-window image |
| F12 or Ctrl+Shift+I | Developer tools (desktop app) |

On macOS, Cmd works in place of Ctrl.

### Settings

The Settings dialog covers the theme, the engine version, the master volume, the video auto-play fix, text appearance overrides, and rollback and autosave options (rollback on or off, maximum steps, memory budget, autosave interval, and how many autosaves to keep).

### Where data is stored

Saves, settings and layouts live in the app's browser storage (IndexedDB and localStorage). The desktop app serves its pages from a fixed local port (`41975`) so this storage stays the same between launches. If that port is taken, set `QSP_PORT` to another one. If no fixed port is available the app still runs, but saves and layouts are not kept for that session.

---

## How it works

- **Engine**: libqsp is compiled to WebAssembly (a WASI reactor) and runs in a Web Worker, so long game code never freezes the window.
- **Shell**: Electron loads the app from a small local server (`electron/server.cjs`) that also serves the game's media files and sets the headers needed for cross-origin isolation. Browser mode uses the same server through `tools/serve.mjs`.
- **Rendering**: game text and stats are shown in sandboxed iframes, so game HTML, CSS and scripts can't reach the player itself.
- **Docking**: panels are managed by [dockview](https://dockview.dev/).
- **Bundling**: [esbuild](https://esbuild.github.io/) bundles `src/` into `public/dist/`.

---

## License

QSPlayer's own code is released under the [MIT License](https://opensource.org/licenses/MIT), as declared in `package.json`.

The engine files in `public/engine/` are compiled from libqsp and Oniguruma, which keep their own licenses. Check those before you redistribute builds.
