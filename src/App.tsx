import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { HeroBanner } from './components/HeroBanner';
import { MediaImage } from './components/MediaImage';
import { ContinueWatchingRow, PosterRow } from './components/MediaRows';
import { Navbar } from './components/Navbar';
import { SearchOverlay } from './components/SearchOverlay';
import { TitleDetailModal } from './components/TitleDetailModal';
import { Top10Row } from './components/Top10Row';
import { VideoPlayer } from './components/VideoPlayer';
import { useAuth } from './contexts/AuthContext';
import {
  fetchCatalog,
  fetchEpisodes,
  fetchPlaybackProgress,
  fetchWatchlist,
  removePlaybackProgress,
  savePlaybackProgress,
  toggleWatchlistItem,
} from './services/catalogService';
import {
  ALL_GENRES,
  getLanguageSummary,
  hasPortugueseAudio,
  hasPortugueseSupport,
  isPlayable,
  type ActivePlayback,
  type ActiveTab,
  type CatalogItem,
  type Episode,
  type PlaybackProgress,
  type WatchlistEntry,
} from './types/media';
import { Lock, Play } from 'lucide-react';

const VALID_TABS: ActiveTab[] = ['home', 'movies', 'series', 'categories', 'watchlist', 'admin'];

function readInitialTab(): ActiveTab {
  if (typeof window === 'undefined') return 'home';
  const raw = window.location.hash.replace(/^#/, '') as ActiveTab;
  return VALID_TABS.includes(raw) ? raw : 'home';
}

export default function App() {
  const { user, authReady, isAdmin } = useAuth();

  const [activeTab, setActiveTab] = useState<ActiveTab>(readInitialTab);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [firestoreIds, setFirestoreIds] = useState<Set<string>>(new Set());
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [progressList, setProgressList] = useState<PlaybackProgress[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');

  const [searchOpen, setSearchOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<CatalogItem | null>(null);
  const [activePlayback, setActivePlayback] = useState<{
    media: CatalogItem;
    episode?: Episode;
    episodes?: Episode[];
    startAtSeconds?: number;
  } | null>(null);
  const [adminEditTarget, setAdminEditTarget] = useState<CatalogItem | null>(null);

  const loadCatalogData = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const { items, firestoreIds: ids } = await fetchCatalog(isAdmin);
      setCatalog(items);
      setFirestoreIds(ids);
    } catch (err) {
      console.warn('Catálogo carregado com fallback local:', err);
    } finally {
      setLoadingCatalog(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!authReady) return;
    void loadCatalogData();
  }, [authReady, loadCatalogData]);

  useEffect(() => {
    if (!authReady) return;
    const uid = user?.uid || null;
    void fetchWatchlist(uid)
      .then(setWatchlist)
      .catch(() => setWatchlist([]));
    void fetchPlaybackProgress(uid)
      .then(setProgressList)
      .catch(() => setProgressList([]));
  }, [authReady, user?.uid]);

  const publicCatalog = useMemo(() => catalog.filter((i) => i.active), [catalog]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, CatalogItem>();
    publicCatalog.forEach((i) => map.set(i.id, i));
    return map;
  }, [publicCatalog]);

  const savedIds = useMemo(() => new Set(watchlist.map((w) => w.mediaId)), [watchlist]);

  const heroItems = useMemo(() => {
    const feat = publicCatalog.filter((i) => i.featured && isPlayable(i));
    return feat.length > 0 ? feat : publicCatalog.filter((i) => isPlayable(i)).slice(0, 5);
  }, [publicCatalog]);

  const portugueseAudioItems = useMemo(
    () => publicCatalog.filter((i) => hasPortugueseAudio(i)),
    [publicCatalog]
  );
  const subtitledAndSilentItems = useMemo(
    () =>
      publicCatalog.filter(
        (i) =>
          !hasPortugueseAudio(i) &&
          (hasPortugueseSupport(i) ||
            i.language.toLowerCase().includes('sem diálogos') ||
            i.language.toLowerCase().includes('mudo') ||
            (i.audioTracks || []).length >= 2 ||
            i.language.toLowerCase().includes('español'))
      ),
    [publicCatalog]
  );
  const seriesItems = useMemo(() => publicCatalog.filter((i) => i.type === 'series'), [publicCatalog]);
  const actionItems = useMemo(
    () => publicCatalog.filter((i) => i.genres.includes('Ação') || i.genres.includes('Aventura')),
    [publicCatalog]
  );
  const horrorItems = useMemo(
    () => publicCatalog.filter((i) => i.genres.includes('Terror') || i.genres.includes('Suspense')),
    [publicCatalog]
  );
  const comedyItems = useMemo(
    () => publicCatalog.filter((i) => i.genres.includes('Comédia') || i.genres.includes('Romance')),
    [publicCatalog]
  );
  const animationItems = useMemo(
    () => publicCatalog.filter((i) => i.genres.includes('Animação')),
    [publicCatalog]
  );
  const metadataOnlyItems = useMemo(
    () => publicCatalog.filter((i) => !isPlayable(i)),
    [publicCatalog]
  );

  const handleToggleWatchlist = useCallback(
    async (item: CatalogItem) => {
      const uid = user?.uid || null;
      const saved = savedIds.has(item.id);
      try {
        const next = await toggleWatchlistItem(uid, item, saved);
        setWatchlist(next);
      } catch (err) {
        console.warn('Falha ao atualizar Minha Lista:', err);
      }
    },
    [savedIds, user?.uid]
  );

  const handlePlay = useCallback(
    async (
      item: CatalogItem,
      episode?: Episode,
      episodes?: Episode[],
      startAtSeconds?: number
    ) => {
      // Never simulate playback when source is absent
      if (item.type === 'series' && !episode) {
        const list = episodes || (await fetchEpisodes(item.id, firestoreIds.has(item.id)));
        const firstPlayable = list.find((e) => isPlayable(e));
        if (!firstPlayable) {
          setDetailItem(item);
          return;
        }
        setDetailItem(null);
        setActivePlayback({
          media: item,
          episode: firstPlayable,
          episodes: list,
          startAtSeconds: startAtSeconds || 0,
        });
        return;
      }

      const targetPlayable = episode ? isPlayable(episode) : isPlayable(item);
      if (!targetPlayable) {
        setDetailItem(item);
        return;
      }

      const existingProg = progressList.find((p) =>
        episode ? p.id === `${item.id}__${episode.id}` : p.id === item.id
      );

      setDetailItem(null);
      setActivePlayback({
        media: item,
        episode,
        episodes,
        startAtSeconds:
          typeof startAtSeconds === 'number'
            ? startAtSeconds
            : existingProg && existingProg.positionSeconds > 8
              ? existingProg.positionSeconds
              : 0,
      });
    },
    [firestoreIds, progressList]
  );

  const handleResumeProgress = useCallback(
    async (progress: PlaybackProgress) => {
      const media = catalogMap.get(progress.mediaId);
      if (!media) return;
      if (progress.episodeId) {
        const eps = await fetchEpisodes(media.id, firestoreIds.has(media.id));
        const ep = eps.find((e) => e.id === progress.episodeId);
        if (ep) {
          void handlePlay(media, ep, eps, progress.positionSeconds);
          return;
        }
      }
      void handlePlay(media, undefined, undefined, progress.positionSeconds);
    },
    [catalogMap, firestoreIds, handlePlay]
  );

  const handleSaveProgress = useCallback(
    (payload: Parameters<typeof savePlaybackProgress>[1]) => {
      const uid = user?.uid || null;
      const alreadyExists = progressList.some((p) => p.id === payload.id);
      void savePlaybackProgress(uid, payload, alreadyExists).then(() => {
        setProgressList((prev) => {
          const entry: PlaybackProgress = {
            ...payload,
            userId: uid || 'guest',
            _updatedMs: Date.now(),
          };
          return [entry, ...prev.filter((p) => p.id !== payload.id)].slice(0, 20);
        });
      });
    },
    [progressList, user?.uid]
  );

  const handleRemoveProgress = useCallback(
    (progressId: string) => {
      const uid = user?.uid || null;
      setProgressList((prev) => prev.filter((p) => p.id !== progressId));
      void removePlaybackProgress(uid, progressId);
    },
    [user?.uid]
  );

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const nextHash = tab === 'home' ? '' : `#${tab}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash || window.location.pathname + window.location.search);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPosterGrid = (title: string, items: CatalogItem[], emptyText: string) => (
    <section className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 pb-24">
      <div className="mb-6">
        <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase text-white leading-none">
          {title}
        </h1>
        <div className="h-[3px] w-20 bg-[#e11d2e] rounded-full mt-2" />
      </div>

      {activeTab === 'categories' && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-5">
          {['Todos', 'Nacional', 'Internacional', ...ALL_GENRES].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#e11d2e] text-white'
                  : 'bg-[#111114] text-zinc-300 border border-zinc-800 hover:border-zinc-600'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="py-20 text-center bg-[#111114] border border-zinc-800 rounded-2xl">
          <p className="text-sm text-zinc-400">{emptyText}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-4 sm:gap-5">
          {items.map((item) => {
            const playable = isPlayable(item);
            return (
              <article key={item.id} className="group">
                <button
                  onClick={() => setDetailItem(item)}
                  className="relative w-full aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 border border-zinc-800 group-hover:border-[#e11d2e] transition-transform duration-200 group-hover:-translate-y-1 cursor-pointer block"
                >
                  <MediaImage
                    src={item.posterUrl}
                    alt={item.title}
                    fallbackTitle={item.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-2.5">
                    <span className="text-[11px] font-semibold text-[#d4af37] tabular-nums">
                      {item.year}
                    </span>
                    {playable ? (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          void handlePlay(item);
                        }}
                        className="w-7 h-7 rounded-full bg-[#e11d2e] flex items-center justify-center"
                      >
                        <Play className="w-3.5 h-3.5 fill-white text-white ml-0.5" />
                      </span>
                    ) : (
                      <span className="w-7 h-7 rounded-full bg-black/80 flex items-center justify-center text-[#d4af37]">
                        <Lock className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                </button>
                <p className="text-xs sm:text-[13px] font-semibold text-zinc-100 truncate mt-2">
                  {item.title}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {getLanguageSummary(item)} · {item.durationLabel}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  const categoryFiltered = useMemo(() => {
    if (selectedCategory === 'Todos') return publicCatalog;
    if (selectedCategory === 'Nacional' || selectedCategory === 'Internacional') {
      return publicCatalog.filter((i) => i.origin === selectedCategory);
    }
    return publicCatalog.filter((i) => i.genres.includes(selectedCategory));
  }, [publicCatalog, selectedCategory]);

  const watchlistItems = useMemo(
    () => publicCatalog.filter((i) => savedIds.has(i.id)),
    [publicCatalog, savedIds]
  );

  const playFromPlayback = (ep: Episode) => {
    if (!activePlayback) return;
    const epProg = progressList.find((p) => p.id === `${activePlayback.media.id}__${ep.id}`);
    setActivePlayback({
      ...activePlayback,
      episode: ep,
      startAtSeconds: epProg && epProg.positionSeconds > 5 ? epProg.positionSeconds : 0,
    } as ActivePlayback & { episodes?: Episode[] });
  };

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 flex flex-col">
      <Navbar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenSearch={() => setSearchOpen(true)}
        watchlistCount={watchlistItems.length}
      />

      <main className="flex-1 pb-20 md:pb-8">
        {loadingCatalog && catalog.length === 0 ? (
          <div className="min-h-screen flex items-center justify-center">
            <div className="w-10 h-10 rounded-full border-4 border-zinc-800 border-t-[#e11d2e] animate-spin" />
          </div>
        ) : activeTab === 'home' ? (
          <>
            <HeroBanner
              items={heroItems}
              savedIds={savedIds}
              onPlay={(item) => void handlePlay(item)}
              onToggleWatchlist={(item) => void handleToggleWatchlist(item)}
              onOpenDetails={setDetailItem}
            />

            <ContinueWatchingRow
              progressList={progressList}
              catalogMap={catalogMap}
              onResume={(p) => void handleResumeProgress(p)}
              onRemoveProgress={handleRemoveProgress}
              onQuickPlay={(item) => void handlePlay(item)}
            />

            <Top10Row
              items={publicCatalog}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Dublados & Áudio em Português (PT-BR)"
              subtitle="Filmes, animações clássicas e produções nacionais com dublagem PT-BR e dual áudio"
              items={portugueseAudioItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Legendados PT-BR, Espanhol e Sem Diálogos"
              subtitle="Filmes com legendas oficiais em português, troca de idioma e clássicos mudos"
              items={subtitledAndSilentItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Recomendados para Você"
              subtitle="Filmes completos e curtas premiados para assistir agora"
              items={publicCatalog.filter((i) => isPlayable(i))}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Séries em Destaque"
              subtitle="Organizadas por temporadas e episódios com continuação automática"
              items={seriesItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Ação e Aventura"
              items={actionItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Terror e Suspense"
              items={horrorItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Comédia e Romance"
              items={comedyItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            <PosterRow
              title="Animação"
              items={animationItems}
              onSelect={setDetailItem}
              onPlay={(item) => void handlePlay(item)}
            />

            {metadataOnlyItems.length > 0 && (
              <PosterRow
                title="Catálogo de Referência (Apenas Metadados)"
                subtitle="Títulos sem fonte de vídeo autorizada vinculada — indisponíveis para streaming"
                items={metadataOnlyItems}
                onSelect={setDetailItem}
                onPlay={(item) => void handlePlay(item)}
              />
            )}
          </>
        ) : activeTab === 'movies' ? (
          renderPosterGrid(
            'Filmes',
            publicCatalog.filter((i) => i.type === 'movie'),
            'Nenhum filme disponível no momento.'
          )
        ) : activeTab === 'series' ? (
          renderPosterGrid(
            'Séries',
            seriesItems,
            'Nenhuma série cadastrada no momento.'
          )
        ) : activeTab === 'categories' ? (
          renderPosterGrid(
            selectedCategory === 'Todos' ? 'Categorias' : selectedCategory,
            categoryFiltered,
            'Nenhum título encontrado para esta categoria.'
          )
        ) : activeTab === 'watchlist' ? (
          renderPosterGrid(
            'Minha Lista',
            watchlistItems,
            'Sua lista está vazia. Adicione filmes e séries clicando em "+ Minha Lista".'
          )
        ) : (
          <AdminPanel
            catalog={catalog}
            firestoreIds={firestoreIds}
            initialEditItem={adminEditTarget}
            onClearInitialEdit={() => setAdminEditTarget(null)}
            onRefreshCatalog={loadCatalogData}
          />
        )}
      </main>

      {/* Clean footer */}
      <footer className="border-t border-zinc-900 bg-[#09090b] py-8 pb-24 md:pb-8">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/4999071581992586957_95305801.jpg"
              alt="Lorito's Film's"
              className="h-10 sm:h-11 w-auto object-contain mix-blend-lighten select-none"
              draggable={false}
            />
            <span className="hidden sm:inline text-zinc-700">·</span>
            <span className="hidden sm:inline">Sua plataforma de filmes e séries online</span>
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-4">
            <p className="text-center sm:text-right">
              © 2026/2027 Lorito&apos;s Film&apos;s · Todos os direitos reservados.
            </p>
            <button
              onClick={() => handleSelectTab('admin')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                activeTab === 'admin'
                  ? 'border-[#d4af37] bg-[#d4af37]/15 text-[#d4af37]'
                  : 'border-zinc-800 text-zinc-400 hover:border-[#d4af37]/60 hover:text-[#d4af37]'
              }`}
              aria-label="Abrir Área Administrativa"
            >
              <Lock className="w-3.5 h-3.5" />
              Área Administrativa
            </button>
          </div>
        </div>
      </footer>

      {/* Search Overlay */}
      {searchOpen && (
        <SearchOverlay
          catalog={publicCatalog}
          onClose={() => setSearchOpen(false)}
          onSelect={setDetailItem}
          onPlay={(item) => void handlePlay(item)}
        />
      )}

      {/* Detail Modal */}
      {detailItem && (
        <TitleDetailModal
          item={detailItem}
          parentInFirestore={firestoreIds.has(detailItem.id)}
          isSaved={savedIds.has(detailItem.id)}
          isAdmin={isAdmin}
          allCatalog={publicCatalog}
          progressList={progressList}
          onClose={() => setDetailItem(null)}
          onPlay={(item, ep, eps, startAt) => void handlePlay(item, ep, eps, startAt)}
          onToggleWatchlist={(item) => void handleToggleWatchlist(item)}
          onSelectOther={setDetailItem}
          onAdminEdit={(item) => {
            setDetailItem(null);
            setAdminEditTarget(item);
            setActiveTab('admin');
            if (typeof window !== 'undefined') {
              window.history.replaceState(null, '', '#admin');
            }
          }}
        />
      )}

      {/* Integrated Online Video Player */}
      {activePlayback && (
        <VideoPlayer
          media={activePlayback.media}
          episode={activePlayback.episode}
          episodes={activePlayback.episodes}
          initialPositionSeconds={activePlayback.startAtSeconds}
          onSaveProgress={handleSaveProgress}
          onPlayEpisode={playFromPlayback}
          onClose={() => setActivePlayback(null)}
        />
      )}
    </div>
  );
}
