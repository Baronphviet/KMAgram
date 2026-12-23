import { Check, LoaderCircle, Music2, Pause, Play, Search, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { MusicTrack } from '../types';

export type SelectedStoryMusic = {
  track: MusicTrack;
  startSec: number;
  durationSec: number;
};

const QUICK_TAGS = ['V-Pop', 'Lofi', 'Chill', 'Sơn Tùng', 'Đen Vâu', 'US-UK'];
const DURATION_OPTIONS = [10, 15, 20, 30];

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
  const [selected, setSelected] = useState<SelectedStoryMusic | null>(initial);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const clipTimerRef = useRef<number | null>(null);

  const stopPreview = () => {
    if (clipTimerRef.current) {
      window.clearTimeout(clipTimerRef.current);
      clipTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => stopPreview();
  }, []);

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

  const togglePlay = (track: MusicTrack, startSec = 0, durationSec = 30) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playingId === track.track_id) {
      stopPreview();
      return;
    }
    stopPreview();
    audio.src = track.preview_url;
    audio.currentTime = startSec;
    audio
      .play()
      .then(() => {
        setPlayingId(track.track_id);
        if (durationSec < 30) {
          clipTimerRef.current = window.setTimeout(stopPreview, durationSec * 1000);
        }
      })
      .catch(() => {
        setError('Không thể phát đoạn nghe thử của bài hát này.');
        setPlayingId(null);
      });
  };

  const handleSelectTrack = (track: MusicTrack) => {
    const next: SelectedStoryMusic = {
      track,
      startSec: 0,
      durationSec: selected?.durationSec || 15,
    };
    setSelected(next);
    togglePlay(track, 0, next.durationSec);
  };

  const maxStart = Math.max(0, 30 - (selected?.durationSec || 15));

  return (
    <div className="story-music-overlay" role="dialog" aria-modal="true" aria-label="Chọn nhạc từ iTunes">
      <audio ref={audioRef} onEnded={stopPreview} preload="none" />
      <div className="story-music-panel">
        <header className="story-music-head">
          <div>
            <b><Music2 size={16} /> Thêm nhạc vào tin</b>
            <small>Nguồn nghe thử 30s từ iTunes Search API</small>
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

            <label className="story-trim-slider">
              <span>Bắt đầu từ: <b>{selected.startSec}s</b> / 30s</span>
              <input
                type="range"
                min={0}
                max={Math.min(25, maxStart)}
                value={Math.min(selected.startSec, Math.min(25, maxStart))}
                onChange={(e) => {
                  const startSec = Number(e.target.value);
                  setSelected({ ...selected, startSec });
                }}
              />
            </label>

            <div className="story-trim-durations">
              <span>Thời lượng tin ảnh:</span>
              {DURATION_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`story-tag-pill ${selected.durationSec === sec ? 'active' : ''}`}
                  onClick={() => {
                    const nextMax = Math.max(0, Math.min(25, 30 - sec));
                    setSelected({
                      ...selected,
                      durationSec: sec,
                      startSec: Math.min(selected.startSec, nextMax),
                    });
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
                onClick={() => togglePlay(selected.track, selected.startSec, selected.durationSec)}
              >
                {playingId === selected.track.track_id ? <Pause size={14} /> : <Play size={14} />}
                <span>{playingId === selected.track.track_id ? 'Dừng thử' : 'Nghe thử đoạn chọn'}</span>
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  stopPreview();
                  onConfirm(selected);
                }}
              >
                <Check size={14} /> Dùng bài này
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
              const isPlaying = playingId === track.track_id;
              const isChosen = selected?.track.track_id === track.track_id;
              return (
                <div key={track.track_id} className={`story-music-row ${isChosen ? 'selected' : ''}`}>
                  <button
                    type="button"
                    className="story-music-play"
                    onClick={() => togglePlay(track)}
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
