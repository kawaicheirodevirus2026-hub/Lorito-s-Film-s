export interface ResolvedSubtitle {
  url: string;
  blobUrl: string | null;
  format: 'vtt' | 'srt';
  error?: string;
}

const LANGUAGE_LABELS: Record<string, string> = {
  pt: 'Português',
  'pt-br': 'Português (Brasil)',
  'pt-pt': 'Português (Portugal)',
  por: 'Português',
  en: 'Inglês',
  'en-us': 'Inglês (EUA)',
  'en-gb': 'Inglês (Reino Unido)',
  eng: 'Inglês',
  es: 'Espanhol',
  'es-es': 'Espanhol (Espanha)',
  'es-419': 'Espanhol (América Latina)',
  'es-mx': 'Espanhol (México)',
  spa: 'Espanhol',
  fr: 'Francês',
  fra: 'Francês',
  fre: 'Francês',
  de: 'Alemão',
  deu: 'Alemão',
  ger: 'Alemão',
  it: 'Italiano',
  ita: 'Italiano',
  ja: 'Japonês',
  jpn: 'Japonês',
  ko: 'Coreano',
  kor: 'Coreano',
  zh: 'Chinês',
  zho: 'Chinês',
  chi: 'Chinês',
  ru: 'Russo',
  rus: 'Russo',
};

const ISO3_TO_BCP47: Record<string, string> = {
  por: 'pt-BR',
  pob: 'pt-BR',
  eng: 'en',
  spa: 'es',
  fra: 'fr',
  fre: 'fr',
  deu: 'de',
  ger: 'de',
  ita: 'it',
  jpn: 'ja',
  kor: 'ko',
  zho: 'zh',
  chi: 'zh',
  rus: 'ru',
};

export function normalizeLanguageCode(raw?: string): string {
  const cleaned = (raw || '').trim().replace(/_/g, '-').toLowerCase();
  if (!cleaned) return 'und';
  if (ISO3_TO_BCP47[cleaned]) return ISO3_TO_BCP47[cleaned];
  if (cleaned === 'portugues' || cleaned === 'português' || cleaned === 'pt-br') return 'pt-BR';
  if (cleaned === 'ingles' || cleaned === 'inglês' || cleaned === 'english') return 'en';
  if (cleaned === 'espanhol' || cleaned === 'spanish' || cleaned === 'español') return 'es';
  if (cleaned.includes('-')) {
    const [base, region] = cleaned.split('-', 2);
    return `${base}-${region.toUpperCase()}`;
  }
  return cleaned;
}

export function getLanguageDisplayName(rawCode?: string, fallbackName?: string): string {
  const cleaned = (rawCode || '').trim().replace(/_/g, '-').toLowerCase();
  if (fallbackName && fallbackName.trim().length > 0 && fallbackName.trim().toLowerCase() !== cleaned) {
    return fallbackName.trim();
  }
  if (LANGUAGE_LABELS[cleaned]) return LANGUAGE_LABELS[cleaned];
  const base = cleaned.split('-')[0];
  if (LANGUAGE_LABELS[base]) return LANGUAGE_LABELS[base];
  return (fallbackName || rawCode || 'Idioma original').trim();
}

export function detectSubtitleFormat(url: string): 'vtt' | 'srt' {
  const cleanPath = (url || '').trim().split('?')[0].split('#')[0].toLowerCase();
  if (cleanPath.endsWith('.srt')) return 'srt';
  return 'vtt';
}

export function isSrtUrl(url: string): boolean {
  return detectSubtitleFormat(url) === 'srt';
}

/**
 * Checks whether raw text looks like a valid WebVTT or SRT subtitle file.
 */
export function detectSubtitleContentFormat(text: string): 'vtt' | 'srt' | null {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return null;
  if (/^WEBVTT\b/i.test(cleaned)) return 'vtt';
  if (/\d{1,2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[.,]\d{3}/.test(cleaned)) {
    return 'srt';
  }
  return null;
}

/**
 * Converts SRT cue text into standards-compliant WebVTT text so browsers can render it via <track>.
 */
export function convertSrtToVtt(rawText: string): string {
  const withoutBom = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (/^\s*WEBVTT\b/i.test(withoutBom)) {
    return withoutBom.trim() + '\n';
  }

  const lines = withoutBom.split('\n');
  const convertedLines = lines.map((line) => {
    // Convert SRT timestamps (HH:MM:SS,mmm --> HH:MM:SS,mmm) to WebVTT dot format
    if (/^\s*\d{1,2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[.,]\d{3}/.test(line)) {
      return line.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    }
    return line;
  });

  return `WEBVTT\n\n${convertedLines.join('\n').trim()}\n`;
}

/**
 * Returns a browser-playable URL for a subtitle track. WebVTT URLs are passed through directly;
 * SRT URLs are fetched, converted to WebVTT in memory, and returned as a temporary Blob URL.
 */
export async function resolveSubtitleTrackUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<ResolvedSubtitle> {
  const url = (rawUrl || '').trim();
  const format = detectSubtitleFormat(url);

  if (format === 'vtt') {
    return { url, blobUrl: null, format: 'vtt' };
  }

  if (!url.startsWith('https://') && !url.startsWith('/assets/')) {
    return {
      url,
      blobUrl: null,
      format: 'srt',
      error: 'A legenda SRT deve usar https:// ou caminho local /assets/.',
    };
  }

  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      return {
        url,
        blobUrl: null,
        format: 'srt',
        error: `Legenda SRT indisponível (HTTP ${res.status}).`,
      };
    }
    const text = await res.text();
    const detected = detectSubtitleContentFormat(text);
    if (!detected) {
      return {
        url,
        blobUrl: null,
        format: 'srt',
        error: 'O arquivo informado não contém legendas SRT/VTT válidas.',
      };
    }
    const vtt = convertSrtToVtt(text);
    const blob = new Blob([vtt], { type: 'text/vtt;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    return { url: blobUrl, blobUrl, format: 'srt' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { url, blobUrl: null, format: 'srt' };
    }
    return {
      url,
      blobUrl: null,
      format: 'srt',
      error:
        'Não foi possível converter esta legenda SRT por bloqueio de CORS ou falha de conexão. Libere CORS no servidor ou use formato WebVTT (.vtt).',
    };
  }
}
