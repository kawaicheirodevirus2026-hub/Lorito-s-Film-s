import {
  extractYouTubeVideoId,
  isGoogleDriveUrl,
  isUnsupportedEmbedUrl,
  type StreamType,
} from '../types/media';
import {
  detectSubtitleContentFormat,
  getLanguageDisplayName,
  normalizeLanguageCode,
} from './subtitles';

export interface HlsResolutionInfo {
  width: number;
  height: number;
  bandwidth: number;
  label: string;
}

export interface DetectedTrackInfo {
  lang: string;
  label: string;
  isDefault: boolean;
}

export interface StreamValidationResult {
  status: 'valid' | 'warning' | 'error';
  detectedType: StreamType;
  message: string;
  corsIssue: boolean;
  httpStatus?: number;
  resolutions: HlsResolutionInfo[];
  audioTracks: DetectedTrackInfo[];
  subtitleTracks: DetectedTrackInfo[];
}

export interface SubtitleValidationResult {
  status: 'valid' | 'warning' | 'error';
  format: 'vtt' | 'srt' | null;
  corsIssue: boolean;
  httpStatus?: number;
  message: string;
}

function parseHlsAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const regex = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(attrString)) !== null) {
    const key = match[1].toUpperCase();
    const val = match[3] !== undefined ? match[3] : match[2];
    attrs[key] = val.trim();
  }
  return attrs;
}

/**
 * Lightweight client-side parser for HLS master playlists (.m3u8).
 * Extracts available video resolutions, audio languages, and subtitle tracks.
 */
export function parseHlsManifest(manifestText: string): {
  isValidM3u8: boolean;
  isMaster: boolean;
  resolutions: HlsResolutionInfo[];
  audioTracks: DetectedTrackInfo[];
  subtitleTracks: DetectedTrackInfo[];
} {
  const trimmed = (manifestText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed.startsWith('#EXTM3U')) {
    return {
      isValidM3u8: false,
      isMaster: false,
      resolutions: [],
      audioTracks: [],
      subtitleTracks: [],
    };
  }

  const lines = trimmed.split(/\r?\n/);
  const resolutions: HlsResolutionInfo[] = [];
  const audioTracks: DetectedTrackInfo[] = [];
  const subtitleTracks: DetectedTrackInfo[] = [];
  const seenRes = new Set<string>();
  const seenAudio = new Set<string>();
  const seenSub = new Set<string>();

  let isMaster = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      isMaster = true;
      const attrs = parseHlsAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
      const resRaw = attrs.RESOLUTION || '';
      const [wStr, hStr] = resRaw.toLowerCase().split('x');
      const width = Number(wStr) || 0;
      const height = Number(hStr) || 0;
      const bandwidth = Number(attrs.BANDWIDTH || attrs['AVERAGE-BANDWIDTH']) || 0;
      const label = height > 0 ? `${height}p` : bandwidth > 0 ? `${Math.round(bandwidth / 1000)} kbps` : 'Adaptativo';
      const key = `${height}-${Math.round(bandwidth / 10000)}`;
      if (!seenRes.has(key)) {
        seenRes.add(key);
        resolutions.push({ width, height, bandwidth, label });
      }
    } else if (line.startsWith('#EXT-X-MEDIA:')) {
      isMaster = true;
      const attrs = parseHlsAttributes(line.slice('#EXT-X-MEDIA:'.length));
      const mediaType = (attrs.TYPE || '').toUpperCase();
      const rawLang = attrs.LANGUAGE || '';
      const lang = normalizeLanguageCode(rawLang || attrs.NAME);
      const label = getLanguageDisplayName(rawLang, attrs.NAME);
      const isDefault = (attrs.DEFAULT || '').toUpperCase() === 'YES';

      if (mediaType === 'AUDIO') {
        const key = `${lang}|${label.toLowerCase()}`;
        if (!seenAudio.has(key)) {
          seenAudio.add(key);
          audioTracks.push({ lang, label, isDefault });
        }
      } else if (mediaType === 'SUBTITLES') {
        const key = `${lang}|${label.toLowerCase()}`;
        if (!seenSub.has(key)) {
          seenSub.add(key);
          subtitleTracks.push({ lang, label, isDefault });
        }
      }
    }
  }

  resolutions.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  return { isValidM3u8: true, isMaster, resolutions, audioTracks, subtitleTracks };
}

function isLikelyHlsUrl(url: string, preferredType?: StreamType): boolean {
  const path = url.split('?')[0].split('#')[0].toLowerCase();
  return path.endsWith('.m3u8') || preferredType === 'hls';
}

function probeVideoElement(url: string, timeoutMs = 8000): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onLoad);
      video.removeEventListener('error', onErr);
      video.removeAttribute('src');
      video.load();
      resolve(ok);
    };
    const onLoad = () => finish(true);
    const onErr = () => finish(false);
    const timer = window.setTimeout(() => finish(false), timeoutMs);
    video.preload = 'metadata';
    video.muted = true;
    video.addEventListener('loadedmetadata', onLoad, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.src = url;
  });
}

function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    window.clearTimeout(timer);
  });
}

