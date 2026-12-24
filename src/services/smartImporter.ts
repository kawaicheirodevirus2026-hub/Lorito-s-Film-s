import {
  buildYouTubeEmbedUrl,
  detectVideoPlatform,
  extractArchiveIdentifier,
  extractDailymotionVideoId,
  extractIframeSrc,
  extractVimeoVideoId,
  extractYouTubeVideoId,
  FIELD_LIMITS,
  type StreamType,
  type VideoPlatform,
} from '../types/media';
import {
  validateVideoStreamUrl,
  type DetectedTrackInfo,
  type HlsResolutionInfo,
} from '../utils/streamValidator';

export interface SmartImportAnalysis {
  platform: VideoPlatform;
  platformLabel: string;
  /** 'ready' = can be saved immediately; 'preview-only' = embeds/previews cleanly but needs direct link or rules update to persist; 'blocked' = cannot be embedded or unsupported */
  status: 'ready' | 'preview-only' | 'blocked';
  statusMessage: string;
  canSaveToCatalog: boolean;
  usesOwnPlayer: boolean;
  embedAllowed: boolean;
  corsIssue: boolean;
  streamUrl: string;
  streamType: StreamType;
  previewEmbedUrl?: string;
  originalInput: string;
  title: string;
  synopsis: string;
  thumbnailUrl: string;
  author: string;
  year: number;
  durationSeconds: number;
  durationLabel: string;
  language: string;
  resolutions: HlsResolutionInfo[];
  audioTracks: DetectedTrackInfo[];
  subtitleTracks: DetectedTrackInfo[];
}

const PLATFORM_LABELS: Record<VideoPlatform, string> = {
  youtube: 'YouTube (Incorporação Oficial)',
  vimeo: 'Vimeo (Incorporação Oficial)',
  dailymotion: 'Dailymotion (Incorporação Oficial)',
  archive: 'Internet Archive (MP4 Direto)',
  hls: 'Stream HLS (.m3u8)',
  mp4: 'Vídeo MP4 Direto',
  gdrive: 'Google Drive (Não Suportado)',
  unknown: 'Fonte Externa',
};

