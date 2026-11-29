# Fahad Captionit

Fahad Captionit is a local-first video captioning studio for Windows. It can generate timed Urdu and Punjabi captions, edit multiple language tracks, and export videos for Shorts, Reels, TikTok, and YouTube. The editor supports RTL Nastaliq fonts, caption templates, manual framing, and automatic face-based reframing.

## Screenshots

**52 caption templates with Urdu Nastaliq typography**

![Caption templates with Urdu Nastaliq styles](docs/screenshots/Screenshot%202026-11-29%20234500.png)

**Edit caption text and timing**

![Caption editor with Punjabi captions and timeline](docs/screenshots/Screenshot%202026-11-29%20234444.png)

## Install on Windows

1. Open the repository's **Releases** page, or the `dist-desktop` folder if you built the app locally. Run `Fahad Captionit Setup <version>.exe`.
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

Desktop projects and settings live in `%APPDATA%\Urdu Caption Studio`. The folder keeps the original app name for compatibility.

## Caption engines and optional services

| Feature | Setup |
| --- | --- |
| Offline automatic captions | Install Python and the selected faster-whisper model in **System setup**. |
| Gemini captions and AI translation | Add your own Gemini API key in **System setup**. Gemini captions send clip audio or video to Google. Translation sends caption text. |
| Quran Tilawat and Arabic Dua | Select the corresponding mode in the language picker and configure Gemini. Quran Tilawat uses the bundled Tanzil corpus for verse text and translations. |
| Exact word timing | Install the optional MMS aligner in **System setup**. It downloads a separate model and local dependencies. |
| Stock clips and images | Add a Pexels API key in **System setup**. |

## Run from source

Install [Git](https://git-scm.com/downloads) and [Node.js 24 LTS](https://nodejs.org/en/download). Install FFmpeg and Python as described above if you plan to export video or run offline captions.

From the repository folder, in PowerShell:

```powershell
npm ci
npm run desktop
```

This builds the app and opens the desktop window. You can also double-click `Start-Fahad-Captionit.bat`. The first run downloads Electron, so it needs internet access.

## Verify and build

| Command | Result |
| --- | --- |
| `npm run lint` | Type-checks the frontend and backend. |
| `npm test` | Runs the unit tests. |
| `npm run build` | Builds the app's interface into `dist/`. |
| `npm run build:server` | Bundles the backend into `dist-server/server.cjs` for Electron. |
| `npm run test:desktop` | Checks first-run setup, project save and restore, and MP4 export through Electron. Requires a Windows desktop session, FFmpeg, and FFprobe. |
| `npm run eval` | Measures caption accuracy against local reference clips. See the [evaluation guide](eval/README.md). |
| `npm run clean` | Clears generated frontend and backend bundles. |

On Windows, build the installer with `npm run desktop:exe` or double-click `Build-Windows-Desktop-EXE.bat`. The installer lands in `dist-desktop/`. This command automatically bumps the patch version when needed to produce an upgrade, then removes older installer files after the new build succeeds.

For a release build from the exact version in `package.json`, run `npm run desktop:package` from a fresh checkout. This command builds locally and disables automatic publishing. Keep `package.json` and `package-lock.json` at the same version, and keep the installer app ID in `electron-builder.json` stable so upgrades target the same app.

### Troubleshooting

- If System setup cannot find FFmpeg or Python after installation, reopen the app and check `ffmpeg -version` or `python --version` in a new PowerShell window.
- If Whisper captions are unavailable, confirm the active model shows **Downloaded** in **System setup**. The initial setup needs access to the Python package registry and model host.
- If source installation or installer packaging cannot download a dependency, check access to the npm registry and GitHub release downloads.

## Checks and releases

The [Checks workflow](.github/workflows/checks.yml) installs from the lockfile, type-checks, runs unit tests, and builds the frontend and backend on Windows. To package the app, use **Actions → Checks → Run workflow** and select a branch. Download **Fahad-Captionit-Windows** from the run's **Artifacts** section.

For a GitHub Release, tag the commit that produced the installer and attach its versioned executable to the release. Generated builds, real `.env` files, media, and local model downloads are ignored.

## License and bundled assets

The application's source code is released under the [MIT License](LICENSE). That license does not cover bundled third-party files, including other fonts and models, which keep their own terms. Check these in particular:

| Asset | Terms |
| --- | --- |
| Quran Arabic text (Tanzil Project) | Creative Commons Attribution 3.0. Verbatim copies only, with credit and a link to [tanzil.net](https://tanzil.net). |
| Urdu (Jalandhry) and English (Sahih International) translations | [Non-commercial use only](https://tanzil.net/trans/). Other use needs permission from the translator or publisher. |

See the [bundled Quran notices](public/quran/README.md) for details.

For implementation details, see the [architecture and maintenance notes](CLAUDE.md).

## Contributors

- [Fahad Shabbir](https://github.com/Fahad-Shabbir), creator and maintainer
- [Claude](https://claude.com/claude-code) by Anthropic, AI coding assistant that helped build the app
- [Codex](https://openai.com/codex) by OpenAI, AI coding assistant that helped build the app
- [Antigravity](https://antigravity.google) by Google, AI coding assistant that helped build the app