function formatHttpError(code: number): string {
  if (code === 401 || code === 403) {
    return `Acesso negado pelo servidor (HTTP ${code}). Verifique se o link está público ou se o token expirou.`;
  }
  if (code === 404 || code === 410) {
    return `Arquivo de vídeo não encontrado neste endereço (HTTP ${code}).`;
  }
  if (code >= 500) {
    return `Servidor da fonte indisponível no momento (HTTP ${code}). Tente novamente mais tarde.`;
  }
  return `O servidor retornou um erro inesperado (HTTP ${code}).`;
}

/**
 * Validates an authorized MP4 or HLS (.m3u8) URL client-side before saving in AdminPanel.
 * Zero backend cost; detects HTTP errors, CORS restrictions, and embedded HLS tracks.
 */
export async function validateVideoStreamUrl(
  rawUrl: string,
  preferredType: StreamType = 'mp4'
): Promise<StreamValidationResult> {
  const url = (rawUrl || '').trim();
  const emptyLists = { resolutions: [], audioTracks: [], subtitleTracks: [] };

  if (!url) {
    return {
      status: 'error',
      detectedType: 'none',
      message: 'Informe um endereço HTTPS direto (.mp4 ou .m3u8).',
      corsIssue: false,
      ...emptyLists,
    };
  }

  if (isGoogleDriveUrl(url)) {
    return {
      status: 'error',
      detectedType: 'none',
      message: 'Links do Google Drive não são suportados. Use MP4, HLS (.m3u8), Internet Archive ou YouTube oficial.',
      corsIssue: false,
      ...emptyLists,
    };
  }

  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    return {
      status: 'valid',
      detectedType: 'youtube',
      message: `Incorporação oficial do YouTube reconhecida (${ytId}). Use a aba Importador Inteligente para testar a disponibilidade e puxar título/capa automaticamente.`,
      corsIssue: false,
      ...emptyLists,
    };
  }

  if (isUnsupportedEmbedUrl(url)) {
    return {
      status: 'error',
      detectedType: 'none',
      message: 'Este embed não é suportado diretamente neste campo. Use um link direto MP4/HLS (.m3u8) ou a aba Importador Inteligente.',
      corsIssue: false,
      ...emptyLists,
    };
  }

  if (!url.startsWith('https://')) {
    return {
      status: 'error',
      detectedType: preferredType,
      message: 'O endereço precisa começar com https:// para reprodução segura.',
      corsIssue: false,
      ...emptyLists,
    };
  }

  try {
    new URL(url);
  } catch {
    return {
      status: 'error',
      detectedType: preferredType,
      message: 'O endereço informado não é uma URL válida.',
      corsIssue: false,
      ...emptyLists,
    };
  }

  const hlsCandidate = isLikelyHlsUrl(url, preferredType);

  if (hlsCandidate) {
    try {
      const res = await fetchWithTimeout(url);
      if (!res.ok) {
        return {
          status: 'error',
          detectedType: 'hls',
          httpStatus: res.status,
          corsIssue: false,
          message: formatHttpError(res.status),
          ...emptyLists,
        };
      }
      const text = await res.text();
      const parsed = parseHlsManifest(text);
      if (!parsed.isValidM3u8) {
        return {
          status: 'error',
          detectedType: 'hls',
          httpStatus: res.status,
          corsIssue: false,
          message: 'O link respondeu, mas não contém um manifesto HLS (.m3u8) válido.',
          ...emptyLists,
        };
      }
      const details: string[] = [];
      if (parsed.resolutions.length > 0) details.push(`${parsed.resolutions.length} resolução(ões)`);
      if (parsed.audioTracks.length > 0) details.push(`${parsed.audioTracks.length} áudio(s)`);
      if (parsed.subtitleTracks.length > 0) details.push(`${parsed.subtitleTracks.length} legenda(s)`);
      return {
        status: 'valid',
        detectedType: 'hls',
        httpStatus: res.status,
        corsIssue: false,
        message:
          details.length > 0
            ? `Stream HLS válido — detectado: ${details.join(', ')}.`
            : 'Manifesto HLS (.m3u8) válido e acessível.',
        resolutions: parsed.resolutions,
        audioTracks: parsed.audioTracks,
        subtitleTracks: parsed.subtitleTracks,
      };
    } catch (err) {
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      return {
        status: 'warning',
        detectedType: 'hls',
        corsIssue: !isTimeout,
        message: isTimeout
          ? 'Tempo esgotado ao ler o manifesto HLS (.m3u8). Verifique se a fonte está online.'
          : 'Erro de CORS ou conexão ao ler o manifesto HLS (.m3u8). Para funcionar fora do Safari, o servidor precisa liberar Access-Control-Allow-Origin.',
        ...emptyLists,
      };
    }
  }

  // MP4 validation: try lightweight ranged GET first, then fallback to <video preload="metadata">
  try {
    const res = await fetchWithTimeout(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
    });
    if (!res.ok && res.status !== 206) {
      return {
        status: 'error',
        detectedType: 'mp4',
        httpStatus: res.status,
        corsIssue: false,
        message: formatHttpError(res.status),
        ...emptyLists,
      };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      return {
        status: 'error',
        detectedType: 'mp4',
        httpStatus: res.status,
        corsIssue: false,
        message: 'Este endereço aponta para uma página HTML, não para um arquivo de vídeo MP4 direto.',
        ...emptyLists,
      };
    }
    if (contentType.includes('mpegurl')) {
      return validateVideoStreamUrl(url, 'hls');
    }
    return {
      status: 'valid',
      detectedType: 'mp4',
      httpStatus: res.status,
      corsIssue: false,
      message: 'Arquivo MP4 acessível e pronto para reprodução no player próprio.',
      ...emptyLists,
    };
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'AbortError';
    if (isTimeout) {
      return {
        status: 'warning',
        detectedType: 'mp4',
        corsIssue: false,
        message: 'Tempo esgotado ao validar a URL. A fonte pode estar lenta ou indisponível.',
        ...emptyLists,
      };
    }
    // Many legitimate MP4 servers block fetch() via CORS while still playing fine in <video>
    const playableInVideo = await probeVideoElement(url);
    if (playableInVideo) {
      return {
        status: 'warning',
        detectedType: 'mp4',
        corsIssue: true,
        message:
          'O vídeo reproduziu no player, mas o servidor não libera CORS para leitura automática de metadados/legendas externas.',
        ...emptyLists,
      };
    }
    return {
      status: 'warning',
      detectedType: 'mp4',
      corsIssue: true,
      message:
        'Não foi possível confirmar o vídeo (possível bloqueio de CORS, link expirado ou fonte indisponível). Confirme antes de salvar.',
      ...emptyLists,
    };
  }
}

