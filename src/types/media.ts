export type MediaType = 'movie' | 'series';
export type OriginType = 'Nacional' | 'Internacional';
export type StreamType = 'mp4' | 'hls' | 'none';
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

const UNSUPPORTED_EMBED_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

/**
 * Identifies legacy or unsupported third-party embed references (such as YouTube URLs or raw
 * <iframe> snippets) without mutating stored catalog records.
 */
export function isUnsupportedEmbedUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  const candidate = raw.trim();
  if (!candidate) return false;
  if (/<iframe\b/i.test(candidate)) return true;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return UNSUPPORTED_EMBED_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function normalizeStreamInput(
  raw: string | undefined,
  preferredType: StreamType = 'mp4'
): { streamUrl: string; streamType: StreamType } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { streamUrl: '', streamType: 'none' };
  }
  const isHls = preferredType === 'hls' || trimmed.toLowerCase().includes('.m3u8');
  return {
    streamUrl: trimmed,
    streamType: isHls ? 'hls' : 'mp4',
  };
}

export function isPlayable(item: { streamType: StreamType | string; streamUrl: string }): boolean {
  if (!item.streamUrl || typeof item.streamUrl !== 'string') return false;
  if (isUnsupportedEmbedUrl(item.streamUrl)) return false;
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
