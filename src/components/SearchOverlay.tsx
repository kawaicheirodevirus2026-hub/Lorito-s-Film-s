import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Lock, Play, Search, X } from 'lucide-react';
import { searchTvMazeMetadata, type TvMazeShowResult } from '../services/metadataApi';
import {
  getLanguageSummary,
  hasPortugueseSupport,
  isPlayable,
  type CatalogItem,
} from '../types/media';
import { MediaImage } from './MediaImage';

interface SearchOverlayProps {
  catalog: CatalogItem[];
  onClose: () => void;
  onSelect: (item: CatalogItem) => void;
  onPlay: (item: CatalogItem) => void;
}

type SearchFilter = 'all' | 'pt' | 'playable' | 'movie' | 'series' | 'Nacional' | 'Internacional';

export function SearchOverlay({ catalog, onClose, onSelect, onPlay }: SearchOverlayProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<SearchFilter>('all');
  const [externalResults, setExternalResults] = useState<TvMazeShowResult[]>([]);
  const [searchingExternal, setSearchingExternal] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = queryText
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    return catalog.filter((item) => {
      if (filter === 'pt' && !hasPortugueseSupport(item)) return false;
      if (filter === 'playable' && !isPlayable(item)) return false;
      if (filter === 'movie' && item.type !== 'movie') return false;
      if (filter === 'series' && item.type !== 'series') return false;
      if (filter === 'Nacional' && item.origin !== 'Nacional') return false;
      if (filter === 'Internacional' && item.origin !== 'Internacional') return false;

      if (!q) return true;
      const haystack = [
        item.title,
        item.originalTitle || '',
        item.synopsis,
        item.director || '',
        item.language,
        ...(item.subtitles || []).map((s) => `${s.label} ${s.lang}`),
        ...(item.audioTracks || []).map((a) => `${a.label} ${a.lang}`),
        ...(item.cast || []),
        ...item.genres,
        String(item.year),
      ]
        .join(' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [catalog, filter, queryText]);

  const handleExternalLookup = async () => {
    if (!queryText.trim()) return;
    setSearchingExternal(true);
    setExternalError(null);
    try {
      const results = await searchTvMazeMetadata(queryText);
      setExternalResults(results.slice(0, 6));
    } catch {
      setExternalError('Não foi possível consultar a API pública TVmaze agora.');
    } finally {
      setSearchingExternal(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#09090b]/96 backdrop-blur-md overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Buscar no catálogo"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10">
        {/* Search Header */}
        <div className="flex items-center gap-3 pb-4 border-b border-zinc-800">
          <Search className="w-5 h-5 text-[#e11d2e] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setExternalResults([]);
            }}
            placeholder="Buscar filmes, séries, gêneros, elenco ou ano..."
            className="flex-1 bg-transparent text-lg sm:text-2xl font-semibold text-white placeholder-zinc-500 focus:outline-none"
          />
          {queryText && (
            <button
              onClick={() => {
                setQueryText('');
                setExternalResults([]);
              }}
              className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
            >
              Limpar
            </button>
          )}
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-zinc-900 hover:bg-[#e11d2e] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Fechar busca"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-4">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'pt', label: 'Português (Áudio/Leg.)' },
              { id: 'playable', label: 'Disponíveis Agora' },
              { id: 'movie', label: 'Filmes' },
              { id: 'series', label: 'Séries' },
              { id: 'Nacional', label: 'Nacionais' },
              { id: 'Internacional', label: 'Internacionais' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === f.id
                  ? 'bg-[#e11d2e] text-white'
                  : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-zinc-600'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Local Catalog Results */}
        <div className="mt-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 tabular-nums">
              {filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'} no catálogo
            </h3>
            {queryText.trim().length >= 2 && (
              <button
                onClick={() => void handleExternalLookup()}
                disabled={searchingExternal}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#d4af37] hover:underline cursor-pointer disabled:opacity-50"
              >
                <Globe className="w-3.5 h-3.5" />
                {searchingExternal ? 'Consultando TVmaze...' : 'Consultar API de metadados (TVmaze)'}
              </button>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="py-16 text-center bg-zinc-900/40 border border-zinc-800/80 rounded-2xl">
              <p className="text-base font-semibold text-zinc-200 mb-1">
                Nenhum título encontrado para &ldquo;{queryText}&rdquo;
              </p>
              <p className="text-sm text-zinc-400 mb-4">
                Tente buscar por outro gênero, título original ou consulte a API pública de metadados.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
              {filtered.map((item) => {
                const playable = isPlayable(item);
                return (
                  <article key={item.id} className="group">
                    <button
                      onClick={() => {
                        onClose();
                        onSelect(item);
                      }}
                      className="relative w-full aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 border border-zinc-800 group-hover:border-[#e11d2e] transition-colors cursor-pointer block"
                    >
                      <MediaImage
                        src={item.posterUrl}
                        alt={item.title}
                        fallbackTitle={item.title}
                        className="w-full h-full object-cover"
                      />
                      {playable ? (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            onPlay(item);
                          }}
                          className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-[#e11d2e] opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                          title="Assistir agora"
                        >
                          <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                        </span>
                      ) : (
                        <span className="absolute bottom-2 left-2 right-2 px-1.5 py-0.5 rounded bg-black/85 text-[10px] font-semibold text-[#d4af37] text-center truncate flex items-center justify-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          Metadados
                        </span>
                      )}
                    </button>
                    <p className="text-xs font-semibold text-zinc-100 truncate mt-1.5">{item.title}</p>
                    <p className="text-[11px] text-zinc-400 truncate tabular-nums">
                      {getLanguageSummary(item)} · {item.year}
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* External Metadata API Results (Explicitly NOT playable!) */}
        {externalError && (
          <p className="text-xs text-[#e11d2e] mt-6">{externalError}</p>
        )}
        {externalResults.length > 0 && (
          <div className="mt-10 pt-6 border-t border-zinc-800">
            <h3 className="text-sm font-bold text-[#d4af37] mb-1">
              Resultados externos (TVmaze API — Apenas Metadados)
            </h3>
            <p className="text-xs text-zinc-400 mb-4">
              Estes títulos não possuem fonte de vídeo autorizada vinculada. Administradores podem importá-los no Painel Admin.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
              {externalResults.map((show) => (
                <div key={show.id} className="bg-zinc-900/60 border border-zinc-800 rounded-lg overflow-hidden">
                  <div className="aspect-[2/3] bg-zinc-950">
                    <MediaImage
                      src={show.posterUrl}
                      alt={show.name}
                      fallbackTitle={show.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-2.5">
                    <p className="text-xs font-bold text-white truncate">{show.name}</p>
                    <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                      {show.year} · {show.genres[0]}
                    </p>
                    <p className="text-[10px] font-semibold text-[#d4af37] mt-1">
                      Indisponível
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