function formatDurationLabel(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s === 0) return '1h 30m';
  const mins = Math.max(1, Math.round(s / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${mins} min`;
}

function titleFromUrlPath(url: string): string {
  try {
    const parsed = new URL(url);
    const seg = parsed.pathname.split('/').filter(Boolean).pop() || '';
    const cleaned = decodeURIComponent(seg)
      .replace(/\.(mp4|m3u8|webm)$/i, '')
      .replace(/[_-]+/g, ' ')
      .trim();
    if (!cleaned || cleaned.length < 2) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  } catch {
    return '';
  }
}

function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { signal: controller.signal })
    .then(async (res) => {
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return (await res.json()) as T;
    })
    .finally(() => window.clearTimeout(timer));
}

function stripHtml(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function baseResult(platform: VideoPlatform, originalInput: string): SmartImportAnalysis {
  return {
    platform,
    platformLabel: PLATFORM_LABELS[platform],
    status: 'blocked',
    statusMessage: '',
    canSaveToCatalog: false,
    usesOwnPlayer: false,
    embedAllowed: false,
    corsIssue: false,
    streamUrl: '',
    streamType: 'none',
    originalInput,
    title: '',
    synopsis: '',
    thumbnailUrl: '',
    author: '',
    year: new Date().getFullYear(),
    durationSeconds: 0,
    durationLabel: '1h 30m',
    language: 'Português',
    resolutions: [],
    audioTracks: [],
    subtitleTracks: [],
  };
}

/**
 * Analyzes any pasted video link (or official <iframe> snippet) without downloading protected files,
 * using Google Drive, or bypassing platform protections.
 */
export async function analyzeVideoLink(rawInput: string): Promise<SmartImportAnalysis> {
  const trimmed = (rawInput || '').trim();
  const extracted = extractIframeSrc(trimmed);
  const platform = detectVideoPlatform(extracted);
  const result = baseResult(platform, trimmed);

  if (!extracted) {
    return {
      ...result,
      statusMessage: 'Cole um link HTTPS de vídeo (YouTube, MP4, HLS .m3u8, Internet Archive ou Vimeo).',
    };
  }

  if (platform === 'gdrive') {
    return {
      ...result,
      statusMessage:
        'Links do Google Drive não são suportados por esta ferramenta. Use um link direto HTTPS (.mp4 / .m3u8), Internet Archive ou incorporação oficial permitida.',
    };
  }

  if (!extracted.startsWith('https://')) {
    return {
      ...result,
      statusMessage: 'O endereço precisa começar com https:// para reprodução segura.',
    };
  }

  // 1. YouTube official embed + oEmbed metadata check
  if (platform === 'youtube') {
    const videoId = extractYouTubeVideoId(extracted)!;
    const embedUrl = buildYouTubeEmbedUrl(videoId);
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const fallbackThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

    try {
      const oembed = await fetchJsonWithTimeout<{
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      }>(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`);

      return {
        ...result,
        status: 'ready',
        statusMessage:
          'YouTube verificado — incorporação oficial permitida. A marca e os créditos obrigatórios da plataforma são preservados automaticamente.',
        canSaveToCatalog: true,
        usesOwnPlayer: false,
        embedAllowed: true,
        streamUrl: embedUrl,
        streamType: 'youtube',
        previewEmbedUrl: `${embedUrl}?rel=0&hl=pt-BR&cc_lang_pref=pt`,
        title: (oembed.title || '').slice(0, FIELD_LIMITS.title),
        thumbnailUrl: (oembed.thumbnail_url || fallbackThumb).slice(0, FIELD_LIMITS.url),
        author: (oembed.author_name || 'YouTube').slice(0, FIELD_LIMITS.sourceLabel),
        synopsis: oembed.title
          ? `${oembed.title}.`
          : 'Vídeo disponível via incorporação oficial.',
      };
    } catch (err) {
      const code = (err as { status?: number })?.status;
      if (code === 401 || code === 403) {
        return {
          ...result,
          status: 'blocked',
          statusMessage:
            'Este vídeo do YouTube bloqueia incorporação em outros sites (o proprietário desativou o embed). Escolha outra fonte autorizada.',
          embedAllowed: false,
        };
      }
      if (code === 404) {
        return {
          ...result,
          status: 'blocked',
          statusMessage: 'Vídeo do YouTube não encontrado, privado ou removido.',
          embedAllowed: false,
        };
      }
      // Network/CORS fallback while keeping honest warning
      return {
        ...result,
        status: 'ready',
        statusMessage:
          'Link do YouTube reconhecido, mas não foi possível consultar os metadados automáticos agora. Teste na pré-visualização abaixo antes de salvar.',
        canSaveToCatalog: true,
        usesOwnPlayer: false,
        embedAllowed: true,
        streamUrl: embedUrl,
        streamType: 'youtube',
        previewEmbedUrl: `${embedUrl}?rel=0&hl=pt-BR&cc_lang_pref=pt`,
        thumbnailUrl: fallbackThumb,
        author: 'YouTube',
      };
    }
  }

  // 2. Vimeo official oEmbed check
  if (platform === 'vimeo') {
    const vimeoId = extractVimeoVideoId(extracted)!;
    const embedUrl = `https://player.vimeo.com/video/${vimeoId}`;
    try {
      const oembed = await fetchJsonWithTimeout<{
        title?: string;
        description?: string;
        author_name?: string;
        thumbnail_url?: string;
        duration?: number;
      }>(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(`https://vimeo.com/${vimeoId}`)}`);
      const dur = Number(oembed.duration) || 0;
      return {
        ...result,
        status: 'preview-only',
        statusMessage:
          'Vimeo verificado com incorporação permitida. Para salvar no catálogo sem publicar novas regras no Firebase, use um link direto MP4/HLS (.m3u8) ou YouTube oficial.',
        canSaveToCatalog: false,
        usesOwnPlayer: false,
        embedAllowed: true,
        streamUrl: embedUrl,
        streamType: 'none',
        previewEmbedUrl: embedUrl,
        title: (oembed.title || '').slice(0, FIELD_LIMITS.title),
        synopsis: stripHtml(oembed.description).slice(0, FIELD_LIMITS.synopsis),
        thumbnailUrl: (oembed.thumbnail_url || '').slice(0, FIELD_LIMITS.url),
        author: (oembed.author_name || 'Vimeo').slice(0, FIELD_LIMITS.sourceLabel),
        durationSeconds: dur,
        durationLabel: formatDurationLabel(dur),
      };
    } catch (err) {
      const code = (err as { status?: number })?.status;
      return {
        ...result,
        status: 'blocked',
        statusMessage:
          code === 403 || code === 401
            ? 'Este vídeo do Vimeo restringe incorporação ou é privado.'
            : 'Não foi possível verificar este vídeo no Vimeo. Confira se o link está público.',
      };
    }
  }

  // 3. Dailymotion official oEmbed check
  if (platform === 'dailymotion') {
    const dmId = extractDailymotionVideoId(extracted)!;
    const embedUrl = `https://geo.dailymotion.com/player.html?video=${dmId}`;
    try {
      const oembed = await fetchJsonWithTimeout<{
        title?: string;
        description?: string;
        author_name?: string;
        thumbnail_url?: string;
      }>(`https://www.dailymotion.com/services/oembed?url=${encodeURIComponent(`https://www.dailymotion.com/video/${dmId}`)}&format=json`);
      return {
        ...result,
        status: 'preview-only',
        statusMessage:
          'Dailymotion verificado com incorporação permitida. Para salvar no catálogo sem publicar novas regras no Firebase, use um link direto MP4/HLS (.m3u8) ou YouTube oficial.',
        canSaveToCatalog: false,
        usesOwnPlayer: false,
        embedAllowed: true,
        streamUrl: embedUrl,
        streamType: 'none',
        previewEmbedUrl: embedUrl,
        title: (oembed.title || '').slice(0, FIELD_LIMITS.title),
        synopsis: stripHtml(oembed.description).slice(0, FIELD_LIMITS.synopsis),
        thumbnailUrl: (oembed.thumbnail_url || '').slice(0, FIELD_LIMITS.url),
        author: (oembed.author_name || 'Dailymotion').slice(0, FIELD_LIMITS.sourceLabel),
      };
    } catch {
      return {
        ...result,
        status: 'blocked',
        statusMessage: 'Não foi possível confirmar se este vídeo do Dailymotion permite incorporação.',
      };
    }
  }

  // 4. Internet Archive item -> resolves real MP4 + full metadata for our own HTML5 player
  if (platform === 'archive') {
    const identifier = extractArchiveIdentifier(extracted)!;
    try {
      const meta = await fetchJsonWithTimeout<{
        metadata?: {
          title?: string | string[];
          description?: string | string[];
          creator?: string | string[];
          year?: string | number;
          language?: string | string[];
        };
        files?: Array<{ name: string; height?: string | number; length?: string | number; format?: string }>;
      }>(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);

      const mp4s = (meta.files || []).filter(
        (f) => f.name.toLowerCase().endsWith('.mp4') && !f.name.endsWith('_512kb.mp4')
      );
      if (mp4s.length === 0) {
        return {
          ...result,
          status: 'blocked',
          statusMessage: 'Este item do Internet Archive não possui um arquivo MP4 direto reproduzível.',
        };
      }
      const sorted = [...mp4s].sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));
      const best = sorted[0];
      const encodedPath = best.name
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');
      const mp4Url = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`;
      const rawTitle = Array.isArray(meta.metadata?.title)
        ? meta.metadata?.title[0]
        : meta.metadata?.title || identifier;
      const rawDesc = Array.isArray(meta.metadata?.description)
        ? meta.metadata?.description[0]
        : meta.metadata?.description || '';
      const rawCreator = Array.isArray(meta.metadata?.creator)
        ? meta.metadata?.creator.join(', ')
        : meta.metadata?.creator || 'Internet Archive';
      const rawYear = Number(meta.metadata?.year) || 1950;
      const rawLang = Array.isArray(meta.metadata?.language)
        ? meta.metadata?.language[0]
        : meta.metadata?.language || 'Inglês';
      const dur = Math.max(0, Math.round(Number(best.length) || 0));

      return {
        ...result,
        status: 'ready',
        statusMessage: 'Internet Archive verificado — arquivo MP4 direto pronto para tocar no seu player próprio!',
        canSaveToCatalog: true,
        usesOwnPlayer: true,
        embedAllowed: true,
        streamUrl: mp4Url,
        streamType: 'mp4',
        title: String(rawTitle).slice(0, FIELD_LIMITS.title),
        synopsis: stripHtml(String(rawDesc)).slice(0, FIELD_LIMITS.synopsis),
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
        author: String(rawCreator).slice(0, FIELD_LIMITS.sourceLabel),
        year: rawYear >= 1895 && rawYear <= 2100 ? rawYear : 1950,
        durationSeconds: dur,
        durationLabel: formatDurationLabel(dur),
        language: String(rawLang).slice(0, FIELD_LIMITS.language),
        resolutions: Number(best.height)
          ? [{ width: 0, height: Number(best.height), bandwidth: 0, label: `${best.height}p` }]
          : [],
      };
    } catch {
      return {
        ...result,
        status: 'blocked',
        statusMessage: 'Não foi possível consultar os metadados deste item no Internet Archive.',
      };
    }
  }

  // 5. Direct HLS (.m3u8) or MP4 stream -> uses our own HTML5 + hls.js player
  const preferred: StreamType = platform === 'hls' ? 'hls' : 'mp4';
  const validation = await validateVideoStreamUrl(extracted, preferred);
  const detectedPlatform: VideoPlatform = validation.detectedType === 'hls' ? 'hls' : 'mp4';

  if (validation.status === 'error') {
    return {
      ...result,
      platform: detectedPlatform,
      platformLabel: PLATFORM_LABELS[detectedPlatform],
      status: 'blocked',
      statusMessage: validation.message,
      corsIssue: validation.corsIssue,
    };
  }

  return {
    ...result,
    platform: detectedPlatform,
    platformLabel: PLATFORM_LABELS[detectedPlatform],
    status: 'ready',
    statusMessage: validation.message,
    canSaveToCatalog: true,
    usesOwnPlayer: true,
    embedAllowed: true,
    corsIssue: validation.corsIssue,
    streamUrl: extracted,
    streamType: validation.detectedType === 'hls' ? 'hls' : 'mp4',
    title: titleFromUrlPath(extracted).slice(0, FIELD_LIMITS.title),
    resolutions: validation.resolutions,
    audioTracks: validation.audioTracks,
    subtitleTracks: validation.subtitleTracks,
  };
}
