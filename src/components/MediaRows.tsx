import { useRef } from 'react';
import { ChevronLeft, ChevronRight, Lock, Play, X } from 'lucide-react';
import {
  formatRemainingLabel,
  getLanguageSummary,
  isPlayable,
  type CatalogItem,
  type PlaybackProgress,
} from '../types/media';
import { MediaImage } from './MediaImage';

interface ContinueWatchingRowProps {
  progressList: PlaybackProgress[];
  catalogMap: Map<string, CatalogItem>;
  onResume: (progress: PlaybackProgress) => void;
  onRemoveProgress: (progressId: string) => void;
  onQuickPlay: (item: CatalogItem) => void;
}

export function ContinueWatchingRow({
  progressList,
  catalogMap,
  onResume,
  onRemoveProgress,
  onQuickPlay,
}: ContinueWatchingRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Filter saved progress entries that still have a valid playable title
  const activeProgress = progressList.filter((p) => {
    const item = catalogMap.get(p.mediaId);
    return item && isPlayable(item) && p.positionSeconds > 3;
  });

  // If guest/user hasn't started anything yet, show curated wide 16:9 picks with real durations
  const fallbackPicks = Array.from(catalogMap.values())
    .filter((i) => isPlayable(i))
    .slice(0, 8);

  const showingResume = activeProgress.length > 0;
  const heading = showingResume ? 'Continuar Assistindo' : 'Prontos para Assistir';

  const scroll = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 600, behavior: 'smooth' });
  };

  return (
    <section
      className="relative z-20 max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 -mt-12 sm:-mt-16 pb-6"
      aria-label={heading}
    >
      <div className="flex items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">{heading}</h2>
          <div className="h-[2.5px] w-24 bg-[#e11d2e] rounded-full mt-1.5" />
        </div>
        <div className="hidden sm:flex items-center gap-2">
          <button
            onClick={() => scroll(-1)}
            className="w-8 h-8 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Rolar para esquerda"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => scroll(1)}
            className="w-8 h-8 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Rolar para direita"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory"
      >
        {showingResume
          ? activeProgress.map((p) => {
              const pct =
                p.durationSeconds > 0
                  ? Math.min(100, Math.round((p.positionSeconds / p.durationSeconds) * 100))
                  : 0;
              const remLabel = formatRemainingLabel(p.positionSeconds, p.durationSeconds);
              return (
                <article
                  key={p.id}
                  className="group relative w-[228px] sm:w-[264px] shrink-0 snap-start"
                >
                  <button
                    onClick={() => onResume(p)}
                    className="relative w-full aspect-video rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/80 group-hover:border-[#e11d2e] transition-all duration-200 cursor-pointer block text-left"
                  >
                    <MediaImage
                      src={p.backdropUrl}
                      alt={p.title}
                      fallbackTitle={p.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                    <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="w-11 h-11 rounded-full bg-[#e11d2e]/95 flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 fill-white text-white ml-0.5" />
                      </span>
                    </div>
                    {/* Bottom title + red remaining time badge matching screenshot */}
                    <div className="absolute left-2.5 right-2.5 bottom-2.5 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{p.title}</p>
                        {p.episodeTitle && (
                          <p className="text-[11px] text-zinc-300 truncate">
                            T{p.season} E{p.episodeNumber} · {p.episodeTitle}
                          </p>
                        )}
                      </div>
                      <span className="px-1.5 py-0.5 rounded-sm bg-[#e11d2e] text-white text-[10px] font-bold whitespace-nowrap tabular-nums shrink-0">
                        {remLabel}
                      </span>
                    </div>
                    {/* Progress bar */}
                    <div className="absolute left-0 right-0 bottom-0 h-1 bg-zinc-800">
                      <div className="h-full bg-[#e11d2e]" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                  <button
                    onClick={() => onRemoveProgress(p.id)}
                    className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/75 hover:bg-[#e11d2e] text-zinc-300 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    aria-label={`Remover ${p.title} de continuar assistindo`}
                    title="Remover"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </article>
              );
            })
          : fallbackPicks.map((item) => (
              <article
                key={item.id}
                className="group relative w-[228px] sm:w-[264px] shrink-0 snap-start"
              >
                <button
                  onClick={() => onQuickPlay(item)}
                  className="relative w-full aspect-video rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/80 group-hover:border-[#e11d2e] transition-all duration-200 cursor-pointer block text-left"
                >
                  <MediaImage
                    src={item.backdropUrl || item.posterUrl}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="w-11 h-11 rounded-full bg-[#e11d2e]/95 flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 fill-white text-white ml-0.5" />
                    </span>
                  </div>
                  <div className="absolute left-2.5 right-2.5 bottom-2.5 flex items-end justify-between gap-2">
                    <p className="text-xs sm:text-[13px] font-bold text-white truncate">
                      {item.title}
                    </p>
                    <span className="px-1.5 py-0.5 rounded-sm bg-[#e11d2e] text-white text-[10px] font-bold whitespace-nowrap tabular-nums shrink-0">
                      {item.durationLabel}
                    </span>
                  </div>
                </button>
              </article>
            ))}
      </div>
    </section>
  );
}

