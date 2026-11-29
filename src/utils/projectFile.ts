import { sanitizeFollowTrack, sanitizeReframe } from './reframe';
import { clampCaptionPos, isFullCrop, sanitizeBlurRect, sanitizeCrop } from './frameGeometry';
import { MAIN_MEDIA_ID, resolveMedia, TRANSITIONS } from './clipTimeline';
import { normalizeTrackList } from './translation';
import { WATERMARK_MOTIONS, WATERMARK_STYLES } from './watermark';
import { isCaptionLanguage, type CaptionLanguage } from './captionLanguage';
import {
  DEFAULT_OVERLAY,
  DEFAULT_RETRO_GRADING,
  type Caption,
  type CaptionTranslationsMap,
  type CaptionsProject,
  type EmojiSegment,
  type FrameRect,
  type LayerSettings,
  type MediaItem,
  type RetroGrading,
  type TransitionType,
  type StyleConfig,
  type Word,
} from '../types/studio';

type JsonRecord = Record<string, unknown>;

export interface ProjectFile {
  format: 'fahad-captionit';
  version: 1;
  title: string;
  asrLanguage?: CaptionLanguage;
  project: CaptionsProject;
}

export interface MissingProjectMedia {
  file: string;
  name: string;
  kind: MediaItem['kind'];
}

export function writeProjectFile(job: Pick<ProjectFile, 'title' | 'project'> & { asrLanguage?: string }): ProjectFile {
  return {
    format: 'fahad-captionit',
    version: 1,
    title: job.title,
    ...(isCaptionLanguage(job.asrLanguage) ? { asrLanguage: job.asrLanguage } : {}),
    project: job.project,
  };
}

export function readProjectFile(value: unknown, fallbackTitle: string): ProjectFile {
  const raw = asRecord(value);
  if (raw?.format === 'fahad-captionit' && raw.version !== 1) {
    throw new Error('This project file requires a newer version of Fahad Captionit.');
  }
  const title = asString(raw?.title).trim() || fallbackTitle.trim() || 'Restored project';
  return writeProjectFile({
    title,
    asrLanguage: asString(raw?.asrLanguage),
    project: normaliseImportedProject(raw?.project ?? raw),
  });
}

export function projectMediaReferences(project: CaptionsProject): MissingProjectMedia[] {
  const references = new Map<string, MissingProjectMedia>();
  for (const { file, name, kind, url } of resolveMedia(project)) {
    if (url.startsWith('/media/')) references.set(file, { file, name, kind });
  }
  return [...references.values()];
}

export function relinkProjectMedia(project: CaptionsProject, files: ReadonlyMap<string, string>): CaptionsProject {
  const main = project.media?.find((item) => item.id === MAIN_MEDIA_ID);
  const videoFile = files.get(project.video.file) ?? (main && files.get(main.file));
  return {
    ...project,
    video: videoFile ? { ...project.video, file: videoFile, videoUrl: `/media/${encodeURIComponent(videoFile)}` } : project.video,
    ...(project.media ? {
      media: project.media.map((item) => {
        const file = files.get(item.file);
        return file ? { ...item, file, url: `/media/${encodeURIComponent(file)}` } : item;
      }),
    } : {}),
  };
}

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function mediaFileName(value: unknown): string {
  const file = asString(value).split(/[\\/]/).pop() || '';
  return file === '.' || file === '..' ? '' : file;
}

