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
  isUnsupportedEmbedUrl,
  type AudioTrackOption,
  type CatalogItem,
  type Episode,
} from '../types/media';
import {
  translateHlsFatalError,
  translateMediaErrorCode,
} from '../utils/streamValidator';
import {
  getLanguageDisplayName,
  normalizeLanguageCode,
  resolveSubtitleTrackUrl,
} from '../utils/subtitles';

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
  height?: number;
}

interface EmbeddedTrackOption {
  index: number;
  lang: string;
  label: string;
  source: 'hls' | 'native';
}

interface ResolvedSubItem {
  lang: string;
  label: string;
  url: string;
  format: 'vtt' | 'srt';
}

interface NativeAudioTrack {
  language?: string;
  label?: string;
  enabled: boolean;
}

type VideoWithAudioTracks = HTMLVideoElement & {
  audioTracks?: ArrayLike<NativeAudioTrack>;
};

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
  const [hlsAudioTracks, setHlsAudioTracks] = useState<EmbeddedTrackOption[]>([]);
  const [activeHlsAudioIdx, setActiveHlsAudioIdx] = useState<number>(-1);
  const [hlsSubtitleTracks, setHlsSubtitleTracks] = useState<EmbeddedTrackOption[]>([]);
  const [activeHlsSubIdx, setActiveHlsSubIdx] = useState<number>(-1);
  const [resolvedSubtitles, setResolvedSubtitles] = useState<ResolvedSubItem[]>([]);
  const [subtitleNotice, setSubtitleNotice] = useState<string | null>(null);
  const [activeAutoLevelLabel, setActiveAutoLevelLabel] = useState<string>('');

  // Resolve WebVTT directly and convert SRT subtitles to in-memory WebVTT Blob URLs
  useEffect(() => {
    const controller = new AbortController();
    const createdBlobUrls: string[] = [];
    let cancelled = false;

    setSubtitleNotice(null);

    if (subtitles.length === 0) {
      setResolvedSubtitles([]);
      return () => {
        controller.abort();
      };
    }

    // Show non-SRT tracks immediately while SRT tracks are fetched & converted
    setResolvedSubtitles(
      subtitles
        .filter((s) => !s.url.trim().split('?')[0].toLowerCase().endsWith('.srt'))
        .map((s) => ({ lang: s.lang, label: s.label, url: s.url, format: 'vtt' as const }))
    );

    void Promise.all(
      subtitles.map(async (s) => {
        const res = await resolveSubtitleTrackUrl(s.url, controller.signal);
        if (res.blobUrl) createdBlobUrls.push(res.blobUrl);
        return {
          original: s,
          res,
        };
      })
    ).then((results) => {
      if (cancelled) {
        createdBlobUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      const next: ResolvedSubItem[] = [];
      const errors: string[] = [];
      for (const { original, res } of results) {
        if (res.error) {
          errors.push(`${original.label}: ${res.error}`);
        } else if (res.url) {
          next.push({
            lang: original.lang,
            label: original.label,
            url: res.url,
            format: res.format,
          });
        }
      }
      setResolvedSubtitles(next);
      if (errors.length > 0) {
        setSubtitleNotice(errors[0]);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      createdBlobUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [subtitles]);

  const hasExternalCrossOriginSub = useMemo(
    () =>
      resolvedSubtitles.some((s) => {
        if (s.url.startsWith('blob:') || s.url.startsWith('/assets/')) return false;
        try {
          return new URL(s.url).origin !== window.location.origin;
        } catch {
          return false;
        }
      }),
    [resolvedSubtitles]
  );

  useEffect(() => {
    const key = `${media.id}__${episode?.id || ''}`;
    if (lastMediaKeyRef.current === key) return;
    lastMediaKeyRef.current = key;
    userPausedRef.current = false;
    switchingStreamRef.current = false;
    setActiveAudioIndex(0);
    setActiveHlsSubIdx(-1);
    setActiveSubLang(
      audioOptions[0]?.lang.toLowerCase().startsWith('pt') ||
        (!audioOptions[0] && media.language.toLowerCase().includes('portugu'))
        ? 'off'
        : preferredPtSubLang
    );
  }, [media.id, episode?.id, media.language, preferredPtSubLang, audioOptions]);

  // Apply selected subtitle track live to HTML5 textTracks (both external and HLS-native)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const syncTracks = () => {
      const tracks = video.textTracks;
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        track.mode =
          activeHlsSubIdx === -1 &&
          activeSubLang !== 'off' &&
          track.language.toLowerCase() === activeSubLang.toLowerCase()
            ? 'showing'
            : 'disabled';
      }
    };
    syncTracks();
    const t = window.setTimeout(syncTracks, 250);
    return () => window.clearTimeout(t);
  }, [activeSubLang, activeHlsSubIdx, streamUrl, resolvedSubtitles]);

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
  const [embedLoading, setEmbedLoading] = useState(true);
  const [embedNonce, setEmbedNonce] = useState(0);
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
      .find(
        (e) =>
          (e.streamType === 'mp4' || e.streamType === 'hls') &&
          e.streamUrl.startsWith('https://') &&
          !isUnsupportedEmbedUrl(e.streamUrl)
      );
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
      setEmbedLoading(true);
      const t = window.setTimeout(() => setEmbedLoading(false), 3500);
      return () => window.clearTimeout(t);
    }
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let onMeta: (() => void) | null = null;

    setErrorMessage(null);
    setIsBuffering(true);
    setQualities([]);
    setSelectedQuality(-1);
    setActiveAutoLevelLabel('');
    setHlsAudioTracks([]);
    setActiveHlsAudioIdx(-1);
    setHlsSubtitleTracks([]);
    setActiveHlsSubIdx(-1);
    setNextCountdown(null);

    if (
      !streamUrl ||
      (streamType !== 'mp4' && streamType !== 'hls') ||
      !streamUrl.startsWith('https://') ||
      isUnsupportedEmbedUrl(streamUrl)
    ) {
      setIsBuffering(false);
      setErrorMessage(
        isUnsupportedEmbedUrl(streamUrl) || (streamType as string) === 'youtube'
          ? 'Este título usa um formato de vídeo antigo não suportado. Atualize o link no painel administrativo para um arquivo MP4 ou HLS (.m3u8) HTTPS próprio.'
          : 'Este título não possui uma fonte de vídeo HTTPS autorizada.'
      );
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

    const syncNativeAudioTracks = () => {
      const nativeTracks = (video as VideoWithAudioTracks).audioTracks;
      if (!nativeTracks || nativeTracks.length <= 1) return;
      const list: EmbeddedTrackOption[] = [];
      let enabledIdx = 0;
      for (let i = 0; i < nativeTracks.length; i++) {
        const t = nativeTracks[i];
        const lang = normalizeLanguageCode(t.language || t.label);
        const label = getLanguageDisplayName(t.language, t.label);
        if (t.enabled) enabledIdx = i;
        list.push({ index: i, lang, label, source: 'native' });
      }
      setHlsAudioTracks(list);
      setActiveHlsAudioIdx(enabledIdx);
    };

    if (streamType === 'hls' && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hlsRef.current = hls;
      hls.loadSource(streamUrl);
      hls.attachMedia(video);

      const syncHlsAudio = () => {
        if (cancelled) return;
        const tracks: EmbeddedTrackOption[] = hls.audioTracks.map((t, idx) => ({
          index: idx,
          lang: normalizeLanguageCode(t.lang || t.name),
          label: getLanguageDisplayName(t.lang, t.name),
          source: 'hls',
        }));
        setHlsAudioTracks(tracks);
        setActiveHlsAudioIdx(hls.audioTrack);
      };

      const syncHlsSubs = () => {
        if (cancelled) return;
        const tracks: EmbeddedTrackOption[] = hls.subtitleTracks.map((t, idx) => ({
          index: idx,
          lang: normalizeLanguageCode(t.lang || t.name),
          label: getLanguageDisplayName(t.lang, t.name),
          source: 'hls',
        }));
        setHlsSubtitleTracks(tracks);
        // Auto-select Portuguese HLS subtitle when no external subtitle is already active
        if (tracks.length > 0 && activeSubLang === 'off' && !isActiveAudioPortuguese) {
          const ptIdx = tracks.findIndex((t) => t.lang.toLowerCase().startsWith('pt'));
          if (ptIdx >= 0) {
            hls.subtitleTrack = ptIdx;
            setActiveHlsSubIdx(ptIdx);
          }
        }
      };

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        const rawLevels = hls.levels.map((lvl, idx) => ({
          index: idx,
          height: lvl.height || 0,
          bitrate: lvl.bitrate || 0,
        }));
        const heightCounts = new Map<number, number>();
        rawLevels.forEach((l) => heightCounts.set(l.height, (heightCounts.get(l.height) || 0) + 1));

        const sortedLevels: QualityOption[] = rawLevels
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate)
          .map((l) => {
            const mbps = l.bitrate > 0 ? `${(l.bitrate / 1_000_000).toFixed(1)} Mbps` : '';
            const duplicate = l.height > 0 && (heightCounts.get(l.height) || 0) > 1;
            const label =
              l.height > 0
                ? duplicate && mbps
                  ? `${l.height}p · ${mbps}`
                  : `${l.height}p`
                : `${Math.round(l.bitrate / 1000)} kbps`;
            return { index: l.index, label, height: l.height };
          });

        setQualities([{ index: -1, label: 'Auto' }, ...sortedLevels]);
        syncHlsAudio();
        syncHlsSubs();
        seekToTarget();
        tryAutoPlay();
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        if (cancelled) return;
        const lvl = hls.levels[data.level];
        if (lvl) {
          setActiveAutoLevelLabel(
            lvl.height ? `${lvl.height}p` : `${Math.round(lvl.bitrate / 1000)} kbps`
          );
        }
      });

      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncHlsAudio);
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, (_event, data) => {
        if (!cancelled) setActiveHlsAudioIdx(data.id);
      });
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncHlsSubs);
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_event, data) => {
        if (!cancelled) setActiveHlsSubIdx(data.id);
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled) return;
        if (data.fatal) {
          setIsBuffering(false);
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            try {
              hls.recoverMediaError();
              return;
            } catch {
              // fall through to clear user message
            }
          }
          setErrorMessage(
            translateHlsFatalError({
              type: String(data.type),
              details: String(data.details),
              response: data.response,
            })
          );
        }
      });
    } else if (streamType === 'hls' && !video.canPlayType('application/vnd.apple.mpegurl')) {
      setIsBuffering(false);
      setErrorMessage(
        'Este navegador não suporta reprodução de stream HLS (.m3u8). Tente em um navegador atualizado (Chrome, Edge, Firefox ou Safari).'
      );
      return;
    } else {
      video.src = streamUrl;
      video.load();
      onMeta = () => {
        if (cancelled) return;
        syncNativeAudioTracks();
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

  const handleSwitchEmbeddedAudio = (track: EmbeddedTrackOption) => {
    if (track.source === 'hls' && hlsRef.current) {
      hlsRef.current.audioTrack = track.index;
      setActiveHlsAudioIdx(track.index);
    } else if (track.source === 'native' && videoRef.current) {
      const nativeTracks = (videoRef.current as VideoWithAudioTracks).audioTracks;
      if (nativeTracks) {
        for (let i = 0; i < nativeTracks.length; i++) {
          nativeTracks[i].enabled = i === track.index;
        }
        setActiveHlsAudioIdx(track.index);
      }
    }
    setCcOpen(false);
  };

  const handleSelectExternalSub = (lang: string) => {
    if (hlsRef.current && activeHlsSubIdx !== -1) {
      hlsRef.current.subtitleTrack = -1;
    }
    setActiveHlsSubIdx(-1);
    setActiveSubLang(lang);
    setCcOpen(false);
  };

  const handleSelectHlsSub = (idx: number) => {
    setActiveSubLang('off');
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = idx;
    }
    setActiveHlsSubIdx(idx);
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
  const activeSubBadge =
    activeHlsSubIdx >= 0 && hlsSubtitleTracks[activeHlsSubIdx]
      ? hlsSubtitleTracks[activeHlsSubIdx].lang.toUpperCase()
      : activeSubLang !== 'off'
        ? activeSubLang.toUpperCase()
        : '';
  const hasMultipleAudio = audioOptions.length > 1 || hlsAudioTracks.length > 1;
  const hasAnySubtitles = resolvedSubtitles.length > 0 || hlsSubtitleTracks.length > 0;
  const hasLanguageMenu = hasMultipleAudio || hasAnySubtitles || true;

  const brandWordmark = (
    <span className="inline-flex items-center whitespace-nowrap shrink-0">
      <img
        src="/assets/aistudio/4999071581992586957_95305801.jpg"
        alt="Lorito's Film's"
        className="h-8 sm:h-9 w-auto object-contain mix-blend-lighten select-none"
        draggable={false}
      />
    </span>
  );

  const brandEmblem = (
    <img
      src="/assets/aistudio/4999071581992586958_f1e031b1.jpg"
      alt="Lorito's Film's"
      className="w-8 h-8 rounded-full object-cover ring-1 ring-[#d4af37]/50 shrink-0 select-none"
      draggable={false}
    />
  );

  const renderLoadingScreen = (label: string) => (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#070709]/92 backdrop-blur-sm z-20 pointer-events-none">
      <div className="relative flex items-center justify-center">
        <div className="w-28 h-28 rounded-full border-2 border-zinc-800 border-t-[#d4af37] border-r-[#e11d2e] animate-spin" />
        <img
          src="/assets/aistudio/4999071581992586958_f1e031b1.jpg"
          alt="Lorito's Film's"
          className="w-24 h-24 rounded-full object-cover absolute select-none"
          draggable={false}
        />
      </div>
      <p className="text-xs font-medium text-zinc-300 tracking-wide">{label}</p>
    </div>
  );

  if (youtubeVideoId) {
    const embedSrc = `https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&rel=0&hl=pt-BR&cc_lang_pref=pt`;
    return (
      <div
        ref={containerRef}
        className={`fixed inset-0 z-[70] bg-[#050507] flex flex-col select-none ${
          isFullscreen ? 'p-0' : 'p-0 sm:p-4 lg:p-6'
        }`}
      >
        <div
          className={`flex-1 min-h-0 flex flex-col w-full max-w-[1600px] mx-auto bg-[#09090b] overflow-hidden ${
            isFullscreen
              ? 'border-0 rounded-none'
              : 'border-0 sm:border sm:border-zinc-800/90 sm:rounded-2xl sm:shadow-[0_30px_90px_rgba(0,0,0,0.9)] sm:ring-1 sm:ring-white/5'
          }`}
        >
          {/* Branded header strictly ABOVE the video frame */}
          <header className="flex items-center justify-between gap-3 sm:gap-4 px-3.5 sm:px-6 py-3 bg-gradient-to-b from-[#111115] to-[#09090b] border-b border-zinc-800/80 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={handleClose}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-[#e11d2e] border border-zinc-800 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Voltar ao catálogo"
                title="Voltar ao catálogo"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="sm:hidden flex items-center">{brandEmblem}</div>
              <div className="hidden sm:flex items-center">{brandWordmark}</div>
              <span className="hidden sm:inline-block w-px h-5 bg-[#d4af37]/40 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-sm sm:text-lg font-bold text-white truncate leading-tight">
                  {media.title}
                </h2>
                <p className="text-[11px] text-zinc-400 truncate">
                  {episode
                    ? `Temporada ${episode.season} · Episódio ${episode.episodeNumber}: ${episode.title}`
                    : [media.year, media.ageRating, media.language].filter(Boolean).join(' · ')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleClose}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-[#e11d2e] border border-zinc-700/80 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors"
              >
                Fechar
              </button>
            </div>
          </header>

          {/* Official embed viewport (no overlays covering YouTube branding or creator attribution) */}
          <div className="flex-1 min-h-0 w-full bg-black relative">
            <iframe
              key={`${youtubeVideoId}-${embedNonce}`}
              src={embedSrc}
              title={episode ? `${media.title} — ${episode.title}` : media.title}
              className="w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              onLoad={() => setEmbedLoading(false)}
            />
            {embedLoading && renderLoadingScreen('Carregando transmissão...')}
          </div>

          {/* External custom controls bar strictly BELOW the video frame */}
          <footer className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-6 py-2.5 bg-[#0c0c10] border-t border-zinc-800/80 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="sm:hidden">{brandWordmark}</span>
              <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-wider text-[#d4af37]">
                Player Oficial Incorporado
              </span>
              <span className="hidden md:inline text-zinc-700">·</span>
              <span className="hidden md:inline text-[11px] text-zinc-400 truncate">
                {media.durationLabel}
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {audioOptions.length > 1 && (
                <select
                  value={activeAudioIndex}
                  onChange={(e) => {
                    setEmbedLoading(true);
                    setActiveAudioIndex(Number(e.target.value));
                  }}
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
              {nextEpisode && onPlayEpisode && (
                <button
                  onClick={() => onPlayEpisode(nextEpisode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#e11d2e] hover:bg-[#be1222] text-white text-xs font-semibold cursor-pointer transition-colors"
                  title={`Próximo: ${nextEpisode.title}`}
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Próximo</span>
                </button>
              )}
              <button
                onClick={() => {
                  setEmbedLoading(true);
                  setEmbedNonce((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-semibold cursor-pointer transition-colors"
                aria-label="Recarregar vídeo"
                title="Recarregar vídeo"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Recarregar</span>
              </button>
              <button
                onClick={() => void toggleFullscreen()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-semibold cursor-pointer transition-colors"
                aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
                title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              >
                {isFullscreen ? (
                  <Minimize className="w-3.5 h-3.5" />
                ) : (
                  <Maximize className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {isFullscreen ? 'Reduzir' : 'Tela cheia'}
                </span>
              </button>
            </div>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-[70] bg-[#050507] flex flex-col select-none ${
        isFullscreen ? 'p-0' : 'p-0 sm:p-4 lg:p-6'
      }`}
      onMouseMove={resetHideTimer}
      onTouchStart={resetHideTimer}
    >
      <div
        className={`flex-1 min-h-0 flex flex-col w-full max-w-[1600px] mx-auto bg-black overflow-hidden ${
          isFullscreen
            ? 'border-0 rounded-none'
            : 'border-0 sm:border sm:border-zinc-800/90 sm:rounded-2xl sm:shadow-[0_30px_90px_rgba(0,0,0,0.9)] sm:ring-1 sm:ring-white/5'
        }`}
      >
        {/* Branded persistent header strictly ABOVE the HTML5/HLS viewport when not fullscreen */}
        {!isFullscreen && (
          <header className="flex items-center justify-between gap-3 sm:gap-4 px-3.5 sm:px-6 py-2.5 bg-gradient-to-b from-[#111115] to-[#09090b] border-b border-zinc-800/80 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={handleClose}
                className="w-9 h-9 rounded-full bg-zinc-900 hover:bg-[#e11d2e] border border-zinc-800 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Voltar ao catálogo"
                title="Voltar ao catálogo"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div className="sm:hidden flex items-center">{brandEmblem}</div>
              <div className="hidden sm:flex items-center">{brandWordmark}</div>
              <span className="hidden sm:inline-block w-px h-5 bg-[#d4af37]/40 shrink-0" />
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-lg font-bold text-white truncate leading-tight">
                  {media.title}
                </p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {episode
                    ? `Temporada ${episode.season} · Episódio ${episode.episodeNumber}: ${episode.title}`
                    : activeStream
                      ? activeStream.label
                      : media.language}
                </p>
              </div>
            </div>
            <span className="hidden sm:inline text-[11px] font-bold text-[#d4af37] tracking-wider uppercase whitespace-nowrap">
              {activeSubBadge
                ? `Legenda: ${activeSubBadge}`
                : streamType === 'hls'
                  ? 'HLS Adaptativo'
                  : 'Player Próprio'}
            </span>
          </header>
        )}

        <div className="relative flex-1 min-h-0 flex items-center justify-center bg-black">
      <video
        ref={videoRef}
        className="w-full h-full object-contain bg-black"
        playsInline
        controlsList="nodownload"
        preload="metadata"
        crossOrigin={hasExternalCrossOriginSub ? 'anonymous' : undefined}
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
        onError={(e) => {
          setIsBuffering(false);
          const mediaErr = e.currentTarget.error;
          setErrorMessage(translateMediaErrorCode(mediaErr?.code));
        }}
      >
        {resolvedSubtitles.map((sub) => (
          <track
            key={`${sub.lang}-${sub.url}`}
            kind="subtitles"
            srcLang={sub.lang}
            label={sub.label}
            src={sub.url}
            default={activeHlsSubIdx === -1 && sub.lang.toLowerCase() === activeSubLang.toLowerCase()}
          />
        ))}
      </video>

      {/* Official Lorito's Film's corner emblem (strictly on own MP4/HLS player only) */}
      {!errorMessage && !isBuffering && (
        <div
          aria-hidden="true"
          className={`absolute right-4 sm:right-6 ${
            isFullscreen ? 'top-20 sm:top-24' : 'top-4 sm:top-5'
          } z-10 pointer-events-none transition-opacity duration-300 ${
            showControls ? 'opacity-85' : 'opacity-40'
          }`}
        >
          <img
            src="/assets/aistudio/4999071581992586958_f1e031b1.jpg"
            alt=""
            className="w-10 h-10 sm:w-12 sm:h-12 rounded-full object-cover ring-1 ring-[#d4af37]/50 shadow-lg select-none"
            draggable={false}
          />
        </div>
      )}

      {/* Branded loading screen */}
      {isBuffering && !errorMessage && renderLoadingScreen('Carregando vídeo...')}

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

      {/* Top overlay bar (shown in fullscreen mode where outer header is hidden) */}
      {isFullscreen && (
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

            <div className="flex items-center gap-3">
              <div className="sm:hidden">{brandEmblem}</div>
              <div className="hidden sm:flex items-center">{brandWordmark}</div>
            </div>
          </div>
        </div>
      )}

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
                    activeSubBadge || activeAudioIndex > 0 || activeHlsAudioIdx > 0
                      ? 'text-[#d4af37]'
                      : 'text-zinc-200 hover:text-white'
                  }`}
                  aria-label="Áudio e Legendas"
                  title="Áudio e Legendas"
                >
                  {hasMultipleAudio ? (
                    <Languages className="w-5 h-5" />
                  ) : (
                    <Subtitles className="w-5 h-5" />
                  )}
                  <span className="hidden sm:inline">
                    {activeSubBadge || 'CC'}
                  </span>
                </button>

                {ccOpen && (
                  <div className="absolute right-0 bottom-12 w-72 bg-[#111114]/96 border border-zinc-800 rounded-xl shadow-2xl p-3.5 backdrop-blur-md z-40 space-y-3">
                    <div className="pb-3 border-b border-zinc-800">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                        Áudio / Dublagem
                      </p>
                      {audioOptions.length > 1 ? (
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
                      ) : hlsAudioTracks.length > 1 ? (
                        <div className="flex flex-col gap-1">
                          {hlsAudioTracks.map((track) => (
                            <button
                              key={`${track.source}-${track.index}`}
                              onClick={() => handleSwitchEmbeddedAudio(track)}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                                activeHlsAudioIdx === track.index
                                  ? 'bg-[#e11d2e] text-white'
                                  : 'text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              {track.label}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-zinc-400">
                          Apenas {media.language || 'áudio original'} disponível nesta fonte.
                        </p>
                      )}
                    </div>

                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                        Legendas
                      </p>
                      {hasAnySubtitles ? (
                        <div className="flex flex-col gap-1 max-h-48 overflow-y-auto">
                          <button
                            onClick={() => handleSelectExternalSub('off')}
                            className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer ${
                              activeSubLang === 'off' && activeHlsSubIdx === -1
                                ? 'bg-[#d4af37] text-black'
                                : 'text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            Desativadas
                          </button>
                          {resolvedSubtitles.map((sub) => (
                            <button
                              key={`ext-${sub.lang}-${sub.url}`}
                              onClick={() => handleSelectExternalSub(sub.lang)}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer flex items-center justify-between gap-2 ${
                                activeHlsSubIdx === -1 && activeSubLang === sub.lang
                                  ? 'bg-[#d4af37] text-black'
                                  : 'text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              <span className="truncate">{sub.label}</span>
                              {sub.format === 'srt' && (
                                <span className="text-[10px] uppercase opacity-75 shrink-0">
                                  SRT
                                </span>
                              )}
                            </button>
                          ))}
                          {hlsSubtitleTracks.map((sub) => (
                            <button
                              key={`hls-${sub.index}`}
                              onClick={() => handleSelectHlsSub(sub.index)}
                              className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-semibold cursor-pointer flex items-center justify-between gap-2 ${
                                activeHlsSubIdx === sub.index
                                  ? 'bg-[#d4af37] text-black'
                                  : 'text-zinc-300 hover:bg-zinc-800'
                              }`}
                            >
                              <span className="truncate">{sub.label}</span>
                              <span className="text-[10px] uppercase opacity-75 shrink-0">
                                HLS
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-zinc-400">
                          Nenhuma legenda fornecida por esta fonte.
                        </p>
                      )}
                      {subtitleNotice && (
                        <p className="mt-2 text-[11px] text-amber-300 leading-snug">
                          {subtitleNotice}
                        </p>
                      )}
                    </div>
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
              <div className="absolute right-0 bottom-12 w-60 bg-[#111114]/96 border border-zinc-800 rounded-xl shadow-2xl p-3 backdrop-blur-md z-40">
                <div className="mb-3 pb-3 border-b border-zinc-800">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                    Qualidade
                  </p>
                  {qualities.length > 1 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {qualities.map((q) => {
                        const displayLabel =
                          q.index === -1 && activeAutoLevelLabel
                            ? `Auto (${activeAutoLevelLabel})`
                            : q.label;
                        return (
                          <button
                            key={q.index}
                            onClick={() => handleQualityChange(q.index)}
                            className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                              selectedQuality === q.index
                                ? 'bg-[#e11d2e] text-white'
                                : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                            }`}
                          >
                            {displayLabel}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-zinc-400">
                      Qualidade única fornecida pela fonte ({streamType.toUpperCase()}).
                    </p>
                  )}
                </div>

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
      </div>
    </div>
  );
}
