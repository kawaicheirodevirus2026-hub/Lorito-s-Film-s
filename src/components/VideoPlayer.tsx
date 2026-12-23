import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  AlertCircle,
  ArrowLeft,
  Languages,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  extractYouTubeVideoId,
  formatTime,
  type AudioTrackOption,
  type CatalogItem,
  type Episode,
} from '../types/media';

interface VideoPlayerProps {
  media: CatalogItem;
  episode?: Episode;
  episodes?: Episode[];
  initialPositionSeconds?: number;
  onSaveProgress: (payload: {
    id: string;
    mediaId: string;
    episodeId?: string;
    season?: number;
    episodeNumber?: number;
    episodeTitle?: string;
    title: string;
    backdropUrl: string;
    positionSeconds: number;
    durationSeconds: number;
  }) => void;
  onPlayEpisode?: (ep: Episode) => void;
  onClose: () => void;
}

interface QualityOption {
  index: number; // -1 = Auto
  label: string;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

export function VideoPlayer({
  media,
  episode,
  episodes = [],
  initialPositionSeconds = 0,
  onSaveProgress,
  onPlayEpisode,
  onClose,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const lastSavedTimeRef = useRef<number>(0);
  const switchSeekRef = useRef<number | null>(null);
  const userPausedRef = useRef<boolean>(false);
  const switchingStreamRef = useRef<boolean>(false);
  const lastMediaKeyRef = useRef<string>('');

  const baseStreamUrl = episode ? episode.streamUrl : media.streamUrl;
  const baseStreamType = episode ? episode.streamType : media.streamType;
  const subtitles = useMemo(
    () => (episode?.subtitles && episode.subtitles.length > 0 ? episode.subtitles : media.subtitles || []),
    [episode?.subtitles, media.subtitles]
  );

  // Build list of audio/dubbed versions without losing the exact label of the primary track
  const audioOptions = useMemo<AudioTrackOption[]>(() => {
    const extras =
      episode?.audioTracks && episode.audioTracks.length > 0
        ? episode.audioTracks
        : media.audioTracks || [];
    const playableExtras = extras.filter((a) => a.streamUrl.startsWith('https://'));
    if (playableExtras.length === 0) return [];
    const hasPrimaryInExtras = playableExtras.some((a) => a.streamUrl === baseStreamUrl);
    if (hasPrimaryInExtras) {
      // Ensure primary stream sits first while preserving its curated label
      const primaryMatch = playableExtras.find((a) => a.streamUrl === baseStreamUrl)!;
      const others = playableExtras.filter((a) => a.streamUrl !== baseStreamUrl);
      return [primaryMatch, ...others];
    }
    const primary: AudioTrackOption = {
      lang: media.language.toLowerCase().includes('portugu') ? 'pt-BR' : 'orig',
      label: media.language,
      streamUrl: baseStreamUrl,
      streamType: baseStreamType === 'hls' ? 'hls' : 'mp4',
    };
    return [primary, ...playableExtras];
  }, [baseStreamType, baseStreamUrl, episode?.audioTracks, media.audioTracks, media.language]);

  const [activeAudioIndex, setActiveAudioIndex] = useState(0);
  const activeStream = audioOptions[activeAudioIndex];
  const streamUrl = activeStream ? activeStream.streamUrl : baseStreamUrl;
  const streamType = activeStream ? activeStream.streamType : baseStreamType;
  const youtubeVideoId = useMemo(() => extractYouTubeVideoId(streamUrl), [streamUrl]);
  const progressId = episode ? `${media.id}__${episode.id}` : media.id;

  const isActiveAudioPortuguese = useMemo(() => {
    if (activeStream) return activeStream.lang.toLowerCase().startsWith('pt');
    return media.language.toLowerCase().includes('portugu');
  }, [activeStream, media.language]);

  // Auto-select Portuguese subtitles by default when active audio is NOT Portuguese
  const preferredPtSubLang = useMemo(() => {
    const ptBr = subtitles.find((s) => s.lang.toLowerCase() === 'pt-br');
    if (ptBr) return ptBr.lang;
    const pt = subtitles.find((s) => s.lang.toLowerCase().startsWith('pt'));
    if (pt) return pt.lang;
    return 'off';
  }, [subtitles]);

  const defaultSubLang = isActiveAudioPortuguese ? 'off' : preferredPtSubLang;

  const [activeSubLang, setActiveSubLang] = useState<string>(defaultSubLang);
  const [ccOpen, setCcOpen] = useState(false);

  useEffect(() => {
    const key = `${media.id}__${episode?.id || ''}`;
    if (lastMediaKeyRef.current === key) return;
    lastMediaKeyRef.current = key;
    userPausedRef.current = false;
    switchingStreamRef.current = false;
    setActiveAudioIndex(0);
    setActiveSubLang(
      audioOptions[0]?.lang.toLowerCase().startsWith('pt') ||
        (!audioOptions[0] && media.language.toLowerCase().includes('portugu'))
        ? 'off'
        : preferredPtSubLang
    );
  }, [media.id, episode?.id, media.language, preferredPtSubLang, audioOptions]);

  // Apply selected subtitle track live to HTML5 textTracks
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const syncTracks = () => {
      const tracks = video.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        track.mode =
          activeSubLang !== 'off' &&
          (track.language.toLowerCase() === activeSubLang.toLowerCase())
            ? 'showing'
            : 'disabled';
      }
    };
    syncTracks();
    const t = window.setTimeout(syncTracks, 250);
    return () => window.clearTimeout(t);
  }, [activeSubLang, streamUrl, subtitles]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(episode?.durationSeconds || media.durationSeconds || 0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [resumeBanner, setResumeBanner] = useState<number | null>(
    initialPositionSeconds > 8 ? initialPositionSeconds : null
  );
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const nextEpisode = (() => {
    if (!episode || episodes.length === 0) return null;
    const sorted = [...episodes].sort((a, b) => a.season - b.season || a.episodeNumber - b.episodeNumber);
    const idx = sorted.findIndex((e) => e.id === episode.id);
    if (idx === -1) return null;
    const candidate = sorted
      .slice(idx + 1)
      .find((e) => e.streamType !== 'none' && e.streamUrl.startsWith('https://'));
    return candidate || null;
  })();

  const persistProgress = useCallback(
    (force = false) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.currentTime)) return;
      const pos = Math.floor(video.currentTime);
      const dur = Math.floor(
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration
      );
      if (dur <= 0 || pos < 3) return;
      if (!force && Math.abs(pos - lastSavedTimeRef.current) < 12) return;
      lastSavedTimeRef.current = pos;

