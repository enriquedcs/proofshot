# ProofShot

A small, open source screenshot and screen-recording tool for testers.
You capture a region, a window or the whole screen, mark it up, and copy or save the proof.

> "ProofShot" is a working name and is easy to change (`productName` in `package.json`).

## Install the beta

ProofShot is in beta. Thanks for helping test it! The builds are **not signed yet**, so macOS and Windows will warn you
the first time you open the app. That is expected; the steps below get you past it.

### 1. Download

Open the [**Releases**](../../releases) page, pick the newest version, and download the file for your computer
from **Assets**:

| Your computer | File |
| --- | --- |
| Mac with Apple Silicon (M1, M2, M3, M4…) | `ProofShot-<version>-mac-arm64.dmg` |
| Mac with an Intel processor | `ProofShot-<version>-mac-x64.dmg` |
| Windows, installed like a normal app (recommended) | `ProofShot-Setup-<version>.exe` |
| Windows, no install (runs from any folder or USB stick) | `ProofShot-<version>-portable.exe` |

Not sure which Mac you have? Apple menu > **About This Mac**: "Chip: Apple M…" means Apple Silicon, "Processor: Intel" means Intel.

### 2. Install on macOS

1. Open the `.dmg` and drag **ProofShot** into **Applications**.
2. Open ProofShot from Applications. macOS says it can't check the app for malicious software. Click **Done** (or **Cancel**).
3. Open **System Settings > Privacy & Security**, scroll down to the message about ProofShot, and click **Open Anyway**.
   Confirm with your password or Touch ID, then click **Open**. You only do this once.
   - On macOS 14 (Sonoma) or older you can instead right-click ProofShot in Applications, choose **Open**, then **Open** again.
   - If macOS says **"ProofShot is damaged and can't be opened"**, the download was quarantined. Run this in Terminal, then open it again:
     ```bash
     xattr -dr com.apple.quarantine /Applications/ProofShot.app
     ```
4. **Allow screen recording.** The first time you capture, macOS asks for permission. Click **Open System Settings**, turn on
   **ProofShot** under **Privacy & Security > Screen & System Audio Recording**, then **quit ProofShot and open it again**
   (the permission only takes effect after a restart). Until you do this, captures come out blank or show only the desktop.
5. Microphone permission is asked only if you turn on narration for a recording.

ProofShot lives in the **menu bar** (top right of the screen). Its icon gives you every capture option.

### 3. Install on Windows

1. Run `ProofShot-Setup-<version>.exe` (or the portable `.exe`).
2. If **"Windows protected your PC"** (SmartScreen) appears, click **More info**, then **Run anyway**.
   Some antivirus tools may also ask; choose to allow it.
3. In the installer, choose who to install for and where, then **Install**. ProofShot is added to the Start menu.
   The portable `.exe` skips this and opens straight away.

ProofShot lives in the **system tray** (bottom right, next to the clock; it may be hidden under the **^** arrow).
Click the icon for the capture panel, right-click it for the menu.

To uninstall: **Settings > Apps > Installed apps > ProofShot > Uninstall**. For the portable version, just delete the `.exe`.

### 4. Use it

- **Capture a region:** press **⌘ ⌥ S** (Mac) or **Ctrl Alt S** (Windows), drag over the area, and let go.
  Click once instead of dragging to grab the whole screen. **Esc** cancels.
- **Capture a window or the full screen, or record video:** open the capture panel (from the menu bar / tray icon),
  choose **Image** or **Video**, pick **Region**, **Window** or **Full screen**, and press the capture button.
  Set a delay of 3, 5 or 10 seconds if you need to open a menu or hover first.
- **Record the screen:** press **⌘ ⌥ V** / **Ctrl Alt V** to start, and the same keys (or **Stop** on the small control bar) to stop.
- **Annotate:** each capture opens in the editor and is copied to the clipboard. Add arrows, boxes, text, numbered steps,
  or blur sensitive data, then **Copy** and paste it into your bug report, or **Save**.
- Captures are saved in **Pictures/ProofShot**. The panel's **Captures folder** button opens it.

The full list of features and editor shortcuts is in [Features](#features-v01) and [Shortcuts](#shortcuts) below.

### 5. Report a bug or idea

Open the [**Issues**](../../issues) tab, click **New issue**, and choose **Bug report**. Please include:

- the ProofShot version (from the file name you downloaded) and your OS and version,
- the steps to reproduce, what you expected, and what happened,
- a screenshot or short recording (you can make it with ProofShot), and your number of monitors and display scaling if it is about capturing.

If you don't have access to the GitHub repository, send the same details to the person who invited you to the beta.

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

Output goes to `dist/`. Builds are unsigned for now; signing and notarization can be added later.

### Automatic builds and releases

The [Build workflow](.github/workflows/build.yml) builds the macOS `.dmg` files and the Windows installer and portable `.exe`
on GitHub Actions:

- **Every pull request and push to `main`:** the files are attached to the workflow run (Actions tab > the run > **Artifacts**) for 14 days.
- **Publishing a release:** bump `version` in `package.json`, commit, then push a matching tag:

  ```bash
  git tag v0.2.0
  git push origin v0.2.0
  ```

  The workflow builds both platforms and creates a GitHub Release with the four files attached.
  A tag with a hyphen, such as `v0.2.0-beta.1`, is marked as a pre-release. The build fails if the tag
  doesn't match the version in `package.json`.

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
