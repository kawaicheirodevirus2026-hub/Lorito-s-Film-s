import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Globe,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Tv,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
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
  isPlayable,
  LICENSE_TYPES,
  sanitizeId,
  type CatalogItem,
  type Episode,
  type LicenseType,
  type MediaType,
  type OriginType,
  type StreamType,
} from '../types/media';
import { MediaImage } from './MediaImage';

interface AdminPanelProps {
  catalog: CatalogItem[];
  firestoreIds: Set<string>;
  initialEditItem?: CatalogItem | null;
  onClearInitialEdit: () => void;
  onRefreshCatalog: () => Promise<void>;
}

type AdminTab = 'catalog' | 'editor' | 'episodes' | 'import' | 'sync';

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
    streamType: 'none',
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
  const { user, isAdmin, loginWithGoogle } = useAuth();
  const [tab, setTab] = useState<AdminTab>('catalog');
  const [filterText, setFilterText] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Title editor state
  const [draft, setDraft] = useState<CatalogItem>(() => createEmptyDraft(user?.uid || 'admin'));
  const [castInput, setCastInput] = useState('');
  const [editingExistingId, setEditingExistingId] = useState<string | null>(null);

  // Episodes manager state
  const seriesList = useMemo(() => catalog.filter((c) => c.type === 'series'), [catalog]);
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

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-28 pb-24 text-center">
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-8">
          <Lock className="w-10 h-10 text-[#d4af37] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-extrabold uppercase text-white mb-2">
            Painel Administrativo Protegido
          </h1>
          <p className="text-sm text-zinc-400 mb-6">
            Faça login com a conta Google autorizada para gerenciar filmes, séries, temporadas,
            episódios e fontes oficiais de reprodução.
          </p>
          <button
            onClick={() => void loginWithGoogle()}
            className="px-6 py-3 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-bold uppercase tracking-wider cursor-pointer"
          >
            Entrar com Google
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto px-4 pt-28 pb-24 text-center">
        <div className="bg-[#111114] border border-[#e11d2e]/40 rounded-2xl p-8">
          <ShieldCheck className="w-10 h-10 text-[#e11d2e] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-extrabold uppercase text-white mb-2">
            Acesso Restrito
          </h1>
          <p className="text-sm text-zinc-400">
            Sua conta (<span className="text-zinc-200">{user.email}</span>) não possui permissão de
            administrador para alterar o catálogo do Lorito&apos;s Film&apos;s.
          </p>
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
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.licenseType.toLowerCase().includes(q) ||
      item.genres.some((g) => g.toLowerCase().includes(q))
    );
  });

  const handleStartNew = () => {
    setDraft(createEmptyDraft(user.uid));
    setCastInput('');
    setEditingExistingId(null);
    setTab('editor');
  };

  const handleEditItem = (item: CatalogItem) => {
    setDraft({ ...item });
    setCastInput((item.cast || []).join(', '));
    setEditingExistingId(item.id);
    setTab('editor');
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
    if (draft.streamType !== 'none' && !draft.streamUrl.trim().startsWith('https://')) {
      showNotice('err', 'A URL de reprodução autorizada deve começar com https://');
      return;
    }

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
          streamUrl: draft.streamType === 'none' ? '' : draft.streamUrl.trim(),
          licenseType: draft.streamType === 'none' ? 'Apenas Metadados' : draft.licenseType,
        },
        user.uid,
        existsInDb
      );
      await onRefreshCatalog();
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
    if (epDraft.streamType !== 'none' && !epDraft.streamUrl.trim().startsWith('https://')) {
      showNotice('err', 'A URL autorizada do episódio deve começar com https://');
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
          streamUrl: epDraft.streamType === 'none' ? '' : epDraft.streamUrl.trim(),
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
          onClick={handleStartNew}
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
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'catalog', label: 'Catálogo', icon: Film },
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

      {/* TAB 1: CATALOG TABLE */}
      {tab === 'catalog' && (
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl overflow-hidden">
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

          <div className="overflow-x-auto">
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
                          <button
                            onClick={() => handleEditItem(item)}
                            className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[#d4af37] cursor-pointer"
                            title="Editar"
                          >
                            <Edit3 className="w-4 h-4" />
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
          <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
            <h2 className="text-xl font-bold text-white">
              {editingExistingId ? `Editando: ${draft.title}` : 'Cadastrar Novo Filme ou Série'}
            </h2>
            {editingExistingId && (
              <button
                type="button"
                onClick={handleStartNew}
                className="text-xs font-semibold text-zinc-400 hover:text-white cursor-pointer"
              >
                Limpar formulário
              </button>
            )}
          </div>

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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">URL da Capa (HTTPS ou /assets/)</span>
              <input
                maxLength={FIELD_LIMITS.url}
                value={draft.posterUrl}
                onChange={(e) => setDraft({ ...draft, posterUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">URL do Banner / Fundo (16:9)</span>
              <input
                maxLength={FIELD_LIMITS.url}
                value={draft.backdropUrl}
                onChange={(e) => setDraft({ ...draft, backdropUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:border-[#e11d2e] focus:outline-none"
              />
            </label>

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

            {draft.streamType !== 'none' && (
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-300">
                  URL Autorizada de Reprodução (HTTPS obrigatório)
                </span>
                <input
                  type="url"
                  required
                  maxLength={FIELD_LIMITS.streamUrl}
                  value={draft.streamUrl}
                  onChange={(e) => setDraft({ ...draft, streamUrl: e.target.value })}
                  placeholder="https://servidor-autorizado.com/video.mp4"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm font-mono text-white focus:border-[#d4af37] focus:outline-none"
                />
              </label>
            )}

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
                    className="sm:col-span-3 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                  <input
                    type="url"
                    value={track.streamUrl}
                    onChange={(e) => {
                      const next = [...(draft.audioTracks || [])];
                      next[idx] = { ...track, streamUrl: e.target.value };
                      setDraft({ ...draft, audioTracks: next });
                    }}
                    placeholder="https://.../dublado-pt.mp4"
                    className="sm:col-span-5 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs font-mono text-white"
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

            {/* WebVTT Subtitles */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-300">
                  Legendas WebVTT (.vtt) (opcional)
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
              {(draft.subtitles || []).map((sub, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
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
                    className="sm:col-span-3 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs text-white"
                  />
                  <input
                    value={sub.url}
                    onChange={(e) => {
                      const next = [...(draft.subtitles || [])];
                      next[idx] = { ...sub, url: e.target.value };
                      setDraft({ ...draft, subtitles: next });
                    }}
                    placeholder="https://.../legenda.vtt ou /assets/subtitles/..."
                    className="sm:col-span-5 px-2.5 py-2 rounded bg-zinc-900 border border-zinc-800 text-xs font-mono text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        subtitles: (prev.subtitles || []).filter((_, i) => i !== idx),
                      }))
                    }
                    className="sm:col-span-2 px-2 py-2 rounded bg-zinc-800 hover:bg-[#e11d2e] text-xs font-semibold text-zinc-200 cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))}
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
                        setEpDraft({ ...ep });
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
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">URL Thumbnail</span>
              <input
                value={epDraft.thumbnailUrl}
                onChange={(e) => setEpDraft({ ...epDraft, thumbnailUrl: e.target.value })}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white"
              />
            </label>
            {epDraft.streamType !== 'none' && (
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">URL Autorizada do Episódio (HTTPS)</span>
                <input
                  required
                  type="url"
                  value={epDraft.streamUrl}
                  onChange={(e) => setEpDraft({ ...epDraft, streamUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm font-mono text-white"
                />
              </label>
            )}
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
        <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-4 max-w-2xl">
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
      )}
    </div>
  );
}
