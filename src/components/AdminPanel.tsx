import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Globe,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Tv,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { CoverImageField, type GalleryImageOption } from './CoverImageField';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  deleteCatalogItem,
  deleteEpisode,
  fetchEpisodes,
  saveCatalogItem,
  saveEpisode,
  syncOfficialSeedToFirestore,
  toggleCatalogItemActive,
} from '../services/catalogService';
import {
  fetchTvMazeCast,
  resolveInternetArchiveMp4,
  searchInternetArchiveMovies,
  searchTvMazeMetadata,
  tvMazeResultToCatalogDraft,
  type ArchiveSearchResult,
  type TvMazeShowResult,
} from '../services/metadataApi';
import {
  AGE_RATINGS,
  ALL_GENRES,
  FIELD_LIMITS,
  hasPortugueseAudio,
  isPlayable,
  isUnsupportedEmbedUrl,
  isValidImageUrl,
  LICENSE_TYPES,
  normalizeStreamInput,
  sanitizeId,
  type CatalogItem,
  type Episode,
  type LicenseType,
  type MediaType,
  type OriginType,
  type StreamType,
} from '../types/media';
import { MediaImage } from './MediaImage';
import {
  validateSubtitleUrl,
  validateVideoStreamUrl,
  type StreamValidationResult,
  type SubtitleValidationResult,
} from '../utils/streamValidator';
import { SmartImporter } from './SmartImporter';

interface AdminPanelProps {
  catalog: CatalogItem[];
  firestoreIds: Set<string>;
  initialEditItem?: CatalogItem | null;
  onClearInitialEdit: () => void;
  onRefreshCatalog: () => Promise<void>;
}

type AdminTab = 'catalog' | 'smart-import' | 'editor' | 'episodes' | 'import' | 'sync';

type CatalogShelfId =
  | 'all'
  | 'hero'
  | 'top10'
  | 'dubbed'
  | 'subtitled'
  | 'movies'
  | 'series'
  | 'action'
  | 'horror'
  | 'comedy'
  | 'animation'
  | 'inactive';

const CATALOG_SHELVES: Array<{ id: CatalogShelfId; label: string }> = [
  { id: 'all', label: 'Todos' },
  { id: 'hero', label: 'Banner Principal' },
  { id: 'top10', label: 'Top 10' },
  { id: 'dubbed', label: 'Dublados PT-BR' },
  { id: 'subtitled', label: 'Legendados / Outros' },
  { id: 'movies', label: 'Filmes' },
  { id: 'series', label: 'Séries' },
  { id: 'action', label: 'Ação e Aventura' },
  { id: 'horror', label: 'Terror e Suspense' },
  { id: 'comedy', label: 'Comédia e Romance' },
  { id: 'animation', label: 'Animação' },
  { id: 'inactive', label: 'Inativos' },
];

function matchesShelf(item: CatalogItem, shelf: CatalogShelfId): boolean {
  switch (shelf) {
    case 'hero':
      return item.active && item.featured && isPlayable(item);
    case 'top10':
      return item.active && item.topRank >= 1 && item.topRank <= 10;
    case 'dubbed':
      return hasPortugueseAudio(item);
    case 'subtitled':
      return !hasPortugueseAudio(item) && isPlayable(item);
    case 'movies':
      return item.type === 'movie';
    case 'series':
      return item.type === 'series';
    case 'action':
      return item.genres.includes('Ação') || item.genres.includes('Aventura');
    case 'horror':
      return item.genres.includes('Terror') || item.genres.includes('Suspense');
    case 'comedy':
      return item.genres.includes('Comédia') || item.genres.includes('Romance');
    case 'animation':
      return item.genres.includes('Animação');
    case 'inactive':
      return !item.active;
    default:
      return true;
  }
}

function getDraftDestinations(item: CatalogItem): string[] {
  if (!item.active) return [];
  const places: string[] = [];
  const playable = isPlayable(item);
  if (item.featured && playable) places.push('Banner Principal');
  if (item.topRank >= 1 && item.topRank <= 10) places.push(`Top 10 (#${item.topRank})`);
  if (hasPortugueseAudio(item)) places.push('Dublados PT-BR');
  else if (playable) places.push('Legendados / Outros');
  if (playable) places.push('Recomendados');
  places.push(item.type === 'series' ? 'Aba Séries & Séries em Destaque' : 'Aba Filmes');
  if (item.genres.includes('Ação') || item.genres.includes('Aventura')) places.push('Ação e Aventura');
  if (item.genres.includes('Terror') || item.genres.includes('Suspense')) places.push('Terror e Suspense');
  if (item.genres.includes('Comédia') || item.genres.includes('Romance')) places.push('Comédia e Romance');
  if (item.genres.includes('Animação')) places.push('Animação');
  if (!playable) places.push('Catálogo de Referência (sem vídeo)');
  return places;
}

const ADMIN_DRAFT_KEY = 'loritos_films_admin_draft_v1';

interface SavedAdminDraft {
  draft: CatalogItem;
  castInput: string;
  editingExistingId: string | null;
  tab: AdminTab;
  savedAt: number;
}

