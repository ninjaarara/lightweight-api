"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import Hls from "hls.js";
import { Check, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings, Volume2, VolumeX } from "lucide-react";

export type StreamingSubtitle = { url: string; language: string; label: string; format?: string; releases?: string[]; fps?: number | null; match?: string };
export type StreamingSource = {
  provider: string;
  type: string;
  url: string;
  quality?: string | null;
  qualities?: { label: string; resolution?: string | null }[];
  subtitles: StreamingSubtitle[];
  subtitles_status?: string;
};

type LevelOption = { index: number; label: string };

const SPEED_OPTIONS = [1, 1.25, 1.5, 2, 0.75] as const;

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function StreamingPlayer({ sources, onSourceChange }: { sources: StreamingSource[]; onSourceChange?: (url: string) => void }) {
  const [sourceUrl, setSourceUrl] = useState("");
  const [subtitleIndex, setSubtitleIndex] = useState("");
  const [level, setLevel] = useState("auto");
  const [levels, setLevels] = useState<LevelOption[]>([]);
  const [error, setError] = useState("");
  const [subtitleError, setSubtitleError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [seekBadge, setSeekBadge] = useState<{ side: "left" | "right"; label: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"main" | "source" | "quality" | "subtitle">("main");

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const seekBadgeTimerRef = useRef<number | null>(null);

  const source = sources.find((item) => item.url === sourceUrl) || sources[0];

  useEffect(() => {
    if (source) {
      if (!sourceUrl) setSourceUrl(source.url);
      onSourceChange?.(source.url);
    }
  }, [source, sourceUrl, onSourceChange]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (seekBadgeTimerRef.current !== null) window.clearTimeout(seekBadgeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setSettingsOpen(false);
        setSettingsTab("main");
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [settingsOpen]);

  useEffect(() => {
    const video = videoRef.current;
    if (!source || !video) return;
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setPlaybackRate(1);
    setControlsVisible(true);

    let hls: Hls | null = null;
    let recovered = false;
    if (source.type.toLowerCase() === "hls") {
      if (Hls.isSupported()) {
        hls = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
          setLevels(data.levels.map((item, index) => {
            const resolution = item.width && item.height ? `${item.width}x${item.height}` : "";
            const declared = source.qualities?.find((quality) => quality.resolution === resolution)?.label;
            const label = declared || (item.height ? `${item.height}p` : `Level ${index + 1}`);
            return { index, label: resolution ? `${label} (${resolution})` : label };
          }));
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
            recovered = true;
            hls?.recoverMediaError();
            return;
          }
          setError("Video gagal diputar. Coba pilih source lain.");
        });
        hls.loadSource(source.url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = source.url;
      } else {
        setError("Browser ini tidak mendukung pemutaran HLS.");
      }
    } else {
      video.src = source.url;
    }
    return () => {
      hls?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
  // Metadata may improve during background collection; only a media URL/type
  // change should restart playback.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.url, source?.type]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !source) return;
    for (let i = 0; i < video.textTracks.length; i++) {
      video.textTracks[i].mode = String(i) === subtitleIndex ? "showing" : "disabled";
    }
  }, [subtitleIndex, source]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    const video = videoRef.current;
    if (video && !video.paused) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2500);
    }
  }, []);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    setSettingsOpen(false);
    setSettingsTab("main");
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    revealControls();
  }

  function seekBy(delta: number, showBadge = false) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.currentTime)) return;
    let next = video.currentTime + delta;
    next = Math.max(0, Number.isFinite(video.duration) ? Math.min(video.duration, next) : next);
    video.currentTime = next;
    setCurrentTime(next);
    revealControls();
    if (showBadge) {
      setSeekBadge({
        side: delta < 0 ? "left" : "right",
        label: delta < 0 ? `${delta}s` : `+${delta}s`,
      });
      if (seekBadgeTimerRef.current !== null) window.clearTimeout(seekBadgeTimerRef.current);
      seekBadgeTimerRef.current = window.setTimeout(() => setSeekBadge(null), 650);
    }
  }

  function toggleMute() {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    revealControls();
  }

  function cycleRate() {
    const video = videoRef.current;
    if (!video) return;
    const idx = SPEED_OPTIONS.indexOf(playbackRate as (typeof SPEED_OPTIONS)[number]);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    video.playbackRate = next;
    setPlaybackRate(next);
    revealControls();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement === stageRef.current) {
      document.exitFullscreen().catch(() => {});
    } else {
      stageRef.current?.requestFullscreen().catch(() => {});
    }
    revealControls();
  }

  function selectSource(nextUrl: string) {
    setSourceUrl(nextUrl);
    setLevel("auto");
    setLevels([]);
    setSubtitleIndex("");
    setError("");
    setSubtitleError("");
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setBuffered(0);
    setPlaybackRate(1);
    setSettingsOpen(false);
    setSettingsTab("main");
  }

  function handleVideoDoubleClick(event: MouseEvent<HTMLVideoElement>) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      toggleFullscreen();
      return;
    }
    const ratio = (event.clientX - rect.left) / rect.width;
    if (ratio < 0.38) seekBy(-10, true);
    else if (ratio > 0.62) seekBy(10, true);
    else toggleFullscreen();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (event.key === " " || event.key === "k" || event.key === "K") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowLeft" || event.key === "j" || event.key === "J") {
      event.preventDefault();
      seekBy(-10, true);
    } else if (event.key === "ArrowRight" || event.key === "l" || event.key === "L") {
      event.preventDefault();
      seekBy(10, true);
    } else if (event.key === "m" || event.key === "M") {
      event.preventDefault();
      toggleMute();
    } else if (event.key === "f" || event.key === "F") {
      event.preventDefault();
      toggleFullscreen();
    } else if (event.key === "Escape" && settingsOpen) {
      event.preventDefault();
      setSettingsOpen(false);
      setSettingsTab("main");
    }
  }

  if (!source) return null;
  const subtitleCounts: Record<string, number> = {};
  const playedPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (buffered / duration) * 100) : 0;

  return (
    <div className="ref-video-wrap streaming-player" tabIndex={0} onKeyDown={handleKeyDown}>
      <div className="streaming-player-controls">
        <label>Source
          <select value={source.url} onChange={(event) => selectSource(event.target.value)}>
            {sources.map((item, index) => <option value={item.url} key={`${item.url}-${index}`}>{item.provider || `Source ${index + 1}`}</option>)}
          </select>
        </label>
        <label>Subtitle
          <select value={subtitleIndex} onChange={(event) => { setSubtitleError(""); setSubtitleIndex(event.target.value); }}>
            <option value="">Off</option>
            {source.subtitles.map((subtitle, index) => {
              const count = subtitleCounts[subtitle.language] = (subtitleCounts[subtitle.language] || 0) + 1;
              return <option value={String(index)} key={`${subtitle.url}-${index}`}>{subtitle.label || subtitle.language}{count > 1 ? ` (${count})` : ""}{subtitle.releases?.[0] ? ` — ${subtitle.releases[0]}` : ""}{subtitle.fps ? ` · ${subtitle.fps} FPS` : ""}{subtitle.match === "release_match" ? " · rilis cocok" : subtitle.match === "fps_match" ? " · FPS cocok" : subtitle.match === "fps_mismatch" ? " · FPS berbeda" : " · belum terverifikasi"}</option>;
            })}
          </select>
        </label>
        <label>Quality
          <select value={level} disabled={levels.length < 2} onChange={(event) => {
            const value = event.target.value;
            setLevel(value);
            if (hlsRef.current) hlsRef.current.currentLevel = value === "auto" ? -1 : Number(value);
          }}>
            <option value="auto">{levels.length < 2 && source.quality && source.quality !== "auto" ? source.quality : "Auto"}</option>
            {levels.length >= 2 && levels.map((item) => <option key={item.index} value={String(item.index)}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <div
        ref={stageRef}
        onMouseMove={revealControls}
        onMouseLeave={() => { if (playing && !settingsOpen) setControlsVisible(false); }}
        className={`streaming-video-stage${controlsVisible || !playing || settingsOpen ? " controls-visible" : ""}`}
      >
        <video
          key={source.url}
          ref={videoRef}
          className="streaming-video-el"
          playsInline
          crossOrigin="anonymous"
          onClick={togglePlay}
          onDoubleClick={handleVideoDoubleClick}
          onPlay={() => { setPlaying(true); revealControls(); }}
          onPause={() => { setPlaying(false); setControlsVisible(true); }}
          onEnded={() => { setPlaying(false); setControlsVisible(true); }}
          onTimeUpdate={() => { if (videoRef.current) setCurrentTime(videoRef.current.currentTime); }}
          onLoadedMetadata={() => {
            if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
              setDuration(videoRef.current.duration);
            }
          }}
          onDurationChange={() => {
            if (videoRef.current && Number.isFinite(videoRef.current.duration)) {
              setDuration(videoRef.current.duration);
            }
          }}
          onProgress={() => {
            const video = videoRef.current;
            if (!video) return;
            for (let i = video.buffered.length - 1; i >= 0; i--) {
              if (video.buffered.start(i) <= video.currentTime) {
                setBuffered(video.buffered.end(i));
                return;
              }
            }
          }}
          onVolumeChange={() => {
            if (!videoRef.current) return;
            setVolume(videoRef.current.volume);
            setMuted(videoRef.current.muted);
          }}
          onError={() => setError("Video gagal diputar. Coba pilih source lain.")}
        >
          {source.subtitles.map((subtitle, index) => <track key={`${subtitle.url}-${index}`} kind="subtitles" src={subtitle.url}
            srcLang={subtitle.language} label={`${subtitle.label || subtitle.language} ${index + 1}`}
            onError={() => { if (String(index) === subtitleIndex) setSubtitleError("Subtitle gagal dimuat. Coba versi subtitle lain."); }} />)}
        </video>

        {seekBadge && (
          <div className={`streaming-seek-toast ${seekBadge.side}`} aria-live="polite">
            {seekBadge.label}
          </div>
        )}

        {!playing && (
          <button
            type="button"
            className="streaming-center-play"
            onClick={togglePlay}
            aria-label="Play"
          >
            <Play size={26} fill="currentColor" />
          </button>
        )}

        <div className="streaming-controls-bar" onClick={(e) => e.stopPropagation()}>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step="any"
            value={currentTime}
            aria-label="Seek video"
            className="streaming-progress"
            style={{
              "--played": `${playedPct}%`,
              "--buffered": `${bufferedPct}%`,
            } as CSSProperties}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (videoRef.current && Number.isFinite(next)) {
                videoRef.current.currentTime = next;
                setCurrentTime(next);
                revealControls();
              }
            }}
          />
          <div className="streaming-controls-row">
            <div className="streaming-controls-group">
              <button
                type="button"
                className="streaming-ctrl-btn"
                onClick={togglePlay}
                aria-label={playing ? "Pause" : "Play"}
                title={playing ? "Pause (Space / K)" : "Play (Space / K)"}
              >
                {playing ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                type="button"
                className="streaming-ctrl-btn streaming-skip-btn"
                onClick={() => seekBy(-10, true)}
                aria-label="Rewind 10 seconds"
                title="Mundur 10 detik (← / J)"
              >
                <RotateCcw size={15} />
                <span>10</span>
              </button>
              <button
                type="button"
                className="streaming-ctrl-btn streaming-skip-btn"
                onClick={() => seekBy(10, true)}
                aria-label="Forward 10 seconds"
                title="Maju 10 detik (→ / L)"
              >
                <span>10</span>
                <RotateCw size={15} />
              </button>
              <button
                type="button"
                className="streaming-ctrl-btn"
                onClick={toggleMute}
                aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
                title="Mute / Unmute (M)"
              >
                {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                aria-label="Volume"
                className="streaming-volume"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (!videoRef.current || !Number.isFinite(next)) return;
                  videoRef.current.volume = next;
                  videoRef.current.muted = next === 0;
                  revealControls();
                }}
              />
              <span className="streaming-time">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <div className="streaming-controls-group">
              <button
                type="button"
                className="streaming-ctrl-btn streaming-speed-btn"
                onClick={cycleRate}
                aria-label="Playback speed"
                title="Kecepatan putar"
              >
                {playbackRate}x
              </button>
              <div className="streaming-settings-wrap" ref={settingsRef}>
                <button
                  type="button"
                  className={`streaming-ctrl-btn${settingsOpen ? " active" : ""}`}
                  onClick={() => {
                    setSettingsOpen((v) => !v);
                    setSettingsTab("main");
                    revealControls();
                  }}
                  aria-label="Player settings"
                  aria-expanded={settingsOpen}
                  title="Pengaturan (Source, Resolusi & Subtitle)"
                >
                  <Settings size={16} />
                </button>
                {settingsOpen && (
                  <div className="streaming-settings-menu" role="menu">
                    {settingsTab === "main" && (
                      <>
                        <button type="button" className="streaming-menu-row" onClick={() => setSettingsTab("source")}>
                          <span>Source</span>
                          <span className="streaming-menu-val">
                            {source.provider || `Source ${Math.max(1, sources.findIndex((i) => i.url === source.url) + 1)}`} ›
                          </span>
                        </button>
                        <button type="button" className="streaming-menu-row" onClick={() => setSettingsTab("quality")}>
                          <span>Quality</span>
                          <span className="streaming-menu-val">
                            {level === "auto"
                              ? (levels.length < 2 && source.quality && source.quality !== "auto" ? source.quality : "Auto")
                              : (levels.find((l) => String(l.index) === level)?.label ?? "Auto")} ›
                          </span>
                        </button>
                        <button type="button" className="streaming-menu-row" onClick={() => setSettingsTab("subtitle")}>
                          <span>Subtitle</span>
                          <span className="streaming-menu-val">
                            {subtitleIndex === ""
                              ? "Off"
                              : (source.subtitles[Number(subtitleIndex)]?.label || source.subtitles[Number(subtitleIndex)]?.language || "On")} ›
                          </span>
                        </button>
                      </>
                    )}
                    {settingsTab === "source" && (
                      <>
                        <button type="button" className="streaming-menu-back" onClick={() => setSettingsTab("main")}>
                          ‹ Source
                        </button>
                        {sources.map((item, index) => (
                          <button
                            key={`${item.url}-${index}`}
                            type="button"
                            className={`streaming-menu-opt${item.url === source.url ? " active" : ""}`}
                            onClick={() => selectSource(item.url)}
                          >
                            <span className="streaming-menu-sublabel">
                              {item.provider || `Source ${index + 1}`}
                              {item.quality && item.quality !== "auto" ? ` · ${item.quality}` : ""}
                            </span>
                            {item.url === source.url && <Check size={14} />}
                          </button>
                        ))}
                      </>
                    )}
                    {settingsTab === "quality" && (
                      <>
                        <button type="button" className="streaming-menu-back" onClick={() => setSettingsTab("main")}>
                          ‹ Quality
                        </button>
                        <button
                          type="button"
                          className={`streaming-menu-opt${level === "auto" ? " active" : ""}`}
                          onClick={() => {
                            setLevel("auto");
                            if (hlsRef.current) hlsRef.current.currentLevel = -1;
                            setSettingsOpen(false);
                            setSettingsTab("main");
                          }}
                        >
                          <span>{levels.length < 2 && source.quality && source.quality !== "auto" ? source.quality : "Auto"}</span>
                          {level === "auto" && <Check size={14} />}
                        </button>
                        {levels.length >= 2 && levels.map((item) => (
                          <button
                            key={item.index}
                            type="button"
                            className={`streaming-menu-opt${level === String(item.index) ? " active" : ""}`}
                            onClick={() => {
                              setLevel(String(item.index));
                              if (hlsRef.current) hlsRef.current.currentLevel = item.index;
                              setSettingsOpen(false);
                              setSettingsTab("main");
                            }}
                          >
                            <span>{item.label}</span>
                            {level === String(item.index) && <Check size={14} />}
                          </button>
                        ))}
                      </>
                    )}
                    {settingsTab === "subtitle" && (
                      <>
                        <button type="button" className="streaming-menu-back" onClick={() => setSettingsTab("main")}>
                          ‹ Subtitle
                        </button>
                        <button
                          type="button"
                          className={`streaming-menu-opt${subtitleIndex === "" ? " active" : ""}`}
                          onClick={() => {
                            setSubtitleError("");
                            setSubtitleIndex("");
                            setSettingsOpen(false);
                            setSettingsTab("main");
                          }}
                        >
                          <span>Off</span>
                          {subtitleIndex === "" && <Check size={14} />}
                        </button>
                        {source.subtitles.map((subtitle, index) => (
                          <button
                            key={`${subtitle.url}-${index}`}
                            type="button"
                            className={`streaming-menu-opt${subtitleIndex === String(index) ? " active" : ""}`}
                            onClick={() => {
                              setSubtitleError("");
                              setSubtitleIndex(String(index));
                              setSettingsOpen(false);
                              setSettingsTab("main");
                            }}
                          >
                            <span className="streaming-menu-sublabel">
                              {subtitle.label || subtitle.language}
                              {subtitle.releases?.[0] ? ` — ${subtitle.releases[0]}` : ""}
                            </span>
                            {subtitleIndex === String(index) && <Check size={14} />}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="streaming-ctrl-btn"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                title="Fullscreen (F)"
              >
                {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
              </button>
            </div>
          </div>
        </div>
      </div>
      {source.subtitles_status === "partial" && <p className="streaming-player-message">Sebagian layanan subtitle sedang tidak tersedia atau mencapai batas permintaan. Pilihan mungkin belum lengkap.</p>}
      {source.subtitles_status === "unavailable" && <p className="streaming-player-message">Layanan subtitle sedang tidak tersedia.</p>}
      {!source.subtitles.length && source.subtitles_status !== "unavailable" && <p className="streaming-player-message">Subtitle tidak tersedia untuk judul ini.</p>}
      {subtitleError && <p className="playground-error" role="alert">{subtitleError}</p>}
      {error && <p className="playground-error" role="alert">{error}</p>}
    </div>
  );
}
