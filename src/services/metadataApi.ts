import { FIELD_LIMITS, sanitizeId, type CatalogItem } from '../types/media';

const TVMAZE_GENRE_MAP: Record<string, string> = {
  Action: 'Ação',
  Adventure: 'Aventura',
  Horror: 'Terror',
  Thriller: 'Suspense',
  Mystery: 'Mistério',
  Romance: 'Romance',
  Comedy: 'Comédia',
  Drama: 'Drama',
  'Science-Fiction': 'Ficção Científica',
  Anime: 'Animação',
  Fantasy: 'Fantasia',
  Crime: 'Suspense',
  Supernatural: 'Terror',
  Family: 'Aventura',
};

function stripHtml(html: string | null | undefined): string {
  if (!html) return 'Sinopse não informada pela API de metadados.';
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface TvMazeShowResult {
  id: number;
  name: string;
  language: string;
  genres: string[];
  year: number;
  rating: number;
  summary: string;
  posterUrl: string;
  backdropUrl: string;
  runtimeMinutes: number;
  country: string;
  status: string;
}

/**
 * Busca metadados reais na API pública oficial TVmaze (sem chave necessária).
 * ATENÇÃO: TVmaze fornece APENAS metadados — NÃO concede direitos de reprodução.
 */
export async function searchTvMazeMetadata(queryText: string): Promise<TvMazeShowResult[]> {
  const q = queryText.trim();
  if (!q) return [];
  const res = await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(q)}`);
  if (!res.ok) {
    throw new Error(`Falha ao consultar API TVmaze (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as Array<{
    show: {
      id: number;
      name: string;
      language?: string;
      genres?: string[];
      premiered?: string;
      rating?: { average?: number | null };
      summary?: string | null;
      image?: { medium?: string; original?: string } | null;
      averageRuntime?: number | null;
      runtime?: number | null;
      network?: { country?: { name?: string } } | null;
      webChannel?: { country?: { name?: string } } | null;
      status?: string;
    };
  }>;

  return data.slice(0, 12).map(({ show }) => {
    const mappedGenres = (show.genres || [])
      .map((g) => TVMAZE_GENRE_MAP[g] || g)
      .slice(0, FIELD_LIMITS.maxGenres);
    const imgOriginal = show.image?.original?.replace(/^http:\/\//, 'https://') || '';
    const imgMedium = show.image?.medium?.replace(/^http:\/\//, 'https://') || '';
    const yearMatch = show.premiered?.slice(0, 4);
    return {
      id: show.id,
      name: show.name,
      language: show.language || 'Inglês',
      genres: mappedGenres.length > 0 ? mappedGenres : ['Drama'],
      year: yearMatch ? Number(yearMatch) : new Date().getFullYear(),
      rating: typeof show.rating?.average === 'number' ? Number(show.rating.average.toFixed(1)) : 0,
      summary: stripHtml(show.summary).slice(0, FIELD_LIMITS.synopsis),
      posterUrl: imgMedium || imgOriginal,
      backdropUrl: imgOriginal || imgMedium,
      runtimeMinutes: show.averageRuntime || show.runtime || 45,
      country: show.network?.country?.name || show.webChannel?.country?.name || 'Internacional',
      status: show.status || '',
    };
  });
}

export async function fetchTvMazeCast(showId: number): Promise<string[]> {
  try {
    const res = await fetch(`https://api.tvmaze.com/shows/${showId}/cast`);
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ person?: { name?: string } }>;
    return data
      .map((entry) => entry.person?.name?.trim())
      .filter((n): n is string => Boolean(n))
      .slice(0, FIELD_LIMITS.maxCast);
  } catch {
    return [];
  }
}

export function tvMazeResultToCatalogDraft(
  show: TvMazeShowResult,
  cast: string[],
  createdBy: string
): CatalogItem {
  const isBR = show.country.toLowerCase().includes('brazil') || show.language.toLowerCase().includes('portuguese');
  return {
    id: sanitizeId(`tvmaze-${show.id}-${show.name}`),
    title: show.name.slice(0, FIELD_LIMITS.title),
    originalTitle: show.name.slice(0, FIELD_LIMITS.originalTitle),
    type: 'series',
    origin: isBR ? 'Nacional' : 'Internacional',
    synopsis: show.summary || 'Metadados importados via TVmaze.',
    genres: show.genres.slice(0, FIELD_LIMITS.maxGenres),
    year: show.year >= 1895 && show.year <= 2100 ? show.year : 2024,
    rating: Math.min(10, Math.max(0, show.rating)),
    ageRating: '14',
    language: show.language.slice(0, FIELD_LIMITS.language),
    durationLabel: `${show.runtimeMinutes} min/ep.`,
    durationSeconds: show.runtimeMinutes * 60,
    posterUrl: show.posterUrl.slice(0, FIELD_LIMITS.url),
    backdropUrl: show.backdropUrl.slice(0, FIELD_LIMITS.url),
    director: '',
    cast: cast.slice(0, FIELD_LIMITS.maxCast),
    licenseType: 'Apenas Metadados',
    sourceLabel: `TVmaze API (#${show.id}) · Sem fonte autorizada`,
    streamUrl: '',
    streamType: 'none',
    featured: false,
    topRank: 0,
    active: true,
    createdBy,
  };
}

export interface ArchiveSearchResult {
  identifier: string;
  title: string;
  year: number;
  description: string;
  creator: string;
  downloads: number;
  thumbnailUrl: string;
}

/**
 * Busca filmes em domínio público / Creative Commons no Internet Archive (API oficial).
 */
export async function searchInternetArchiveMovies(queryText: string): Promise<ArchiveSearchResult[]> {
  const q = queryText.trim();
  if (!q) return [];
  const rawQuery = `(${q}) AND mediatype:movies AND (collection:feature_films OR collection:blender_open_movies OR collection:opensource_movies)`;
  const url =
    `https://archive.org/advancedsearch.php?q=${encodeURIComponent(rawQuery)}` +
    `&fl[]=identifier,title,year,description,creator,downloads` +
    `&sort[]=downloads+desc&rows=10&output=json`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Falha ao consultar Internet Archive (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    response?: {
      docs?: Array<{
        identifier: string;
        title?: string | string[];
        year?: string | number;
        description?: string | string[];
        creator?: string | string[];
        downloads?: number;
      }>;
    };
  };
  const docs = data.response?.docs || [];
  return docs.map((doc) => {
    const title = Array.isArray(doc.title) ? doc.title[0] : doc.title || doc.identifier;
    const desc = Array.isArray(doc.description) ? doc.description[0] : doc.description || '';
    const creator = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator || '';
    const yr = Number(doc.year) || 1950;
    return {
      identifier: doc.identifier,
      title: String(title).slice(0, FIELD_LIMITS.title),
      year: yr >= 1895 && yr <= 2100 ? yr : 1950,
      description: stripHtml(desc).slice(0, FIELD_LIMITS.synopsis),
      creator: String(creator).slice(0, FIELD_LIMITS.director),
      downloads: Number(doc.downloads) || 0,
      thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
    };
  });
}

export interface ResolvedArchiveStream {
  streamUrl: string;
  durationSeconds: number;
  durationLabel: string;
  height: number;
}

export async function resolveInternetArchiveMp4(
  identifier: string
): Promise<ResolvedArchiveStream | null> {
  const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    files?: Array<{ name: string; height?: string | number; length?: string | number }>;
  };
  const mp4s = (data.files || []).filter(
    (f) => f.name.toLowerCase().endsWith('.mp4') && !f.name.endsWith('_512kb.mp4')
  );
  if (mp4s.length === 0) return null;
  const best = mp4s.sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0))[0];
  const encodedPath = best.name
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  const durationSeconds = Math.max(0, Math.round(Number(best.length) || 0));
  const mins = Math.max(1, Math.round(durationSeconds / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return {
    streamUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
    durationSeconds,
    durationLabel: durationSeconds === 0 ? 'Filme completo' : h > 0 ? `${h}h ${m}m` : `${mins} min`,
    height: Number(best.height) || 0,
  };
}
