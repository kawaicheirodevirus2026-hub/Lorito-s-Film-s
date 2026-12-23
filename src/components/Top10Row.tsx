import { useRef } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { isPlayable, type CatalogItem } from '../types/media';
import { MediaImage } from './MediaImage';

interface Top10RowProps {
  items: CatalogItem[];
  onSelect: (item: CatalogItem) => void;
  onPlay: (item: CatalogItem) => void;
}

export function Top10Row({ items, onSelect, onPlay }: Top10RowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const ranked = items
    .filter((i) => i.topRank > 0)
    .sort((a, b) => a.topRank - b.topRank)
    .slice(0, 10);

  if (ranked.length === 0) return null;

  const scrollByAmount = (dir: -1 | 1) => {
    if (!scrollerRef.current) return;
    scrollerRef.current.scrollBy({ left: dir * 640, behavior: 'smooth' });
  };

  return (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 py-8 sm:py-12" aria-label="Top 10 conteúdos hoje">
      {/* Header matching the exact reference screenshot */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-4 sm:gap-6">
          <h2 className="top10-outline text-5xl sm:text-6xl lg:text-7xl font-extrabold uppercase leading-none whitespace-nowrap">
            TOP 10
          </h2>
          <div className="flex flex-col justify-center leading-tight">
            <span className="text-sm sm:text-base font-semibold tracking-[0.22em] text-zinc-100 uppercase">
              Conteúdos
            </span>
            <span className="text-sm sm:text-base font-semibold tracking-[0.22em] text-[#d4af37] uppercase">
              Hoje
            </span>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2">
          <button
            onClick={() => scrollByAmount(-1)}
            className="w-9 h-9 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Rolar Top 10 para esquerda"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => scrollByAmount(1)}
            className="w-9 h-9 rounded-full bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
            aria-label="Rolar Top 10 para direita"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Horizontal numbered poster strip */}
      <div
        ref={scrollerRef}
        className="flex gap-5 sm:gap-7 overflow-x-auto no-scrollbar pb-4 pt-2 snap-x snap-mandatory"
      >
        {ranked.map((item, idx) => {
          const rank = item.topRank || idx + 1;
          const playable = isPlayable(item);
          return (
            <article
              key={item.id}
              className="group relative flex items-end shrink-0 snap-start pl-9 sm:pl-12 md:pl-14"
            >
              {/* Giant hollow outlined red rank number */}
              <span
                className="top10-rank-num absolute left-0 bottom-[-6px] text-[104px] sm:text-[132px] md:text-[148px] font-extrabold pointer-events-none z-0 tabular-nums"
                aria-hidden="true"
              >
                {rank}
              </span>

              {/* 2:3 vertical movie poster */}
              <button
                onClick={() => onSelect(item)}
                className="relative z-10 w-[138px] sm:w-[168px] md:w-[186px] aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/80 group-hover:border-[#e11d2e]/80 transition-transform duration-200 group-hover:-translate-y-1.5 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e11d2e]"
                aria-label={`${rank}. ${item.title}`}
              >
                <MediaImage
                  src={item.posterUrl}
                  alt={item.title}
                  fallbackTitle={item.title}
                  className="w-full h-full object-cover"
                />
                {/* Subtle hover overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white line-clamp-1">
                      {item.title}
                    </span>
                    {playable && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlay(item);
                        }}
                        className="w-7 h-7 rounded-full bg-[#e11d2e] flex items-center justify-center shrink-0"
                        title="Assistir agora"
                      >
                        <Play className="w-3.5 h-3.5 fill-white text-white ml-0.5" />
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
