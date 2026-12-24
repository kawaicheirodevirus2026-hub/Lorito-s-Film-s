import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertTriangle,
  CheckCircle2,
  Film,
  Link2,
  Loader2,
  Play,
  Sparkles,
  Tv,
  XCircle,
} from 'lucide-react';
import { analyzeVideoLink, type SmartImportAnalysis } from '../services/smartImporter';
import { saveCatalogItem, saveEpisode } from '../services/catalogService';
import {
  ALL_GENRES,
  FIELD_LIMITS,
  sanitizeId,
  type CatalogItem,
  type Episode,
} from '../types/media';
import { CoverImageField, type GalleryImageOption } from './CoverImageField';

interface SmartImporterProps {
  userId: string;
  catalog: CatalogItem[];
  firestoreIds: Set<string>;
  galleryImages: GalleryImageOption[];
  onRefreshCatalog: () => Promise<void>;
  onNotice: (type: 'ok' | 'err', text: string) => void;
  onOpenInEditor: (item: CatalogItem) => void;
}

export function SmartImporter({
  userId,
  catalog,
  firestoreIds,
  galleryImages,
  onRefreshCatalog,
  onNotice,
  onOpenInEditor,
}: SmartImporterProps) {
  const [linkInput, setLinkInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<SmartImportAnalysis | null>(null);
  const [saving, setSaving] = useState(false);

  // Registration form fields (auto-filled when link is analyzed)
  const [saveMode, setSaveMode] = useState<'movie' | 'episode'>('movie');
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [genre, setGenre] = useState<string>('Ação');
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [language, setLanguage] = useState('Português');
  const [durationLabel, setDurationLabel] = useState('1h 30m');
  const [active, setActive] = useState(true);

  // Episode target fields
  const seriesList = catalog.filter((c) => c.type === 'series');
  const [selectedSeriesId, setSelectedSeriesId] = useState(seriesList[0]?.id || '');
  const [season, setSeason] = useState(1);
  const [episodeNumber, setEpisodeNumber] = useState(1);

  const previewVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!selectedSeriesId && seriesList[0]?.id) {
      setSelectedSeriesId(seriesList[0].id);
    }
  }, [selectedSeriesId, seriesList]);

  // Attach HLS or MP4 preview in our own HTML5 player
  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video || !analysis || !analysis.usesOwnPlayer || !analysis.streamUrl) return;

    let hls: Hls | null = null;
    if (analysis.streamType === 'hls' && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hls.loadSource(analysis.streamUrl);
      hls.attachMedia(video);
    } else {
      video.src = analysis.streamUrl;
      video.load();
    }
    return () => {
      if (hls) hls.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [analysis]);

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!linkInput.trim()) return;
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const res = await analyzeVideoLink(linkInput);
      setAnalysis(res);
      if (res.title) setTitle(res.title);
      if (res.synopsis) setSynopsis(res.synopsis);
      if (res.thumbnailUrl) setPosterUrl(res.thumbnailUrl);
      if (res.year) setYear(res.year);
      if (res.language) setLanguage(res.language);
      if (res.durationLabel) setDurationLabel(res.durationLabel);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analysis || !analysis.canSaveToCatalog) {
      onNotice('err', 'Este link não pode ser salvo diretamente no catálogo. Verifique o diagnóstico acima.');
      return;
    }
    if (!title.trim()) {
      onNotice('err', 'Informe o título antes de cadastrar.');
      return;
    }

    setSaving(true);
    try {
      if (saveMode === 'movie') {
        const id = sanitizeId(title);
        const item: CatalogItem = {
          id,
          title: title.trim().slice(0, FIELD_LIMITS.title),
          originalTitle: title.trim().slice(0, FIELD_LIMITS.originalTitle),
          type: 'movie',
          origin: language.toLowerCase().includes('portugu') ? 'Nacional' : 'Internacional',
          synopsis: (synopsis.trim() || `${title.trim()}.`).slice(0, FIELD_LIMITS.synopsis),
          genres: [genre],
          year: Math.min(2100, Math.max(1895, Math.round(year || new Date().getFullYear()))),
          rating: 7.5,
          ageRating: '12',
          language: (language.trim() || 'Português').slice(0, FIELD_LIMITS.language),
          durationLabel: (durationLabel.trim() || '1h 30m').slice(0, FIELD_LIMITS.durationLabel),
          durationSeconds: analysis.durationSeconds || 5400,
          posterUrl: posterUrl.trim(),
          backdropUrl: posterUrl.trim(),
          director: '',
          cast: [],
          licenseType: analysis.platform === 'archive' ? 'Domínio Público' : 'Próprio',
          sourceLabel: (analysis.author || analysis.platformLabel).slice(0, FIELD_LIMITS.sourceLabel),
          streamUrl: analysis.streamUrl,
          streamType: analysis.streamType,
          featured: false,
          topRank: 0,
          active,
          createdBy: userId,
        };
        await saveCatalogItem(item, userId, firestoreIds.has(id));
        await onRefreshCatalog();
        onNotice('ok', `Filme "${item.title}" cadastrado com sucesso!`);
      } else {
        const parent = seriesList.find((s) => s.id === selectedSeriesId);
        if (!parent) {
          onNotice('err', 'Selecione uma série para vincular o episódio.');
          return;
        }
        if (!firestoreIds.has(parent.id)) {
          await saveCatalogItem(parent, userId, false);
          await onRefreshCatalog();
        }
        const epId = sanitizeId(`${parent.id}-s${season}e${episodeNumber}`);
        const ep: Episode = {
          id: epId,
          mediaId: parent.id,
          season: Math.max(1, Math.round(season || 1)),
          episodeNumber: Math.max(1, Math.round(episodeNumber || 1)),
          title: title.trim().slice(0, FIELD_LIMITS.title),
          synopsis: (synopsis.trim() || `${title.trim()}.`).slice(0, FIELD_LIMITS.episodeSynopsis),
          durationLabel: (durationLabel.trim() || '45 min').slice(0, FIELD_LIMITS.durationLabel),
          durationSeconds: analysis.durationSeconds || 2700,
          thumbnailUrl: posterUrl.trim() || parent.backdropUrl || parent.posterUrl || '',
          streamUrl: analysis.streamUrl,
          streamType: analysis.streamType,
        };
        await saveEpisode(parent.id, ep, false);
        await onRefreshCatalog();
        onNotice('ok', `Episódio T${ep.season}:E${ep.episodeNumber} adicionado à série "${parent.title}"!`);
      }
      setLinkInput('');
      setAnalysis(null);
      setTitle('');
      setSynopsis('');
      setPosterUrl('');
    } catch (err) {
      onNotice('err', err instanceof Error ? err.message : 'Erro ao cadastrar título.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDraftInEditor = () => {
    if (!analysis || !analysis.canSaveToCatalog) return;
    const draft: CatalogItem = {
      id: sanitizeId(title || 'novo-titulo'),
      title: (title || analysis.title || 'Novo Título').slice(0, FIELD_LIMITS.title),
      originalTitle: (title || analysis.title || '').slice(0, FIELD_LIMITS.originalTitle),
      type: saveMode === 'episode' ? 'series' : 'movie',
      origin: language.toLowerCase().includes('portugu') ? 'Nacional' : 'Internacional',
      synopsis: (synopsis || analysis.synopsis || '').slice(0, FIELD_LIMITS.synopsis),
      genres: [genre],
      year,
      rating: 7.5,
      ageRating: '12',
      language,
      durationLabel,
      durationSeconds: analysis.durationSeconds || 5400,
      posterUrl,
      backdropUrl: posterUrl,
      director: '',
      cast: [],
      licenseType: analysis.platform === 'archive' ? 'Domínio Público' : 'Próprio',
      sourceLabel: (analysis.author || analysis.platformLabel).slice(0, FIELD_LIMITS.sourceLabel),
      streamUrl: analysis.streamUrl,
      streamType: analysis.streamType,
      featured: false,
      topRank: 0,
      active,
      createdBy: userId,
    };
    onOpenInEditor(draft);
  };

  return (
    <div className="bg-[#111114] border border-zinc-800 rounded-2xl p-5 sm:p-8 space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="w-5 h-5 text-[#d4af37]" />
          <h2 className="font-display text-2xl font-extrabold uppercase text-white">
            Importador Inteligente de Filmes e Séries
          </h2>
        </div>
        <p className="text-sm text-zinc-400">
          Cole o link (YouTube, MP4, HLS .m3u8, Internet Archive, Vimeo ou código{' '}
          <code className="text-zinc-300">&lt;iframe&gt;</code>) para identificar a origem, testar a
          reprodução, puxar título/capa e cadastrar direto no catálogo — sem Google Drive.
        </p>
      </div>

      {/* Step 1: Paste Link */}
      <form onSubmit={(e) => void handleAnalyze(e)} className="space-y-3">
        <label
          htmlFor="smart-importer-url"
          className="block text-xs font-bold uppercase tracking-wider text-[#f3dc8c]"
        >
          1. Cole o endereço do vídeo
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="smart-importer-url"
              type="text"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... | https://.../filme.mp4 | .m3u8 | <iframe>"
              className="w-full pl-10 pr-4 py-3 rounded-xl bg-zinc-950 border border-[#d4af37]/50 text-sm font-mono text-white placeholder-zinc-500 focus:border-[#d4af37] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={analyzing || !linkInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analisando...
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                Identificar e Testar
              </>
            )}
          </button>
        </div>
        <p className="text-[11px] text-zinc-500">
          Suporta: MP4 direto (player próprio), HLS .m3u8 (player próprio), Internet Archive (MP4),
          YouTube (embed oficial) e pré-visualização de Vimeo/Dailymotion. Não baixa arquivos
          protegidos nem remove marcas obrigatórias.
        </p>
      </form>

      {/* Step 2: Diagnostic + Live Preview */}
      {analysis && (
        <div className="space-y-5 pt-4 border-t border-zinc-800">
          <div
            className={`rounded-xl border p-4 flex items-start gap-3 ${
              analysis.status === 'ready'
                ? 'bg-emerald-950/25 border-emerald-700/50 text-emerald-200'
                : analysis.status === 'preview-only'
                  ? 'bg-amber-950/25 border-amber-700/50 text-amber-200'
                  : 'bg-red-950/25 border-red-700/50 text-red-200'
            }`}
          >
            {analysis.status === 'ready' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            ) : analysis.status === 'preview-only' ? (
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 text-xs leading-relaxed">
              <p className="font-bold uppercase tracking-wider text-white">
                Origem detectada: {analysis.platformLabel}
              </p>
              <p>{analysis.statusMessage}</p>
              {analysis.resolutions.length > 0 && (
                <p>
                  <strong>Qualidades:</strong>{' '}
                  {analysis.resolutions.map((r) => r.label).join(', ')}
                </p>
              )}
              {analysis.audioTracks.length > 0 && (
                <p>
                  <strong>Áudios:</strong>{' '}
                  {analysis.audioTracks.map((a) => `${a.label} (${a.lang})`).join(', ')}
                </p>
              )}
              {analysis.subtitleTracks.length > 0 && (
                <p>
                  <strong>Legendas:</strong>{' '}
                  {analysis.subtitleTracks.map((s) => `${s.label} (${s.lang})`).join(', ')}
                </p>
              )}
            </div>
          </div>

          {/* Live Video Preview */}
          {(analysis.usesOwnPlayer && analysis.streamUrl) || analysis.previewEmbedUrl ? (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                2. Pré-visualização antes de cadastrar
              </p>
              <div className="w-full max-w-2xl aspect-video bg-black rounded-xl overflow-hidden border border-zinc-800">
                {analysis.usesOwnPlayer ? (
                  <video
                    ref={previewVideoRef}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <iframe
                    src={analysis.previewEmbedUrl}
                    title={title || analysis.title || 'Pré-visualização do vídeo'}
                    className="w-full h-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                    referrerPolicy="strict-origin-when-cross-origin"
                    allowFullScreen
                  />
                )}
              </div>
            </div>
          ) : null}

          {/* Step 3: Simple Save Form */}
          {analysis.canSaveToCatalog && (
            <form onSubmit={(e) => void handleSave(e)} className="space-y-4 pt-4 border-t border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#f3dc8c]">
                  3. Confirmar e cadastrar
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveMode('movie')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      saveMode === 'movie'
                        ? 'bg-[#e11d2e] text-white'
                        : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    Filme
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaveMode('episode')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                      saveMode === 'episode'
                        ? 'bg-[#e11d2e] text-white'
                        : 'bg-zinc-900 text-zinc-300 border border-zinc-800'
                    }`}
                  >
                    <Tv className="w-3.5 h-3.5" />
                    Episódio de Série
                  </button>
                </div>
              </div>

              {saveMode === 'episode' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-zinc-950 border border-zinc-800">
                  <label className="block space-y-1 sm:col-span-1">
                    <span className="text-xs text-zinc-400">Série</span>
                    <select
                      value={selectedSeriesId}
                      onChange={(e) => setSelectedSeriesId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white"
                    >
                      {seriesList.length === 0 && <option value="">Nenhuma série cadastrada</option>}
                      {seriesList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-zinc-400">Temporada</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={season}
                      onChange={(e) => setSeason(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs text-zinc-400">Episódio</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={episodeNumber}
                      onChange={(e) => setEpisodeNumber(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white tabular-nums"
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-zinc-300">Título *</span>
                  <input
                    required
                    maxLength={FIELD_LIMITS.title}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Nome do filme ou episódio"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-300">Gênero</span>
                    <select
                      value={genre}
                      onChange={(e) => setGenre(e.target.value)}
                      className="w-full px-2.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white"
                    >
                      {ALL_GENRES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-300">Ano</span>
                    <input
                      type="number"
                      min={1895}
                      max={2100}
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                      className="w-full px-2.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white tabular-nums"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-300">Duração</span>
                    <input
                      maxLength={FIELD_LIMITS.durationLabel}
                      value={durationLabel}
                      onChange={(e) => setDurationLabel(e.target.value)}
                      placeholder="1h 30m"
                      className="w-full px-2.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white"
                    />
                  </label>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-300">Descrição / Sinopse</span>
                <textarea
                  rows={3}
                  maxLength={FIELD_LIMITS.synopsis}
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  placeholder="Sinopse do filme ou episódio"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white focus:border-[#d4af37] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <CoverImageField
                  label="Imagem de Capa"
                  aspect="landscape"
                  value={posterUrl}
                  onChange={setPosterUrl}
                  folderKey={sanitizeId(title || 'importado')}
                  galleryImages={galleryImages}
                />
                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-semibold text-zinc-300">Idioma principal</span>
                    <input
                      maxLength={FIELD_LIMITS.language}
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      placeholder="Português"
                      className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-white"
                    />
                  </label>
                  {saveMode === 'movie' && (
                    <label className="flex items-center gap-2 text-sm text-zinc-200 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={(e) => setActive(e.target.checked)}
                        className="accent-[#e11d2e] w-4 h-4"
                      />
                      Publicar visível no catálogo
                    </label>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={saving || (saveMode === 'episode' && !selectedSeriesId)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Cadastrando...
                    </>
                  ) : saveMode === 'movie' ? (
                    'Cadastrar Filme Agora'
                  ) : (
                    'Cadastrar Episódio na Série'
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleOpenDraftInEditor}
                  className="px-4 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 cursor-pointer"
                >
                  Abrir no Editor Completo
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