interface PosterRowProps {
  title: string;
  subtitle?: string;
  items: CatalogItem[];
  onSelect: (item: CatalogItem) => void;
  onPlay: (item: CatalogItem) => void;
}

export function PosterRow({ title, subtitle, items, onSelect, onPlay }: PosterRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  if (items.length === 0) return null;

  const scroll = (dir: -1 | 1) => {
    scrollerRef.current?.scrollBy({ left: dir * 640, behavior: 'smooth' });
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-5 sm:py-7" aria-label={title}>
      <div className="flex items-end justify-between gap-4 mb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">{title}</h2>
          {subtitle && <p className="text-xs text-zinc-400 mt-0.5">{subtitle}</p>}
        </div>
        <div className="hidden sm:flex items-center gap-2">
          <button
            onClick={() => scroll(-1)}
            className="w-8 h-8 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label={`Rolar ${title} para esquerda`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => scroll(1)}
            className="w-8 h-8 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label={`Rolar ${title} para direita`}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar pb-2 snap-x snap-mandatory"
      >
        {items.map((item) => {
          const playable = isPlayable(item);
          return (
            <article key={item.id} className="group w-[136px] sm:w-[164px] md:w-[180px] shrink-0 snap-start">
              <button
                onClick={() => onSelect(item)}
                className="relative w-full aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/75 group-hover:border-[#e11d2e]/85 transition-transform duration-200 group-hover:-translate-y-1 cursor-pointer block text-left"
              >
                <MediaImage
                  src={item.posterUrl}
                  alt={item.title}
                  fallbackTitle={item.title}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-end justify-between p-2.5">
                  <span className="text-[11px] font-semibold text-[#d4af37] tabular-nums">
                    {item.year}
                  </span>
                  {playable ? (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlay(item);
                      }}
                      className="w-7 h-7 rounded-full bg-[#e11d2e] flex items-center justify-center"
                      title="Assistir agora"
                    >
                      <Play className="w-3.5 h-3.5 fill-white text-white ml-0.5" />
                    </span>
                  ) : (
                    <span
                      className="w-7 h-7 rounded-full bg-zinc-900/90 border border-[#d4af37]/60 flex items-center justify-center text-[#d4af37]"
                      title="Apenas metadados"
                    >
                      <Lock className="w-3 h-3" />
                    </span>
                  )}
                </div>
                {!playable && (
                  <div className="absolute bottom-2 left-2 right-2 px-1.5 py-0.5 rounded bg-black/85 border border-[#d4af37]/50 text-[10px] font-semibold text-[#d4af37] text-center truncate">
                    Indisponível
                  </div>
                )}
              </button>
              <div className="mt-2 px-0.5">
                <p className="text-xs sm:text-[13px] font-semibold text-zinc-100 truncate">
                  {item.title}
                </p>
                <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                  {getLanguageSummary(item)} · {item.durationLabel}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