/** Media files and clips of a project made of several pieces (kept only when they look right). */
function sanitizeTimeline(raw: JsonRecord): Pick<CaptionsProject, 'media' | 'clips' | 'audioClips'> {
  const out: Pick<CaptionsProject, 'media' | 'clips' | 'audioClips'> = {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  if (Array.isArray(raw.media)) {
    out.media = raw.media.flatMap((entry) => {
      const m = asRecord(entry);
      const kind = asString(m?.kind);
      if (!m || !asString(m.id) || !asString(m.file) || !['video', 'image', 'audio'].includes(kind)) return [];
      // File name only (no folders), whichever slash the path used
      const file = mediaFileName(m.file);
      if (!file) return [];
      return [{
        id: asString(m.id),
        kind: kind as MediaItem['kind'],
        file,
        url: `/media/${encodeURIComponent(file)}`,
        name: asString(m.name, file),
        duration: Math.max(0, asNumber(m.duration, 0)),
        ...(Number.isFinite(num(m.width)) ? { width: num(m.width) } : {}),
        ...(Number.isFinite(num(m.height)) ? { height: num(m.height) } : {}),
        ...(typeof m.hasAudio === 'boolean' ? { hasAudio: m.hasAudio } : {}),
        ...(m.source === 'pexels' ? { source: 'pexels' as const } : { source: 'upload' as const }),
        ...(asString(m.credit) ? { credit: asString(m.credit) } : {}),
        ...(/^https:\/\/(www\.)?pexels\.com\//.test(asString(m.pageUrl)) ? { pageUrl: asString(m.pageUrl) } : {}),
      }];
    });
  }
  const clip = (entry: unknown) => {
    const c = asRecord(entry);
    if (!c || !asString(c.id) || !asString(c.mediaId)) return null;
    const start = num(c.start);
    const inPoint = num(c.inPoint);
    const outPoint = num(c.outPoint);
    if (![start, inPoint, outPoint].every(Number.isFinite) || outPoint <= inPoint || start < 0 || inPoint < 0) return null;
    return {
      id: asString(c.id),
      mediaId: asString(c.mediaId),
      start,
      inPoint,
      outPoint,
      ...(Number.isFinite(num(c.volume)) ? { volume: Math.min(1, Math.max(0, num(c.volume))) } : {}),
    };
  };
  if (Array.isArray(raw.clips)) {
    out.clips = raw.clips.flatMap((e) => {
      const base = clip(e);
      if (!base) return [];
      const tr = asRecord(asRecord(e)?.transition);
      const type = asString(tr?.type);
      const duration = num(tr?.duration);
      const valid = TRANSITIONS.some((x) => x.id === type) && Number.isFinite(duration) && duration > 0;
      return [{ ...base, ...(valid ? { transition: { type: type as TransitionType, duration: Math.min(2, duration) } } : {}) }];
    });
  }
  if (Array.isArray(raw.audioClips)) {
    out.audioClips = raw.audioClips.flatMap((e) => {
      const base = clip(e);
      const c = asRecord(e)!;
      if (!base) return [];
      return [{
        ...base,
        role: c.role === 'music' ? ('music' as const) : ('voice' as const),
        ...(Number.isFinite(num(c.fadeIn)) ? { fadeIn: Math.max(0, num(c.fadeIn)) } : {}),
        ...(Number.isFinite(num(c.fadeOut)) ? { fadeOut: Math.max(0, num(c.fadeOut)) } : {}),
      }];
    });
  }
  return out;
}

function sanitizeLayers(raw: JsonRecord): LayerSettings {
  const flags = (v: unknown) => {
    const r = asRecord(v) ?? {};
    return { hidden: r.hidden === true, locked: r.locked === true };
  };
  const audio = (r: JsonRecord) => ({ muted: r.muted === true, volume: Math.min(1, Math.max(0, asNumber(r.volume, 1))) });
  const footage = asRecord(raw.audio);
  const video = asRecord(raw.video);
  const voice = asRecord(raw.voice);
  const music = asRecord(raw.music);
  return {
    ...(asRecord(raw.title) ? { title: flags(raw.title) } : {}),
    ...(asRecord(raw.captions) ? { captions: flags(raw.captions) } : {}),
    ...(asRecord(raw.customCaptions) ? { customCaptions: flags(raw.customCaptions) } : {}),
    ...(asRecord(raw.emojis) ? { emojis: flags(raw.emojis) } : {}),
    ...(footage ? { audio: audio(footage) } : {}),
    ...(video ? { video: { locked: video.locked === true } } : {}),
    ...(voice ? { voice: { ...audio(voice), locked: voice.locked === true } } : {}),
    ...(music ? { music: {
      ...audio(music),
      locked: music.locked === true,
      ...(typeof music.duck === 'boolean' ? { duck: music.duck } : {}),
      ...numberField(music, 'duckLevel', 0, 1),
    } } : {}),
  };
}

function numberField<K extends string>(raw: JsonRecord, key: K, min: number, max: number): Partial<Record<K, number>> {
  const value = raw[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? { [key]: Math.min(max, Math.max(min, value)) } as Record<K, number>
    : {};
}

function asNumber(value: unknown, fallback: number): number {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function normaliseWord(value: unknown): Word | null {
  const word = asRecord(value);
  if (!word) return null;
  const text = asString(word.text).trim();
  const start = Number(word.start);
  const end = Number(word.end);
  if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return {
    text,
    start: Math.max(0, start),
    end: Math.max(start + 0.01, end),
    ...(Number.isFinite(Number(word.confidence)) ? { confidence: Number(word.confidence) } : {}),
    ...(word.emphasis === true ? { emphasis: true } : {}),
  };
}

/** Repairs partially written or older .ucs.json files instead of letting undefined fields reach the renderer. */
export function normaliseImportedProject(value: unknown): CaptionsProject {
  const raw = asRecord(value);
  if (!raw) throw new Error('This file is not a valid Fahad Captionit project.');

  const rawCaptions = Array.isArray(raw.captions) ? raw.captions : null;
  if (!rawCaptions) throw new Error('This project has no caption list.');

  const readCaption = (entry: unknown, index: number): Caption => {
    const caption = asRecord(entry);
    if (!caption) throw new Error(`Caption ${index + 1} is not valid.`);
    const start = Number(caption.start);
    const end = Number(caption.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= Math.max(0, start)) {
      throw new Error(`Caption ${index + 1} has invalid start/end times.`);
    }
    const words = Array.isArray(caption.words)
      ? caption.words.map(normaliseWord).filter((word): word is Word => Boolean(word))
      : undefined;
    const rawMap = asRecord(caption.translations);
    const translations: CaptionTranslationsMap = {};
    if (rawMap) {
      for (const key of ['ar', 'ur', 'en', 'other'] as const) {
        const val = asString(rawMap[key]).trim();
        if (val) translations[key] = asString(rawMap[key]);
      }
    }
    return {
      id: asString(caption.id) || `cap-import-${index + 1}`,
      start: Math.max(0, start),
      end,
      text: asString(caption.text),
      fadeOut: Boolean(caption.fadeOut),
      ...(asString(caption.translation).trim() ? { translation: asString(caption.translation) } : {}),
      ...(Object.keys(translations).length > 0 ? { translations } : {}),
      ...(asString(caption.verseRef).trim() ? { verseRef: asString(caption.verseRef).slice(0, 80) } : {}),
      ...(typeof caption.posX === 'number' && Number.isFinite(caption.posX) ? { posX: clampCaptionPos(caption.posX) } : {}),
      ...(typeof caption.posY === 'number' && Number.isFinite(caption.posY) ? { posY: clampCaptionPos(caption.posY) } : {}),
      ...(words && words.length > 0 ? { words } : {}),
    };
  };
  const captions = rawCaptions.map(readCaption);
  const customCaptions = Array.isArray(raw.customCaptions) ? raw.customCaptions.map(readCaption) : undefined;

  const rawVideo = asRecord(raw.video);
  if (!rawVideo) throw new Error('This project has no video information.');
  const duration = Number(rawVideo.duration);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('This project has no valid video duration.');
  }
  const aspect = ['original', '9:16', '1:1', '4:5', '16:9'].includes(asString(rawVideo.aspect))
    ? (asString(rawVideo.aspect) as CaptionsProject['video']['aspect'])
    : 'original';
  const width = Math.max(1, asNumber(rawVideo.width, aspect === '9:16' ? 1080 : 1280));
  const height = Math.max(1, asNumber(rawVideo.height, aspect === '9:16' ? 1920 : 720));
  const fitMode = ['contain', 'cover', 'stretch'].includes(asString(rawVideo.fitMode))
    ? (asString(rawVideo.fitMode) as CaptionsProject['video']['fitMode'])
    : 'contain';

  const rawStyle = asRecord(raw.style) ?? {};
  const rawTrackScales = asRecord(rawStyle.trackScales);
  const trackScales = rawTrackScales ? {
    ...numberField(rawTrackScales, 'ar', 0.5, 2),
    ...numberField(rawTrackScales, 'ur', 0.5, 2),
    ...numberField(rawTrackScales, 'en', 0.5, 2),
    ...numberField(rawTrackScales, 'other', 0.5, 2),
  } : undefined;
  const primaryMotion = WATERMARK_MOTIONS.find(({ id }) => id === rawStyle.creditMotion)?.id;
  const secondaryMotion = WATERMARK_MOTIONS.find(({ id }) => id === rawStyle.credit2Motion)?.id;
  const primaryStyle = WATERMARK_STYLES.find(({ id }) => id === rawStyle.creditStyle)?.id;
  const secondaryStyle = WATERMARK_STYLES.find(({ id }) => id === rawStyle.credit2Style)?.id;
  const rawOverlay = asRecord(rawStyle.overlay) ?? {};
  const rawGrading = asRecord(rawStyle.grading) ?? {};
  const grading: RetroGrading = { ...DEFAULT_RETRO_GRADING };
  for (const key of Object.keys(DEFAULT_RETRO_GRADING) as (keyof RetroGrading)[]) {
    grading[key] = Math.min(1, Math.max(0, asNumber(rawGrading[key], DEFAULT_RETRO_GRADING[key])));
  }
  const style: StyleConfig = {
    preset: asString(rawStyle.preset, 'retro-nastaliq'),
    retro: rawStyle.retro !== false,
    emojiBlink: rawStyle.emojiBlink !== false,
    emojis: asString(rawStyle.emojis, '😭💔🥀'),
    credit: asString(rawStyle.credit),
    ...(typeof rawStyle.creditX === 'number' && Number.isFinite(rawStyle.creditX)
      ? { creditX: Math.min(0.95, Math.max(0.05, rawStyle.creditX)) }
      : {}),
    ...(typeof rawStyle.creditY === 'number' && Number.isFinite(rawStyle.creditY)
      ? { creditY: Math.min(0.95, Math.max(0.05, rawStyle.creditY)) }
      : {}),
    ...(rawStyle.creditUnderBanner === false ? { creditUnderBanner: false } : {}),
    ...(typeof rawStyle.creditScale === 'number' && Number.isFinite(rawStyle.creditScale)
      ? { creditScale: Math.min(2.2, Math.max(0.6, rawStyle.creditScale)) }
      : {}),
    ...(asString(rawStyle.creditColor) ? { creditColor: asString(rawStyle.creditColor).slice(0, 32) } : {}),
    ...(asString(rawStyle.creditFont) ? { creditFont: asString(rawStyle.creditFont).slice(0, 80) } : {}),
    ...(typeof rawStyle.creditGap === 'number' && Number.isFinite(rawStyle.creditGap)
      ? { creditGap: Math.min(48, Math.max(4, rawStyle.creditGap)) }
      : {}),
    ...(primaryStyle ? { creditStyle: primaryStyle } : {}),
    ...(primaryMotion ? { creditMotion: primaryMotion } : {}),
    ...(typeof rawStyle.creditOpacity === 'number' && Number.isFinite(rawStyle.creditOpacity)
      ? { creditOpacity: Math.min(1, Math.max(0.1, rawStyle.creditOpacity)) }
      : {}),
    ...(typeof rawStyle.credit2Enabled === 'boolean' ? { credit2Enabled: rawStyle.credit2Enabled } : {}),
    ...(asString(rawStyle.credit2) ? { credit2: asString(rawStyle.credit2).slice(0, 120) } : {}),
    ...(secondaryMotion ? { credit2Motion: secondaryMotion } : {}),
    ...(typeof rawStyle.credit2Speed === 'number' && Number.isFinite(rawStyle.credit2Speed)
      ? { credit2Speed: Math.min(3, Math.max(0.25, rawStyle.credit2Speed)) }
      : {}),
    ...(secondaryStyle ? { credit2Style: secondaryStyle } : {}),
    ...(typeof rawStyle.credit2Opacity === 'number' && Number.isFinite(rawStyle.credit2Opacity)
      ? { credit2Opacity: Math.min(1, Math.max(0.1, rawStyle.credit2Opacity)) }
      : {}),
    ...(typeof rawStyle.credit2Scale === 'number' && Number.isFinite(rawStyle.credit2Scale)
      ? { credit2Scale: Math.min(2, Math.max(0.5, rawStyle.credit2Scale)) }
      : {}),
    ...(asString(rawStyle.logoUrl) ? { logoUrl: asString(rawStyle.logoUrl) } : {}),
    ...numberField(rawStyle, 'logoX', 0.05, 0.95),
    ...numberField(rawStyle, 'logoY', 0.05, 0.95),
    ...numberField(rawStyle, 'logoScale', 0.2, 2.5),
    ...numberField(rawStyle, 'logoOpacity', 0.1, 1),
    ...numberField(rawStyle, 'emojiPosition', 0.05, 0.95),
    ...numberField(rawStyle, 'emojiPositionX', 0.05, 0.95),
    ...numberField(rawStyle, 'emojiScale', 0.6, 2.5),
    ...(trackScales ? { trackScales } : {}),
    ...(rawStyle.bannerEmojis === false ? { bannerEmojis: false } : {}),
    ...(typeof rawStyle.captionBadge === 'string' ? { captionBadge: rawStyle.captionBadge } : {}),
    playLabel: rawStyle.playLabel !== false,
    roundedFrame: rawStyle.roundedFrame !== false,
    position: Math.min(0.95, Math.max(0.05, asNumber(rawStyle.position, 0.58))),
    positionX: Math.min(0.95, Math.max(0.05, asNumber(rawStyle.positionX, 0.5))),
    positionLocked: rawStyle.positionLocked === true,
    fontScale: Math.min(1.6, Math.max(0.7, asNumber(rawStyle.fontScale, 1))),
    fontFamily: asString(rawStyle.fontFamily, 'Noto Nastaliq Urdu'),
    overlay: { ...DEFAULT_OVERLAY, ...rawOverlay },
    grading,
    ...(asString(rawStyle.customFontUrl) ? { customFontUrl: asString(rawStyle.customFontUrl) } : {}),
    ...(asString(rawStyle.customFontName) ? { customFontName: asString(rawStyle.customFontName) } : {}),
    ...(typeof rawStyle.showTranslation === 'boolean' ? { showTranslation: rawStyle.showTranslation } : {}),
    ...(normalizeTrackList(rawStyle.captionTracks) ? { captionTracks: normalizeTrackList(rawStyle.captionTracks) } : {}),
    ...(rawStyle.sourceTrack === 'ar' || rawStyle.sourceTrack === 'ur' || rawStyle.sourceTrack === 'en' || rawStyle.sourceTrack === 'other'
      ? { sourceTrack: rawStyle.sourceTrack }
      : {}),
    ...(asString(rawStyle.translationLanguage) ? { translationLanguage: asString(rawStyle.translationLanguage).slice(0, 40) } : {}),
    ...(typeof rawStyle.translationScale === 'number' && Number.isFinite(rawStyle.translationScale)
      ? { translationScale: Math.min(1, Math.max(0.35, rawStyle.translationScale)) }
      : {}),
    ...(asString(rawStyle.translationFont) ? { translationFont: asString(rawStyle.translationFont).slice(0, 80) } : {}),
    ...(asString(rawStyle.translationColor) ? { translationColor: asString(rawStyle.translationColor).slice(0, 32) } : {}),
    ...(typeof rawStyle.translationGap === 'number' && Number.isFinite(rawStyle.translationGap)
      ? { translationGap: Math.min(48, Math.max(0, rawStyle.translationGap)) }
      : {}),
    ...(rawStyle.translationOutsideBanner === true ? { translationOutsideBanner: true } : {}),
    ...(typeof rawStyle.thirdLineScale === 'number' && Number.isFinite(rawStyle.thirdLineScale)
      ? { thirdLineScale: Math.min(0.85, Math.max(0.3, rawStyle.thirdLineScale)) }
      : {}),
    ...(asString(rawStyle.thirdLineFont) ? { thirdLineFont: asString(rawStyle.thirdLineFont).slice(0, 80) } : {}),
    ...(asString(rawStyle.thirdLineColor) ? { thirdLineColor: asString(rawStyle.thirdLineColor).slice(0, 32) } : {}),
    ...(rawStyle.thirdLineOutsideBanner === true ? { thirdLineOutsideBanner: true } : {}),
  };

  const emojiSegments: EmojiSegment[] = (Array.isArray(raw.emojiSegments) ? raw.emojiSegments : [])
    .flatMap((entry, index) => {
      const segment = asRecord(entry);
      if (!segment) return [];
      const start = Number(segment.start);
      const end = Number(segment.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
      return [{
        id: asString(segment.id) || `em-import-${index + 1}`,
        start: Math.max(0, start),
        end,
        emojis: asString(segment.emojis, style.emojis),
        ...numberField(segment, 'x', 0.05, 0.95),
        ...numberField(segment, 'y', 0.05, 0.95),
        ...(asString(segment.reason) ? { reason: asString(segment.reason) } : {}),
      }];
    });

  const words = (Array.isArray(raw.words) ? raw.words : [])
    .map(normaliseWord)
    .filter((word): word is Word => Boolean(word));
  const fallbackWords = captions.flatMap((caption) => caption.words ?? []);
  const videoFile = mediaFileName(rawVideo.file) || 'input.mp4';
  const videoUrl = asString(rawVideo.videoUrl);

  return {
    video: {
      file: videoFile,
      width,
      height,
      nativeWidth: Math.max(1, asNumber(rawVideo.nativeWidth, width)),
      nativeHeight: Math.max(1, asNumber(rawVideo.nativeHeight, height)),
      fps: Math.max(1, asNumber(rawVideo.fps, 30)),
      duration,
      aspect,
      fitMode,
      blurPadding: rawVideo.blurPadding !== false,
      zoom: Math.min(2.5, Math.max(0.5, asNumber(rawVideo.zoom, 1))),
      panX: Math.min(80, Math.max(-80, asNumber(rawVideo.panX, 0))),
      panY: Math.min(80, Math.max(-80, asNumber(rawVideo.panY, 0))),
      ...(typeof rawVideo.mirror === 'boolean' ? { mirror: rawVideo.mirror } : {}),
      ...(typeof rawVideo.cornerRadius === 'number' && Number.isFinite(rawVideo.cornerRadius)
        ? { cornerRadius: Math.max(0, Math.min(100, rawVideo.cornerRadius)) }
        : {}),
      ...(asRecord(rawVideo.crop) && !isFullCrop(sanitizeCrop(asRecord(rawVideo.crop) as Partial<FrameRect>))
        ? { crop: sanitizeCrop(asRecord(rawVideo.crop) as Partial<FrameRect>) }
        : {}),
      blurAll: Math.min(1, Math.max(0, asNumber(rawVideo.blurAll, 0))),
      blurRegions: (Array.isArray(rawVideo.blurRegions) ? rawVideo.blurRegions : []).flatMap((entry, index) => {
        const r = asRecord(entry);
        if (!r) return [];
        const rect = sanitizeBlurRect(r as Partial<FrameRect>);
        const start = Number(r.start);
        const end = Number(r.end);
        return [{
          id: asString(r.id) || `blur-import-${index + 1}`,
          ...rect,
          shape: r.shape === 'ellipse' ? ('ellipse' as const) : ('rect' as const),
          mode: r.mode === 'pixelate' ? ('pixelate' as const) : ('blur' as const),
          strength: Math.min(1, Math.max(0.1, asNumber(r.strength, 0.6))),
          ...(Number.isFinite(start) && r.start !== null && r.start !== undefined ? { start: Math.max(0, start) } : {}),
          ...(Number.isFinite(end) && r.end !== null && r.end !== undefined ? { end: Math.max(0, end) } : {}),
          ...(sanitizeFollowTrack(r.track) ? { track: sanitizeFollowTrack(r.track) } : {}),
        }];
      }),
      ...(sanitizeReframe(rawVideo.reframe) ? { reframe: sanitizeReframe(rawVideo.reframe) } : {}),
      ...(videoUrl ? { videoUrl: videoUrl.startsWith('/media/') ? `/media/${encodeURIComponent(videoFile)}` : videoUrl } : {}),
    },
    style,
    captions,
    ...(customCaptions ? { customCaptions } : {}),
    emojiSegments,
    words: Array.isArray(raw.words) ? words : fallbackWords,
    ...(typeof raw.cleanVoice === 'boolean' ? { cleanVoice: raw.cleanVoice } : {}),
    ...(asRecord(raw.layers) ? { layers: sanitizeLayers(asRecord(raw.layers)!) } : {}),
    ...sanitizeTimeline(raw),
  };
}

