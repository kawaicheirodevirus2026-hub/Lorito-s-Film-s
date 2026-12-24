export type MediaType = 'movie' | 'series';
export type OriginType = 'Nacional' | 'Internacional';
export type StreamType = 'mp4' | 'hls' | 'youtube' | 'none';
export type VideoPlatform =
  | 'youtube'
  | 'vimeo'
  | 'dailymotion'
  | 'archive'
  | 'hls'
  | 'mp4'
  | 'gdrive'
  | 'unknown';
export type LicenseType =
  | 'Domínio Público'
  | 'Creative Commons'
  | 'Licenciado'
  | 'Próprio'
  | 'Apenas Metadados';

export const ADMIN_EMAIL = 'mestre77.2057@gmail.com';

export const ALL_GENRES = [
  'Ação',
  'Aventura',
  'Terror',
  'Suspense',
  'Romance',
  'Comédia',
  'Drama',
  'Ficção Científica',
  'Animação',
  'Fantasia',
  'Mistério',
  'Clássico',
] as const;

export const LICENSE_TYPES: LicenseType[] = [
  'Domínio Público',
  'Creative Commons',
  'Licenciado',
  'Próprio',
  'Apenas Metadados',
];

export const AGE_RATINGS = ['L', '10', '12', '14', '16', '18'] as const;

export const FIELD_LIMITS = {
  id: 128,
  title: 140,
  originalTitle: 140,
  synopsis: 2000,
  episodeSynopsis: 1500,
  genre: 40,
  maxGenres: 8,
  ageRating: 10,
  language: 40,
  durationLabel: 30,
  url: 1000,
  imageUrl: 150000,
  streamUrl: 1500,
  director: 120,
  castMember: 80,
  maxCast: 15,
  sourceLabel: 140,
} as const;

export function isValidImageUrl(val: string | undefined): boolean {
  const trimmed = (val || '').trim();
  if (!trimmed) return true;
  if (trimmed.length <= FIELD_LIMITS.url && (trimmed.startsWith('https://') || trimmed.startsWith('/assets/'))) {
    return true;
  }
  if (
    trimmed.length <= FIELD_LIMITS.imageUrl &&
    (trimmed.startsWith('data:image/jpeg;base64,') ||
      trimmed.startsWith('data:image/png;base64,') ||
      trimmed.startsWith('data:image/webp;base64,'))
  ) {
    return true;
  }
  return false;
}

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function sanitizeId(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `item-${Date.now()}`;
}

const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const VIMEO_ID_PATTERN = /^\d{6,12}$/;
const DAILYMOTION_ID_PATTERN = /^[a-zA-Z0-9]{5,12}$/;

/**
 * Extracts only the src attribute if the user pasted a full official <iframe> snippet.
 */
export function extractIframeSrc(raw: string | undefined): string {
  const candidate = (raw || '').trim();
  if (!candidate) return '';
  const match = candidate.match(/<iframe[^>]*\bsrc=["']([^"']+)["']/i);
  return match ? match[1].trim() : candidate;
}

/**
 * Safely extracts an 11-character YouTube video ID from a URL or official <iframe> snippet.
 */