function loadSavedDraft(): SavedAdminDraft | null {
  try {
    const raw = localStorage.getItem(ADMIN_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedAdminDraft;
    if (!parsed || !parsed.draft || typeof parsed.draft !== 'object') return null;
    const rawType = String(parsed.draft.streamType);
    if (rawType !== 'mp4' && rawType !== 'hls' && rawType !== 'youtube' && rawType !== 'none') {
      parsed.draft.streamType = 'mp4';
    }
    return parsed;
  } catch {
    return null;
  }
}

function persistDraft(payload: SavedAdminDraft): void {
  try {
    localStorage.setItem(ADMIN_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // Fallback without large base64 images so text fields are never lost
    try {
      const lighter: SavedAdminDraft = {
        ...payload,
        draft: {
          ...payload.draft,
          posterUrl: payload.draft.posterUrl.startsWith('data:') ? '' : payload.draft.posterUrl,
          backdropUrl: payload.draft.backdropUrl.startsWith('data:') ? '' : payload.draft.backdropUrl,
        },
      };
      localStorage.setItem(ADMIN_DRAFT_KEY, JSON.stringify(lighter));
    } catch {
      // ignore storage quota errors
    }
  }
}

function clearSavedDraft(): void {
  try {
    localStorage.removeItem(ADMIN_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function isDraftMeaningful(draft: CatalogItem, castInput: string, editingId: string | null): boolean {
  return Boolean(
    editingId ||
      draft.title.trim() ||
      draft.synopsis.trim() ||
      draft.posterUrl.trim() ||
      draft.backdropUrl.trim() ||
      draft.streamUrl.trim() ||
      castInput.trim()
  );
}

function createEmptyDraft(uid: string): CatalogItem {
  return {
    id: '',
    title: '',
    originalTitle: '',
    type: 'movie',
    origin: 'Internacional',
    synopsis: '',
    genres: ['Ação'],
    year: new Date().getFullYear(),
    rating: 7.5,
    ageRating: '12',
    language: 'Português',
    durationLabel: '1h 30m',
    durationSeconds: 5400,
    posterUrl: '',
    backdropUrl: '',
    director: '',
    cast: [],
    licenseType: 'Próprio',
    sourceLabel: 'Acervo Próprio Lorito\'s Film\'s',
    streamUrl: '',
    streamType: 'mp4',
    featured: false,
    topRank: 0,
    active: true,
    createdBy: uid,
  };
}

function createEmptyEpisode(mediaId: string): Episode {
  return {
    id: '',
    mediaId,
    season: 1,
    episodeNumber: 1,
    title: '',
    synopsis: '',
    durationLabel: '20 min',
    durationSeconds: 1200,
    thumbnailUrl: '',
    streamUrl: '',
    streamType: 'mp4',
  };
}

export function AdminPanel({
  catalog,
  firestoreIds,
  initialEditItem,
  onClearInitialEdit,
  onRefreshCatalog,
}: AdminPanelProps) {
  const {
    user,
    isAdmin,
    loginWithGoogle,
    loginAdminWithPassword,
    sendAdminPasswordReset,
    setOrUpdateAdminPassword,
  } = useAuth();
  const [savedDraftInit] = useState<SavedAdminDraft | null>(() => loadSavedDraft());
  const [tab, setTab] = useState<AdminTab>(() => savedDraftInit?.tab || 'catalog');
  const [catalogShelf, setCatalogShelf] = useState<CatalogShelfId>('all');
  const [filterText, setFilterText] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [streamCheck, setStreamCheck] = useState<{ url: string; result: StreamValidationResult } | null>(null);
  const [streamCheckBusy, setStreamCheckBusy] = useState(false);
  const [epStreamCheck, setEpStreamCheck] = useState<{ url: string; result: StreamValidationResult } | null>(null);
  const [epStreamCheckBusy, setEpStreamCheckBusy] = useState(false);
  const [subChecks, setSubChecks] = useState<Record<number, { busy: boolean; url: string; result?: SubtitleValidationResult }>>({});
  const [draftRestored, setDraftRestored] = useState<boolean>(() =>
    Boolean(
      savedDraftInit &&
        isDraftMeaningful(
          savedDraftInit.draft,
          savedDraftInit.castInput || '',
          savedDraftInit.editingExistingId
        )
    )
  );

  // Admin password-only login & password management state
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [adminAuthMsg, setAdminAuthMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
    code?: string;
  } | null>(null);
  const [adminAuthBusy, setAdminAuthBusy] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [pendingPasswordSetup, setPendingPasswordSetup] = useState(false);

  // Title editor state
  const [draft, setDraft] = useState<CatalogItem>(
    () => savedDraftInit?.draft || createEmptyDraft(user?.uid || 'admin')
  );
  const [castInput, setCastInput] = useState(() => savedDraftInit?.castInput || '');
  const [editingExistingId, setEditingExistingId] = useState<string | null>(
    () => savedDraftInit?.editingExistingId || null
  );

  // Episodes manager state
  const seriesList = useMemo(() => catalog.filter((c) => c.type === 'series'), [catalog]);
  const galleryImages = useMemo<GalleryImageOption[]>(() => {
    const seen = new Set<string>();
    const out: GalleryImageOption[] = [];
    for (const item of catalog) {
      if (item.posterUrl && isValidImageUrl(item.posterUrl)) {
        if (!seen.has(item.posterUrl)) {
          seen.add(item.posterUrl);
          out.push({ url: item.posterUrl, label: `${item.title} (Capa)` });
        }
      }
      if (item.backdropUrl && isValidImageUrl(item.backdropUrl)) {
        if (!seen.has(item.backdropUrl)) {
          seen.add(item.backdropUrl);
          out.push({ url: item.backdropUrl, label: `${item.title} (Banner)` });
        }
      }
    }
    return out;
  }, [catalog]);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>('');
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [epDraft, setEpDraft] = useState<Episode>(() => createEmptyEpisode(''));
  const [editingEpId, setEditingEpId] = useState<string | null>(null);

  // External import state
  const [importSource, setImportSource] = useState<'archive' | 'tvmaze'>('archive');
  const [importQuery, setImportQuery] = useState('');
  const [archiveResults, setArchiveResults] = useState<ArchiveSearchResult[]>([]);
  const [tvMazeResults, setTvMazeResults] = useState<TvMazeShowResult[]>([]);
  const [importingKey, setImportingKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialEditItem) {
      setDraft({ ...initialEditItem });
      setCastInput((initialEditItem.cast || []).join(', '));
      setEditingExistingId(initialEditItem.id);
      setTab('editor');
      onClearInitialEdit();
    }
  }, [initialEditItem, onClearInitialEdit]);

  useEffect(() => {
    if (pendingPasswordSetup && user && isAdmin) {
      setPendingPasswordSetup(false);
      setTab('sync');
      window.setTimeout(() => {
        document.getElementById('admin-password-setup-form')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 150);
    }
  }, [pendingPasswordSetup, user, isAdmin]);

  useEffect(() => {
    if (!isDraftMeaningful(draft, castInput, editingExistingId)) return;
    persistDraft({
      draft,
      castInput,
      editingExistingId,
      tab,
      savedAt: Date.now(),
    });
  }, [draft, castInput, editingExistingId, tab]);

  useEffect(() => {
    if (!selectedSeriesId && seriesList.length > 0) {
      setSelectedSeriesId(seriesList[0].id);
    }
  }, [selectedSeriesId, seriesList]);

  useEffect(() => {
    if (tab !== 'episodes' || !selectedSeriesId) return;
    let active = true;
    fetchEpisodes(selectedSeriesId, firestoreIds.has(selectedSeriesId))
      .then((list) => {
        if (!active) return;
        setEpisodes(list);
        setEpDraft((prev) =>
          editingEpId ? prev : { ...createEmptyEpisode(selectedSeriesId), episodeNumber: list.length + 1 }
        );
      })
      .catch(() => {
        if (active) setEpisodes([]);
      });
    return () => {
      active = false;
    };
  }, [editingEpId, firestoreIds, selectedSeriesId, tab]);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 6000);
  };

  const handleAdminPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAuthMsg(null);
    setAdminAuthBusy(true);
    try {
      const res = await loginAdminWithPassword(adminPasswordInput);
      if (!res.ok) {
        setAdminAuthMsg({ type: 'err', text: res.error || 'Senha incorreta.', code: res.code });
      } else {
        setAdminPasswordInput('');
      }
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleSendPasswordReset = async () => {
    setAdminAuthMsg(null);
    setAdminAuthBusy(true);
    try {
      const res = await sendAdminPasswordReset();
      if (res.ok) {
        setAdminAuthMsg({
          type: 'ok',
          text: 'Link para definir ou redefinir sua senha enviado para o e-mail do administrador.',
        });
      } else {
        setAdminAuthMsg({
          type: 'err',
          text: res.error || 'Não foi possível enviar o link.',
          code: res.code,
        });
      }
    } finally {
      setAdminAuthBusy(false);
    }
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: 'err', text: 'A senha precisa ter pelo menos 8 caracteres.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwMsg({ type: 'err', text: 'As senhas não coincidem.' });
      return;
    }
    setPwBusy(true);
    try {
      const res = await setOrUpdateAdminPassword(newPassword);
      if (res.ok) {
        setNewPassword('');
        setConfirmNewPassword('');
        setPwMsg({ type: 'ok', text: 'Senha do administrador salva com sucesso.' });
      } else {
        setPwMsg({ type: 'err', text: res.error || 'Não foi possível salvar a senha.' });
      }
    } finally {
      setPwBusy(false);
    }
  };

  if (!user || !isAdmin) {
    return (
      <div className="max-w-md mx-auto px-4 pt-28 pb-24">
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-7 sm:p-8 shadow-2xl">
          <div className="w-20 h-20 rounded-full mx-auto mb-4 overflow-hidden ring-2 ring-[#d4af37]/50 shadow-[0_0_24px_rgba(212,175,55,0.2)]">
            <img
              src="/assets/aistudio/4999071581992586958_f1e031b1.jpg"
              alt="Lorito's Film's"
              className="w-full h-full object-cover select-none"
              draggable={false}
            />
          </div>
          <h1 className="font-display text-3xl font-extrabold uppercase text-white text-center mb-1.5">
            Painel Administrativo
          </h1>
          <p className="text-sm text-zinc-400 text-center mb-6">
            Digite a senha de administrador para entrar.
          </p>

          <form onSubmit={(e) => void handleAdminPasswordSubmit(e)} className="space-y-4">
            <div>
              <label htmlFor="admin-password" className="block text-xs font-bold uppercase tracking-wider text-zinc-300 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showAdminPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={adminPasswordInput}
                  onChange={(e) => setAdminPasswordInput(e.target.value)}
                  placeholder="Digite sua senha"
                  className="w-full px-4 py-3 pr-11 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder-zinc-500 focus:border-[#d4af37] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white cursor-pointer"
                  aria-label={showAdminPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {adminAuthMsg && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed ${
                  adminAuthMsg.type === 'ok'
                    ? 'bg-[#d4af37]/10 border-[#d4af37]/40 text-[#f3dc8c]'
                    : 'bg-[#e11d2e]/10 border-[#e11d2e]/40 text-red-200'
                }`}
              >
                <p>{adminAuthMsg.text}</p>
                {adminAuthMsg.code === 'auth/operation-not-allowed' && (
                  <div className="mt-3 pt-2.5 border-t border-red-400/25 flex flex-col gap-2">
                    <a
                      href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white font-semibold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ativar E-mail/Senha no Firebase Console
                    </a>
                    <button
                      type="button"
                      onClick={() => void loginWithGoogle()}
                      className="px-3 py-2 rounded-md bg-transparent hover:bg-white/5 border border-red-300/30 text-red-100 font-semibold transition-colors cursor-pointer"
                    >
                      Entrar com Google enquanto isso
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={adminAuthBusy}
              className="w-full px-6 py-3 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60 transition-colors"
            >
              {adminAuthBusy ? 'Verificando...' : 'Entrar'}
            </button>
          </form>

          <div className="mt-4 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSendPasswordReset()}
              disabled={adminAuthBusy}
              className="text-xs text-zinc-400 hover:text-[#d4af37] transition-colors cursor-pointer disabled:opacity-50"
            >
              Definir ou redefinir senha por e-mail
            </button>
            <button
              type="button"
              onClick={() => {
                setAdminAuthMsg(null);
                setPendingPasswordSetup(true);
                void loginWithGoogle();
              }}
              disabled={adminAuthBusy}
              className="text-[11px] text-zinc-500 hover:text-zinc-200 underline underline-offset-4 transition-colors cursor-pointer disabled:opacity-50"
            >
              Primeiro acesso? Criar minha senha agora
            </button>
          </div>

          {user && !isAdmin && (
            <p className="mt-4 pt-4 border-t border-zinc-800/80 text-[11px] text-zinc-500 text-center">
              Sessão atual ({user.email}) não possui acesso administrativo.
            </p>
          )}
        </div>
      </div>
    );
  }

  const stats = {
    total: catalog.length,
    playable: catalog.filter((c) => isPlayable(c)).length,
    series: catalog.filter((c) => c.type === 'series').length,
    metadataOnly: catalog.filter((c) => !isPlayable(c)).length,
    inactive: catalog.filter((c) => !c.active).length,
  };

  const filteredCatalog = catalog.filter((item) => {
    if (!matchesShelf(item, catalogShelf)) return false;
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.licenseType.toLowerCase().includes(q) ||
      item.genres.some((g) => g.toLowerCase().includes(q))
    );
  });

  const handleStartNew = (shelfPreset?: CatalogShelfId) => {
    clearSavedDraft();
    setDraftRestored(false);
    const next = createEmptyDraft(user.uid);
    if (shelfPreset === 'hero') {
      next.featured = true;
    } else if (shelfPreset === 'top10') {
      next.topRank = 1;
    } else if (shelfPreset === 'dubbed') {
      next.language = 'Português (Dublado)';
    } else if (shelfPreset === 'subtitled') {
      next.language = 'Inglês';
    } else if (shelfPreset === 'series') {
      next.type = 'series';
      next.durationLabel = '1 Temporada';
    } else if (shelfPreset === 'movies') {
      next.type = 'movie';
    } else if (shelfPreset === 'action') {
      next.genres = ['Ação'];
    } else if (shelfPreset === 'horror') {
      next.genres = ['Terror'];
    } else if (shelfPreset === 'comedy') {
      next.genres = ['Comédia'];
    } else if (shelfPreset === 'animation') {
      next.genres = ['Animação'];
    } else if (shelfPreset === 'inactive') {
      next.active = false;
    }
    setDraft(next);
    setCastInput('');
    setEditingExistingId(null);
    setTab('editor');
  };

  const handleEditItem = (item: CatalogItem, focusVideoLink = false) => {
    setDraftRestored(false);
    setStreamCheck(null);
    setSubChecks({});
    const rawType = String(item.streamType);
    const safeType: StreamType =
      rawType === 'mp4' || rawType === 'hls' || rawType === 'youtube' || rawType === 'none'
        ? rawType
        : 'mp4';
    setDraft({ ...item, streamType: safeType });
    setCastInput((item.cast || []).join(', '));
    setEditingExistingId(item.id);
    setTab('editor');
    if (focusVideoLink) {
      window.setTimeout(() => {
        const el = document.getElementById('video-link-field');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el?.focus();
      }, 120);
    }
  };

  const handleValidateStream = async () => {
    const targetUrl = draft.streamUrl.trim();
    setStreamCheckBusy(true);
    try {
      const result = await validateVideoStreamUrl(targetUrl, draft.streamType);
      setStreamCheck({ url: targetUrl, result });
      if (result.detectedType === 'hls' || result.detectedType === 'mp4') {
        setDraft((prev) => ({
          ...prev,
          streamType: result.detectedType,
          licenseType:
            result.status !== 'error' && prev.licenseType === 'Apenas Metadados'
              ? 'Próprio'
              : prev.licenseType,
        }));
      }
    } finally {
      setStreamCheckBusy(false);
    }
  };

  const handleValidateEpisodeStream = async () => {
    const targetUrl = epDraft.streamUrl.trim();
    setEpStreamCheckBusy(true);
    try {
      const result = await validateVideoStreamUrl(targetUrl, epDraft.streamType);
      setEpStreamCheck({ url: targetUrl, result });
      if (result.detectedType === 'hls' || result.detectedType === 'mp4') {
        setEpDraft((prev) => ({ ...prev, streamType: result.detectedType }));
      }
    } finally {
      setEpStreamCheckBusy(false);
    }
  };

  const handleValidateSubtitleRow = async (idx: number, rawUrl: string) => {
    const targetUrl = rawUrl.trim();
    setSubChecks((prev) => ({ ...prev, [idx]: { busy: true, url: targetUrl } }));
    try {
      const result = await validateSubtitleUrl(targetUrl);
      setSubChecks((prev) => ({ ...prev, [idx]: { busy: false, url: targetUrl, result } }));
    } catch {
      setSubChecks((prev) => ({
        ...prev,
        [idx]: {
          busy: false,
          url: targetUrl,
          result: {
            status: 'error',
            format: null,
            corsIssue: false,
            message: 'Falha ao verificar a legenda.',
          },
        },
      }));
    }
  };

  const handleSaveTitle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) {
      showNotice('err', 'Informe o título.');
      return;
    }
    if (!draft.synopsis.trim()) {
      showNotice('err', 'Informe a sinopse.');
      return;
    }
    if (draft.genres.length === 0) {
      showNotice('err', 'Selecione ao menos um gênero.');
      return;
    }
    const fallbackAudio = (draft.audioTracks || []).find(
      (t) => typeof t.streamUrl === 'string' && t.streamUrl.trim().startsWith('https://')
    );
    const rawStreamInput = draft.streamUrl.trim() || fallbackAudio?.streamUrl.trim() || '';
    const normalized = normalizeStreamInput(rawStreamInput, draft.streamType);
    if (normalized.streamUrl && isUnsupportedEmbedUrl(normalized.streamUrl)) {
      showNotice(
        'err',
        'Links do YouTube ou códigos <iframe> não são mais aceitos. Informe um link direto https:// (.mp4 ou .m3u8) ou deixe em branco.'
      );
      return;
    }
    if (normalized.streamUrl && !normalized.streamUrl.startsWith('https://')) {
      showNotice('err', 'Cole um link direto https:// (.mp4 ou .m3u8).');
      return;
    }
    if (
      normalized.streamUrl &&
      streamCheck &&
      streamCheck.url === draft.streamUrl.trim() &&
      streamCheck.result.status === 'error'
    ) {
      showNotice('err', `Corrija o link de vídeo antes de salvar: ${streamCheck.result.message}`);
      return;
    }
    if (!isValidImageUrl(draft.posterUrl) || !isValidImageUrl(draft.backdropUrl)) {
      showNotice(
        'err',
        'As imagens de capa e banner devem ser enviadas pelo botão, começar com https:// ou /assets/.'
      );
      return;
    }

    const resolvedStreamType: StreamType = normalized.streamType;
    const resolvedLicenseType: LicenseType =
      resolvedStreamType === 'none'
        ? 'Apenas Metadados'
        : draft.licenseType === 'Apenas Metadados'
          ? 'Próprio'
          : draft.licenseType;

    setBusy(true);
    try {
      const id = editingExistingId || sanitizeId(draft.id || draft.title);
      const existsInDb = firestoreIds.has(id);
      const parsedCast = castInput
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, FIELD_LIMITS.maxCast);

      await saveCatalogItem(
        {
          ...draft,
          id,
          cast: parsedCast,
          streamType: resolvedStreamType,
          streamUrl: resolvedStreamType === 'none' ? '' : normalized.streamUrl,
          licenseType: resolvedLicenseType,
        },
        user.uid,
        existsInDb
      );
      await onRefreshCatalog();
      clearSavedDraft();
      setDraftRestored(false);
      showNotice('ok', `Título "${draft.title}" salvo no Firestore com sucesso.`);
      setEditingExistingId(null);
      setDraft(createEmptyDraft(user.uid));
      setCastInput('');
      setTab('catalog');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao salvar título.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (item: CatalogItem) => {
    setBusy(true);
    try {
      await toggleCatalogItemActive(item, !item.active, user.uid, firestoreIds.has(item.id));
      await onRefreshCatalog();
      showNotice('ok', `"${item.title}" ${!item.active ? 'ativado' : 'desativado'}.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao alterar status.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTitle = async (item: CatalogItem) => {
    if (!firestoreIds.has(item.id)) {
      await handleToggleActive(item);
      setConfirmDeleteId(null);
      return;
    }
    setBusy(true);
    try {
      await deleteCatalogItem(item.id);
      setConfirmDeleteId(null);
      await onRefreshCatalog();
      showNotice('ok', `"${item.title}" removido do banco de dados.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao remover título.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEpisode = async (e: React.FormEvent) => {
    e.preventDefault();
    const series = catalog.find((c) => c.id === selectedSeriesId);
    if (!series) return;
    if (!epDraft.title.trim()) {
      showNotice('err', 'Informe o título do episódio.');
      return;
    }
    const epNorm = normalizeStreamInput(epDraft.streamUrl, epDraft.streamType);
    if (epNorm.streamUrl && isUnsupportedEmbedUrl(epNorm.streamUrl)) {
      showNotice(
        'err',
        'Links do YouTube ou códigos <iframe> não são mais aceitos. Informe um link direto https:// (.mp4 ou .m3u8) ou deixe em branco.'
      );
      return;
    }
    if (epNorm.streamUrl && !epNorm.streamUrl.startsWith('https://')) {
      showNotice('err', 'Cole um link direto https:// (.mp4 ou .m3u8).');
      return;
    }
    if (
      epNorm.streamUrl &&
      epStreamCheck &&
      epStreamCheck.url === epDraft.streamUrl.trim() &&
      epStreamCheck.result.status === 'error'
    ) {
      showNotice('err', `Corrija o link do episódio antes de salvar: ${epStreamCheck.result.message}`);
      return;
    }
    if (!isValidImageUrl(epDraft.thumbnailUrl)) {
      showNotice(
        'err',
        'A capa do episódio deve ser enviada pelo botão, começar com https:// ou /assets/.'
      );
      return;
    }

    setBusy(true);
    try {
      // Ensure parent series exists in Firestore to pass Master Gate rules
      if (!firestoreIds.has(series.id)) {
        await saveCatalogItem(series, user.uid, false);
        await onRefreshCatalog();
      }

      const epId =
        editingEpId || sanitizeId(`${series.id}-s${epDraft.season}e${epDraft.episodeNumber}`);
      const epExists = episodes.some((x) => x.id === epId && x._originStore === 'firestore');
      await saveEpisode(
        series.id,
        {
          ...epDraft,
          id: epId,
          mediaId: series.id,
          streamType: epNorm.streamType,
          streamUrl: epNorm.streamType === 'none' ? '' : epNorm.streamUrl,
        },
        epExists
      );
      const updated = await fetchEpisodes(series.id, true);
      setEpisodes(updated);
      setEditingEpId(null);
      setEpDraft({ ...createEmptyEpisode(series.id), episodeNumber: updated.length + 1 });
      showNotice('ok', `Episódio "${epDraft.title}" salvo.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao salvar episódio.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEpisode = async (ep: Episode) => {
    if (!selectedSeriesId || ep._originStore !== 'firestore') {
      showNotice('err', 'Sincronize a série com o Firestore antes de remover episódios do acervo base.');
      return;
    }
    setBusy(true);
    try {
      await deleteEpisode(selectedSeriesId, ep.id);
      const updated = await fetchEpisodes(selectedSeriesId, true);
      setEpisodes(updated);
      showNotice('ok', `Episódio "${ep.title}" removido.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao remover episódio.');
    } finally {
      setBusy(false);
    }
  };

  const handleSearchImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importQuery.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      if (importSource === 'archive') {
        const res = await searchInternetArchiveMovies(importQuery);
        setArchiveResults(res);
      } else {
        const res = await searchTvMazeMetadata(importQuery);
        setTvMazeResults(res);
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao consultar API oficial.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportArchiveItem = async (item: ArchiveSearchResult) => {
    setImportingKey(item.identifier);
    try {
      const resolved = await resolveInternetArchiveMp4(item.identifier);
      if (!resolved) {
        showNotice('err', `Nenhum arquivo MP4 direto encontrado para "${item.title}".`);
        return;
      }
      const id = sanitizeId(item.identifier);
      const draftItem: CatalogItem = {
        id,
        title: item.title,
        originalTitle: item.title,
        type: 'movie',
        origin: 'Internacional',
        synopsis: item.description || 'Filme em domínio público disponível no Internet Archive.',
        genres: ['Clássico', 'Drama'],
        year: item.year,
        rating: 7.0,
        ageRating: '12',
        language: 'Inglês',
        durationLabel: resolved.durationLabel,
        durationSeconds: resolved.durationSeconds,
        posterUrl: item.thumbnailUrl,
        backdropUrl: item.thumbnailUrl,
        director: item.creator,
        cast: [],
        licenseType: 'Domínio Público',
        sourceLabel: `Internet Archive (${item.identifier})`,
        streamUrl: resolved.streamUrl,
        streamType: 'mp4',
        featured: false,
        topRank: 0,
        active: true,
        createdBy: user.uid,
      };
      await saveCatalogItem(draftItem, user.uid, firestoreIds.has(id));
      await onRefreshCatalog();
      showNotice('ok', `"${item.title}" importado com MP4 verificado!`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao importar filme.');
    } finally {
      setImportingKey(null);
    }
  };

  const handleImportTvMazeShow = async (show: TvMazeShowResult) => {
    setImportingKey(String(show.id));
    try {
      const cast = await fetchTvMazeCast(show.id);
      const draftItem = tvMazeResultToCatalogDraft(show, cast, user.uid);
      await saveCatalogItem(draftItem, user.uid, firestoreIds.has(draftItem.id));
      await onRefreshCatalog();
      showNotice(
        'ok',
        `"${show.name}" importado como Apenas Metadados (sem fonte de reprodução simulada).`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao importar metadados.');
    } finally {
      setImportingKey(null);
    }
  };

  const handleSyncSeed = async () => {
    setBusy(true);
    try {
      const result = await syncOfficialSeedToFirestore(user.uid, firestoreIds);
      await onRefreshCatalog();
      if (result.addedTitles === 0 && result.addedEpisodes === 0) {
        showNotice('ok', 'Todos os títulos oficiais já estão sincronizados no Firestore.');
      } else {
        showNotice(
          'ok',
          `Sincronização concluída: ${result.addedTitles} títulos e ${result.addedEpisodes} episódios adicionados. Dados existentes preservados.`
        );
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Erro ao sincronizar catálogo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 pb-24 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-zinc-800">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#d4af37] mb-1">
            Painel Administrativo · {user.email}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold uppercase text-white leading-none">
            Gestão de Catálogo
          </h1>
        </div>
        <button
          onClick={() => handleStartNew(catalogShelf)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs sm:text-sm font-bold uppercase tracking-wider cursor-pointer self-start md:self-auto"
        >
          <Plus className="w-4 h-4" />
          Adicionar Filme ou Série
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total no Catálogo', val: stats.total, color: 'text-white' },
          { label: 'Com Streaming Ativo', val: stats.playable, color: 'text-[#d4af37]' },
          { label: 'Séries', val: stats.series, color: 'text-white' },
          { label: 'Apenas Metadados', val: stats.metadataOnly, color: 'text-zinc-300' },
          { label: 'Inativos', val: stats.inactive, color: 'text-[#e11d2e]' },
        ].map((k) => (
          <div key={k.label} className="bg-[#111114] border border-zinc-800 rounded-xl p-4">
            <p className="text-xs text-zinc-400">{k.label}</p>
            <p className={`text-2xl sm:text-3xl font-extrabold tabular-nums mt-1 ${k.color}`}>
              {k.val}
            </p>
          </div>
        ))}
      </div>

      {/* Feedback Banner */}
      {notice && (
        <div
          className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-sm font-medium ${
            notice.type === 'ok'
              ? 'bg-[#d4af37]/10 border-[#d4af37]/40 text-[#f3dc8c]'
              : 'bg-[#e11d2e]/10 border-[#e11d2e]/40 text-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {notice.text}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'catalog', label: 'Catálogo', icon: Film },
            { id: 'smart-import', label: 'Importador Inteligente', icon: Sparkles },
            { id: 'editor', label: editingExistingId ? 'Editar Título' : 'Novo Título', icon: Plus },
            { id: 'episodes', label: 'Temporadas & Episódios', icon: Layers },
            { id: 'import', label: 'Importar APIs Oficiais', icon: Globe },
            { id: 'sync', label: 'Banco & Sincronização', icon: Database },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              tab === id
                ? 'bg-[#e11d2e] text-white'
                : 'bg-[#111114] text-zinc-300 border border-zinc-800 hover:border-zinc-600'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB: SMART IMPORTER */}
      {tab === 'smart-import' && (
        <SmartImporter
          userId={user.uid}
          catalog={catalog}
          firestoreIds={firestoreIds}
          galleryImages={galleryImages}
          onRefreshCatalog={onRefreshCatalog}
          onNotice={showNotice}
          onOpenInEditor={(draftItem) => {
            setDraftRestored(false);
            setStreamCheck(null);
            setSubChecks({});
            setDraft(draftItem);
            setCastInput('');
            setEditingExistingId(null);
            setTab('editor');
          }}
        />
      )}

      {/* TAB 1: CATALOG TABLE */}
      {tab === 'catalog' && (
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden">
          {/* Separate catalog shelves matching the site */}
          <div className="p-4 border-b border-zinc-800 space-y-3 bg-zinc-950/50">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
                  Catálogos Separados
                </span>
                <select
                  aria-label="Escolher catálogo"
                  value={catalogShelf}
                  onChange={(e) => setCatalogShelf(e.target.value as CatalogShelfId)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-semibold text-white focus:border-[#d4af37] focus:outline-none cursor-pointer"
                >
                  {CATALOG_SHELVES.map((shelf) => {
                    const count = catalog.filter((item) => matchesShelf(item, shelf.id)).length;
                    return (
                      <option key={shelf.id} value={shelf.id}>
                        {shelf.label} ({count})
                      </option>
                    );
                  })}
                </select>
              </div>
              {catalogShelf !== 'all' && (
                <button
                  type="button"
                  onClick={() => handleStartNew(catalogShelf)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d4af37] hover:bg-[#e5c158] text-black text-xs font-bold cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Subir em &ldquo;{CATALOG_SHELVES.find((s) => s.id === catalogShelf)?.label}&rdquo;
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {CATALOG_SHELVES.map((shelf) => {
                const count = catalog.filter((item) => matchesShelf(item, shelf.id)).length;
                const active = catalogShelf === shelf.id;
                return (
                  <button
                    key={shelf.id}
                    type="button"
                    onClick={() => setCatalogShelf(shelf.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#e11d2e] text-white'
                        : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <span>{shelf.label}</span>
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.5 rounded tabular-nums ${
                        active ? 'bg-black/30 text-white' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 border-b border-zinc-800 flex items-center gap-3">
            <Search className="w-4 h-4 text-zinc-400" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrar por título, gênero ou licença..."
              className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
            />
          </div>

          {/* Mobile cards: no horizontal scroll needed to see Editar */}
          <div className="md:hidden divide-y divide-zinc-800/80">
            {filteredCatalog.map((item) => {
              const inDb = firestoreIds.has(item.id);
              const playable = isPlayable(item);
              return (
                <div key={item.id} className="p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-16 rounded overflow-hidden bg-zinc-900 shrink-0">
                      <MediaImage
                        src={item.posterUrl}
                        alt={item.title}
                        fallbackTitle={item.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-white truncate">{item.title}</p>
                      <p className="text-xs text-zinc-400 tabular-nums mt-0.5">
                        {item.type === 'series' ? 'Série' : 'Filme'} · {item.year} ·{' '}
                        <span className={item.active ? 'text-emerald-400 font-semibold' : 'text-[#e11d2e] font-semibold'}>
                          {item.active ? 'Ativo' : 'Desativado'}
                        </span>
                      </p>
                      <p className={`text-[11px] mt-0.5 ${playable ? 'text-[#d4af37]' : 'text-amber-300 font-semibold'}`}>
                        {playable
                          ? `${item.streamType.toUpperCase()} · ${item.licenseType}`
                          : item.type === 'series'
                            ? 'Série (links nos episódios)'
                            : 'Sem link (Indisponível)'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleEditItem(item, !playable && item.type === 'movie')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#d4af37] text-black text-xs font-bold uppercase cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {!playable && item.type === 'movie' ? 'Adicionar Link' : 'Editar'}
                    </button>
                    {item.type === 'series' && (
                      <button
                        onClick={() => {
                          setSelectedSeriesId(item.id);
                          setTab('episodes');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-200 text-xs font-semibold cursor-pointer"
                      >
                        <Tv className="w-3.5 h-3.5" />
                        Episódios
                      </button>
                    )}
                    <button
                      onClick={() => void handleToggleActive(item)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {item.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {item.active ? 'Desativar' : 'Ativar'}
                    </button>
                    {confirmDeleteId === item.id ? (
                      <button
                        onClick={() => void handleDeleteTitle(item)}
                        disabled={busy}
                        className="px-3 py-2 rounded-lg bg-[#e11d2e] text-white text-xs font-bold cursor-pointer"
                      >
                        Confirmar Exclusão
                      </button>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-[#e11d2e] hover:text-white text-xs font-semibold cursor-pointer"
                        title={inDb ? 'Excluir do Firestore' : 'Desativar do catálogo'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-400 bg-zinc-950/60">
                  <th className="py-3 px-4 font-semibold">Título</th>
                  <th className="py-3 px-4 font-semibold">Tipo</th>
                  <th className="py-3 px-4 font-semibold">Fonte / Direitos</th>
                  <th className="py-3 px-4 font-semibold">Banco</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {filteredCatalog.map((item) => {
                  const inDb = firestoreIds.has(item.id);
                  const playable = isPlayable(item);
                  return (
                    <tr key={item.id} className="hover:bg-zinc-900/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-9 h-12 rounded overflow-hidden bg-zinc-900 shrink-0">
                            <MediaImage src={item.posterUrl} alt={item.title} fallbackTitle={item.title} className="w-full h-full object-cover" />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate max-w-[240px]">{item.title}</p>
                            <p className="text-xs text-zinc-400 tabular-nums">
                              {item.year} · {item.origin} {item.topRank > 0 ? `· Top #${item.topRank}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-300 whitespace-nowrap">
                        {item.type === 'series' ? 'Série' : 'Filme'}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className={playable ? 'text-[#d4af37] font-semibold' : 'text-zinc-400'}>
                          {playable ? `${item.streamType.toUpperCase()} · ${item.licenseType}` : 'Apenas Metadados'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-zinc-400 whitespace-nowrap">
                        {inDb ? 'Firestore' : 'Acervo Base'}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <span className={item.active ? 'text-emerald-400 font-semibold' : 'text-[#e11d2e] font-semibold'}>
                          {item.active ? 'Ativo' : 'Desativado'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleEditItem(item, !playable && item.type === 'movie')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#d4af37] hover:bg-[#e5c14d] text-black text-xs font-bold cursor-pointer"
                            title={!playable && item.type === 'movie' ? 'Adicionar Link' : 'Editar'}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            {!playable && item.type === 'movie' ? 'Adicionar Link' : 'Editar'}
                          </button>
                          {item.type === 'series' && (
                            <button
                              onClick={() => {
                                setSelectedSeriesId(item.id);
                                setTab('episodes');
                              }}
                              className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
                              title="Gerenciar episódios"
                            >
                              <Tv className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => void handleToggleActive(item)}
                            disabled={busy}
                            className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer disabled:opacity-50"
                            title={item.active ? 'Desativar' : 'Ativar'}
                          >
                            {item.active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                          {confirmDeleteId === item.id ? (
                            <button
                              onClick={() => void handleDeleteTitle(item)}
                              disabled={busy}
                              className="px-2.5 py-1.5 rounded-lg bg-[#e11d2e] text-white text-xs font-bold cursor-pointer"
                            >
                              Confirmar
                            </button>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-2 rounded-lg bg-zinc-800 hover:bg-[#e11d2e] text-zinc-300 hover:text-white cursor-pointer"
                              title={inDb ? 'Excluir do Firestore' : 'Desativar do catálogo'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: ADD / EDIT FORM */}
      {tab === 'editor' && (
        <form
          onSubmit={(e) => void handleSaveTitle(e)}
          className="bg-[#111114] border border-zinc-800 rounded-2xl p-5 sm:p-8 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 pb-4 gap-3 flex-wrap">
            <h2 className="text-xl font-bold text-white">
              {editingExistingId ? `Editando: ${draft.title}` : 'Cadastrar Novo Filme ou Série'}
            </h2>
            {(editingExistingId || draftRestored) && (
              <button
                type="button"
                onClick={() => handleStartNew()}
                className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
              >
                Limpar formulário
              </button>
            )}
          </div>

          {draftRestored && (
            <div className="px-4 py-2.5 rounded-lg bg-[#d4af37]/10 border border-[#d4af37]/40 text-xs text-[#f3dc8c] flex items-center justify-between gap-3">
              <span>Rascunho recuperado automaticamente para você não perder o que estava fazendo.</span>
              <button
                type="button"
                onClick={() => setDraftRestored(false)}
                className="text-[11px] font-bold underline shrink-0 cursor-pointer"
              >
                OK
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Título *</span>
              <input
                required
                maxLength={FIELD_LIMITS.title}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Título Original</span>
              <input
                maxLength={FIELD_LIMITS.originalTitle}
                value={draft.originalTitle || ''}
                onChange={(e) => setDraft({ ...draft, originalTitle: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Tipo</span>
              <select
                value={draft.type}
                onChange={(e) => setDraft({ ...draft, type: e.target.value as MediaType })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              >
                <option value="movie">Filme</option>
                <option value="series">Série</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Origem</span>
              <select
                value={draft.origin}
                onChange={(e) => setDraft({ ...draft, origin: e.target.value as OriginType })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              >
                <option value="Nacional">Nacional</option>
                <option value="Internacional">Internacional</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Ano</span>
              <input
                type="number"
                min={1895}
                max={2100}
                value={draft.year}
                onChange={(e) => setDraft({ ...draft, year: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white tabular-nums focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Nota (0–10)</span>
              <input
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={draft.rating}
                onChange={(e) => setDraft({ ...draft, rating: Number(e.target.value) })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white tabular-nums focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Classificação</span>
              <select
                value={draft.ageRating}
                onChange={(e) => setDraft({ ...draft, ageRating: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              >
                {AGE_RATINGS.map((r) => (
                  <option key={r} value={r}>
                    {r === 'L' ? 'Livre (L)' : `${r} anos`}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Idioma</span>
              <input
                maxLength={FIELD_LIMITS.language}
                value={draft.language}
                onChange={(e) => setDraft({ ...draft, language: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Duração (rótulo)</span>
              <input
                maxLength={FIELD_LIMITS.durationLabel}
                value={draft.durationLabel}
                onChange={(e) => setDraft({ ...draft, durationLabel: e.target.value })}
                placeholder="ex.: 1h 45m ou 1 Temporada"
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>
          </div>

          {/* Genres */}
          <div>
            <span className="text-xs font-semibold text-zinc-300 block mb-2">
              Gêneros (selecione até {FIELD_LIMITS.maxGenres})
            </span>
            <div className="flex flex-wrap gap-2">
              {ALL_GENRES.map((genre) => {
                const selected = draft.genres.includes(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => {
                        if (prev.genres.includes(genre)) {
                          return { ...prev, genres: prev.genres.filter((g) => g !== genre) };
                        }
                        if (prev.genres.length >= FIELD_LIMITS.maxGenres) return prev;
                        return { ...prev, genres: [...prev.genres, genre] };
                      });
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#e11d2e] text-white'
                        : 'bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Synopsis */}
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-zinc-300">Sinopse *</span>
            <textarea
              required
              rows={3}
              maxLength={FIELD_LIMITS.synopsis}
              value={draft.synopsis}
              onChange={(e) => setDraft({ ...draft, synopsis: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
            />
          </label>

          {/* Artwork & Credits */}
          <div className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
              Capas e Imagens do Título
            </h3>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <CoverImageField
                label="Capa do Filme / Série"
                hint="Aparece nos cartões, listas e Top 10"
                aspect="poster"
                value={draft.posterUrl}
                onChange={(posterUrl) => setDraft({ ...draft, posterUrl })}
                folderKey={editingExistingId || draft.id || draft.title || 'novo'}
                galleryImages={galleryImages}
                copyLabel={draft.backdropUrl ? 'Usar banner na capa' : undefined}
                onCopy={
                  draft.backdropUrl
                    ? () => setDraft({ ...draft, posterUrl: draft.backdropUrl })
                    : undefined
                }
              />

              <CoverImageField
                label="Banner / Fundo"
                hint="Aparece no destaque principal e na tela do filme"
                aspect="landscape"
                value={draft.backdropUrl}
                onChange={(backdropUrl) => setDraft({ ...draft, backdropUrl })}
                folderKey={editingExistingId || draft.id || draft.title || 'novo'}
                galleryImages={galleryImages}
                copyLabel={draft.posterUrl ? 'Usar capa no banner' : undefined}
                onCopy={
                  draft.posterUrl
                    ? () => setDraft({ ...draft, backdropUrl: draft.posterUrl })
                    : undefined
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Direção</span>
              <input
                maxLength={FIELD_LIMITS.director}
                value={draft.director || ''}
                onChange={(e) => setDraft({ ...draft, director: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Elenco (separado por vírgula)</span>
              <input
                value={castInput}
                onChange={(e) => setCastInput(e.target.value)}
                placeholder="Ator 1, Ator 2, Atriz 3"
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>
          </div>

          {/* Rights & Authorized Playback URL */}
          <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#d4af37]">
              Licenciamento e Fonte Autorizada de Reprodução
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-300">Tipo de Licença</span>
                <select
                  value={draft.licenseType}
                  onChange={(e) => setDraft({ ...draft, licenseType: e.target.value as LicenseType })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                >
                  {LICENSE_TYPES.map((lt) => (
                    <option key={lt} value={lt}>
                      {lt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-300">Tipo de Stream</span>
                <select
                  value={draft.streamType}
                  onChange={(e) => {
                    const nextType = e.target.value as StreamType;
                    setDraft({
                      ...draft,
                      streamType: nextType,
                      streamUrl: nextType === 'none' ? '' : draft.streamUrl,
                    });
                  }}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                >
                  <option value="none">Nenhum (Apenas Metadados)</option>
                  <option value="mp4">MP4 Direto Autorizado (HTTPS)</option>
                  <option value="hls">HLS Adaptativo .m3u8 (HTTPS)</option>
                  <option value="youtube">YouTube (Incorporação Oficial)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-300">Crédito / Origem</span>
                <input
                  maxLength={FIELD_LIMITS.sourceLabel}
                  value={draft.sourceLabel}
                  onChange={(e) => setDraft({ ...draft, sourceLabel: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="video-link-field" className="block text-xs font-bold uppercase tracking-wider text-[#f3dc8c]">
                Link do Vídeo do Filme (MP4 ou HLS .m3u8 direto em HTTPS)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="video-link-field"
                  type="text"
                  maxLength={FIELD_LIMITS.streamUrl}
                  value={draft.streamUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    const norm = normalizeStreamInput(val, draft.streamType);
                    setStreamCheck(null);
                    setDraft((prev) => ({
                      ...prev,
                      streamUrl: val,
                      streamType:
                        val.trim().startsWith('https://') && !isUnsupportedEmbedUrl(val)
                          ? norm.streamType
                          : prev.streamType,
                      licenseType:
                        val.trim().startsWith('https://') &&
                        !isUnsupportedEmbedUrl(val) &&
                        prev.licenseType === 'Apenas Metadados'
                          ? 'Próprio'
                          : prev.licenseType,
                    }));
                  }}
                  placeholder="https://seu-servidor.com/video.mp4 ou .m3u8"
                  className="flex-1 px-3.5 py-3 rounded-lg bg-zinc-900 border border-[#d4af37]/50 text-sm font-mono text-white placeholder-zinc-500 focus:border-[#d4af37] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleValidateStream()}
                  disabled={streamCheckBusy || !draft.streamUrl.trim()}
                  className="px-4 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-[#d4af37]/40 text-xs font-bold uppercase tracking-wider text-[#f3dc8c] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {streamCheckBusy ? 'Validando...' : 'Validar e Detectar Faixas'}
                </button>
              </div>
              {streamCheck && streamCheck.url === draft.streamUrl.trim() ? (
                <div
                  className={`rounded-lg border px-3 py-2.5 text-[11px] space-y-1.5 ${
                    streamCheck.result.status === 'valid'
                      ? 'bg-emerald-950/30 border-emerald-700/50 text-emerald-300'
                      : streamCheck.result.status === 'warning'
                        ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
                        : 'bg-red-950/30 border-red-700/50 text-red-200'
                  }`}
                >
                  <p className="font-semibold">{streamCheck.result.message}</p>
                  {streamCheck.result.resolutions.length > 0 && (
                    <p>
                      <strong>Qualidades:</strong>{' '}
                      {streamCheck.result.resolutions.map((r) => r.label).join(', ')}
                    </p>
                  )}
                  {streamCheck.result.audioTracks.length > 0 && (
                    <p>
                      <strong>Áudios detectados:</strong>{' '}
                      {streamCheck.result.audioTracks.map((a) => `${a.label} (${a.lang})`).join(', ')}
                    </p>
                  )}
                  {streamCheck.result.subtitleTracks.length > 0 && (
                    <p>
                      <strong>Legendas detectadas:</strong>{' '}
                      {streamCheck.result.subtitleTracks.map((s) => `${s.label} (${s.lang})`).join(', ')}
                    </p>
                  )}
                </div>
              ) : isUnsupportedEmbedUrl(draft.streamUrl) ? (
                <p className="text-[11px] text-amber-300 font-medium">
                  Este link é de um embed de terceiros não suportado. Substitua por um link direto{' '}
                  <strong>https://</strong> (.mp4 ou .m3u8) ou limpe o campo para manter apenas os
                  metadados.
                </p>
              ) : draft.streamUrl.trim().startsWith('https://') ? (
                <p className="text-[11px] text-emerald-400 font-medium">
                  Link HTTPS informado — clique em <strong>Validar e Detectar Faixas</strong> para
                  testar acesso, CORS e idiomas antes de salvar.
                </p>
              ) : draft.streamUrl.trim().length > 0 ? (
                <p className="text-[11px] text-red-300 font-medium">
                  Cole um link direto <strong>https://</strong> (.mp4 ou .m3u8).
                </p>
              ) : (
                <p className="text-[11px] text-amber-300">
                  Cole um link direto <strong>https://</strong> (.mp4 ou .m3u8) para liberar o play
                  no player próprio. Sem link, o título fica como <strong>Indisponível</strong>.
                </p>
              )}
            </div>

            {/* Multi-Audio / Dubbed Versions */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-300">
                  Versões de Áudio / Dublagens Autorizadas (opcional)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      audioTracks: [
                        ...(prev.audioTracks || []),
                        {
                          lang: 'pt-BR',
                          label: 'Português (Dublado)',
                          streamUrl: '',
                          streamType: 'mp4' as const,
                        },
                      ].slice(0, 10),
                    }))
                  }
                  className="text-xs font-bold text-[#d4af37] hover:underline cursor-pointer"
                >
                  + Adicionar dublagem
                </button>
              </div>
              {(draft.audioTracks || []).map((track, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    value={track.lang}
                    onChange={(e) => {
                      const next = [...(draft.audioTracks || [])];
                      next[idx] = { ...track, lang: e.target.value };
                      setDraft({ ...draft, audioTracks: next });
                    }}
                    placeholder="pt-BR"
                    className="sm:col-span-2 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                  <input
                    value={track.label}
                    onChange={(e) => {
                      const next = [...(draft.audioTracks || [])];
                      next[idx] = { ...track, label: e.target.value };
                      setDraft({ ...draft, audioTracks: next });
                    }}
                    placeholder="Português (Dublado)"
                    className="sm:col-span-2 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                  <select
                    value={track.streamType}
                    onChange={(e) => {
                      const next = [...(draft.audioTracks || [])];
                      next[idx] = {
                        ...track,
                        streamType: e.target.value === 'hls' ? 'hls' : 'mp4',
                      };
                      setDraft({ ...draft, audioTracks: next });
                    }}
                    aria-label="Tipo de stream da dublagem"
                    className="sm:col-span-2 px-2 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                  >
                    <option value="mp4">MP4</option>
                    <option value="hls">HLS</option>
                  </select>
                  <input
                    type="url"
                    value={track.streamUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = [...(draft.audioTracks || [])];
                      next[idx] = {
                        ...track,
                        streamUrl: val,
                        streamType: val.toLowerCase().includes('.m3u8') ? 'hls' : track.streamType,
                      };
                      setDraft({ ...draft, audioTracks: next });
                    }}
                    placeholder="https://.../dublado-pt.mp4 ou .m3u8"
                    className="sm:col-span-4 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        audioTracks: (prev.audioTracks || []).filter((_, i) => i !== idx),
                      }))
                    }
                    className="sm:col-span-2 px-2 py-2 rounded bg-zinc-800 hover:bg-[#e11d2e] text-xs font-semibold text-zinc-200 cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>

            {/* WebVTT & SRT Subtitles */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-300">
                  Legendas WebVTT (.vtt) ou SRT (.srt) (opcional)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      subtitles: [
                        ...(prev.subtitles || []),
                        { lang: 'pt-BR', label: 'Português (Brasil)', url: '' },
                      ].slice(0, 12),
                    }))
                  }
                  className="text-xs font-bold text-[#d4af37] hover:underline cursor-pointer"
                >
                  + Adicionar legenda
                </button>
              </div>
              {(draft.subtitles || []).map((sub, idx) => {
                const check = subChecks[idx];
                const checkMatches = check && check.url === sub.url.trim();
                return (
                  <div key={idx} className="space-y-1">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                      <input
                        value={sub.lang}
                        onChange={(e) => {
                          const next = [...(draft.subtitles || [])];
                          next[idx] = { ...sub, lang: e.target.value };
                          setDraft({ ...draft, subtitles: next });
                        }}
                        placeholder="pt-BR"
                        className="sm:col-span-2 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                      <input
                        value={sub.label}
                        onChange={(e) => {
                          const next = [...(draft.subtitles || [])];
                          next[idx] = { ...sub, label: e.target.value };
                          setDraft({ ...draft, subtitles: next });
                        }}
                        placeholder="Português (Brasil)"
                        className="sm:col-span-2 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                      />
                      <input
                        value={sub.url}
                        onChange={(e) => {
                          const next = [...(draft.subtitles || [])];
                          next[idx] = { ...sub, url: e.target.value };
                          setDraft({ ...draft, subtitles: next });
                        }}
                        placeholder="https://.../legenda.vtt ou .srt"
                        className="sm:col-span-5 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs font-mono text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleValidateSubtitleRow(idx, sub.url)}
                        disabled={check?.busy || !sub.url.trim()}
                        className="sm:col-span-1 px-2 py-2 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-[#f3dc8c] cursor-pointer disabled:opacity-50"
                      >
                        {check?.busy ? '...' : 'Testar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSubChecks({});
                          setDraft((prev) => ({
                            ...prev,
                            subtitles: (prev.subtitles || []).filter((_, i) => i !== idx),
                          }));
                        }}
                        className="sm:col-span-2 px-2 py-2 rounded bg-zinc-800 hover:bg-[#e11d2e] text-xs font-semibold text-zinc-200 cursor-pointer"
                      >
                        Remover
                      </button>
                    </div>
                    {checkMatches && check.result && (
                      <p
                        className={`text-[11px] ${
                          check.result.status === 'valid'
                            ? 'text-emerald-400'
                            : check.result.status === 'warning'
                              ? 'text-amber-300'
                              : 'text-red-300'
                        }`}
                      >
                        {check.result.message}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Display options */}
          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.featured}
                onChange={(e) => setDraft({ ...draft, featured: e.target.checked })}
                className="accent-[#e11d2e] w-4 h-4"
              />
              Exibir no banner principal
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                className="accent-[#e11d2e] w-4 h-4"
              />
              Ativo no catálogo público
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-200">
              Posição Top 10 (0 = fora):
              <input
                type="number"
                min={0}
                max={10}
                value={draft.topRank}
                onChange={(e) => setDraft({ ...draft, topRank: Number(e.target.value) })}
                className="w-16 px-2 py-1 rounded bg-zinc-950 border border-zinc-800 text-sm tabular-nums text-white"
              />
            </label>
          </div>

          {/* Live destination preview */}
          <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2.5">
            <span className="block text-xs font-bold uppercase tracking-wider text-[#d4af37]">
              Onde este título vai aparecer no site
            </span>
            {draft.active ? (
              <div className="flex flex-wrap gap-2">
                {getDraftDestinations(draft).map((dest) => (
                  <span
                    key={dest}
                    className="px-2.5 py-1 rounded-md bg-zinc-900 border border-zinc-700 text-xs font-medium text-zinc-200"
                  >
                    {dest}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-red-300">
                Este título está <strong>desativado</strong> e ficará visível apenas na aba{' '}
                <strong>Inativos</strong> do painel.
              </p>
            )}
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-3 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Salvando...' : editingExistingId ? 'Atualizar Título' : 'Salvar no Catálogo'}
            </button>
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className="px-5 py-3 rounded-lg border border-zinc-700 text-zinc-300 hover:bg-zinc-800 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: SEASONS & EPISODES */}
      {tab === 'episodes' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 bg-[#111114] border border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-white">Episódios Cadastrados</h2>
              <select
                value={selectedSeriesId}
                onChange={(e) => {
                  setSelectedSeriesId(e.target.value);
                  setEditingEpId(null);
                }}
                className="px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
              >
                {seriesList.length === 0 && <option value="">Nenhuma série disponível</option>}
                {seriesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            {episodes.length === 0 ? (
              <p className="text-sm text-zinc-400 py-8 text-center">
                Nenhum episódio cadastrado para esta série. Use o formulário ao lado.
              </p>
            ) : (
              <div className="space-y-2.5">
                {episodes.map((ep) => (
                  <div
                    key={ep.id}
                    className="flex items-center gap-3 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800"
                  >
                    <div className="w-24 aspect-video rounded overflow-hidden bg-zinc-900 shrink-0">
                      <MediaImage src={ep.thumbnailUrl} alt={ep.title} fallbackTitle={ep.title} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        T{ep.season} E{ep.episodeNumber} · {ep.title}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        {ep.durationLabel} · {ep.streamType === 'none' ? 'Sem vídeo' : ep.streamType.toUpperCase()}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        const rawType = String(ep.streamType);
                        const safeType: StreamType =
                          rawType === 'mp4' ||
                          rawType === 'hls' ||
                          rawType === 'youtube' ||
                          rawType === 'none'
                            ? rawType
                            : 'mp4';
                        setEpDraft({ ...ep, streamType: safeType });
                        setEditingEpId(ep.id);
                      }}
                      className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[#d4af37] cursor-pointer"
                      title="Editar episódio"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => void handleDeleteEpisode(ep)}
                      disabled={busy}
                      className="p-2 rounded-lg bg-zinc-800 hover:bg-[#e11d2e] text-zinc-300 hover:text-white cursor-pointer"
                      title="Remover episódio"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => void handleSaveEpisode(e)}
            className="lg:col-span-2 bg-[#111114] border border-zinc-800 rounded-2xl p-5 space-y-3.5"
          >
            <h3 className="text-base font-bold text-white">
              {editingEpId ? 'Editar Episódio' : 'Novo Episódio'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Temporada</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={epDraft.season}
                  onChange={(e) => setEpDraft({ ...epDraft, season: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Nº Episódio</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={epDraft.episodeNumber}
                  onChange={(e) => setEpDraft({ ...epDraft, episodeNumber: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white tabular-nums"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">Título *</span>
              <input
                required
                value={epDraft.title}
                onChange={(e) => setEpDraft({ ...epDraft, title: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">Sinopse</span>
              <textarea
                rows={2}
                value={epDraft.synopsis}
                onChange={(e) => setEpDraft({ ...epDraft, synopsis: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Duração (ex: 22 min)</span>
                <input
                  value={epDraft.durationLabel}
                  onChange={(e) => setEpDraft({ ...epDraft, durationLabel: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">Tipo de Stream</span>
                <select
                  value={epDraft.streamType}
                  onChange={(e) => setEpDraft({ ...epDraft, streamType: e.target.value as StreamType })}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
                >
                  <option value="mp4">MP4 (HTTPS)</option>
                  <option value="hls">HLS (HTTPS)</option>
                  <option value="none">Sem fonte</option>
                </select>
              </label>
            </div>
            <CoverImageField
              label="Capa / Miniatura do Episódio"
              aspect="landscape"
              value={epDraft.thumbnailUrl}
              onChange={(thumbnailUrl) => setEpDraft({ ...epDraft, thumbnailUrl })}
              folderKey={selectedSeriesId || 'episodio'}
              galleryImages={galleryImages}
              copyLabel="Usar capa da série"
              onCopy={() => {
                const parent = seriesList.find((s) => s.id === selectedSeriesId);
                if (parent) {
                  setEpDraft({
                    ...epDraft,
                    thumbnailUrl: parent.backdropUrl || parent.posterUrl || '',
                  });
                }
              }}
            />
            <div className="space-y-1.5">
              <span className="block text-xs text-zinc-400">
                Link do Episódio (MP4 ou HLS .m3u8 direto em HTTPS)
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={epDraft.streamUrl}
                  onChange={(e) => {
                    const val = e.target.value;
                    const norm = normalizeStreamInput(val, epDraft.streamType);
                    setEpStreamCheck(null);
                    setEpDraft((prev) => ({
                      ...prev,
                      streamUrl: val,
                      streamType:
                        val.trim().startsWith('https://') && !isUnsupportedEmbedUrl(val)
                          ? norm.streamType
                          : prev.streamType,
                    }));
                  }}
                  placeholder="https://seu-servidor.com/episodio.mp4 ou .m3u8"
                  className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleValidateEpisodeStream()}
                  disabled={epStreamCheckBusy || !epDraft.streamUrl.trim()}
                  className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-[#d4af37]/40 text-xs font-bold text-[#f3dc8c] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {epStreamCheckBusy ? 'Validando...' : 'Validar'}
                </button>
              </div>
              {epStreamCheck && epStreamCheck.url === epDraft.streamUrl.trim() ? (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] space-y-1 ${
                    epStreamCheck.result.status === 'valid'
                      ? 'bg-emerald-950/30 border-emerald-700/50 text-emerald-300'
                      : epStreamCheck.result.status === 'warning'
                        ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
                        : 'bg-red-950/30 border-red-700/50 text-red-200'
                  }`}
                >
                  <p className="font-semibold">{epStreamCheck.result.message}</p>
                  {epStreamCheck.result.resolutions.length > 0 && (
                    <p>
                      <strong>Qualidades:</strong>{' '}
                      {epStreamCheck.result.resolutions.map((r) => r.label).join(', ')}
                    </p>
                  )}
                  {epStreamCheck.result.audioTracks.length > 0 && (
                    <p>
                      <strong>Áudios:</strong>{' '}
                      {epStreamCheck.result.audioTracks.map((a) => `${a.label} (${a.lang})`).join(', ')}
                    </p>
                  )}
                </div>
              ) : isUnsupportedEmbedUrl(epDraft.streamUrl) ? (
                <p className="text-[11px] text-amber-300 font-medium">
                  Embed de terceiros não suportado. Use um link direto HTTPS (.mp4 ou .m3u8).
                </p>
              ) : null}
            </div>
            <button
              type="submit"
              disabled={busy || !selectedSeriesId}
              className="w-full py-2.5 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Salvando...' : editingEpId ? 'Atualizar Episódio' : 'Adicionar Episódio'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: OFFICIAL API IMPORT */}
      {tab === 'import' && (
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-5 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setImportSource('archive')}
              className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                importSource === 'archive'
                  ? 'bg-[#d4af37] text-black'
                  : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
              }`}
            >
              Internet Archive (Domínio Público · MP4 Real)
            </button>
            <button
              onClick={() => setImportSource('tvmaze')}
              className={`px-4 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                importSource === 'tvmaze'
                  ? 'bg-[#d4af37] text-black'
                  : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
              }`}
            >
              TVmaze API (Apenas Metadados)
            </button>
          </div>

          <form onSubmit={(e) => void handleSearchImport(e)} className="flex gap-2">
            <input
              value={importQuery}
              onChange={(e) => setImportQuery(e.target.value)}
              placeholder={
                importSource === 'archive'
                  ? 'Ex: Chaplin, Hitchcock, Metropolis, Nosferatu...'
                  : 'Ex: Dark, Sherlock, Breaking Bad...'
              }
              className="flex-1 px-4 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Buscando...' : 'Buscar'}
            </button>
          </form>

          {importSource === 'archive' && archiveResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {archiveResults.map((res) => (
                <div
                  key={res.identifier}
                  className="flex gap-3 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800"
                >
                  <div className="w-20 aspect-[2/3] rounded overflow-hidden bg-zinc-900 shrink-0">
                    <MediaImage src={res.thumbnailUrl} alt={res.title} fallbackTitle={res.title} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <p className="text-sm font-bold text-white line-clamp-1">{res.title}</p>
                      <p className="text-xs text-[#d4af37] tabular-nums">{res.year} · Domínio Público / CC</p>
                      <p className="text-xs text-zinc-400 line-clamp-2 mt-1">{res.description}</p>
                    </div>
                    <button
                      onClick={() => void handleImportArchiveItem(res)}
                      disabled={importingKey === res.identifier}
                      className="mt-2 self-start px-3 py-1.5 rounded bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {importingKey === res.identifier ? 'Resolvendo MP4...' : 'Importar com MP4'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {importSource === 'tvmaze' && tvMazeResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tvMazeResults.map((show) => (
                <div
                  key={show.id}
                  className="flex gap-3 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800"
                >
                  <div className="w-20 aspect-[2/3] rounded overflow-hidden bg-zinc-900 shrink-0">
                    <MediaImage src={show.posterUrl} alt={show.name} fallbackTitle={show.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div>
                      <p className="text-sm font-bold text-white line-clamp-1">{show.name}</p>
                      <p className="text-xs text-zinc-400 tabular-nums">
                        {show.year} · {show.genres.join(', ')}
                      </p>
                      <p className="text-xs text-zinc-400 line-clamp-2 mt-1">{show.summary}</p>
                    </div>
                    <button
                      onClick={() => void handleImportTvMazeShow(show)}
                      disabled={importingKey === String(show.id)}
                      className="mt-2 self-start px-3 py-1.5 rounded bg-[#d4af37] hover:bg-[#b8962e] text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {importingKey === String(show.id) ? 'Importando...' : 'Importar Apenas Metadados'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SYNC & PRESERVATION */}
      {tab === 'sync' && (
        <div className="space-y-6 max-w-2xl">
          <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-4">
            <h2 className="text-xl font-bold text-white">Sincronização Segura com Firestore</h2>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Grave no banco de dados Firestore os títulos oficiais de Domínio Público e Creative
              Commons que ainda não estão cadastrados — incluindo a série{' '}
              <strong className="text-white">Caminandes (Temporada 1 · 3 episódios)</strong>.
            </p>
            <p className="text-xs text-zinc-400">
              Todos os títulos, edições, capas e episódios que você já cadastrou ou alterou no
              Firestore são <strong className="text-[#d4af37]">100% preservados</strong> e nunca são
              sobrescritos.
            </p>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => void handleSyncSeed()}
                disabled={busy}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
                {busy ? 'Sincronizando...' : 'Sincronizar Catálogo Oficial'}
              </button>
              <button
                onClick={() => void onRefreshCatalog()}
                disabled={busy}
                className="px-5 py-3 rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-sm font-semibold cursor-pointer"
              >
                Recarregar Dados
              </button>
            </div>
            <p className="text-xs font-mono text-zinc-500 pt-2 tabular-nums">
              Sincronizados no Firestore: {firestoreIds.size} de {catalog.length} títulos.
            </p>
          </div>

          <form
            id="admin-password-setup-form"
            onSubmit={(e) => void handleSaveNewPassword(e)}
            className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#d4af37]" />
              <h2 className="text-xl font-bold text-white">Senha do Administrador</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Defina ou altere a senha usada para acessar o painel administrativo (mínimo de 8
              caracteres).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Nova senha
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Confirmar nova senha
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Repita a senha"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </div>
            </div>
            {pwMsg && (
              <p
                className={`text-xs px-3 py-2 rounded-lg border ${
                  pwMsg.type === 'ok'
                    ? 'bg-[#d4af37]/10 border-[#d4af37]/40 text-[#f3dc8c]'
                    : 'bg-[#e11d2e]/10 border-[#e11d2e]/40 text-red-200'
                }`}
              >
                {pwMsg.text}
              </p>
            )}
            <button
              type="submit"
              disabled={pwBusy}
              className="px-5 py-2.5 rounded-lg bg-[#d4af37] hover:bg-[#e5c14d] text-black text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
            >
              {pwBusy ? 'Salvando...' : 'Salvar Senha'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
