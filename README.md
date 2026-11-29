# Fahad Captionit

Fahad Captionit is a local-first video captioning studio for Windows. It can generate timed Urdu and Punjabi captions, edit multiple language tracks, and export videos for Shorts, Reels, TikTok, and YouTube. The editor supports RTL Nastaliq fonts, caption templates, manual framing, and automatic face-based reframing.

## Install on Windows

1. Open the repository's **Releases** page, or the `dist-desktop` folder if you built the app locally. Run **Fahad Captionit Setup <version>.exe**.
2. Open **Fahad Captionit** from the Start menu. The installed app includes Electron and runs without Node.js or npm.
3. For MP4 export and media processing, install FFmpeg, then reopen the app. In PowerShell, run:

   ```powershell
   winget install --id Gyan.FFmpeg.Shared --exact
   ffmpeg -version
   ```

   Open a new terminal if Windows has yet to refresh PATH. Manual downloads are available from [FFmpeg](https://ffmpeg.org/download.html).
4. On first launch, **System setup** opens before the welcome tour. You can close setup and reopen it from **More → System setup** at any time. For offline automatic captions, install [Python 3.12](https://www.python.org/downloads/windows/) with **Add python.exe to PATH** enabled. Open **Offline captions** in System setup and install a Whisper model. **Small** is a reasonable starting point. The initial downloads need internet access. Once installed, local transcription works offline.

The local installer is unsigned. Windows may show a SmartScreen prompt. Only run an installer you obtained from a trusted release or built yourself.

## Caption and export a video

1. Click **Choose video** on the home screen, or drag in a video. Pick the spoken language and the caption tracks you want. Punjabi supports Shahmukhi and Gurmukhi.
2. Review the generated captions against the audio. Click a caption to edit its text, adjust timing from the timeline, or use **Out of sync?** for a clip-wide offset.
3. Choose a template and set the caption position and aspect ratio. Use the safe-zone guides to check placement for the target platform.
4. Click **Save Video**, choose a preset or resolution, and download the video. You can export several aspect ratios from the same project.

Use **More → Import subtitles (SRT / VTT)** to bring captions into an open project. Use **More → Import / export project → Save project file** to save an editable `.ucs.json` backup. The backup stores edits and media references. Keep the original media alongside it. **Open project file** restores a separate project and prompts you to relink any missing media.

Desktop projects and settings live in `%APPDATA%\Urdu Caption Studio`. The folder keeps the original app name for compatibility. Browser-mode projects are stored in the checkout's `data/` directory.

## Caption engines and optional services

| Feature | Setup |
| --- | --- |
| Offline automatic captions | Install Python and the selected faster-whisper model in **System setup**. |
| Gemini captions and AI translation | Add your own Gemini API key in **System setup** in the desktop app, or in `.env` for browser development. Gemini captions send clip audio or video to Google. Translation sends caption text. |
| Quran Tilawat and Arabic Dua | Select the corresponding mode in the language picker and configure Gemini. Quran Tilawat uses the bundled Tanzil corpus for verse text and translations. |
| Exact word timing | Install the optional MMS aligner in **System setup**. It downloads a separate model and local dependencies. |
| Stock clips and images | Add a Pexels API key in **System setup** or `.env`. |

## Run from source

Install [Git](https://git-scm.com/downloads) and [Node.js 24 LTS](https://nodejs.org/en/download). Install FFmpeg and Python as described above if you plan to export video or run offline captions.

From the repository folder, in PowerShell:

```powershell
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). To run the desktop window from source, use `npm run desktop` or double-click `Start-Fahad-Captionit.bat`. For optional browser configuration, copy `.env.example` to `.env` and fill in the settings you need. The server listens on loopback by default and is intended for local use.

## Verify and build

| Command | Result |
| --- | --- |
| `npm run lint` | Type-checks the frontend and backend. |
| `npm test` | Runs the unit tests. |
| `npm run build` | Builds the browser frontend into `dist/`. Run `npm start` afterward to serve it with the API. |
| `npm run build:server` | Bundles the backend into `dist-server/server.cjs` for Electron. |
| `npm run test:desktop` | Checks first-run setup, project save and restore, and MP4 export through Electron. Requires a Windows desktop session, FFmpeg, and FFprobe. |
| `npm run eval` | Measures caption accuracy against local reference clips. See the [evaluation guide](eval/README.md). |
| `npm run clean` | Clears generated frontend, backend, and development PWA bundles. |

On Windows, build the installer with `npm run desktop:exe` or double-click `Build-Windows-Desktop-EXE.bat`. The installer lands in `dist-desktop/`. This command automatically bumps the patch version when needed to produce an upgrade, then removes older installer files after the new build succeeds.

For a release build from the exact version in `package.json`, run `npm run desktop:package` from a fresh checkout. This command builds locally and disables automatic publishing. Keep `package.json` and `package-lock.json` at the same version, and keep the installer app ID in `electron-builder.json` stable so upgrades target the same app.

### Troubleshooting

- If System setup cannot find FFmpeg or Python after installation, reopen the app and check `ffmpeg -version` or `python --version` in a new PowerShell window.
- If Whisper captions are unavailable, confirm the active model shows **Downloaded** in **System setup**. The initial setup needs access to the Python package registry and model host.
- If source installation or installer packaging cannot download a dependency, check access to the npm registry and GitHub release downloads. If port 3000 is busy in browser mode, set `PORT=3001` in `.env` and use that port.

## GitHub handoff

Create an empty **private** repository on GitHub. From this checkout, review and commit the changes, add your repository URL, and push your current branch.

```powershell
git status --short
git add -A
git diff --cached --stat
git commit -m "Prepare Fahad Captionit for GitHub"
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin HEAD
```

If a remote already exists, check it with `git remote -v` and use that remote in place of the `git remote add` command. See [GitHub's guide to pushing a local repository](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github).

The [Checks workflow](.github/workflows/checks.yml) installs from the lockfile, type-checks, runs unit tests, and builds the frontend and backend on Windows. After the workflow reaches the default branch, use **Actions → Checks → Run workflow** to package the selected branch. Download **Fahad-Captionit-Windows** from the run's **Artifacts** section.

For a GitHub Release, tag the commit that produced the installer and attach its versioned executable to the release. Generated builds, real `.env` files, media, and local model downloads are ignored.

### Source and asset terms

The application repository has no declared open-source license. Confirm the application owner's distribution terms and the rights for bundled assets before making the repository or installer public. In particular, the bundled Jameel Noori Nastaleeq font identifies itself as free of charge, and its redistribution terms have yet to be verified for this copy. Tanzil's translations are provided for non-commercial use. See the [bundled Quran notices](public/quran/README.md) and [Tanzil's translations page](https://tanzil.net/trans/).

For implementation details, see the [architecture and maintenance notes](CLAUDE.md).
