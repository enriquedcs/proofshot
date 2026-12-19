# ProofShot

A small, open source screenshot and screen-recording tool for testers.
You capture a region, a window or the whole screen, mark it up, and copy or save the proof.

> "ProofShot" is a working name and is easy to change (`productName` in `package.json`).

## Features (v0.1)

**Capture**
- Region capture: drag over a frozen copy of the screen. Click once to grab the whole screen. Esc cancels.
- Window capture: pick a window from a list of thumbnails.
- Full-screen capture of the display under the mouse.
- Optional delay (3, 5 or 10 seconds) for menus and hover states.
- Copy to the clipboard automatically, and open in the editor automatically (both can be switched off).
- Works from the capture panel, the menu bar / tray icon, or global shortcuts.

**Screen recording**
- Record a region, a window or the full screen.
- Optional microphone narration.
- Countdown, pause / resume, and a small control bar that stays out of the recording (macOS and Windows).
- Saves MP4 (H.264) where the system supports it, otherwise WebM.

**Editor**
- Tools: Select, Crop, Arrow, Line, Box, Oval, Marker (highlight), Text, Step (numbered badges for repro steps), Blur (pixelate sensitive data).
- Colors, line width, text size, and the next step number.
- Move, resize and delete annotations; arrow keys nudge; Shift keeps lines at 45° and boxes square.
- Undo / redo, zoom (Fit, +/−, Ctrl/⌘ + scroll).
- Copy, Save (writes into the capture file), Save as PNG or JPEG.
- Recent captures strip; videos play in the editor.
- Paste an image from the clipboard with Ctrl/⌘ + V to annotate it.

## Shortcuts

| Action | macOS | Windows |
| --- | --- | --- |
| Capture region | ⌘ ⌥ S | Ctrl Alt S |
| Start / stop recording | ⌘ ⌥ V | Ctrl Alt V |

Editor: `V` select, `C` crop, `A` arrow, `L` line, `R` box, `O` oval, `H` marker, `T` text, `N` step, `B` blur,
`⌘/Ctrl+Z` undo, `⌘/Ctrl+Shift+Z` redo, `⌘/Ctrl+C` copy, `⌘/Ctrl+S` save, `Delete` remove the selected annotation.

The shortcuts live in `settings.json` in the app's user-data folder and can be changed there.

Captures are saved to `Pictures/ProofShot`.

## Run from source

Requirements: Node.js 20 or newer.

```bash
npm install
npm start
```

### macOS permissions

The first capture asks for **Screen Recording** permission. Turn it on in
System Settings > Privacy & Security > Screen & System Audio Recording, then quit and reopen the app.
When running from source the entry is called **Electron**; in a packaged build it is **ProofShot**.
Microphone permission is only requested if you turn on narration.

## Build installers

```bash
npm run dist:mac   # .dmg for Apple Silicon and Intel (run on a Mac)
npm run dist:win   # NSIS installer + portable .exe (run on Windows)
```

Output goes to `dist/`. Builds are unsigned for now: on macOS, right-click the app and choose **Open** the first time;
on Windows, SmartScreen may ask you to confirm. Signing and notarization can be added later.

## Project layout

```
src/main/       Electron main process (capture, recording, windows, tray, IPC) and preload
src/renderer/   Capture panel, region overlay, window picker, recorder bar, editor
assets/         App and tray icons
```

## Roadmap ideas

- Scrolling / panoramic capture
- Cursor highlighting in recordings, webcam overlay
- Trim recordings, export GIF
- Callout bubbles, stamps, magnifier
- Tags and search in the library
- Upload / share integrations (Jira, GitHub issues)

## License

[MIT](LICENSE)
