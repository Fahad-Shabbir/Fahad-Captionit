const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fixtureTitle = 'Bilingual smoke-test clip';
const editedText = 'Edited before closing';

function captionPixels(data, width, height, stride) {
  const green = { left: width, top: height, right: -1, bottom: -1, count: 0 };
  const red = { ...green };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * stride;
      const r = data[offset], g = data[offset + 1], b = data[offset + 2];
      const box = g > 142 && r < 110 && b < 120 ? green : r > 145 && g < 100 && b < 105 ? red : null;
      if (!box) continue;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x);
      box.bottom = Math.max(box.bottom, y);
      box.count++;
    }
  }
  return { green, red };
}

function checkCaptionFrames(file, width, height) {
  const frames = [23, 24, 54, 72];
  const select = frames.map((frame) => `eq(n\\,${frame})`).join('+');
  const raw = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-v', 'error', '-i', file, '-vf', `select=${select}`, '-fps_mode', 'vfr',
    '-pix_fmt', 'rgb24', '-threads', '1', '-f', 'rawvideo', 'pipe:1',
  ], { maxBuffer: 30 * 1024 * 1024, windowsHide: true });
  const size = width * height * 3;
  assert.equal(raw.length, size * frames.length);
  const [outgoing, incoming, mid, low] = frames.map((_, i) =>
    captionPixels(raw.subarray(i * size, (i + 1) * size), width, height, 3)
  );
  assert.ok(outgoing.green.count > 500 && (outgoing.green.left + outgoing.green.right) / 2 < width * 0.45);
  assert.ok(incoming.green.count > 500 && (incoming.green.left + incoming.green.right) / 2 > width * 0.55, 'caption must switch on frame 24');
  for (const box of [mid.red, low.red]) {
    assert.ok(box.count > 500, 'the third language must be visible');
    assert.ok(box.left >= 10 && box.right < width - 10 && box.bottom < height - 10, 'the third language must stay inside the frame');
  }
  assert.ok(low.red.count > mid.red.count * 0.85, 'the low caption must retain both lines');
}

