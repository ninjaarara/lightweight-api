"use client";

import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";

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

export function StreamingPlayer({ sources, onSourceChange }: { sources: StreamingSource[]; onSourceChange?: (url: string) => void }) {
  const [sourceUrl, setSourceUrl] = useState("");
  const [subtitleIndex, setSubtitleIndex] = useState("");
  const [level, setLevel] = useState("auto");
  const [levels, setLevels] = useState<LevelOption[]>([]);
  const [error, setError] = useState("");
  const [subtitleError, setSubtitleError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const source = sources.find((item) => item.url === sourceUrl) || sources[0];
  useEffect(() => {
    if (source) {
      if (!sourceUrl) setSourceUrl(source.url);
      onSourceChange?.(source.url);
    }
  }, [source, sourceUrl, onSourceChange]);

  useEffect(() => {
    const video = videoRef.current;
    if (!source || !video) return;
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

  if (!source) return null;
  const subtitleCounts: Record<string, number> = {};
  return (
    <div className="ref-video-wrap streaming-player">
      <div className="streaming-player-controls">
        <label>Source
          <select value={source.url} onChange={(event) => {
            setSourceUrl(event.target.value);
            setLevel("auto");
            setLevels([]);
            setSubtitleIndex("");
            setError("");
            setSubtitleError("");
          }}>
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
      <video key={source.url} ref={videoRef} controls playsInline crossOrigin="anonymous"
        onError={() => setError("Video gagal diputar. Coba pilih source lain.")}
        style={{ width: "100%", maxHeight: "420px", borderRadius: "8px" }}>
        {source.subtitles.map((subtitle, index) => <track key={`${subtitle.url}-${index}`} kind="subtitles" src={subtitle.url}
          srcLang={subtitle.language} label={`${subtitle.label || subtitle.language} ${index + 1}`}
          onError={() => { if (String(index) === subtitleIndex) setSubtitleError("Subtitle gagal dimuat. Coba versi subtitle lain."); }} />)}
      </video>
      {source.subtitles_status === "partial" && <p className="streaming-player-message">Sebagian layanan subtitle sedang tidak tersedia atau mencapai batas permintaan. Pilihan mungkin belum lengkap.</p>}
      {source.subtitles_status === "unavailable" && <p className="streaming-player-message">Layanan subtitle sedang tidak tersedia.</p>}
      {!source.subtitles.length && source.subtitles_status !== "unavailable" && <p className="streaming-player-message">Subtitle tidak tersedia untuk judul ini.</p>}
      {subtitleError && <p className="playground-error" role="alert">{subtitleError}</p>}
      {error && <p className="playground-error" role="alert">{error}</p>}
    </div>
  );
}
