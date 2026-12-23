import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Play,
  Plus,
  Star,
  X,
} from 'lucide-react';
import { fetchEpisodes } from '../services/catalogService';
import {
  formatTime,
  isPlayable,
  type CatalogItem,
  type Episode,
  type PlaybackProgress,
} from '../types/media';
import { MediaImage } from './MediaImage';

interface TitleDetailModalProps {
  item: CatalogItem;
  parentInFirestore: boolean;
  isSaved: boolean;
  isAdmin: boolean;
  allCatalog: CatalogItem[];
  progressList: PlaybackProgress[];
  onClose: () => void;
  onPlay: (item: CatalogItem, episode?: Episode, episodes?: Episode[], startAt?: number) => void;
  onToggleWatchlist: (item: CatalogItem) => void;
  onSelectOther: (item: CatalogItem) => void;
  onAdminEdit: (item: CatalogItem) => void;
}

export function TitleDetailModal({
  item,
  parentInFirestore,
  isSaved,
  isAdmin,
  allCatalog,
  progressList,
  onClose,
  onPlay,
  onToggleWatchlist,
  onSelectOther,
  onAdminEdit,
}: TitleDetailModalProps) {
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [loadingEpisodes, setLoadingEpisodes] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (item.type !== 'series') {
      setEpisodes([]);
      return;
    }
    let active = true;
    setLoadingEpisodes(true);
    fetchEpisodes(item.id, parentInFirestore)
      .then((list) => {
        if (!active) return;
        setEpisodes(list);
        const seasons = Array.from(new Set(list.map((e) => e.season))).sort((a, b) => a - b);
        if (seasons.length > 0) setSelectedSeason(seasons[0]);
      })
      .catch(() => {
        if (active) setEpisodes([]);
      })
      .finally(() => {
        if (active) setLoadingEpisodes(false);
      });
    return () => {
      active = false;
    };
  }, [item.id, item.type, parentInFirestore]);

  const seasons = useMemo(
    () => Array.from(new Set(episodes.map((e) => e.season))).sort((a, b) => a - b),
    [episodes]
  );

  const visibleEpisodes = useMemo(
    () => episodes.filter((e) => e.season === selectedSeason),
    [episodes, selectedSeason]
  );

  const progressMap = useMemo(() => {
    const map = new Map<string, PlaybackProgress>();
    progressList.forEach((p) => map.set(p.id, p));
    return map;
  }, [progressList]);

  const movieProgress = progressMap.get(item.id);
  const playable = isPlayable(item);
  const firstPlayableEpisode = episodes.find((e) => isPlayable(e));

  const similar = useMemo(
    () =>
      allCatalog
        .filter((other) => other.id !== item.id && other.genres.some((g) => item.genres.includes(g)))
        .slice(0, 6),
    [allCatalog, item]
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm overflow-y-auto flex items-start justify-center p-0 sm:p-6 md:p-10"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <div
        className="relative w-full max-w-4xl bg-[#111114] sm:rounded-2xl overflow-hidden border-0 sm:border border-zinc-800 shadow-2xl min-h-screen sm:min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 z-20 w-10 h-10 rounded-full bg-black/70 hover:bg-[#e11d2e] text-white flex items-center justify-center transition-colors cursor-pointer"
          aria-label="Fechar detalhes"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Backdrop Header */}
        <div className="relative h-64 sm:h-80 md:h-96 bg-zinc-950">
          <MediaImage
            src={item.backdropUrl || item.posterUrl}
            alt={item.title}
            fallbackTitle={item.title}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111114] via-[#111114]/45 to-black/25" />

          <div className="absolute left-5 right-5 bottom-5 flex items-end gap-4 sm:gap-6">
            <div className="hidden sm:block w-28 md:w-32 aspect-[2/3] rounded-md overflow-hidden border border-zinc-700/80 shadow-2xl shrink-0">
              <MediaImage
                src={item.posterUrl}
                alt={item.title}
                fallbackTitle={item.title}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold tracking-wider uppercase text-[#d4af37] mb-1">
                {item.type === 'series' ? 'Série' : 'Filme'} · {item.origin}
              </p>
              <h2 className="font-display text-3xl sm:text-5xl font-extrabold text-white uppercase leading-none mb-2.5">
                {item.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-zinc-200 tabular-nums">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#e11d2e] text-white font-bold text-xs">
                  {item.rating > 0 ? item.rating.toFixed(1) : 'N/A'}
                  <Star className="w-3 h-3 fill-[#d4af37] text-[#d4af37]" />
                </span>
                <span>{item.year}</span>
                <span>·</span>
                <span>Class. {item.ageRating}</span>
                <span>·</span>
                <span>{item.language}</span>
                <span>·</span>
                <span>{item.durationLabel}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-8 space-y-6">
          {/* Primary Action Row */}
          <div className="flex flex-wrap items-center gap-3">
            {item.type === 'series' && firstPlayableEpisode ? (
              <button
                onClick={() => onPlay(item, firstPlayableEpisode, episodes)}
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[44px] rounded bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                Assistir T{firstPlayableEpisode.season} E{firstPlayableEpisode.episodeNumber}
              </button>
            ) : playable ? (
              <button
                onClick={() =>
                  onPlay(
                    item,
                    undefined,
                    undefined,
                    movieProgress && movieProgress.positionSeconds > 8
                      ? movieProgress.positionSeconds
                      : 0
                  )
                }
                className="inline-flex items-center gap-2 px-6 py-3 min-h-[44px] rounded bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                {movieProgress && movieProgress.positionSeconds > 8
                  ? `Retomar (${formatTime(movieProgress.positionSeconds)})`
                  : 'Assistir Agora'}
              </button>
            ) : null}

            <button
              onClick={() => onToggleWatchlist(item)}
              className={`inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded border text-sm font-bold uppercase tracking-wider cursor-pointer ${
                isSaved
                  ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#d4af37]'
                  : 'border-zinc-700 text-zinc-100 hover:bg-zinc-800'
              }`}
            >
              {isSaved ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {isSaved ? 'Na Minha Lista' : 'Minha Lista'}
            </button>

            {isAdmin && (
              <button
                onClick={() => onAdminEdit(item)}
                className="inline-flex items-center gap-2 px-5 py-3 min-h-[44px] rounded bg-[#d4af37] hover:bg-[#e5c14d] text-black text-sm font-bold uppercase tracking-wider cursor-pointer"
              >
                <Edit3 className="w-4 h-4" />
                Editar {item.type === 'series' ? 'Série' : 'Filme'}
              </button>
            )}
          </div>

          {/* Unavailable notice only for metadata-only titles */}
          {!(playable || (item.type === 'series' && firstPlayableEpisode)) && (
            <div className="flex items-start gap-3 p-4 rounded-xl bg-[#d4af37]/10 border border-[#d4af37]/40 text-xs text-[#f3dc8c]">
              <AlertTriangle className="w-5 h-5 text-[#d4af37] shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm text-[#f3dc8c]">
                  Indisponível para reprodução no momento
                </p>
                <p className="text-zinc-300 mt-1">
                  Este título está listado apenas para consulta de informações e ainda não possui vídeo disponível.
                </p>
              </div>
            </div>
          )}

          {/* Synopsis & Credits */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="md:col-span-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">Sinopse</h3>
              <p className="text-sm sm:text-[15px] text-zinc-200 leading-relaxed">{item.synopsis}</p>
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <span className="text-zinc-500 font-semibold block">Gêneros</span>
                <span className="text-zinc-200">{item.genres.join(' · ')}</span>
              </div>
              {item.director && (
                <div>
                  <span className="text-zinc-500 font-semibold block">Direção</span>
                  <span className="text-zinc-200">{item.director}</span>
                </div>
              )}
              {item.cast && item.cast.length > 0 && (
                <div>
                  <span className="text-zinc-500 font-semibold block">Elenco</span>
                  <span className="text-zinc-200">{item.cast.join(', ')}</span>
                </div>
              )}
              <div>
                <span className="text-zinc-500 font-semibold block">Idioma / Áudio</span>
                <span className="text-zinc-200">
                  {item.language}
                  {item.audioTracks && item.audioTracks.length > 0
                    ? ` · ${item.audioTracks.map((a) => a.label).join(', ')}`
                    : ''}
                </span>
              </div>
              {item.subtitles && item.subtitles.length > 0 && (
                <div>
                  <span className="text-zinc-500 font-semibold block">Legendas</span>
                  <span className="text-[#d4af37]">
                    {item.subtitles.map((s) => s.label).join(', ')}
                  </span>
                </div>
              )}
              {item.originalTitle && item.originalTitle !== item.title && (
                <div>
                  <span className="text-zinc-500 font-semibold block">Título Original</span>
                  <span className="text-zinc-200">{item.originalTitle}</span>
                </div>
              )}
            </div>
          </div>

          {/* Series Seasons & Episodes */}
          {item.type === 'series' && (
            <div className="pt-4 border-t border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-bold text-white">Episódios</h3>
                {seasons.length > 0 && (
                  <div className="flex items-center gap-1.5 bg-zinc-900 p-1 rounded-lg border border-zinc-800">
                    {seasons.map((s) => (
                      <button
                        key={s}
                        onClick={() => setSelectedSeason(s)}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                          selectedSeason === s
                            ? 'bg-[#e11d2e] text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        Temporada {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {loadingEpisodes ? (
                <p className="text-sm text-zinc-400 py-6">Carregando episódios...</p>
              ) : visibleEpisodes.length === 0 ? (
                <p className="text-sm text-zinc-400 py-6 bg-zinc-900/50 rounded-xl px-4">
                  Nenhum episódio cadastrado ainda para esta série.
                </p>
              ) : (
                <div className="space-y-3">
                  {visibleEpisodes.map((ep) => {
                    const epPlayable = isPlayable(ep);
                    const epProg = progressMap.get(`${item.id}__${ep.id}`);
                    const pct =
                      epProg && epProg.durationSeconds > 0
                        ? Math.min(100, Math.round((epProg.positionSeconds / epProg.durationSeconds) * 100))
                        : 0;
                    return (
                      <div
                        key={ep.id}
                        className="group flex flex-col sm:flex-row gap-3.5 p-3 rounded-xl bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800/80 transition-colors"
                      >
                        <button
                          onClick={() =>
                            epPlayable &&
                            onPlay(
                              item,
                              ep,
                              episodes,
                              epProg && epProg.positionSeconds > 5 ? epProg.positionSeconds : 0
                            )
                          }
                          disabled={!epPlayable}
                          className={`relative w-full sm:w-44 aspect-video rounded-lg overflow-hidden bg-zinc-950 shrink-0 ${
                            epPlayable ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <MediaImage
                            src={ep.thumbnailUrl || item.backdropUrl}
                            alt={ep.title}
                            fallbackTitle={ep.title}
                            className="w-full h-full object-cover"
                          />
                          {epPlayable && (
                            <div className="absolute inset-0 bg-black/35 group-hover:bg-black/55 flex items-center justify-center transition-colors">
                              <span className="w-10 h-10 rounded-full bg-[#e11d2e] flex items-center justify-center">
                                <Play className="w-4 h-4 fill-white text-white ml-0.5" />
                              </span>
                            </div>
                          )}
                          {pct > 0 && (
                            <div className="absolute left-0 right-0 bottom-0 h-1 bg-zinc-800">
                              <div className="h-full bg-[#e11d2e]" style={{ width: `${pct}%` }} />
                            </div>
                          )}
                        </button>

                        <div className="flex-1 min-w-0 flex flex-col justify-center">
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm sm:text-base font-bold text-white">
                              {ep.episodeNumber}. {ep.title}
                            </h4>
                            <span className="text-xs font-mono text-zinc-400 tabular-nums shrink-0">
                              {ep.durationLabel}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-zinc-400 mt-1 line-clamp-2">
                            {ep.synopsis}
                          </p>
                          {!epPlayable && (
                            <p className="text-[11px] font-semibold text-[#d4af37] mt-1.5">
                              Sem fonte de vídeo autorizada vinculada
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Similar Recommendations */}
          {similar.length > 0 && (
            <div className="pt-4 border-t border-zinc-800">
              <h3 className="text-base font-bold text-white mb-3">Recomendações Semelhantes</h3>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {similar.map((sim) => (
                  <button
                    key={sim.id}
                    onClick={() => onSelectOther(sim)}
                    className="group text-left cursor-pointer"
                  >
                    <div className="aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 border border-zinc-800 group-hover:border-[#e11d2e] transition-colors">
                      <MediaImage
                        src={sim.posterUrl}
                        alt={sim.title}
                        fallbackTitle={sim.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-[11px] font-semibold text-zinc-200 truncate mt-1.5">
                      {sim.title}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