function runDesktopSmoke() {
  const root = path.resolve(__dirname, '..');
  const tempRoot = fs.realpathSync(os.tmpdir());
  const scratch = fs.mkdtempSync(path.join(tempRoot, 'captionit-desktop-test-'));
  const run = (program, args) => execFileSync(program, args, { cwd: root, stdio: 'inherit', windowsHide: true });
  try {
    const vite = path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js');
    run(process.execPath, [vite, 'build', '--outDir', path.join(scratch, 'dist')]);
    require('esbuild').buildSync({
      entryPoints: [path.join(root, 'server.ts')],
      outfile: path.join(scratch, 'dist-server', 'server.cjs'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      external: ['vite'],
    });
    fs.copyFileSync(path.join(root, 'electron-main.cjs'), path.join(scratch, 'electron-main.cjs'));
    fs.mkdirSync(path.join(scratch, 'public', 'fonts'), { recursive: true });
    fs.copyFileSync(path.join(root, 'public', 'pwa-512x512.png'), path.join(scratch, 'public', 'pwa-512x512.png'));
    fs.copyFileSync(path.join(root, 'public', 'fonts', 'NotoNastaliqUrdu.ttf'), path.join(scratch, 'public', 'fonts', 'NotoNastaliqUrdu.ttf'));
    run(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=3',
      '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=3', '-shortest',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(scratch, 'fixture.mp4'),
    ]);

    for (const phase of ['edit', 'restore']) {
      const result = spawnSync(require('electron'), [__filename, scratch, phase], {
        cwd: scratch,
        stdio: 'inherit',
        windowsHide: true,
        timeout: 90_000,
      });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, `Desktop smoke test failed during ${phase}`);
    }
  } finally {
    assert.equal(path.dirname(fs.realpathSync(scratch)), tempRoot);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function testWindow(window, scratch, phase) {
  const downloads = new Map();
  window.webContents.session.on('will-download', (_event, item) => {
    const name = item.getFilename();
    const file = path.join(scratch, name);
    item.setSavePath(file);
    item.once('done', (_doneEvent, status) => downloads.set(name, { status, file }));
  });
  const evaluate = (code) => window.webContents.executeJavaScript(code);
  const until = async (read, description) => {
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      const found = await read();
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${description}`);
  };
  const origin = new URL(window.webContents.getURL()).origin;
  const get = async (route) => {
    const response = await fetch(origin + route);
    assert.equal(response.status, 200);
    return response.json();
  };
  const fixture = fs.readFileSync(path.join(scratch, 'fixture.mp4'));
  const openFromHome = async () => {
    await until(() => evaluate(`
      (() => {
        const heading = [...document.querySelectorAll('h3')].find((node) => node.textContent === ${JSON.stringify(fixtureTitle)});
        if (!heading) return false;
        heading.closest('button').click();
        return true;
      })()
    `), 'project on the home screen');
  };
  const clickText = (selector, label) => until(() => evaluate(`
    (() => {
      const element = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((node) => node.getClientRects().length && node.textContent.trim() === ${JSON.stringify(label)} && !node.disabled);
      if (!element) return false;
      element.click();
      return true;
    })()
  `), label);
  const showProjectFile = async () => {
    await evaluate('document.querySelector(\'button[title="More"]\').click()');
    await clickText('button', 'Import / export project');
  };
  const selectFile = (selector, bytes, filename, type) => evaluate(`
    (() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      const transfer = new DataTransfer();
      transfer.items.add(new File([${typeof bytes === 'string' ? JSON.stringify(bytes) : `new Uint8Array(${JSON.stringify([...bytes])})`}], ${JSON.stringify(filename)}, { type: ${JSON.stringify(type)} }));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()
  `);

  if (phase === 'edit') {
    const setupCloseSelector = 'button[aria-label="Close system setup"]';
    const tourHeading = `[...document.querySelectorAll('h2')].find((heading) =>
      heading.textContent === 'Welcome! Here is how it works')`;
    const firstRunSettings = await get('/api/app-settings');
    assert.equal(firstRunSettings.systemSetupSeen, false);
    assert.equal(firstRunSettings.tourSeen, false);
    await until(() => evaluate(`
      (() => {
        const close = document.querySelector(${JSON.stringify(setupCloseSelector)});
        if (!close) return false;
        if (${tourHeading}) throw new Error('The welcome tour opened before setup closed');
        close.click();
        return true;
      })()
    `), 'first-run System setup');
    await until(async () => (await get('/api/app-settings')).systemSetupSeen, 'saved System setup dismissal');
    await until(() => evaluate(`
      (() => {
        const close = (${tourHeading})?.parentElement.querySelector('button[title="Close"]');
        if (!close) return false;
        close.click();
        return true;
      })()
    `), 'welcome tour after System setup');
    await until(async () => (await get('/api/app-settings')).tourSeen, 'saved tour dismissal');

    const threeTracks = {
      text: 'This third language line is intentionally long so the output can reveal clipped translations near the bottom of the frame.',
      translations: {
        ar: 'هذا سطر تجريبي طويل لاختبار موضع العنوان داخل إطار الفيديو',
        ur: 'یہ ایک آزمائشی مصرعہ ہے تاکہ بڑی عبارت کی جگہ پرکھی جا سکے',
      },
      fadeOut: false,
      posX: 0.5,
    };
    const project = {
      video: { width: 1080, height: 1920, nativeWidth: 320, nativeHeight: 180, fps: 30, duration: 3, aspect: '9:16', fitMode: 'cover', file: 'fixture.mp4', videoUrl: '/media/fixture.mp4' },
      captions: [
        { id: 'line', text: 'Original line', start: 0.1, end: 0.8, posX: 0.38, posY: 0.4, translations: { ur: 'سلام' }, fadeOut: false },
        { id: 'incoming', text: 'New caption', start: 0.8, end: 1.45, posX: 0.62, posY: 0.57, fadeOut: false },
        { id: 'three-tracks-mid', ...threeTracks, start: 1.55, end: 2.05, posY: 0.5 },
        { id: 'three-tracks-low', ...threeTracks, start: 2.15, end: 2.65, posY: 0.95 },
      ],
      customCaptions: [{ id: 'custom', text: 'Custom line', start: 2.7, end: 2.94, posX: 0.5, posY: 0.85, fadeOut: false }],
      style: {
        sourceTrack: 'en', captionTracks: ['ar', 'ur', 'en'], creditMotion: 'orbit', playLabel: false,
        retro: false, emojiBlink: false, roundedFrame: false, fontScale: 1.6,
        translationOutsideBanner: true, thirdLineOutsideBanner: true, translationGap: 35,
        translationScale: 1, thirdLineScale: 0.85, translationColor: '#ffff00', thirdLineColor: '#ff0000',
        overlay: { captionLook: 'box', captionColor: '#00ff00', bannerColor: '#000000', bannerOpacity: 1, progressBar: false },
      },
      words: Array.from({ length: 700 }, (_, i) => ({ text: `A fixture word ${i} ${'x'.repeat(62)}`, start: 0, end: 0.1 })),
    };
    const upload = new FormData();
    upload.append('project', JSON.stringify({ project, title: fixtureTitle, asrLanguage: 'en' }));
    upload.append('media:fixture.mp4', new Blob([fixture], { type: 'video/mp4' }), 'fixture.mp4');
    const seeded = await fetch(origin + '/api/projects/restore', { method: 'POST', body: upload });
    assert.equal(seeded.status, 201, await seeded.clone().text());
    const { job } = await seeded.json();
    fs.writeFileSync(path.join(scratch, 'job-id'), job.id);
    window.reload();
    await new Promise((resolve) => window.webContents.once('did-finish-load', resolve));
    await openFromHome();
    assert.equal(await evaluate(`Boolean(document.querySelector(${JSON.stringify(setupCloseSelector)}) || (${tourHeading}))`), false);
    await until(() => evaluate(`
      (() => {
        const row = document.querySelector('[title="Click to edit this line"]');
        if (!row) return false;
        row.click();
        return true;
      })()
    `), 'caption row');
    await until(() => evaluate('!![...document.querySelectorAll("input")].find((node) => node.value === "Original line")'), 'caption input');
    const edit = await evaluate(`
      (() => {
        const input = [...document.querySelectorAll('input')].find((node) => node.value === 'Original line');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, ${JSON.stringify(editedText)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return input.value;
      })()
    `);
    assert.equal(edit, editedText);
    window.close();
    return;
  }

  const id = fs.readFileSync(path.join(scratch, 'job-id'), 'utf8');
  const before = await get(`/api/jobs/${id}`);
  assert.equal(before.project.captions[0].text, editedText);
  assert.equal(before.project.captions[0].translations.ur, 'سلام');
  assert.ok(before.projectSaveId);
  await openFromHome();
  await showProjectFile();
  await clickText('[role="dialog"] button span.block.text-sm', 'Save project file');
  const exported = await until(() => [...downloads.entries()].find(([name]) => name.endsWith('.ucs.json'))?.[1], 'backup download');
  assert.equal(exported.status, 'completed');
  const backup = JSON.parse(fs.readFileSync(exported.file, 'utf8'));
  assert.equal(backup.version, 1);
  assert.equal(backup.project.captions[0].text, editedText);
  backup.title = 'Restored smoke-test clip';
  backup.project.video.file = 'missing.mp4';
  backup.project.video.videoUrl = '/media/missing.mp4';
  await selectFile('[role="dialog"] input[accept=".json,.ucs.json"]', JSON.stringify(backup), 'restore.ucs.json', 'application/json');
  await until(() => evaluate('!!document.querySelector(\'input[accept="video/*"]\')'), 'missing media selector');
  await selectFile('input[accept="video/*"]', fixture, 'fixture.mp4', 'video/mp4');
  await clickText('button', 'Restore project');
  const restored = await until(async () => (await get('/api/jobs')).jobs.find((job) => job.title === backup.title), 'restored project');
  assert.notEqual(restored.id, id);
  assert.equal(restored.project.style.sourceTrack, 'en');
  assert.equal(restored.project.style.creditMotion, 'orbit');
  assert.equal(restored.project.customCaptions[0].text, 'Custom line');

  await until(() => evaluate(`
    (() => {
      const button = [...document.querySelectorAll('button[title]')].find((node) => node.title.startsWith('Show where TikTok'));
      if (!button?.getClientRects().length) return false;
      button.click();
      return true;
    })()
  `), 'safe-zone guides');
  await until(() => evaluate(`
    (() => {
      const rows = [...document.querySelectorAll('[title="Click to edit this line"]')];
      if (rows.length !== 4) return false;
      rows[3].click();
      return true;
    })()
  `), 'bottom three-language caption');
  await until(() => evaluate(`
    (() => {
      const canvas = document.querySelector('canvas[width="1080"][height="1920"]');
      if (!canvas) return false;
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const { red } = (${captionPixels.toString()})(data, canvas.width, canvas.height, 4);
      return red.count > 500 && red.right < canvas.width - 10 && red.bottom < canvas.height - 10;
    })()
  `), 'unclipped third language in preview');
  await evaluate(`
    for (let i = 0; i < 3; i++) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', code: 'ArrowRight', shiftKey: true }));
    }
  `);
  await until(() => evaluate(`
    (() => {
      const canvas = document.querySelector('canvas[width="1080"][height="1920"]');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const { green, red } = (${captionPixels.toString()})(data, canvas.width, canvas.height, 4);
      return red.count === 0 && green.count > 500 && green.top > canvas.height * 0.78 &&
        document.body.innerText.includes('Captions run under: Caption, name & sound');
    })()
  `), 'custom caption safe-zone warning');

  await until(() => evaluate(`
    (() => {
      const button = document.querySelector('button[title="Open Export / Save Video"]');
      if (!button?.getClientRects().length) return false;
      button.click();
      return true;
    })()
  `), 'export step');
  await clickText('summary', 'Save several sizes at once');
  await clickText('button', 'Save 2 videos');
  for (const [ratio, dimensions] of [['9x16', '1080x1920'], ['16x9', '1920x1080']]) {
    const item = await until(() => downloads.get(`urdu_captioned_video_${ratio}.mp4`), `${ratio} export`);
    assert.equal(item.status, 'completed');
    const size = execFileSync(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', item.file,
    ], { encoding: 'utf8', windowsHide: true }).trim();
    assert.equal(size, dimensions);
    checkCaptionFrames(item.file, ...size.split('x').map(Number));
  }
  assert.deepEqual((await get(`/api/jobs/${restored.id}`)).project.video, restored.project.video);
  assert.deepEqual((await get(`/api/jobs/${id}`)).project, before.project);
  console.log('Desktop smoke test passed: project recovery, caption placement, safe zones, and exact-frame caption switches in both MP4 exports.');
  window.close();
}

if (process.versions.electron) {
  const { app } = require('electron');
  const [, , scratch, phase] = process.argv;
  const appData = path.join(scratch, 'profile');
  fs.mkdirSync(appData, { recursive: true });
  app.setPath('appData', appData);
  app.once('browser-window-created', (_event, window) => {
    window.hide();
    window.webContents.once('did-finish-load', () => {
      void testWindow(window, scratch, phase).catch((error) => {
        console.error(error);
        app.exit(1);
      });
    });
  });
  require(path.join(scratch, 'electron-main.cjs'));
} else {
  runDesktopSmoke();
}
