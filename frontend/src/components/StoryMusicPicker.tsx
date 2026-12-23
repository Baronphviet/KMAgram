import { Check, LoaderCircle, Music2, Pause, Play, Search, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';
import type { MusicTrack } from '../types';

export type StoryMusicDuration = 7 | 10 | 15;

export type SelectedStoryMusic = {
  track: MusicTrack;
  startSec: number;
  durationSec: StoryMusicDuration;
};

const QUICK_TAGS = ['V-Pop', 'Lofi', 'Chill', 'Sơn Tùng', 'Đen Vâu', 'US-UK'];
const DURATION_OPTIONS: StoryMusicDuration[] = [7, 10, 15];
const PREVIEW_TOTAL_SEC = 30;
const BAR_COUNT = 30;

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function buildWaveform(seedStr: string): number[] {
  let seed = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    seed ^= seedStr.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const norm = (Math.abs(seed) % 72) + 28; // 28..99%
    bars.push(norm);
  }
  return bars;
}

export function StoryMusicPicker({
  initial,
  onConfirm,
  onRemove,
  onClose,
}: {
  initial: SelectedStoryMusic | null;
  onConfirm: (selection: SelectedStoryMusic) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playMode, setPlayMode] = useState<'full' | 'clip'>('full');
  const [playheadSec, setPlayheadSec] = useState<number>(initial?.startSec || 0);
  const [selected, setSelected] = useState<SelectedStoryMusic | null>(
    initial
      ? {
          track: initial.track,
          startSec: initial.startSec,
          durationSec: ([7, 10, 15].includes(initial.durationSec) ? initial.durationSec : 15) as StoryMusicDuration,
        }
      : null,
  );
  const [actualTotalSec, setActualTotalSec] = useState<number>(PREVIEW_TOTAL_SEC);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeUrlRef = useRef<string>('');
  const playModeRef = useRef<'full' | 'clip'>('full');
  const selectedRef = useRef<SelectedStoryMusic | null>(selected);
  const waveRef = useRef<HTMLDivElement | null>(null);
  const draggingWaveRef = useRef(false);
  const seekTokenRef = useRef(0);

  playModeRef.current = playMode;
  selectedRef.current = selected;

  const stopPreview = useCallback(() => {
    seekTokenRef.current += 1;
    const audio = audioRef.current;
    if (audio) audio.pause();
    setPlayingId(null);
  }, []);

  useEffect(() => {
    return () => stopPreview();
  }, [stopPreview]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setTracks([]);
      setError('');
      setLoading(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const res = await api<MusicTrack[]>(
          `/stories/music/search?q=${encodeURIComponent(trimmed)}&country=VN&limit=12`,
        );
        if (active) setTracks(res);
      } catch (reason) {
        if (active) {
          setTracks([]);
          setError((reason as Error).message);
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const seekAndPlay = useCallback(
    (track: MusicTrack, startSec: number, mode: 'full' | 'clip') => {
      const audio = audioRef.current;
      if (!audio) return;
      const token = ++seekTokenRef.current;
      setPlayMode(mode);
      playModeRef.current = mode;
      setError('');

      const applySeekAndStart = () => {
        if (token !== seekTokenRef.current) return;
        const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : PREVIEW_TOTAL_SEC;
        if (mode === 'clip') setActualTotalSec(Math.round(duration));
        const clampedStart = Math.max(0, Math.min(startSec, Math.max(0, duration - 1)));
        try {
          audio.currentTime = clampedStart;
        } catch {
          // ignore transient seek error while loading
        }
        setPlayheadSec(clampedStart);
        audio
          .play()
          .then(() => {
            if (token === seekTokenRef.current) setPlayingId(track.track_id);
          })
          .catch(() => {
            if (token === seekTokenRef.current) {
              setError('Không thể phát đoạn nghe thử của bài hát này.');
              setPlayingId(null);
            }
          });
      };

      if (activeUrlRef.current === track.preview_url && audio.readyState >= 1) {
        applySeekAndStart();
        return;
      }

      audio.pause();
      activeUrlRef.current = track.preview_url;
      audio.src = track.preview_url;
      const onLoaded = () => applySeekAndStart();
      audio.addEventListener('loadedmetadata', onLoaded, { once: true });
      audio.load();
    },
    [],
  );

  const toggleListPlay = (track: MusicTrack) => {
    if (playingId === track.track_id && playMode === 'full') {
      stopPreview();
      return;
    }
    seekAndPlay(track, 0, 'full');
  };

  const toggleClipPlay = (sel: SelectedStoryMusic) => {
    if (playingId === sel.track.track_id && playMode === 'clip') {
      stopPreview();
      return;
    }
    seekAndPlay(sel.track, sel.startSec, 'clip');
  };

  const handleSelectTrack = (track: MusicTrack) => {
    const durationSec: StoryMusicDuration = selected?.durationSec || 15;
    const next: SelectedStoryMusic = {
      track,
      startSec: 0,
      durationSec,
    };
    setSelected(next);
    setActualTotalSec(PREVIEW_TOTAL_SEC);
    setPlayheadSec(0);
    seekAndPlay(track, 0, 'clip');
  };

  const updateStartSec = (rawStart: number, seekNow: boolean) => {
    const cur = selectedRef.current;
    if (!cur) return;
    const maxStart = Math.max(0, Math.floor(actualTotalSec - cur.durationSec));
    const nextStart = Math.max(0, Math.min(Math.round(rawStart), maxStart));
    const updated: SelectedStoryMusic = { ...cur, startSec: nextStart };
    setSelected(updated);
    setPlayheadSec(nextStart);
    if (seekNow) {
      seekAndPlay(updated.track, nextStart, 'clip');
    }
  };

  const startFromPointer = (clientX: number): number | null => {
    const el = waveRef.current;
    const cur = selectedRef.current;
    if (!el || !cur) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const centerSec = ratio * actualTotalSec - cur.durationSec / 2;
    const maxStart = Math.max(0, Math.floor(actualTotalSec - cur.durationSec));
    return Math.max(0, Math.min(Math.round(centerSec), maxStart));
  };

  const handleWavePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const targetStart = startFromPointer(event.clientX);
    if (targetStart === null) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingWaveRef.current = true;
    updateStartSec(targetStart, false);
  };

  const handleWavePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingWaveRef.current) return;
    const targetStart = startFromPointer(event.clientX);
    if (targetStart !== null) updateStartSec(targetStart, false);
  };

  const handleWavePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingWaveRef.current) return;
    draggingWaveRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const targetStart = startFromPointer(event.clientX);
    if (targetStart !== null) updateStartSec(targetStart, true);
  };

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    const cur = selectedRef.current;
    if (!audio) return;
    const t = audio.currentTime;
    setPlayheadSec(t);
    if (playModeRef.current === 'clip' && cur) {
      const endSec = Math.min(actualTotalSec, cur.startSec + cur.durationSec);
      if (t >= endSec - 0.05) {
        audio.currentTime = cur.startSec;
        setPlayheadSec(cur.startSec);
      }
    }
  };

  const waveform = useMemo(
    () => buildWaveform(selected?.track.track_id || 'default'),
    [selected?.track.track_id],
  );

  const maxStart = selected ? Math.max(0, Math.floor(actualTotalSec - selected.durationSec)) : 15;
  const clampedStart = selected ? Math.min(selected.startSec, maxStart) : 0;
  const windowLeftPct = selected ? (clampedStart / actualTotalSec) * 100 : 0;
  const windowWidthPct = selected ? (selected.durationSec / actualTotalSec) * 100 : 50;
  const playheadPct = Math.max(0, Math.min(100, (playheadSec / actualTotalSec) * 100));

  return (
    <div className="story-music-overlay" role="dialog" aria-modal="true" aria-label="Chọn nhạc từ iTunes">
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setActualTotalSec(Math.round(d));
        }}
        onEnded={() => {
          const cur = selectedRef.current;
          if (playModeRef.current === 'clip' && cur && audioRef.current) {
            audioRef.current.currentTime = cur.startSec;
            audioRef.current.play().catch(() => setPlayingId(null));
          } else {
            setPlayingId(null);
          }
        }}
        preload="auto"
      />
      <div className="story-music-panel">
        <header className="story-music-head">
          <div>
            <b><Music2 size={16} /> Thêm nhạc vào tin</b>
            <small>Chỉ áp dụng cho tin ảnh &amp; tin chữ · Chọn đoạn 7s / 10s / 15s (iTunes)</small>
          </div>
          <button type="button" className="icon-btn" onClick={() => { stopPreview(); onClose(); }} aria-label="Đóng">
            <X size={18} />
          </button>
        </header>

        <div className="story-music-search">
          <Search size={16} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tên bài hát, ca sĩ..."
            autoFocus
          />
          {query && (
            <button type="button" className="icon-btn" onClick={() => setQuery('')} aria-label="Xóa tìm kiếm">
              <X size={14} />
            </button>
          )}
        </div>

        <div className="story-music-tags">
          {QUICK_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              className={`story-tag-pill ${query === tag ? 'active' : ''}`}
              onClick={() => setQuery(tag)}
            >
              {tag}
            </button>
          ))}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}

        {selected && (
          <div className="story-music-trim">
            <div className="story-music-trim-top">
              {selected.track.artwork_url ? (
                <img src={selected.track.artwork_url} alt={selected.track.title} />
              ) : (
                <span className="story-music-art-fallback"><Music2 size={16} /></span>
              )}
              <div className="story-music-trim-meta">
                <b>{selected.track.title}</b>
                <small>{selected.track.artist}</small>
              </div>
              <button
                type="button"
                className="icon-btn danger"
                onClick={() => {
                  stopPreview();
                  setSelected(null);
                  onRemove();
                }}
                title="Gỡ nhạc"
                aria-label="Gỡ nhạc"
              >
                <Trash2 size={16} />
              </button>
            </div>

            <div className="story-wave-meta">
              <span>Đoạn đang chọn: <b>{formatSec(clampedStart)} – {formatSec(clampedStart + selected.durationSec)}</b></span>
              <small>/ {formatSec(actualTotalSec)}</small>
            </div>

            <div
              ref={waveRef}
              className="story-wave-scrubber"
              onPointerDown={handleWavePointerDown}
              onPointerMove={handleWavePointerMove}
              onPointerUp={handleWavePointerUp}
              onPointerCancel={handleWavePointerUp}
              role="slider"
              aria-label="Kéo để chọn đoạn nhạc"
              aria-valuemin={0}
              aria-valuemax={maxStart}
              aria-valuenow={clampedStart}
              tabIndex={0}
            >
              <div
                className="story-wave-window"
                style={{ left: `${windowLeftPct}%`, width: `${windowWidthPct}%` }}
              />
              {playingId === selected.track.track_id && playMode === 'clip' && (
                <div className="story-wave-playhead" style={{ left: `${playheadPct}%` }} />
              )}
              <div className="story-wave-bars">
                {waveform.map((h, i) => {
                  const barSec = (i / BAR_COUNT) * actualTotalSec;
                  const inside = barSec >= clampedStart && barSec < clampedStart + selected.durationSec;
                  return (
                    <span
                      key={i}
                      className={inside ? 'in-range' : ''}
                      style={{ height: `${h}%` }}
                    />
                  );
                })}
              </div>
            </div>

            <label className="story-trim-slider">
              <span>Vị trí bắt đầu: <b>{clampedStart}s</b></span>
              <input
                type="range"
                min={0}
                max={maxStart}
                step={1}
                value={clampedStart}
                onChange={(e) => updateStartSec(Number(e.target.value), false)}
                onPointerUp={(e) => updateStartSec(Number(e.currentTarget.value), true)}
                onKeyUp={(e) => updateStartSec(Number(e.currentTarget.value), true)}
              />
            </label>

            <div className="story-trim-durations">
              <span>Độ dài tin:</span>
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`story-tag-pill ${selected.durationSec === sec ? 'active' : ''}`}
                  onClick={() => {
                    const nextMax = Math.max(0, Math.floor(actualTotalSec - sec));
                    const nextStart = Math.min(selected.startSec, nextMax);
                    const updated: SelectedStoryMusic = {
                      ...selected,
                      durationSec: sec,
                      startSec: nextStart,
                    };
                    setSelected(updated);
                    seekAndPlay(updated.track, nextStart, 'clip');
                  }}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <div className="story-trim-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => toggleClipPlay(selected)}
              >
                {playingId === selected.track.track_id && playMode === 'clip' ? <Pause size={14} /> : <Play size={14} />}
                <span>{playingId === selected.track.track_id && playMode === 'clip' ? 'Dừng thử' : 'Nghe thử đoạn chọn'}</span>
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  stopPreview();
                  onConfirm({
                    track: selected.track,
                    startSec: clampedStart,
                    durationSec: selected.durationSec,
                  });
                }}
              >
                <Check size={14} /> Dùng đoạn này
              </button>
            </div>
          </div>
        )}

        <div className="story-music-results">
          {loading ? (
            <div className="story-music-empty"><LoaderCircle size={18} className="spin" /> Đang tìm nhạc...</div>
          ) : !query.trim() ? (
            <div className="story-music-empty">Nhập tên bài hát hoặc chọn gợi ý phía trên để tìm nhạc.</div>
          ) : tracks.length === 0 && !error ? (
            <div className="story-music-empty">Không tìm thấy bài hát phù hợp.</div>
          ) : (
            tracks.map((track) => {
              const isPlaying = playingId === track.track_id && playMode === 'full';
              const isChosen = selected?.track.track_id === track.track_id;
              return (
                <div key={track.track_id} className={`story-music-row ${isChosen ? 'selected' : ''}`}>
                  <button
                    type="button"
                    className="story-music-play"
                    onClick={() => toggleListPlay(track)}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Nghe thử'}
                  >
                    {track.artwork_url ? (
                      <img src={track.artwork_url} alt={track.title} />
                    ) : (
                      <Music2 size={16} />
                    )}
                    <span className="story-music-play-overlay">
                      {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="story-music-info"
                    onClick={() => handleSelectTrack(track)}
                  >
                    <b>{track.title}</b>
                    <small>{track.artist}</small>
                  </button>
                  <button
                    type="button"
                    className={`story-music-pick-btn ${isChosen ? 'chosen' : ''}`}
                    onClick={() => handleSelectTrack(track)}
                  >
                    {isChosen ? <Check size={14} /> : 'Chọn'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