      onSaveProgress({
        id: progressId,
        mediaId: media.id,
        episodeId: episode?.id,
        season: episode?.season,
        episodeNumber: episode?.episodeNumber,
        episodeTitle: episode?.title,
        title: media.title,
        backdropUrl: episode?.thumbnailUrl || media.backdropUrl || media.posterUrl,
        positionSeconds: pos >= dur - 5 ? 0 : pos,
        durationSeconds: dur,
      });
    },
    [duration, episode, media, onSaveProgress, progressId]
  );

  const stopPlaybackNow = useCallback(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
  }, []);

  const handleClose = useCallback(() => {
    userPausedRef.current = true;
    persistProgress(true);
    stopPlaybackNow();
    onClose();
  }, [onClose, persistProgress, stopPlaybackNow]);

  const resetHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !settingsOpen && !ccOpen) {
        setShowControls(false);
      }
    }, 3400);
  }, [ccOpen, settingsOpen]);

  // Attach HLS or native MP4 stream
  useEffect(() => {
    if (youtubeVideoId) {
      setErrorMessage(null);
      setIsBuffering(false);
      setQualities([]);
      setNextCountdown(null);
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let onMeta: (() => void) | null = null;

    setErrorMessage(null);
    setIsBuffering(true);
    setQualities([]);
    setSelectedQuality(-1);
    setNextCountdown(null);

    if (!streamUrl || streamType === 'none' || !streamUrl.startsWith('https://')) {
      setIsBuffering(false);
      setErrorMessage('Este título não possui uma fonte de vídeo HTTPS autorizada.');
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const seekTarget =
      switchSeekRef.current !== null ? switchSeekRef.current : initialPositionSeconds;
    switchSeekRef.current = null;

    const seekToTarget = () => {
      if (seekTarget > 3 && video.duration > seekTarget + 2) {
        video.currentTime = seekTarget;
      }
    };

    const tryAutoPlay = () => {
      switchingStreamRef.current = false;
      if (cancelled || userPausedRef.current) {
        setIsBuffering(false);
        setIsPlaying(false);
        setShowControls(true);
        return;
      }
      void video.play().catch(() => {
        if (!cancelled) {
          setIsBuffering(false);
          setIsPlaying(false);
          setShowControls(true);
        }
      });
    };

    if (streamType === 'hls' && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        const opts: QualityOption[] = [{ index: -1, label: 'Auto' }];
        hls.levels.forEach((lvl, idx) => {
          const label = lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`;
          if (!opts.some((o) => o.label === label)) {
            opts.push({ index: idx, label });
          }
        });
        setQualities(opts);
        seekToTarget();
        tryAutoPlay();
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled) return;
        if (data.fatal) {
          setIsBuffering(false);
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            setErrorMessage('Falha de conexão ao carregar o stream HLS. Verifique sua internet.');
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          } else {
            setErrorMessage('Não foi possível reproduzir esta fonte de vídeo autorizada.');
          }
        }
      });
    } else {
      video.src = streamUrl;
      video.load();
      onMeta = () => {
        if (cancelled) return;
        seekToTarget();
        tryAutoPlay();
      };
      video.addEventListener('loadedmetadata', onMeta, { once: true });
    }

    return () => {
      cancelled = true;
      if (onMeta) {
        video.removeEventListener('loadedmetadata', onMeta);
      }
      persistProgress(true);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamUrl, streamType, reloadNonce]);

  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0 && nextEpisode && onPlayEpisode) {
      setNextCountdown(null);
      onPlayEpisode(nextEpisode);
      return;
    }
    const timer = window.setTimeout(() => {
      setNextCountdown((c) => (c === null ? null : c - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [nextCountdown, nextEpisode, onPlayEpisode]);

  useEffect(() => {
    if (resumeBanner === null) return;
    const t = window.setTimeout(() => setResumeBanner(null), 6500);
    return () => window.clearTimeout(t);
  }, [resumeBanner]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      userPausedRef.current = false;
      void v.play().catch(() => setErrorMessage('Falha ao iniciar reprodução neste navegador.'));
    } else {
      userPausedRef.current = true;
      v.pause();
      setIsPlaying(false);
      setShowControls(true);
      persistProgress(true);
    }
    resetHideTimer();
  }, [persistProgress, resetHideTimer]);

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      const target = Math.min(Math.max(0, v.currentTime + delta), v.duration || duration);
      v.currentTime = target;
      setCurrentTime(target);
      resetHideTimer();
    },
    [duration, resetHideTimer]
  );

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
    resetHideTimer();
  }, [resetHideTimer]);

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      const v = videoRef.current as
        | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
        | null;
      v?.webkitEnterFullscreen?.();
    }
    resetHideTimer();
  }, [resetHideTimer]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'm' || e.key === 'M') {
        toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        void toggleFullscreen();
      } else if (e.key === 'c' || e.key === 'C') {
        if (subtitles.length > 0) setCcOpen((o) => !o);
      } else if (e.key === 'Escape' && !document.fullscreenElement) {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose, seekBy, subtitles.length, toggleFullscreen, toggleMute, togglePlay]);

  const handleSwitchAudio = (idx: number) => {
    if (idx === activeAudioIndex) {
      setCcOpen(false);
      return;
    }
    const v = videoRef.current;
    if (v && Number.isFinite(v.currentTime)) {
      switchSeekRef.current = v.currentTime;
    }
    userPausedRef.current = v ? v.paused : false;
    switchingStreamRef.current = true;
    setActiveAudioIndex(idx);
    setCcOpen(false);
  };

  const handleQualityChange = (idx: number) => {
    setSelectedQuality(idx);
    if (hlsRef.current) hlsRef.current.currentLevel = idx;
    setSettingsOpen(false);
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setSettingsOpen(false);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const hasLanguageMenu = subtitles.length > 0 || audioOptions.length > 1;

  if (youtubeVideoId) {
    const embedSrc = `https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&rel=0&modestbranding=1&hl=pt-BR&cc_lang_pref=pt`;
    return (
      <div
        ref={containerRef}
        className="fixed inset-0 z-[70] bg-black flex flex-col select-none"
      >
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3 bg-gradient-to-b from-black via-black/95 to-transparent border-b border-zinc-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={handleClose}
              className="p-2 rounded-full bg-zinc-900 hover:bg-[#e11d2e] text-white transition-colors cursor-pointer shrink-0"
              aria-label="Fechar player"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display text-sm sm:text-base font-extrabold tracking-tight shrink-0">
                  <span className="text-[#e11d2e]">Lorito&apos;s</span>{' '}
                  <span className="text-[#d4af37]">Film&apos;s</span>
                </span>
                <span className="text-zinc-600 shrink-0">·</span>
                <h2 className="font-display text-base sm:text-xl font-bold text-white truncate">
                  {media.title}
                </h2>
              </div>
              {episode && (
                <p className="text-xs text-zinc-400 truncate">
                  T{episode.season}:E{episode.episodeNumber} · {episode.title}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {audioOptions.length > 1 && (
              <select
                value={activeAudioIndex}
                onChange={(e) => setActiveAudioIndex(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs font-semibold text-white cursor-pointer"
                aria-label="Selecionar áudio"
              >
                {audioOptions.map((opt, idx) => (
                  <option key={`${opt.lang}-${idx}`} value={idx}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={handleClose}
              className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-[#e11d2e] border border-zinc-700 text-white text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
            >
              Fechar
            </button>
          </div>
        </div>
        <div className="flex-1 w-full bg-black relative">
          <iframe
            key={youtubeVideoId}
            src={embedSrc}
            title={episode ? `${media.title} — ${episode.title}` : media.title}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[70] bg-black flex items-center justify-center select-none"
      onMouseMove={resetHideTimer}
      onTouchStart={resetHideTimer}
    >
      <video
        ref={videoRef}
        className="w-full h-full object-contain bg-black"
        playsInline
        controlsList="nodownload"
        preload="metadata"
        onClick={() => {
          setCcOpen(false);
          setSettingsOpen(false);
          togglePlay();
        }}
        onDoubleClick={() => void toggleFullscreen()}
        onPlay={() => {
          userPausedRef.current = false;
          setIsPlaying(true);
          setIsBuffering(false);
          resetHideTimer();
        }}
        onPause={() => {
          if (!switchingStreamRef.current) {
            userPausedRef.current = true;
          }
          setIsPlaying(false);
          setShowControls(true);
          persistProgress(true);
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => setIsBuffering(false)}
        onCanPlay={() => setIsBuffering(false)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) setDuration(v.duration);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          setCurrentTime(v.currentTime);
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
          persistProgress(false);
        }}
        onEnded={() => {
          persistProgress(true);
          if (nextEpisode && onPlayEpisode) {
            setNextCountdown(8);
          } else {
            setShowControls(true);
          }
        }}
        onError={() => {
          setIsBuffering(false);
          setErrorMessage(
            'Não foi possível carregar este vídeo agora. Verifique sua conexão e tente novamente.'
          );
        }}
      >
        {subtitles.map((sub) => (
          <track
            key={sub.lang}
            kind="subtitles"
            srcLang={sub.lang}
            label={sub.label}
            src={sub.url}
            default={sub.lang.toLowerCase() === activeSubLang.toLowerCase()}
          />
        ))}
      </video>

      {/* Buffering spinner */}
      {isBuffering && !errorMessage && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-12 h-12 rounded-full border-4 border-zinc-700 border-t-[#e11d2e] animate-spin" />
        </div>
      )}

      {/* Connection / playback error panel */}
      {errorMessage && (
        <div className="absolute inset-0 bg-black/90 flex items-center justify-center p-6 z-30">
          <div className="max-w-md w-full bg-[#111114] border border-zinc-800 rounded-2xl p-6 text-center">
            <AlertCircle className="w-10 h-10 text-[#e11d2e] mx-auto mb-3" />
            <h3 className="text-lg font-bold text-white mb-2">Erro na reprodução</h3>
            <p className="text-sm text-zinc-400 mb-5">{errorMessage}</p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={() => setReloadNonce((n) => n + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-sm font-semibold cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Tentar novamente
              </button>
              <button
                onClick={handleClose}
                className="px-5 py-2.5 rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-sm font-semibold cursor-pointer"
              >
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Resume toast */}
      {resumeBanner !== null && !errorMessage && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-zinc-900/95 border border-zinc-700 shadow-2xl">
          <span className="text-xs sm:text-sm text-zinc-100 tabular-nums">
            Retomado de <strong className="text-[#d4af37]">{formatTime(resumeBanner)}</strong>
          </span>
          <button
            onClick={() => {
              if (videoRef.current) videoRef.current.currentTime = 0;
              setCurrentTime(0);
              setResumeBanner(null);
            }}
            className="text-xs font-bold text-[#e11d2e] hover:underline cursor-pointer"
          >
            Recomeçar
          </button>
        </div>
      )}

      {/* Auto-next episode countdown */}
      {nextCountdown !== null && nextEpisode && onPlayEpisode && (
        <div className="absolute right-4 sm:right-8 bottom-24 z-30 max-w-sm w-[calc(100%-2rem)] bg-[#111114]/95 border border-zinc-700 rounded-xl p-4 shadow-2xl backdrop-blur-md">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#d4af37] mb-1 tabular-nums">
            Próximo episódio em {nextCountdown}s
          </p>
          <p className="text-sm font-bold text-white truncate">
            T{nextEpisode.season} E{nextEpisode.episodeNumber} · {nextEpisode.title}
          </p>
          <div className="flex items-center gap-2 mt-3">
            <button
              onClick={() => {
                setNextCountdown(null);
                onPlayEpisode(nextEpisode);
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-bold cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
              Reproduzir agora
            </button>
            <button
              onClick={() => setNextCountdown(null)}
              className="px-4 py-2 rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Top overlay bar */}
      <div
        className={`absolute top-0 left-0 right-0 z-20 p-4 sm:p-6 bg-gradient-to-b from-black/90 via-black/45 to-transparent transition-opacity duration-200 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between gap-4">
          <button
            onClick={handleClose}
            className="inline-flex items-center gap-2.5 text-white hover:text-[#e11d2e] transition-colors cursor-pointer min-h-[44px]"
          >
            <ArrowLeft className="w-6 h-6" />
            <div className="text-left min-w-0">
              <p className="font-display text-lg sm:text-xl font-bold leading-tight truncate">
                {media.title}
              </p>
              <p className="text-xs text-zinc-300 truncate">
                {episode
                  ? `Temporada ${episode.season} · Episódio ${episode.episodeNumber}: ${episode.title}`
                  : activeStream
                    ? activeStream.label
                    : media.language}
              </p>
            </div>
          </button>

          <span className="hidden sm:inline text-xs font-semibold text-[#d4af37] tracking-wider uppercase whitespace-nowrap">
            {activeSubLang !== 'off'
              ? `Legenda: ${activeSubLang.toUpperCase()}`
              : streamType === 'hls'
                ? 'HLS Adaptativo'
                : 'Streaming Online'}
          </span>
        </div>
      </div>

      {/* Bottom controls overlay */}
      <div
        className={`absolute bottom-0 left-0 right-0 z-20 px-4 sm:px-8 pb-5 pt-16 bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-200 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Interactive seek timeline */}
        <div className="relative group/seek mb-3.5">
          <div className="relative h-1.5 group-hover/seek:h-2 rounded-full bg-zinc-700/80 transition-all overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-zinc-400/50 rounded-full"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-[#e11d2e] rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, duration)}
            step={0.5}
            value={Math.min(currentTime, Math.max(1, duration))}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (videoRef.current) videoRef.current.currentTime = val;
              setCurrentTime(val);
            }}
            onMouseUp={() => persistProgress(true)}
            onTouchEnd={() => persistProgress(true)}
            aria-label="Linha do tempo do vídeo"
            className="absolute inset-0 w-full h-5 -top-1.5 opacity-0 cursor-pointer"
          />
        </div>

        {/* Control buttons row */}
        <div className="flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1 sm:gap-3">
            <button
              onClick={togglePlay}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white cursor-pointer"
              aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-white" />
              ) : (
                <Play className="w-5 h-5 fill-white ml-0.5" />
              )}
            </button>

            <button
              onClick={() => seekBy(-10)}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
              aria-label="Retroceder 10 segundos"
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            <button
              onClick={() => seekBy(10)}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
              aria-label="Avançar 10 segundos"
            >
              <RotateCw className="w-5 h-5" />
            </button>

            {nextEpisode && onPlayEpisode && (
              <button
                onClick={() => onPlayEpisode(nextEpisode)}
                className="hidden sm:flex w-10 h-10 rounded-full hover:bg-white/10 items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
                aria-label="Próximo episódio"
                title={`Próximo: ${nextEpisode.title}`}
              >
                <SkipForward className="w-5 h-5" />
              </button>
            )}

            <div className="hidden sm:flex items-center gap-1.5">
              <button
                onClick={toggleMute}
                className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
                aria-label={muted ? 'Ativar som' : 'Silenciar'}
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-5 h-5" />
                ) : (
                  <Volume2 className="w-5 h-5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setVolume(val);
                  if (videoRef.current) {
                    videoRef.current.volume = val;
                    videoRef.current.muted = val === 0;
                    setMuted(val === 0);
                  }
                }}
                aria-label="Volume"
                className="w-20 accent-[#e11d2e] cursor-pointer"
              />
            </div>

            <span className="text-xs font-mono tabular-nums text-zinc-200 ml-1 whitespace-nowrap">
              {formatTime(currentTime)} <span className="text-zinc-500">/</span>{' '}
              {formatTime(duration)}
            </span>
          </div>

          <div className="relative flex items-center gap-1 sm:gap-2">
            {/* Audio / Subtitles Menu Button */}
            {hasLanguageMenu && (
              <div className="relative">
                <button
                  onClick={() => {
                    setSettingsOpen(false);
                    setCcOpen((o) => !o);
                  }}
                  className={`h-10 px-2.5 rounded-full hover:bg-white/10 flex items-center gap-1.5 text-xs font-bold cursor-pointer ${
                    activeSubLang !== 'off' || activeAudioIndex > 0
                      ? 'text-[#d4af37]'
                      : 'text-zinc-200 hover:text-white'
                  }`}
                  aria-label="Áudio e Legendas"
                  title="Áudio e Legendas"
                >
                  {audioOptions.length > 1 ? (
                    <Languages className="w-5 h-5" />
                  ) : (
                    <Subtitles className="w-5 h-5" />
                  )}
                  <span className="hidden sm:inline">
                    {activeSubLang !== 'off' ? activeSubLang.toUpperCase() : 'CC'}
                  </span>
                </button>

                {ccOpen && (
                  <div className="absolute right-0 bottom-12 w-64 bg-[#111114]/96 border border-zinc-800 rounded-xl shadow-2xl p-3.5 backdrop-blur-md z-40 space-y-3">
                    {audioOptions.length > 1 && (
                      <div className="pb-3 border-b border-zinc-800">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                          Áudio / Dublagem
                        </p>
                        <div className="flex flex-col gap-1">
                          {audioOptions.map((a, idx) => (
                            <button
                              key={`${a.lang}-${idx}`}
                              onClick={() => handleSwitchAudio(idx)}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                                activeAudioIndex === idx
                                  ? 'bg-[#e11d2e] text-white'
                                  : 'text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              {a.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {subtitles.length > 0 && (
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                          Legendas
                        </p>
                        <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                          <button
                            onClick={() => {
                              setActiveSubLang('off');
                              setCcOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                              activeSubLang === 'off'
                                ? 'bg-[#d4af37] text-black'
                                : 'text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            Desativadas
                          </button>
                          {subtitles.map((sub) => (
                            <button
                              key={sub.lang}
                              onClick={() => {
                                setActiveSubLang(sub.lang);
                                setCcOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                                activeSubLang === sub.lang
                                  ? 'bg-[#d4af37] text-black'
                                  : 'text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              {sub.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Quality / Speed Settings */}
            <button
              onClick={() => {
                setCcOpen(false);
                setSettingsOpen((o) => !o);
              }}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
              aria-label="Configurações de qualidade e velocidade"
              title="Qualidade e Velocidade"
            >
              <Settings className="w-5 h-5" />
            </button>

            {settingsOpen && (
              <div className="absolute right-0 bottom-12 w-56 bg-[#111114]/96 border border-zinc-800 rounded-xl shadow-2xl p-3 backdrop-blur-md z-40">
                {qualities.length > 1 && (
                  <div className="mb-3 pb-3 border-b border-zinc-800">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Qualidade (HLS)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {qualities.map((q) => (
                        <button
                          key={q.index}
                          onClick={() => handleQualityChange(q.index)}
                          className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                            selectedQuality === q.index
                              ? 'bg-[#e11d2e] text-white'
                              : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                          }`}
                        >
                          {q.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Velocidade
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        onClick={() => handleSpeedChange(rate)}
                        className={`px-2.5 py-1 rounded text-xs font-semibold tabular-nums cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-[#d4af37] text-black'
                            : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={() => void toggleFullscreen()}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
              aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            >
              {isFullscreen ? <Minimize className="w-5 h-5" /> : <Maximize className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
