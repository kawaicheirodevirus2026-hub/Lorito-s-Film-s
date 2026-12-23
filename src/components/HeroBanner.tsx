import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Info, Play, Plus, Star } from 'lucide-react';
import { isPlayable, type CatalogItem } from '../types/media';
import { MediaImage } from './MediaImage';

interface HeroBannerProps {
  items: CatalogItem[];
  savedIds: Set<string>;
  onPlay: (item: CatalogItem) => void;
  onToggleWatchlist: (item: CatalogItem) => void;
  onOpenDetails: (item: CatalogItem) => void;
}

export function HeroBanner({
  items,
  savedIds,
  onPlay,
  onToggleWatchlist,
  onOpenDetails,
}: HeroBannerProps) {
  const slides = items.slice(0, 6);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % slides.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [slides.length]);

  const current = slides[index % Math.max(1, slides.length)];
  if (!current) return null;

  const playable = isPlayable(current);
  const saved = savedIds.has(current.id);

  const goPrev = () => setIndex((prev) => (prev - 1 + slides.length) % slides.length);
  const goNext = () => setIndex((prev) => (prev + 1) % slides.length);

  return (
    <section
      className="relative w-full min-h-[540px] sm:min-h-[600px] lg:min-h-[660px] flex items-end overflow-hidden bg-[#09090b]"
      aria-label="Destaque principal"
    >
      {/* Full-bleed hero artwork */}
      <div className="absolute inset-0">
        <MediaImage
          src={current.backdropUrl || current.posterUrl}
          alt={current.title}
          fallbackTitle={current.title}
          loading="eager"
          className="w-full h-full object-cover object-center transition-opacity duration-500"
        />
        {/* Diagonal crimson cinematic accent matching reference screenshot */}
        <div className="absolute inset-0 hero-red-slash pointer-events-none" />
        {/* Measured scrims ensuring crisp 4.5:1+ contrast */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#09090b] via-[#09090b]/78 to-[#09090b]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#09090b] via-[#09090b]/35 to-[#09090b]/55" />
      </div>

      {/* Subtle carousel arrows on desktop */}
      {slides.length > 1 && (
        <>
          <button
            onClick={goPrev}
            className="hidden lg:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/75 border border-white/10 items-center justify-center text-zinc-200 hover:text-white transition-colors cursor-pointer"
            aria-label="Destaque anterior"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={goNext}
            className="hidden lg:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/75 border border-white/10 items-center justify-center text-zinc-200 hover:text-white transition-colors cursor-pointer"
            aria-label="Próximo destaque"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </>
      )}

      {/* Hero foreground copy */}
      <div className="relative z-10 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 pb-20 sm:pb-24 lg:pb-28">
        <div className="max-w-xl lg:max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-bold tracking-wider uppercase mb-2.5">
            <span className="px-2 py-0.5 bg-[#e11d2e] text-white rounded-sm text-[10px]">
              {current.type === 'series' ? 'Série' : 'Filme'}
            </span>
            <span className="text-[#d4af37]">{current.origin}</span>
          </div>

          {/* Dominant display headline */}
          <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-extrabold uppercase tracking-tight text-white leading-[0.95] mb-4 [text-wrap:balance]">
            {current.title}
          </h1>

          {/* Rating & unboxed metadata with typographic separators */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm font-medium text-zinc-200 mb-4 tabular-nums">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#e11d2e] text-white font-bold text-xs">
              {current.rating > 0 ? current.rating.toFixed(1) : 'N/A'}
              <Star className="w-3 h-3 fill-[#d4af37] text-[#d4af37]" />
            </span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span>{current.year}</span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span className="text-[#d4af37] font-semibold">Class. {current.ageRating}</span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span>{current.language}</span>
            <span aria-hidden="true" className="text-zinc-500">
              ·
            </span>
            <span>{current.durationLabel}</span>
          </div>

          {/* Synopsis */}
          <p className="text-sm sm:text-[15px] text-zinc-300 leading-relaxed line-clamp-3 mb-7 max-w-xl">
            {current.synopsis}
          </p>

          {/* Primary Actions matching reference screenshot */}
          <div className="flex flex-wrap items-center gap-3">
            {playable ? (
              <button
                onClick={() => onPlay(current)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs sm:text-sm font-bold tracking-wider uppercase whitespace-nowrap transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                Assistir Agora
              </button>
            ) : (
              <button
                onClick={() => onOpenDetails(current)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded bg-[#d4af37] hover:bg-[#b8962e] text-black text-xs sm:text-sm font-bold tracking-wider uppercase whitespace-nowrap transition-colors cursor-pointer"
              >
                <Info className="w-4 h-4" />
                Ver Ficha Técnica
              </button>
            )}

            <button
              onClick={() => onToggleWatchlist(current)}
              className={`inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded border text-xs sm:text-sm font-bold tracking-wider uppercase whitespace-nowrap transition-colors cursor-pointer ${
                saved
                  ? 'bg-[#d4af37]/15 border-[#d4af37] text-[#d4af37]'
                  : 'bg-black/45 hover:bg-white/10 border-zinc-500/80 text-white'
              }`}
            >
              {saved ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              {saved ? 'Na Minha Lista' : 'Minha Lista'}
            </button>

            <button
              onClick={() => onOpenDetails(current)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 min-h-[44px] text-xs sm:text-sm font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <Info className="w-4 h-4" />
              Detalhes
            </button>
          </div>
        </div>

        {/* Slide indicators */}
        {slides.length > 1 && (
          <div className="flex items-center gap-2 mt-8">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                onClick={() => setIndex(idx)}
                className={`h-1 rounded-full transition-all cursor-pointer ${
                  idx === index ? 'w-8 bg-[#e11d2e]' : 'w-3 bg-zinc-600 hover:bg-zinc-400'
                }`}
                aria-label={`Ver destaque ${s.title}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