export function extractYouTubeVideoId(raw: string | undefined): string | null {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    let id = '';
    if (host === 'youtu.be') {
      id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        id = parsed.searchParams.get('v') || '';
      } else if (
        parsed.pathname.startsWith('/embed/') ||
        parsed.pathname.startsWith('/shorts/') ||
        parsed.pathname.startsWith('/live/')
      ) {
        id = parsed.pathname.split('/')[2] || '';
      }
    }
    return YOUTUBE_ID_PATTERN.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function buildYouTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${videoId}`;
}

export function extractVimeoVideoId(raw: string | undefined): string | null {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'vimeo.com') {
      const seg = parsed.pathname.split('/').filter(Boolean);
      const id = seg[seg.length - 1] || '';
      return VIMEO_ID_PATTERN.test(id) ? id : null;
    }
    if (host === 'player.vimeo.com' && parsed.pathname.startsWith('/video/')) {
      const id = parsed.pathname.split('/')[2] || '';
      return VIMEO_ID_PATTERN.test(id) ? id : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractDailymotionVideoId(raw: string | undefined): string | null {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'dai.ly') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
      return DAILYMOTION_ID_PATTERN.test(id) ? id : null;
    }
    if (host === 'dailymotion.com' || host === 'geo.dailymotion.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      const idx = parts.indexOf('video');
      const id = idx >= 0 ? parts[idx + 1] || '' : '';
      return DAILYMOTION_ID_PATTERN.test(id) ? id : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function extractArchiveIdentifier(raw: string | undefined): string | null {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== 'archive.org') return null;
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && (parts[0] === 'details' || parts[0] === 'embed')) {
      return parts[1];
    }
    return null;
  } catch {
    return null;
  }
}

export function isGoogleDriveUrl(raw: string | undefined): boolean {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return false;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'drive.google.com' || host === 'docs.google.com';
  } catch {
    return false;
  }
}

/**
 * Identifies the origin platform from a pasted video link or official <iframe> snippet.
 */
export function detectVideoPlatform(raw: string | undefined): VideoPlatform {
  const candidate = extractIframeSrc(raw);
  if (!candidate) return 'unknown';
  if (isGoogleDriveUrl(candidate)) return 'gdrive';
  if (extractYouTubeVideoId(candidate)) return 'youtube';
  if (extractVimeoVideoId(candidate)) return 'vimeo';
  if (extractDailymotionVideoId(candidate)) return 'dailymotion';
  if (extractArchiveIdentifier(candidate)) return 'archive';
  const cleanPath = candidate.split('?')[0].split('#')[0].toLowerCase();
  if (cleanPath.endsWith('.m3u8')) return 'hls';
  if (cleanPath.endsWith('.mp4') || cleanPath.endsWith('.webm')) return 'mp4';
  try {
    const parsed = new URL(candidate);
    if (parsed.hostname.toLowerCase().replace(/^www\./, '') === 'archive.org' && cleanPath.includes('/download/')) {
      return 'mp4';
    }
  } catch {
    return 'unknown';
  }
  return 'unknown';
}

/**
 * Returns true for raw <iframe> HTML or third-party embed URLs that are NOT allowed direct MP4/HLS streams.
 * Official YouTube embed URLs (youtube-nocookie.com/embed/{id}) are handled via StreamType 'youtube'.
 */
export function isUnsupportedEmbedUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  const candidate = raw.trim();
  if (!candidate) return false;
  if (isGoogleDriveUrl(candidate)) return true;
  if (/<iframe\b/i.test(candidate)) {
    return !extractYouTubeVideoId(candidate);
  }
  if (extractVimeoVideoId(candidate) || extractDailymotionVideoId(candidate)) return true;
  return false;
}

export function normalizeStreamInput(
  raw: string | undefined,
  preferredType: StreamType = 'mp4'
): { streamUrl: string; streamType: StreamType; youtubeId: string | null } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { streamUrl: '', streamType: 'none', youtubeId: null };
  }
  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    return {
      streamUrl: buildYouTubeEmbedUrl(ytId),
      streamType: 'youtube',
      youtubeId: ytId,
    };
  }
  const clean = extractIframeSrc(trimmed);
  const isHls = preferredType === 'hls' || clean.toLowerCase().includes('.m3u8');
  return {
    streamUrl: clean,
    streamType: isHls ? 'hls' : 'mp4',
    youtubeId: null,
  };
}

export function isPlayable(item: { streamType: StreamType | string; streamUrl: string }): boolean {
  if (!item.streamUrl || typeof item.streamUrl !== 'string') return false;
  if (isGoogleDriveUrl(item.streamUrl)) return false;
  if (extractYouTubeVideoId(item.streamUrl)) return true;
  return (
    (item.streamType === 'mp4' || item.streamType === 'hls') &&
    item.streamUrl.startsWith('https://')
  );
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRemainingLabel(positionSeconds: number, durationSeconds: number): string {
  const rem = Math.max(0, durationSeconds - positionSeconds);
  const mins = Math.max(1, Math.ceil(rem / 60));
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${mins} min`;
}

export interface SubtitleTrack {
  lang: string; // ex: 'pt-BR', 'pt', 'en', 'es', 'fr', 'de', 'it'
  label: string; // ex: 'Português (Brasil)'
  url: string; // '/assets/subtitles/...' ou 'https://...'
}

