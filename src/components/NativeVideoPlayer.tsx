import Hls from 'hls.js';
import {
  Cast,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { downloadEpisodeOffline, getOfflineVideoBlobUrl, isEpisodeOffline } from '../lib/offlineStorage';
import { formatBytes, formatTimeSeconds } from '../lib/storage';
import { TV_MEDIA_EVENT, type TvMediaAction } from '../lib/tvNavigation';
import type { StreamQualityOption } from '../types';

declare global {
  interface Window {
    cast?: {
      framework?: {
        CastContext?: {
          getInstance: () => {
            setOptions: (opts: Record<string, unknown>) => void;
            requestSession: () => Promise<void>;
            getCurrentSession: () => {
              loadMedia: (req: unknown) => Promise<void>;
            } | null;
          };
        };
      };
    };
    chrome?: {
      cast?: {
        media?: {
          MediaInfo: new (contentId: string, contentType: string) => {
            metadata?: unknown;
            streamType?: string;
          };
          GenericMediaMetadata: new () => { title?: string; images?: unknown[] };
          LoadRequest: new (mediaInfo: unknown) => { currentTime?: number; autoplay?: boolean };
        };
        Image: new (url: string) => unknown;
        AutoJoinPolicy?: { ORIGIN_SCOPED: string };
      };
    };
  }
}

interface NativeVideoPlayerProps {
  title: string;
  subtitle?: string;
  poster?: string;
  streamUrl: string;
  qualities?: StreamQualityOption[];
  nextStreamUrl?: string;
  nextTitle?: string;
  liveProgramKey?: string;
  nextProgramKey?: string;
  isLive?: boolean;
  epSlug?: string;
  animeSlug?: string;
  animeTitle?: string;
  epNumber?: number;
  initialTime?: number;
  supportsOffline?: boolean;
  hasFallbackServer?: boolean;
  channelLogo?: string;
  startOffsetSeconds?: number;
  startedAtMs?: number;
  serverClockOffsetMs?: number;
  syncNonce?: number;
  onSyncLive?: () => void;
  onPrevChannel?: () => void;
  onNextChannel?: () => void;
  onNextEpisode?: () => void;
  onProgress?: (positionSeconds: number, durationSeconds: number) => void;
  onDurationDetected?: (durationSeconds: number) => void;
  onStreamError?: () => void;
  onEnded?: () => void;
}

function isHlsUrl(url: string): boolean {
  return url.includes('.m3u8') || url.includes('/api/hls-proxy');
}

function withQualitySeekParam(url: string, seekSec: number): string {
  if (!url.includes('&q=')) return url;
  const cleanBase = url.replace(/&t=\d+/g, '');
  const wholeSec = Math.max(0, Math.floor(seekSec));
  return wholeSec > 0 ? `${cleanBase}&t=${wholeSec}` : cleanBase;
}

export const NativeVideoPlayer: React.FC<NativeVideoPlayerProps> = ({
  title,
  subtitle,
  poster,
  streamUrl,
  qualities,
  nextStreamUrl,
  nextTitle,
  liveProgramKey,
  nextProgramKey,
  isLive = false,
  epSlug,
  animeSlug,
  animeTitle,
  epNumber = 1,
  initialTime = 0,
  supportsOffline = false,
  hasFallbackServer = false,
  channelLogo,
  startOffsetSeconds = 0,
  startedAtMs,
  serverClockOffsetMs = 0,
  syncNonce = 0,
  onSyncLive,
  onPrevChannel,
  onNextChannel,
  onNextEpisode,
  onProgress,
  onDurationDetected,
  onStreamError,
  onEnded,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<[HTMLVideoElement | null, HTMLVideoElement | null]>([null, null]);
  const hlsRefs = useRef<[Hls | null, Hls | null]>([null, null]);
  const slotSrcRef = useRef<[string, string]>(['', '']);
  const slotProgramKeyRef = useRef<[string, string]>(['', '']);
  const slotReadyRef = useRef<[boolean, boolean]>([false, false]);
  const slotPrimedRef = useRef<[boolean, boolean]>([false, false]);
  const slotSeekRef = useRef<[number | null, number | null]>([null, null]);
  const slotTranscodeOffsetRef = useRef<[number, number]>([0, 0]);
  const activeSlotRef = useRef<0 | 1>(0);
  const lastLoadedKeyRef = useRef<string>('');
  const [qualitySwitchNonce, setQualitySwitchNonce] = useState(0);
  const lastProgressSent = useRef(0);
  const hasPlayedOnceRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const waitingTimerRef = useRef<number | null>(null);
  const liveAdvanceGuardRef = useRef(0);
  const swappingRef = useRef(false);
  const liveEpochOverrideRef = useRef<number | null>(null);
  const prefetchedNextUrlRef = useRef<string>('');

  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(false);
  const volumeRef = useRef(1);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadingStream, setLoadingStream] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [castNotice, setCastNotice] = useState<string | null>(null);
  const [standbyBuffered, setStandbyBuffered] = useState(false);
  const [videoBox, setVideoBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const [offlineSaved, setOfflineSaved] = useState(false);
  const [downloadingOffline, setDownloadingOffline] = useState(false);
  const [downloadPct, setDownloadPct] = useState(0);
  const [downloadBytes, setDownloadBytes] = useState(0);
  const [activeSrc, setActiveSrc] = useState(streamUrl);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const selfFullscreenActiveRef = useRef(false);
  const [isPortraitViewport, setIsPortraitViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  const [rotateInPortrait, setRotateInPortrait] = useState(true);
  const [showFsControls, setShowFsControls] = useState(true);
  const fsHideTimerRef = useRef<number | null>(null);
  const [autoMutedNotice, setAutoMutedNotice] = useState(false);

  const [hlsLevels, setHlsLevels] = useState<{ index: number; label: string }[]>([]);
  const [selectedHlsLevel, setSelectedHlsLevel] = useState<number>(-1);
  const [selectedMp4QualityIdx, setSelectedMp4QualityIdx] = useState<number>(0);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  const wakeFsControls = () => {
    setShowFsControls(true);
    if (fsHideTimerRef.current) {
      window.clearTimeout(fsHideTimerRef.current);
      fsHideTimerRef.current = null;
    }
    fsHideTimerRef.current = window.setTimeout(() => {
      const v = videoRefs.current[activeSlotRef.current];
      if (v && !v.paused) {
        setShowFsControls(false);
      }
    }, 4000);
  };

  const applyMuteState = (next: boolean) => {
    mutedRef.current = next;
    setMuted(next);
  };

  const applyVolumeState = (next: number) => {
    volumeRef.current = next;
    setVolume(next);
  };

  const getActiveVideo = (): HTMLVideoElement | null => videoRefs.current[activeSlotRef.current];

  const updateVideoBox = () => {
    const stage = videoStageRef.current;
    const video = videoRefs.current[activeSlotRef.current];
    if (!stage) return;
    const cw = stage.clientWidth;
    const ch = stage.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const vw = video?.videoWidth && video.videoWidth > 0 ? video.videoWidth : 16;
    const vh = video?.videoHeight && video.videoHeight > 0 ? video.videoHeight : 9;
    const containerRatio = cw / ch;
    const videoRatio = vw / vh;

    let width = cw;
    let height = ch;
    let left = 0;
    let top = 0;

    if (videoRatio > containerRatio) {
      width = cw;
      height = cw / videoRatio;
      top = (ch - height) / 2;
    } else {
      height = ch;
      width = ch * videoRatio;
      left = (cw - width) / 2;
    }

    setVideoBox((prev) => {
      if (
        prev &&
        Math.abs(prev.left - left) < 1 &&
        Math.abs(prev.top - top) < 1 &&
        Math.abs(prev.width - width) < 1 &&
        Math.abs(prev.height - height) < 1
      ) {
        return prev;
      }
      return { left, top, width, height };
    });
  };

  const computeDesiredLiveOffset = (): number => {
    if (isLive && startedAtMs && Number.isFinite(startedAtMs)) {
      const nowMasterMs = Date.now() + (serverClockOffsetMs || 0);
      return Math.max(0, (nowMasterMs - startedAtMs) / 1000);
    }
    return Math.max(0, startOffsetSeconds || 0);
  };

  const tryAutoPlay = (v: HTMLVideoElement) => {
    v.muted = mutedRef.current;
    v.volume = volumeRef.current;
    v.play().catch((err: unknown) => {
      const errName = (err as { name?: string })?.name || '';
      if (isLive && !mutedRef.current && (errName === 'NotAllowedError' || errName === 'NotSupportedError')) {
        v.muted = true;
        applyMuteState(true);
        setAutoMutedNotice(true);
        v.play().catch(() => {
          setLoadingStream(false);
        });
      } else {
        setLoadingStream(false);
      }
    });
  };

  const destroySlotMedia = (slot: 0 | 1) => {
    if (hlsRefs.current[slot]) {
      hlsRefs.current[slot]!.destroy();
      hlsRefs.current[slot] = null;
    }
    const v = videoRefs.current[slot];
    if (v) {
      v.pause();
      v.removeAttribute('src');
      v.load();
    }
    slotSrcRef.current[slot] = '';
    slotProgramKeyRef.current[slot] = '';
    slotReadyRef.current[slot] = false;
    slotPrimedRef.current[slot] = false;
    slotSeekRef.current[slot] = null;
    slotTranscodeOffsetRef.current[slot] = 0;
  };

  const attachMediaToSlot = (
    slot: 0 | 1,
    src: string,
    opts: {
      autoplay: boolean;
      initialSeekSec: number;
      isMuted: boolean;
      programKey?: string;
      transcodeOffsetSec?: number;
    }
  ) => {
    const video = videoRefs.current[slot];
    if (!video || !src) return;

    if (hlsRefs.current[slot]) {
      hlsRefs.current[slot]!.destroy();
      hlsRefs.current[slot] = null;
    }

    slotSrcRef.current[slot] = src;
    slotProgramKeyRef.current[slot] = opts.programKey || src;
    slotReadyRef.current[slot] = false;
    slotPrimedRef.current[slot] = false;
    slotSeekRef.current[slot] = opts.initialSeekSec > 0.35 ? opts.initialSeekSec : null;
    slotTranscodeOffsetRef.current[slot] = opts.transcodeOffsetSec || 0;
    video.muted = opts.isMuted;
    video.volume = volumeRef.current;

    if (isHlsUrl(src) && Hls.isSupported()) {
      let recoverAttempts = 0;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        abrEwmaDefaultEstimate: 550_000,
        maxBufferLength: 20,
        maxMaxBufferLength: 36,
        backBufferLength: 16,
        fragLoadingMaxRetry: 6,
        manifestLoadingMaxRetry: 4,
        levelLoadingMaxRetry: 4,
        fragLoadingTimeOut: 22000,
        manifestLoadingTimeOut: 16000,
      });
      hlsRefs.current[slot] = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
        const isCurrentActive = slot === activeSlotRef.current;
        if (isCurrentActive) {
          setLoadingStream(false);
          const lvls = (data.levels || [])
            .map((lvl, idx) => ({
              index: idx,
              height: lvl.height || 0,
              label: lvl.height ? `${lvl.height}p` : `Nivel ${idx + 1}`,
            }))
            .filter((l, pos, arr) => arr.findIndex((x) => x.label === l.label) === pos)
            .sort((a, b) => b.height - a.height);
          setHlsLevels(lvls.map(({ index, label }) => ({ index, label })));
        }
        slotReadyRef.current[slot] = true;
        if (slotSeekRef.current[slot] !== null && Number.isFinite(video.duration) && video.duration > 10) {
          video.currentTime = Math.min(video.duration - 2, slotSeekRef.current[slot]!);
          slotSeekRef.current[slot] = null;
        }
        if (opts.autoplay && isCurrentActive) {
          tryAutoPlay(video);
        } else if (!opts.autoplay) {
          video.pause();
          setStandbyBuffered(true);
        }
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        if (recoverAttempts < 2) {
          recoverAttempts++;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
            return;
          }
        }
        if (slot === activeSlotRef.current) {
          setLoadingStream(false);
          setErrorMsg(
            hasFallbackServer
              ? 'La señal no respondió. Cambiando a otro canal...'
              : 'No se pudo conectar con esta señal en vivo.'
          );
          if (hasFallbackServer && onStreamError) onStreamError();
        } else {
          // Standby preload failure should remain completely invisible to viewer
          destroySlotMedia(slot);
          setStandbyBuffered(false);
        }
      });
    } else {
      if (slot === activeSlotRef.current) {
        setHlsLevels([]);
        setSelectedHlsLevel(-1);
      }
      video.preload = 'auto';
      video.src = src;
      video.load();
    }
  };

  const effectiveFullscreen = isFullscreen || fallbackFullscreen;
  const shouldRotateVerticalFullscreen = effectiveFullscreen && isPortraitViewport && rotateInPortrait;

  useEffect(() => {
    const updateOrientation = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsEl = document.fullscreenElement || doc.webkitFullscreenElement;
      const active = Boolean(fsEl && containerRef.current && fsEl === containerRef.current);
      setIsFullscreen(active);
      setShowFsControls(true);
      if (active) {
        selfFullscreenActiveRef.current = true;
      } else {
        setFallbackFullscreen(false);
        if (selfFullscreenActiveRef.current) {
          selfFullscreenActiveRef.current = false;
          try {
            (screen.orientation as { unlock?: () => void })?.unlock?.();
          } catch {
            // ignore
          }
        }
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    const matchedIdx = qualities?.findIndex((q) => q.streamUrl === streamUrl) ?? -1;
    setSelectedMp4QualityIdx(matchedIdx >= 0 ? matchedIdx : 0);
    setSelectedHlsLevel(-1);
    setHlsLevels([]);
    setShowQualityMenu(false);
  }, [streamUrl]);

  useEffect(() => {
    let revokeUrl: string | null = null;
    let cancelled = false;

    async function resolveSource() {
      setErrorMsg(null);
      if (!(isLive && hasPlayedOnceRef.current)) {
        setLoadingStream(true);
      }
      setUsingOfflineCopy(false);

      if (epSlug && !isLive) {
        const saved = await isEpisodeOffline(epSlug);
        if (!cancelled) setOfflineSaved(saved);

        if (saved && (!navigator.onLine || !streamUrl)) {
          const blobUrl = await getOfflineVideoBlobUrl(epSlug);
          if (blobUrl && !cancelled) {
            revokeUrl = blobUrl;
            setActiveSrc(blobUrl);
            setUsingOfflineCopy(true);
            return;
          }
        }
      }
      if (!cancelled) setActiveSrc(streamUrl);
    }

    resolveSource();

    return () => {
      cancelled = true;
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [epSlug, streamUrl, isLive]);

  // Attach active source ONLY when program/stream changes; En vivo sync seeks in-place without black reload!
  useEffect(() => {
    if (!activeSrc) return;
    const curSlot = activeSlotRef.current;
    const progKey = liveProgramKey || activeSrc;
    const baseKey = `${progKey}|r:${reloadNonce}|q:${qualitySwitchNonce}`;
    const loadKey = `${baseKey}|s:${syncNonce}`;

    if (
      isLive &&
      liveProgramKey &&
      slotProgramKeyRef.current[curSlot] === liveProgramKey &&
      lastLoadedKeyRef.current.startsWith(`${baseKey}|s:`)
    ) {
      if (lastLoadedKeyRef.current !== loadKey) {
        const v = getActiveVideo();
        const targetSec = computeDesiredLiveOffset();
        if (v && v.readyState >= 1) {
          const logicalCur = slotTranscodeOffsetRef.current[curSlot] + (v.currentTime || 0);
          if (Math.abs(targetSec - logicalCur) > 1.2) {
            if (slotSrcRef.current[curSlot]?.includes('&q=')) {
              lastLoadedKeyRef.current = loadKey;
              attachMediaToSlot(curSlot, withQualitySeekParam(activeSrc, targetSec), {
                autoplay: true,
                initialSeekSec: 0,
                isMuted: mutedRef.current,
                programKey: progKey,
                transcodeOffsetSec: Math.floor(targetSec),
              });
              return;
            }
            const dur = Number.isFinite(v.duration) ? v.duration : 0;
            v.currentTime = dur > 5 ? Math.min(dur - 2, targetSec) : targetSec;
          }
          v.playbackRate = 1;
          if (v.paused) tryAutoPlay(v);
        }
        lastLoadedKeyRef.current = loadKey;
      }
      return;
    }

    if (slotSrcRef.current[curSlot] === activeSrc && lastLoadedKeyRef.current === loadKey) {
      return;
    }

    lastLoadedKeyRef.current = loadKey;
    setErrorMsg(null);
    if (!(isLive && hasPlayedOnceRef.current)) {
      setLoadingStream(true);
    }
    setAutoMutedNotice(false);

    const seekTarget =
      pendingSeekRef.current !== null
        ? pendingSeekRef.current
        : isLive
          ? computeDesiredLiveOffset()
          : initialTime;
    pendingSeekRef.current = null;

    const isTranscodedQuality = activeSrc.includes('&q=');
    const effectiveSrc = isTranscodedQuality ? withQualitySeekParam(activeSrc, seekTarget) : activeSrc;

    attachMediaToSlot(curSlot, effectiveSrc, {
      autoplay: isLive || seekTarget > 0,
      initialSeekSec: isTranscodedQuality ? 0 : seekTarget,
      isMuted: mutedRef.current,
      programKey: progKey,
      transcodeOffsetSec: isTranscodedQuality ? Math.max(0, Math.floor(seekTarget)) : 0,
    });
  }, [activeSrc, isLive, liveProgramKey, reloadNonce, syncNonce, qualitySwitchNonce]);

  // Cleanup both slots & timers on unmount
  useEffect(() => {
    return () => {
      destroySlotMedia(0);
      destroySlotMedia(1);
      if (waitingTimerRef.current) {
        window.clearTimeout(waitingTimerRef.current);
        waitingTimerRef.current = null;
      }
      if (fsHideTimerRef.current) {
        window.clearTimeout(fsHideTimerRef.current);
        fsHideTimerRef.current = null;
      }
    };
  }, []);

  // TV Remote media key events & keyboard shortcuts
  useEffect(() => {
    const onMediaEvent = (e: Event) => {
      const action = (e as CustomEvent<{ action: TvMediaAction }>).detail?.action;
      const v = getActiveVideo();
      if (!v) return;
      wakeFsControls();
      if (action === 'play-pause') togglePlay();
      else if (action === 'play') {
        v.muted = mutedRef.current;
        v.play().catch(() => {});
      } else if (action === 'pause') {
        v.pause();
      } else if (action === 'rewind' && !isLive) {
        seekTo((slotTranscodeOffsetRef.current[activeSlotRef.current] + (v.currentTime || 0)) - 10);
      } else if (action === 'forward' && !isLive) {
        seekTo((slotTranscodeOffsetRef.current[activeSlotRef.current] + (v.currentTime || 0)) + 10);
      } else if (action === 'mute') {
        toggleMute();
      } else if (action === 'fullscreen') {
        toggleFullscreen();
      }
    };

    const onKeyShortcuts = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        wakeFsControls();
        togglePlay();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        wakeFsControls();
        toggleMute();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (effectiveFullscreen && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        wakeFsControls();
      }
    };

    window.addEventListener(TV_MEDIA_EVENT, onMediaEvent);
    window.addEventListener('keydown', onKeyShortcuts);
    return () => {
      window.removeEventListener(TV_MEDIA_EVENT, onMediaEvent);
      window.removeEventListener('keydown', onKeyShortcuts);
    };
  });

  // Dual-player standby preloader: warms next HTTP chunk + buffers next episode early while current plays
  useEffect(() => {
    if (!isLive || !nextStreamUrl || nextStreamUrl === activeSrc) {
      setStandbyBuffered(false);
      return;
    }

    // Wait briefly until current playback is established so we don't compete with initial startup
    const remaining = duration > 0 ? duration - currentTime : 999;
    const readyToWarm = (playing && currentTime >= 2) || (duration > 0 && remaining <= 60);
    if (!readyToWarm) return;

    // 1. Pre-warm /api/stream redirect cache & browser private HTTP range cache (first 3MB)
    if (prefetchedNextUrlRef.current !== nextStreamUrl) {
      prefetchedNextUrlRef.current = nextStreamUrl;
      const controller = new AbortController();
      const warmupTimer = window.setTimeout(() => controller.abort(), 14000);
      fetch(nextStreamUrl, {
        headers: isHlsUrl(nextStreamUrl) ? undefined : { Range: 'bytes=0-3145727' },
        signal: controller.signal,
      })
        .catch(() => {})
        .finally(() => window.clearTimeout(warmupTimer));
    }

    // 2. Attach into standby <video> element so decoder & frames are ready
    const standby: 0 | 1 = activeSlot === 0 ? 1 : 0;
    if (slotSrcRef.current[standby] === nextStreamUrl) return;

    setStandbyBuffered(false);
    attachMediaToSlot(standby, nextStreamUrl, {
      autoplay: false,
      initialSeekSec: 0,
      isMuted: true,
      programKey: nextProgramKey || nextStreamUrl,
    });
  }, [isLive, nextStreamUrl, nextProgramKey, activeSrc, activeSlot, duration, currentTime, playing]);

  const primeStandbyDecoder = (slot: 0 | 1) => {
    if (slot === activeSlotRef.current || slotPrimedRef.current[slot]) return;
    const v = videoRefs.current[slot];
    if (!v || v.readyState < 2) return;
    slotPrimedRef.current[slot] = true;
    slotReadyRef.current[slot] = true;
    setStandbyBuffered(true);

    // Briefly warm hardware decoder (muted + invisible) so frame 0 sits ready in GPU surface
    v.muted = true;
    const p = v.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        window.setTimeout(() => {
          if (slot !== activeSlotRef.current && videoRefs.current[slot]) {
            const sv = videoRefs.current[slot]!;
            sv.pause();
            if (sv.currentTime > 0.05) sv.currentTime = 0;
          }
        }, 70);
      }).catch(() => {});
    }
  };

  const promoteStandbyOrAdvance = (endedSlot: 0 | 1) => {
    if (endedSlot !== activeSlotRef.current) return;
    if (!isLive) {
      onEnded?.();
      return;
    }

    const now = Date.now();
    if (swappingRef.current || now - liveAdvanceGuardRef.current < 1500) return;
    liveAdvanceGuardRef.current = now;

    if (waitingTimerRef.current) {
      window.clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }

    const standby: 0 | 1 = endedSlot === 0 ? 1 : 0;
    const standbyVideo = videoRefs.current[standby];
    const hasPreparedNext =
      Boolean(nextStreamUrl) &&
      slotSrcRef.current[standby] === nextStreamUrl &&
      Boolean(standbyVideo && standbyVideo.readyState >= 1);

    if (hasPreparedNext && standbyVideo && nextStreamUrl) {
      swappingRef.current = true;
      if (standbyVideo.currentTime > 0.25) {
        standbyVideo.currentTime = 0;
      }

      const finishVisualCut = () => {
        standbyVideo.muted = mutedRef.current;
        standbyVideo.volume = volumeRef.current;
        standbyVideo.playbackRate = 1;
        activeSlotRef.current = standby;
        liveEpochOverrideRef.current = Date.now() + (serverClockOffsetMs || 0);
        setActiveSlot(standby);
        setActiveSrc(nextStreamUrl);
        const nextKey = nextProgramKey || nextStreamUrl;
        slotProgramKeyRef.current[standby] = nextKey;
        lastLoadedKeyRef.current = `${nextKey}|r:${reloadNonce}|q:${qualitySwitchNonce}|s:${syncNonce}`;
        setCurrentTime(standbyVideo.currentTime || 0);
        setDuration(Number.isFinite(standbyVideo.duration) ? standbyVideo.duration : 0);
        setPlaying(true);
        setLoadingStream(false);
        setErrorMsg(null);
        setStandbyBuffered(false);
        window.setTimeout(() => {
          updateVideoBox();
        }, 20);

        window.setTimeout(() => {
          swappingRef.current = false;
          if (activeSlotRef.current !== endedSlot) {
            destroySlotMedia(endedSlot);
          }
        }, 350);

        onEnded?.();
      };

      // Start playback on standby FIRST while endedSlot remains visible, then cut once first frame is decoding
      let cutDone = false;
      const triggerCut = () => {
        if (cutDone) return;
        cutDone = true;
        finishVisualCut();
      };

      standbyVideo.muted = mutedRef.current;
      standbyVideo.volume = volumeRef.current;
      const playPromise = standbyVideo.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (standbyVideo.readyState >= 3) {
              requestAnimationFrame(() => triggerCut());
            } else {
              window.setTimeout(triggerCut, 80);
            }
          })
          .catch((err: unknown) => {
            const errName = (err as { name?: string })?.name || '';
            if (errName === 'NotAllowedError' && !mutedRef.current) {
              standbyVideo.muted = true;
              applyMuteState(true);
              setAutoMutedNotice(true);
              standbyVideo.play().catch(() => {});
            } else {
              standbyVideo.muted = mutedRef.current;
              standbyVideo.volume = volumeRef.current;
              window.setTimeout(() => {
                standbyVideo.play().catch(() => {});
              }, 35);
            }
            triggerCut();
          });
        window.setTimeout(triggerCut, 220);
      } else {
        triggerCut();
      }
      return;
    }

    onEnded?.();
  };

  // Clear local epoch override when parent syncs updated startedAtMs/liveProgramKey
  useEffect(() => {
    liveEpochOverrideRef.current = null;
  }, [liveProgramKey, startedAtMs]);

  // Proactive pre-roll swap right before EOF + Real-Time Master Clock drift correction
  useEffect(() => {
    if (!isLive || !playing) return;
    const timer = window.setInterval(() => {
      const slot = activeSlotRef.current;
      const v = videoRefs.current[slot];
      if (!v || v.paused) return;
      const dur = Number.isFinite(v.duration) ? v.duration : 0;
      if (dur > 10) {
        const rem = dur - v.currentTime;
        const standby: 0 | 1 = slot === 0 ? 1 : 0;
        const standbyVideo = videoRefs.current[standby];
        const canPreCut =
          Boolean(nextStreamUrl) &&
          slotSrcRef.current[standby] === nextStreamUrl &&
          Boolean(standbyVideo && standbyVideo.readyState >= 2);
        if (rem > 0 && rem <= 0.35 && canPreCut && !swappingRef.current) {
          promoteStandbyOrAdvance(slot);
          return;
        }
      }

      // Real-time wall-clock drift guard across devices
      const epochMs = liveEpochOverrideRef.current ?? startedAtMs;
      if (epochMs && dur > 12 && !slotSrcRef.current[slot]?.includes('&q=')) {
        const nowMasterMs = Date.now() + (serverClockOffsetMs || 0);
        const expectedSec = (nowMasterMs - epochMs) / 1000;
        if (expectedSec >= 0 && expectedSec < dur - 5 && v.currentTime < dur - 5) {
          const drift = expectedSec - v.currentTime;
          if (Math.abs(drift) > 4.2) {
            v.currentTime = expectedSec;
            if (v.playbackRate !== 1) v.playbackRate = 1;
          } else if (drift > 0.9) {
            v.playbackRate = 1.06;
          } else if (drift < -0.9) {
            v.playbackRate = 0.94;
          } else if (v.playbackRate !== 1) {
            v.playbackRate = 1;
          }
        }
      }
    }, 180);
    return () => window.clearInterval(timer);
  }, [isLive, playing, nextStreamUrl, startedAtMs, serverClockOffsetMs]);

  // Keep rendered video bounding box updated on stage resize / fullscreen / rotation
  useEffect(() => {
    updateVideoBox();
    const stage = videoStageRef.current;
    if (!stage || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateVideoBox());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [effectiveFullscreen, shouldRotateVerticalFullscreen, activeSlot, isPortraitViewport]);

  const handleSlotLoadedMetadata = (slot: 0 | 1) => {
    const v = videoRefs.current[slot];
    if (!v) return;
    const dur = Number.isFinite(v.duration) ? v.duration : 0;

    if (slot !== activeSlotRef.current) {
      // Standby slot just loaded metadata: keep muted & paused without forcing a seek reset
      v.muted = true;
      if (!v.paused) v.pause();
      slotReadyRef.current[slot] = true;
      setStandbyBuffered(true);
      return;
    }

    updateVideoBox();
    if (!isLive) {
      setLoadingStream(false);
    }
    setErrorMsg(null);
    setDuration(dur);
    if (dur >= 10 && onDurationDetected) {
      onDurationDetected(dur);
    }

    const desiredSeek = slotSeekRef.current[slot];
    slotSeekRef.current[slot] = null;
    if (!slotSrcRef.current[slot]?.includes('&q=')) {
      if (desiredSeek !== null && dur > 8) {
        v.currentTime = Math.min(dur - 2, Math.max(0, desiredSeek));
      } else if (isLive && startOffsetSeconds > 0.35 && dur > 15 && startOffsetSeconds < dur - 4) {
        v.currentTime = startOffsetSeconds;
      } else if (!isLive && initialTime > 3 && dur > 10 && initialTime < dur - 5) {
        v.currentTime = initialTime;
      }
    }
    tryAutoPlay(v);
  };

  const handleSlotTimeUpdate = (slot: 0 | 1) => {
    if (slot !== activeSlotRef.current) return;
    const v = videoRefs.current[slot];
    if (!v) return;
    const logicalTime = slotTranscodeOffsetRef.current[slot] + (v.currentTime || 0);
    setCurrentTime(logicalTime);
    if (Number.isFinite(v.duration) && v.duration > 0) {
      const effectiveDur = Math.max(v.duration, logicalTime + 1);
      setDuration(v.duration);
      if (v.buffered.length > 0) {
        const end = v.buffered.end(v.buffered.length - 1);
        setBufferedPct(Math.min(100, (end / effectiveDur) * 100));
      }
      if (!isLive && onProgress && Date.now() - lastProgressSent.current > 4000) {
        lastProgressSent.current = Date.now();
        onProgress(logicalTime, v.duration);
      }
    }
  };

  const togglePlay = () => {
    const v = getActiveVideo();
    if (!v) return;
    if (v.paused) {
      v.muted = mutedRef.current;
      v.volume = volumeRef.current;
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const seekTo = (sec: number) => {
    const curSlot = activeSlotRef.current;
    const v = getActiveVideo();
    if (!v || isLive) return;
    const clamped = Math.max(0, Math.min(duration || sec, sec));
    if (slotSrcRef.current[curSlot]?.includes('&q=')) {
      pendingSeekRef.current = clamped;
      setCurrentTime(clamped);
      setQualitySwitchNonce((n) => n + 1);
      return;
    }
    v.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const toggleMute = () => {
    const v = getActiveVideo();
    const nextMuted = v ? !v.muted : !mutedRef.current;
    if (v) v.muted = nextMuted;
    applyMuteState(nextMuted);
    if (!nextMuted) setAutoMutedNotice(false);
  };

  const changeVolume = (val: number) => {
    const v = getActiveVideo();
    if (v) {
      v.volume = val;
      v.muted = val === 0;
    }
    applyVolumeState(val);
    applyMuteState(val === 0);
    if (val > 0) setAutoMutedNotice(false);
  };

  const cycleRate = () => {
    const rates = [1, 1.25, 1.5, 2, 0.75];
    const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    const v = getActiveVideo();
    if (v) v.playbackRate = next;
    setPlaybackRate(next);
  };

  const handleSelectHlsLevel = (levelIdx: number) => {
    setSelectedHlsLevel(levelIdx);
    setShowQualityMenu(false);
    const hls = hlsRefs.current[activeSlotRef.current];
    if (hls) {
      hls.currentLevel = levelIdx;
    }
  };

  const handleSelectMp4Quality = (idx: number) => {
    if (!qualities || !qualities[idx]) return;
    setSelectedMp4QualityIdx(idx);
    setShowQualityMenu(false);
    const curSlot = activeSlotRef.current;
    const v = getActiveVideo();
    const curLogical = isLive
      ? computeDesiredLiveOffset()
      : slotTranscodeOffsetRef.current[curSlot] + (v && Number.isFinite(v.currentTime) ? v.currentTime : 0);
    if (curLogical > 1) {
      pendingSeekRef.current = curLogical;
    }
    setActiveSrc(qualities[idx].streamUrl);
    setQualitySwitchNonce((n) => n + 1);
  };

  const togglePiP = async () => {
    const v = getActiveVideo();
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await v.requestPictureInPicture();
      }
    } catch {
      // ignore
    }
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    }) | null;
    const video = getActiveVideo() as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void>;
    };

    if (!el) return;
    const fsEl = document.fullscreenElement || doc.webkitFullscreenElement;
    const isSelfFs = Boolean(fsEl && fsEl === el);
    try {
      if (isSelfFs) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        selfFullscreenActiveRef.current = false;
        setIsFullscreen(false);
        setFallbackFullscreen(false);
        try {
          (screen.orientation as { unlock?: () => void })?.unlock?.();
        } catch {
          // ignore
        }
      } else if (fallbackFullscreen) {
        setFallbackFullscreen(false);
        try {
          (screen.orientation as { unlock?: () => void })?.unlock?.();
        } catch {
          // ignore
        }
      } else if (el.requestFullscreen || el.webkitRequestFullscreen) {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
        selfFullscreenActiveRef.current = true;
        setIsFullscreen(true);
        try {
          await (screen.orientation as { lock?: (o: string) => Promise<void> })?.lock?.('landscape');
        } catch {
          // ignore
        }
      } else if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      } else {
        setFallbackFullscreen(true);
      }
    } catch {
      if (video?.webkitEnterFullscreen) {
        try {
          video.webkitEnterFullscreen();
          return;
        } catch {
          // fall through
        }
      }
      setFallbackFullscreen((v) => !v);
    }
  };

  const handleChromecast = async () => {
    setCastNotice(null);
    const absoluteUrl = activeSrc.startsWith('http') ? activeSrc : `${window.location.origin}${activeSrc}`;
    const contentType = isHlsUrl(activeSrc) ? 'application/x-mpegurl' : 'video/mp4';

    try {
      const castFramework = window.cast?.framework?.CastContext;
      const chromeCast = window.chrome?.cast;
      if (castFramework && chromeCast?.media) {
        const ctx = castFramework.getInstance();
        ctx.setOptions({
          receiverApplicationId: 'CC1AD845',
          autoJoinPolicy: chromeCast.AutoJoinPolicy?.ORIGIN_SCOPED,
        });
        await ctx.requestSession();
        const session = ctx.getCurrentSession();
        if (session) {
          const mediaInfo = new chromeCast.media.MediaInfo(absoluteUrl, contentType);
          const meta = new chromeCast.media.GenericMediaMetadata();
          meta.title = title;
          if (poster) {
            const absPoster = poster.startsWith('http') ? poster : `${window.location.origin}${poster}`;
            meta.images = [new chromeCast.Image(absPoster)];
          }
          mediaInfo.metadata = meta;
          const request = new chromeCast.media.LoadRequest(mediaInfo);
          request.currentTime = currentTime;
          request.autoplay = true;
          await session.loadMedia(request);
          setCastNotice('Transmitiendo en tu dispositivo Chromecast.');
          return;
        }
      }
    } catch {
      // Fallback
    }

    const video = getActiveVideo() as (HTMLVideoElement & {
      remote?: { prompt: () => Promise<void> };
    }) | null;
    if (video?.remote && typeof video.remote.prompt === 'function') {
      try {
        await video.remote.prompt();
        setCastNotice('Dispositivo de reproducción remota conectado.');
        return;
      } catch {
        setCastNotice('No se detectó ningún Chromecast cercano en tu red Wi-Fi.');
        return;
      }
    }

    setCastNotice('Para transmitir a Chromecast usa Google Chrome en la misma red Wi-Fi.');
  };

  const handleDownloadOffline = async () => {
    if (!epSlug || !animeSlug || !animeTitle || !streamUrl || downloadingOffline || offlineSaved) return;
    setDownloadingOffline(true);
    setDownloadPct(0);
    try {
      await downloadEpisodeOffline(
        {
          epSlug,
          animeSlug,
          animeTitle,
          epNumber,
          epTitle: title,
          poster: poster || '',
          streamUrl,
        },
        (pct, bytes) => {
          setDownloadPct(pct);
          setDownloadBytes(bytes);
        }
      );
      setOfflineSaved(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error descargando para modo offline.');
    } finally {
      setDownloadingOffline(false);
    }
  };

  const handleVideoSurfaceClick = () => {
    setShowQualityMenu(false);
    if (effectiveFullscreen) {
      setShowFsControls((v) => !v);
    } else {
      togglePlay();
    }
  };

  const hasMp4Qualities = Boolean(qualities && qualities.length > 1);
  const hasHlsQualities = hlsLevels.length > 1;
  const showQualitySelector = hasMp4Qualities || hasHlsQualities;
  const activeQualityLabel = hasHlsQualities
    ? selectedHlsLevel === -1
      ? 'Auto'
      : hlsLevels.find((l) => l.index === selectedHlsLevel)?.label || 'Auto'
    : hasMp4Qualities
      ? qualities![selectedMp4QualityIdx]?.label.split(' ')[0] || 'HD'
      : 'HD';

  const masterDriftSec =
    isLive && startedAtMs && duration > 0
      ? Math.round((Date.now() + (serverClockOffsetMs || 0) - startedAtMs) / 1000 - currentTime)
      : 0;
  const isBehindLive = isLive && (!playing || Math.abs(masterDriftSec) > 5);

  const slots: (0 | 1)[] = isLive ? [0, 1] : [0];

  return (
    <div
      ref={containerRef}
      onMouseMove={() => {
        if (effectiveFullscreen) wakeFsControls();
      }}
      onFocusCapture={() => {
        if (effectiveFullscreen) wakeFsControls();
      }}
      className={
        effectiveFullscreen
          ? `${
              fallbackFullscreen ? 'fixed inset-0 z-[100] h-dvh w-screen' : 'h-full w-full'
            } group relative flex items-center justify-center overflow-hidden bg-black select-none`
          : 'group relative w-full max-w-full overflow-hidden rounded-xl border border-white/10 bg-black select-none'
      }
    >
      <div
        style={
          shouldRotateVerticalFullscreen
            ? {
                width: '100dvh',
                height: '100dvw',
                transform: 'rotate(90deg)',
                transformOrigin: 'center center',
              }
            : undefined
        }
        className={
          effectiveFullscreen
            ? shouldRotateVerticalFullscreen
              ? 'relative flex shrink-0 flex-col justify-between overflow-hidden bg-black'
              : 'relative flex h-full w-full flex-col justify-between overflow-hidden bg-black'
            : 'relative w-full'
        }
      >
        <div
          ref={videoStageRef}
          className={
            effectiveFullscreen
              ? 'relative flex h-full w-full flex-1 items-center justify-center bg-black'
              : 'relative aspect-video w-full bg-black'
          }
        >
          {slots.map((slot) => {
            const isActive = slot === activeSlot;
            return (
              <video
                key={slot}
                ref={(el) => {
                  videoRefs.current[slot] = el;
                }}
                poster={isActive && !(isLive && hasPlayedOnceRef.current) ? poster : undefined}
                autoPlay={isActive && isLive}
                playsInline
                preload="auto"
                onClick={isActive ? handleVideoSurfaceClick : undefined}
                onLoadedMetadata={() => handleSlotLoadedMetadata(slot)}
                onLoadedData={() => {
                  if (slot !== activeSlotRef.current) {
                    primeStandbyDecoder(slot);
                    return;
                  }
                  updateVideoBox();
                  if (waitingTimerRef.current) {
                    window.clearTimeout(waitingTimerRef.current);
                    waitingTimerRef.current = null;
                  }
                  setLoadingStream(false);
                }}
                onSuspend={() => {
                  if (slot === activeSlotRef.current) setLoadingStream(false);
                }}
                onTimeUpdate={() => handleSlotTimeUpdate(slot)}
                onPlay={() => {
                  if (slot !== activeSlotRef.current) return;
                  hasPlayedOnceRef.current = true;
                  setPlaying(true);
                  setLoadingStream(false);
                }}
                onPause={() => {
                  if (slot === activeSlotRef.current) setPlaying(false);
                }}
                onWaiting={() => {
                  if (slot !== activeSlotRef.current) return;
                  if (isLive && hasPlayedOnceRef.current) {
                    return;
                  }
                  setLoadingStream(true);
                }}
                onCanPlay={() => {
                  if (slot !== activeSlotRef.current) {
                    primeStandbyDecoder(slot);
                    return;
                  }
                  if (waitingTimerRef.current) {
                    window.clearTimeout(waitingTimerRef.current);
                    waitingTimerRef.current = null;
                  }
                  setLoadingStream(false);
                }}
                onPlaying={() => {
                  if (slot !== activeSlotRef.current) return;
                  hasPlayedOnceRef.current = true;
                  updateVideoBox();
                  if (waitingTimerRef.current) {
                    window.clearTimeout(waitingTimerRef.current);
                    waitingTimerRef.current = null;
                  }
                  setLoadingStream(false);
                }}
                onEnded={() => promoteStandbyOrAdvance(slot)}
                onError={() => {
                  if (slot !== activeSlotRef.current) {
                    destroySlotMedia(slot);
                    setStandbyBuffered(false);
                    return;
                  }
                  setLoadingStream(false);
                  if (hasFallbackServer && onStreamError) {
                    setErrorMsg('Este servidor tardó en responder. Cambiando al siguiente...');
                    onStreamError();
                  } else {
                    setErrorMsg('No se pudo cargar la transmisión en este momento.');
                  }
                }}
                className={
                  isActive
                    ? 'relative z-[2] h-full w-full cursor-pointer bg-black object-contain opacity-100'
                    : 'pointer-events-none absolute inset-0 z-[1] h-full w-full bg-black object-contain opacity-100'
                }
              />
            );
          })}

          {!playing && !loadingStream && !errorMsg && !(isLive && hasPlayedOnceRef.current) && (
            <button
              type="button"
              onClick={togglePlay}
              aria-label="Reproducir video"
              className="absolute inset-0 z-10 flex items-center justify-center bg-black/25 transition-colors hover:bg-black/35 cursor-pointer"
            >
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600/95 text-white shadow-xl sm:h-16 sm:w-16">
                <Play className="h-6 w-6 translate-x-0.5 fill-current sm:h-7 sm:w-7" />
              </span>
            </button>
          )}

          {loadingStream && !errorMsg && !(isLive && hasPlayedOnceRef.current) && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/45 px-4">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-600 border-t-rose-500 sm:h-9 sm:w-9" />
              <span className="mt-2.5 text-center text-xs font-medium text-zinc-300">
                Cargando transmisión...
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/85 p-4 text-center sm:p-6">
              <p className="max-w-full break-words text-xs font-medium leading-relaxed text-zinc-200 sm:max-w-md sm:text-sm">
                {errorMsg}
              </p>
              {!hasFallbackServer && (
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Reintentar</span>
                </button>
              )}
            </div>
          )}

          {channelLogo && !loadingStream && !errorMsg && (playing || hasPlayedOnceRef.current) && (
            <div
              style={
                videoBox
                  ? {
                      left: `${videoBox.left}px`,
                      top: `${videoBox.top}px`,
                      width: `${videoBox.width}px`,
                      height: `${videoBox.height}px`,
                    }
                  : undefined
              }
              className={`pointer-events-none absolute z-10 ${videoBox ? '' : 'inset-0'}`}
            >
              <img
                src={channelLogo}
                alt="Logo del canal"
                className={`absolute w-auto object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] transition-all duration-200 ${
                  effectiveFullscreen
                    ? 'right-[2.5%] top-[3.5%] h-8 max-h-[10%] max-w-[18%] opacity-95 sm:h-10 lg:h-9 lg:max-h-[7%] lg:max-w-[12%]'
                    : 'right-[2.5%] top-[3.5%] h-5 max-h-[10%] max-w-[18%] opacity-90 sm:h-7'
                }`}
              />
            </div>
          )}

          {autoMutedNotice && muted && playing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const v = getActiveVideo();
                if (v) {
                  v.muted = false;
                  v.volume = volumeRef.current || 1;
                }
                applyMuteState(false);
                setAutoMutedNotice(false);
              }}
              className="absolute bottom-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-lg bg-black/80 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-white/25 backdrop-blur hover:bg-black cursor-pointer"
            >
              <VolumeX className="h-3.5 w-3.5 text-rose-400" />
              <span>Toca para activar sonido</span>
            </button>
          )}

          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between bg-gradient-to-b from-black/85 via-black/40 to-transparent transition-opacity duration-200 ${
              isLive ? 'p-2 sm:p-3' : 'p-2.5 sm:p-4'
            } ${effectiveFullscreen && playing && !showFsControls ? 'opacity-0' : 'opacity-100'}`}
          >
            <div
              className={`min-w-0 w-full ${
                channelLogo ? (effectiveFullscreen ? 'pr-24 sm:pr-32' : 'pr-16 sm:pr-24') : ''
              }`}
            >
              <div
                className={`flex flex-wrap items-center gap-1.5 text-zinc-300 ${
                  isLive ? 'text-[9px] sm:text-[11px]' : 'text-[11px] sm:text-xs'
                }`}
              >
                {isLive && (
                  <span className="inline-flex items-center gap-1 font-semibold text-rose-400 shrink-0">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                    EN VIVO
                  </span>
                )}
                {usingOfflineCopy && <span className="font-semibold text-emerald-400 shrink-0">Modo Offline</span>}
                {subtitle && <span className="truncate">{subtitle}</span>}
              </div>
              <h2
                className={`truncate font-display text-white ${
                  isLive
                    ? 'text-[11px] font-medium leading-tight sm:text-sm'
                    : 'text-xs font-semibold sm:text-lg'
                }`}
              >
                {title}
              </h2>
              {isLive && nextTitle && (
                <p className="mt-0.5 hidden truncate text-[10px] text-zinc-300/85 sm:block">
                  Sigue: {nextTitle}
                  {standbyBuffered ? ' · Listo sin cortes' : ''}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Native Controls */}
        <div
          className={
            effectiveFullscreen
              ? `absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-3 pt-8 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:px-5 ${
                  playing && !showFsControls && !errorMsg ? 'pointer-events-none opacity-0' : 'opacity-100'
                }`
              : 'w-full shrink-0 border-t border-white/10 bg-[#101017] px-2.5 py-2.5 sm:px-4'
          }
        >
          {!isLive && (
            <div className="mb-2 flex w-full min-w-0 items-center gap-2 sm:mb-2.5 sm:gap-3">
              <span className="font-mono-num w-10 shrink-0 text-right text-[11px] text-zinc-400">
                {formatTimeSeconds(currentTime)}
              </span>
              <div className="relative flex min-w-0 flex-1 items-center">
                <div className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-zinc-800">
                  <div className="h-full rounded-full bg-zinc-600" style={{ width: `${bufferedPct}%` }} />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration || 100}
                  step={0.5}
                  value={currentTime}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  aria-label="Progreso del video"
                  className="relative z-10 h-2 w-full min-w-0 cursor-pointer appearance-none rounded-full bg-transparent accent-rose-600"
                />
              </div>
              <span className="font-mono-num w-10 shrink-0 text-[11px] text-zinc-400">
                {formatTimeSeconds(duration)}
              </span>
            </div>
          )}

          <div className="flex w-full flex-wrap items-center justify-center gap-1.5 sm:justify-between sm:gap-2">
            <div className="flex items-center justify-center gap-1.5 sm:gap-2">
              {isLive && onPrevChannel && (
                <button
                  type="button"
                  onClick={onPrevChannel}
                  aria-label="Canal anterior"
                  className="inline-flex h-10 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span className="hidden sm:inline">CH-</span>
                </button>
              )}

              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pausar' : 'Reproducir'}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white hover:bg-rose-500 sm:h-11 sm:w-11 cursor-pointer"
              >
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>

              {isLive && onNextChannel && (
                <button
                  type="button"
                  onClick={onNextChannel}
                  aria-label="Siguiente canal"
                  className="inline-flex h-10 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <span className="hidden sm:inline">CH+</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              )}

              {isLive && onSyncLive && (
                <button
                  type="button"
                  onClick={onSyncLive}
                  aria-label="Sincronizar transmisión en vivo"
                  className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isBehindLive
                      ? 'border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                      : 'border-white/10 bg-white/5 text-emerald-400 hover:bg-white/10'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5 shrink-0" />
                  <span>{isBehindLive ? 'Sincronizar' : 'En vivo'}</span>
                </button>
              )}

              {!isLive && (
                <>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime - 10)}
                    aria-label="Retroceder 10 segundos"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(currentTime + 10)}
                    aria-label="Adelantar 10 segundos"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>
                  {onNextEpisode && (
                    <button
                      type="button"
                      onClick={onNextEpisode}
                      aria-label="Siguiente episodio"
                      className="inline-flex h-10 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-zinc-200 hover:bg-white/15 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Sig. Ep</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Activar sonido' : 'Silenciar'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 sm:hidden cursor-pointer"
              >
                {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <div className="hidden sm:flex items-center gap-1.5 pl-1">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted ? 'Activar sonido' : 'Silenciar'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 cursor-pointer"
                >
                  {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => changeVolume(Number(e.target.value))}
                  aria-label="Volumen"
                  className="h-1 w-20 cursor-pointer accent-rose-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
              {showQualitySelector && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowQualityMenu((v) => !v);
                    }}
                    aria-label="Calidad de video"
                    className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap shrink-0 sm:h-10 sm:px-2.5 cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 text-rose-400" />
                    <span className="font-mono-num">{activeQualityLabel}</span>
                  </button>

                  {showQualityMenu && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 z-30 min-w-[146px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-white/15 bg-[#12121a] p-1 shadow-2xl sm:left-auto sm:right-0 sm:translate-x-0"
                    >
                      {hasHlsQualities ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSelectHlsLevel(-1)}
                            className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs cursor-pointer ${
                              selectedHlsLevel === -1
                                ? 'bg-rose-600 text-white font-semibold'
                                : 'text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <span>Auto (Recomendado)</span>
                            {selectedHlsLevel === -1 && <Check className="h-3 w-3" />}
                          </button>
                          {hlsLevels.map((lvl) => (
                            <button
                              key={lvl.index}
                              type="button"
                              onClick={() => handleSelectHlsLevel(lvl.index)}
                              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs cursor-pointer ${
                                selectedHlsLevel === lvl.index
                                  ? 'bg-rose-600 text-white font-semibold'
                                  : 'text-zinc-200 hover:bg-white/10'
                              }`}
                            >
                              <span>{lvl.label}</span>
                              {selectedHlsLevel === lvl.index && <Check className="h-3 w-3" />}
                            </button>
                          ))}
                        </>
                      ) : (
                        qualities!.map((q, idx) => (
                          <button
                            key={`${q.label}-${idx}`}
                            type="button"
                            onClick={() => handleSelectMp4Quality(idx)}
                            className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs cursor-pointer ${
                              selectedMp4QualityIdx === idx
                                ? 'bg-rose-600 text-white font-semibold'
                                : 'text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            <span>{q.label}</span>
                            {selectedMp4QualityIdx === idx && <Check className="h-3 w-3" />}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}

              {!isLive && (
                <button
                  type="button"
                  onClick={cycleRate}
                  className="font-mono-num h-9 rounded-lg border border-white/10 px-2 text-xs font-medium text-zinc-300 hover:bg-white/10 whitespace-nowrap shrink-0 sm:h-10 sm:px-2.5 cursor-pointer"
                >
                  {playbackRate}x
                </button>
              )}

              {supportsOffline && epSlug && !isLive && (
                <button
                  type="button"
                  onClick={handleDownloadOffline}
                  disabled={downloadingOffline || offlineSaved}
                  aria-label="Guardar para modo offline"
                  className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:h-10 sm:gap-1.5 sm:px-3 cursor-pointer ${
                    offlineSaved
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  {offlineSaved ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Offline</span>
                    </>
                  ) : downloadingOffline ? (
                    <>
                      <Download className="h-3.5 w-3.5 animate-bounce" />
                      <span className="font-mono-num">
                        {downloadPct}% {downloadBytes > 0 ? `(${formatBytes(downloadBytes)})` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Offline</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleChromecast}
                aria-label="Transmitir por Chromecast"
                className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/5 text-xs font-medium text-zinc-200 hover:bg-white/10 whitespace-nowrap shrink-0 sm:h-10 sm:w-auto sm:px-3 cursor-pointer"
              >
                <Cast className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Chromecast</span>
              </button>

              <button
                type="button"
                onClick={togglePiP}
                aria-label="Imagen en imagen"
                className="hidden sm:flex h-10 w-10 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 cursor-pointer"
              >
                <PictureInPicture2 className="h-4 w-4" />
              </button>

              {effectiveFullscreen && isPortraitViewport && (
                <button
                  type="button"
                  onClick={() => setRotateInPortrait((v) => !v)}
                  aria-label="Rotar pantalla"
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-white/10 bg-white/10 px-2 text-xs font-medium text-zinc-200 hover:bg-white/20 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Rotar</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={effectiveFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 sm:h-10 sm:w-10 sm:border-transparent sm:bg-transparent cursor-pointer"
              >
                {effectiveFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {castNotice && (
            <p className="mt-2 break-words text-xs text-amber-400" role="status">
              {castNotice}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