/**
 * Validates a WebVTT (.vtt) or SRT (.srt) subtitle URL client-side before saving.
 */
export async function validateSubtitleUrl(rawUrl: string): Promise<SubtitleValidationResult> {
  const url = (rawUrl || '').trim();
  if (!url) {
    return {
      status: 'error',
      format: null,
      corsIssue: false,
      message: 'Informe o endereço da legenda (.vtt ou .srt).',
    };
  }
  if (!url.startsWith('https://') && !url.startsWith('/assets/')) {
    return {
      status: 'error',
      format: null,
      corsIssue: false,
      message: 'A legenda deve começar com https:// ou /assets/.',
    };
  }
  try {
    const res = await fetchWithTimeout(url);
    if (!res.ok) {
      return {
        status: 'error',
        format: null,
        httpStatus: res.status,
        corsIssue: false,
        message: `Legenda não encontrada ou bloqueada (HTTP ${res.status}).`,
      };
    }
    const text = await res.text();
    const format = detectSubtitleContentFormat(text);
    if (!format) {
      return {
        status: 'error',
        format: null,
        httpStatus: res.status,
        corsIssue: false,
        message: 'O arquivo não parece ser uma legenda WebVTT (.vtt) ou SRT (.srt) válida.',
      };
    }
    return {
      status: 'valid',
      format,
      httpStatus: res.status,
      corsIssue: false,
      message:
        format === 'srt'
          ? 'Legenda SRT válida (será convertida automaticamente para WebVTT no player).'
          : 'Legenda WebVTT válida e pronta para uso.',
    };
  } catch (err) {
    const isTimeout = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'warning',
      format: null,
      corsIssue: !isTimeout,
      message: isTimeout
        ? 'Tempo esgotado ao verificar o arquivo de legenda.'
        : 'Possível bloqueio de CORS ao ler a legenda. Para .srt externo, o servidor precisa liberar CORS (ou use arquivo .vtt local em /assets/subtitles/).',
    };
  }
}

export function translateMediaErrorCode(code?: number): string {
  switch (code) {
    case 1:
      return 'A reprodução foi interrompida antes de concluir o carregamento.';
    case 2:
      return 'Erro de rede ao carregar o vídeo. Verifique sua conexão ou se a fonte ainda está ativa.';
    case 3:
      return 'Não foi possível decodificar este vídeo neste navegador (codec ou arquivo corrompido).';
    case 4:
      return 'Fonte indisponível, formato não suportado ou bloqueio de CORS no servidor do vídeo.';
    default:
      return 'Não foi possível carregar este vídeo agora. Verifique se a fonte está disponível e acessível.';
  }
}

export function translateHlsFatalError(data: {
  type: string;
  details: string;
  response?: { code?: number };
}): string {
  const code = data.response?.code;
  if (typeof code === 'number' && code > 0) {
    return formatHttpError(code);
  }
  if (data.details.toLowerCase().includes('timeout')) {
    return 'Tempo esgotado ao carregar o stream HLS. A fonte está lenta ou indisponível.';
  }
  if (data.type === 'networkError' && (code === 0 || code === undefined)) {
    return 'Falha ao acessar o stream HLS. Pode ser bloqueio de CORS no servidor da fonte, erro de SSL ou falta de conexão.';
  }
  if (data.type === 'mediaError') {
    return 'Erro de decodificação no stream HLS. O codec pode não ser suportado por este navegador.';
  }
  return 'Não foi possível reproduzir este stream HLS. Verifique se o manifesto .m3u8 está válido e acessível.';
}