export interface AudioTrackOption {
  lang: string; // ex: 'pt-BR', 'en', 'es'
  label: string; // ex: 'Português (Dublado)'
  streamUrl: string; // HTTPS obrigatório
  streamType: 'mp4' | 'hls';
}

export function hasPortugueseAudio(item: CatalogItem): boolean {
  const langLower = (item.language || '').toLowerCase();
  if (langLower.includes('português') || langLower.includes('portugues')) return true;
  if ((item.audioTracks || []).some((a) => a.lang.toLowerCase().startsWith('pt'))) return true;
  return false;
}

export function hasPortugueseSupport(item: CatalogItem): boolean {
  if (hasPortugueseAudio(item)) return true;
  if ((item.subtitles || []).some((s) => s.lang.toLowerCase().startsWith('pt'))) return true;
  return false;
}

export function getLanguageSummary(item: CatalogItem): string {
  const audioTracks = item.audioTracks || [];
  const ptAudioTrack = audioTracks.find((a) => a.lang.toLowerCase().startsWith('pt'));
  const hasPtAudio = hasPortugueseAudio(item);
  const hasPtSub = (item.subtitles || []).some((s) => s.lang.toLowerCase().startsWith('pt'));
  const subCount = item.subtitles?.length || 0;

  if (hasPtAudio && audioTracks.length >= 2) {
    return `Dual Áudio · PT-BR`;
  }
  if (
    ptAudioTrack &&
    (ptAudioTrack.label.toLowerCase().includes('dublad') ||
      ptAudioTrack.label.toLowerCase().includes('cinecastro'))
  ) {
    return 'Dublado PT-BR';
  }
  if (hasPtAudio) return 'Áudio PT-BR';
  if (audioTracks.length >= 2) return `${audioTracks.length} áudios`;
  if (hasPtSub && subCount > 1) return `Leg. PT · ${subCount} idiomas`;
  if (hasPtSub) return 'Leg. PT-BR';
  if (subCount > 0) return `${subCount} legendas`;
  if (item.language.toLowerCase().includes('sem diálogos')) return 'Sem diálogos';
  return item.language;
}

export interface CatalogItem {
  id: string;
  title: string;
  originalTitle?: string;
  type: MediaType;
  origin: OriginType;
  synopsis: string;
  genres: string[];
  year: number;
  rating: number;
  ageRating: string;
  language: string;
  durationLabel: string;
  durationSeconds: number;
  posterUrl: string;
  backdropUrl: string;
  director?: string;
  cast?: string[];
  licenseType: LicenseType;
  sourceLabel: string;
  streamUrl: string;
  streamType: StreamType;
  featured: boolean;
  topRank: number;
  active: boolean;
  subtitles?: SubtitleTrack[];
  audioTracks?: AudioTrackOption[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  /** Client-only flag indicating whether this record exists in Firestore or comes from built-in seed */
  _originStore?: 'firestore' | 'seed';
}

export interface Episode {
  id: string;
  mediaId: string;
  season: number;
  episodeNumber: number;
  title: string;
  synopsis: string;
  durationLabel: string;
  durationSeconds: number;
  thumbnailUrl: string;
  streamUrl: string;
  streamType: StreamType;
  subtitles?: SubtitleTrack[];
  audioTracks?: AudioTrackOption[];
  createdAt?: unknown;
  updatedAt?: unknown;
  _originStore?: 'firestore' | 'seed';
}

export interface WatchlistEntry {
  mediaId: string;
  userId: string;
  title: string;
  posterUrl: string;
  type: MediaType;
  addedAt?: unknown;
}

export interface PlaybackProgress {
  id: string;
  userId: string;
  mediaId: string;
  episodeId?: string;
  season?: number;
  episodeNumber?: number;
  episodeTitle?: string;
  title: string;
  backdropUrl: string;
  positionSeconds: number;
  durationSeconds: number;
  updatedAt?: unknown;
  /** Client sort helper (ms) */
  _updatedMs?: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ActiveTab = 'home' | 'movies' | 'series' | 'categories' | 'watchlist' | 'admin';

export interface ActivePlayback {
  media: CatalogItem;
  episode?: Episode;
  startAtSeconds?: number;
}
