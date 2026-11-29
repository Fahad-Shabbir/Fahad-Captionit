import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createInitialSampleJobs } from '../utils/samplePresets.ts';
import { projectMediaReferences, readProjectFile, relinkProjectMedia, writeProjectFile } from '../utils/projectFile.ts';
import type { CaptionsProject } from '../types/studio.ts';

const base = createInitialSampleJobs()[0].project;
const project: CaptionsProject = {
  ...base,
  video: { ...base.video, mirror: true, file: 'original.mp4', videoUrl: '/media/original.mp4' },
  style: {
    ...base.style,
    sourceTrack: 'en',
    captionTracks: ['ur', 'en'],
    trackScales: { en: 1.25, ur: 0.75 },
    creditMotion: 'bounce',
    credit2Enabled: true,
    credit2Motion: 'orbit',
    credit2Opacity: 0.4,
    credit2: '@studio',
    logoUrl: 'data:image/png;base64,AA==',
    logoX: 0.2,
    logoOpacity: 0.7,
    emojiPosition: 0.27,
  },
  captions: [{ id: 'line', start: 0, end: 1, text: 'Hello', translations: { ur: 'سلام' }, fadeOut: false }],
  customCaptions: [{ id: 'custom', start: 1, end: 2, text: 'Custom', fadeOut: true, posX: 0.2 }],
  emojiSegments: [{ id: 'emoji', start: 2, end: 3, emojis: '✦', x: 0.2, y: 0.3 }],
  layers: {
    title: { hidden: true, locked: true },
    customCaptions: { hidden: false, locked: true },
    video: { locked: true },
    voice: { muted: true, volume: 0.4, locked: false },
    music: { muted: false, volume: 0.2, locked: true, duck: false, duckLevel: 0.5 },
  },
  media: [{ id: 'music', file: 'music.mp3', url: '/media/music.mp3', name: 'Music', kind: 'audio', source: 'upload', duration: 24 }],
  audioClips: [{ id: 'sound', mediaId: 'music', role: 'music', start: 0, inPoint: 4, outPoint: 9, fadeOut: 2 }],
  cleanVoice: true,
};

describe('project backup files', () => {
  it('keeps edits across a versioned JSON round trip', () => {
    const file = writeProjectFile({ title: 'Bilingual clip', asrLanguage: 'en', project });
    const restored = readProjectFile(JSON.parse(JSON.stringify(file)), 'untitled');
    assert.equal(restored.version, 1);
    assert.equal(restored.title, 'Bilingual clip');
    assert.equal(restored.asrLanguage, 'en');
    assert.equal(restored.project.video.mirror, true);
    assert.equal(restored.project.cleanVoice, true);
    for (const key of ['captions', 'customCaptions', 'emojiSegments', 'layers', 'media', 'audioClips'] as const) {
      assert.deepEqual(restored.project[key], project[key]);
    }
    for (const key of ['sourceTrack', 'captionTracks', 'trackScales', 'creditMotion', 'credit2Enabled', 'credit2Motion', 'credit2Opacity', 'credit2', 'logoUrl', 'logoX', 'logoOpacity', 'emojiPosition'] as const) {
      assert.deepEqual(restored.project.style[key], project.style[key]);
    }
  });

  it('accepts older bare backups and reports unsupported versions', () => {
    assert.equal(readProjectFile(project, 'Old name').title, 'Old name');
    assert.throws(() => readProjectFile({ format: 'fahad-captionit', version: 2, project }, 'New file'), /requires a newer version/);
  });

  it('relinks local media without changing clip IDs or timing', () => {
    assert.deepEqual(projectMediaReferences(project).map(({ file }) => file), ['original.mp4', 'music.mp3']);
    const relinked = relinkProjectMedia(project, new Map([['original.mp4', 'new footage.mp4'], ['music.mp3', 'new-music.mp3']]));
    assert.equal(relinked.video.file, 'new footage.mp4');
    assert.equal(relinked.video.videoUrl, '/media/new%20footage.mp4');
    assert.equal(relinked.media?.[0]?.file, 'new-music.mp3');
    assert.equal(relinked.media?.[0]?.id, 'music');
    assert.deepEqual(relinked.audioClips, project.audioClips);
    assert.equal(project.video.file, 'original.mp4');
  });
});
