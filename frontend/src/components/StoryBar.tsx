import { Music2, Palette, Plus, Sparkles, Type, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import type { Media, Story, StoryCaptionBg, StoryFilter, StoryGroup } from '../types';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { StoryMusicPicker } from './StoryMusicPicker';
import type { SelectedStoryMusic } from './StoryMusicPicker';
import { StoryViewer } from './StoryViewer';

const FILTER_OPTIONS: { id: StoryFilter; label: string }[] = [
  { id: 'none', label: 'Gốc' },
  { id: 'warm', label: 'Ấm' },
  { id: 'cool', label: 'Lạnh' },
  { id: 'mono', label: 'Đen trắng' },
  { id: 'vintage', label: 'Vintage' },
  { id: 'vivid', label: 'Rực rỡ' },
];

const COLOR_OPTIONS = ['#ffffff', '#111827', '#fde047', '#f472b6', '#38bdf8', '#4ade80'];

const BG_OPTIONS: { id: StoryCaptionBg; label: string }[] = [
  { id: 'dark', label: 'Nền tối' },
  { id: 'light', label: 'Nền sáng' },
  { id: 'gradient', label: 'Gradient' },
  { id: 'none', label: 'Trong suốt' },
];

export function StoryBar() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [captionColor, setCaptionColor] = useState('#ffffff');
  const [captionBg, setCaptionBg] = useState<StoryCaptionBg>('dark');
  const [captionY, setCaptionY] = useState(78);
  const [filterCss, setFilterCss] = useState<StoryFilter>('none');
  const [showStyleTools, setShowStyleTools] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [selectedMusic, setSelectedMusic] = useState<SelectedStoryMusic | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const loadStories = useCallback(async () => {
    try {
      const data = await api<StoryGroup[]>('/stories/feed');
      setGroups(data);
    } catch {
      // Keep UI quiet on background refresh failure
    }
  }, []);

  useEffect(() => {
    loadStories();
  }, [loadStories]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const ownGroupIndex = groups.findIndex((g) => g.author.id === user?.id);
  const ownGroup = ownGroupIndex >= 0 ? groups[ownGroupIndex] : null;
  const otherGroups = groups.filter((g) => g.author.id !== user?.id);

  const resetComposeState = () => {
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setCaption('');
    setCaptionColor('#ffffff');
    setCaptionBg('dark');
    setCaptionY(78);
    setFilterCss('none');
    setShowStyleTools(false);
    setShowFilters(false);
    setMusicOpen(false);
    setSelectedMusic(null);
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const pickFile = (picked: File | null) => {
    if (!picked) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
    setCaption('');
    setCaptionColor('#ffffff');
    setCaptionBg('dark');
    setCaptionY(78);
    setFilterCss('none');
    setShowStyleTools(false);
    setShowFilters(false);
    setMusicOpen(false);
    setSelectedMusic(null);
    setError('');
    setComposeOpen(true);
  };

  const closeCompose = () => {
    if (busy) return;
    setComposeOpen(false);
    resetComposeState();
  };

  const handleCaptionPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    draggingRef.current = true;
  };

  const handleCaptionPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (!rect.height) return;
    const pct = ((event.clientY - rect.top) / rect.height) * 100;
    setCaptionY(Math.round(Math.max(12, Math.min(88, pct))));
  };

  const handleCaptionPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) {
      draggingRef.current = false;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // ignore release errors
      }
    }
  };

  const publishStory = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await api<Media>('/media', { method: 'POST', body: formData });
      await api<Story>('/stories', {
        method: 'POST',
        body: JSON.stringify({
          media_url: uploaded.url,
          mime_type: uploaded.mime_type,
          caption: caption.trim() || null,
          caption_color: caption.trim() ? captionColor : null,
          caption_bg: caption.trim() ? captionBg : null,
          caption_y: caption.trim() ? captionY : null,
          filter_css: filterCss !== 'none' ? filterCss : null,
          ...(selectedMusic
            ? {
                music_track_id: selectedMusic.track.track_id,
                music_title: selectedMusic.track.title,
                music_artist: selectedMusic.track.artist,
                music_artwork_url: selectedMusic.track.artwork_url || null,
                music_preview_url: selectedMusic.track.preview_url,
                music_start_sec: selectedMusic.startSec,
                music_duration_sec: selectedMusic.durationSec,
              }
            : {}),
        }),
      });
      await loadStories();
      setComposeOpen(false);
      resetComposeState();
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStoryViewed = useCallback((storyId: string) => {
    setGroups((current) =>
      current.map((group) => {
        if (!group.stories.some((s) => s.id === storyId)) return group;
        const nextStories = group.stories.map((s) => (s.id === storyId ? { ...s, viewed: true } : s));
        return {
          ...group,
          stories: nextStories,
          has_unseen: nextStories.some((s) => !s.viewed),
        };
      }),
    );
  }, []);

  const handleStoryDeleted = useCallback((storyId: string) => {
    setGroups((current) =>
      current
        .map((group) => {
          const nextStories = group.stories.filter((s) => s.id !== storyId);
          return {
            ...group,
            stories: nextStories,
            has_unseen: nextStories.some((s) => !s.viewed),
          };
        })
        .filter((group) => group.stories.length > 0),
    );
    setViewerIndex(null);
  }, []);

  if (!user) return null;

  const filterClass = filterCss !== 'none' ? `story-filter-${filterCss}` : '';

  return (
    <>
      <div className="story-bar" aria-label="Tin 24 giờ">
        <div className="story-tile">
          <div className="story-own-wrap">
            <button
              type="button"
              className="story-tile-btn"
              onClick={() => {
                if (ownGroup && ownGroupIndex >= 0) setViewerIndex(ownGroupIndex);
                else fileInputRef.current?.click();
              }}
              aria-label={ownGroup ? 'Xem tin của bạn' : 'Đăng tin của bạn'}
            >
              <span className={`story-ring ${ownGroup ? (ownGroup.has_unseen ? 'unseen' : 'seen') : 'no-story'}`}>
                <Avatar user={user} size={62} />
              </span>
            </button>
            <button
              type="button"
              className="story-add-badge"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Thêm tin mới"
              title="Đăng tin mới"
            >
              <Plus size={14} />
            </button>
          </div>
          <small>Tin của bạn</small>
        </div>

        {otherGroups.map((group) => {
          const index = groups.findIndex((g) => g.author.id === group.author.id);
          return (
            <button
              type="button"
              key={group.author.id}
              className="story-tile story-tile-btn"
              onClick={() => setViewerIndex(index)}
            >
              <span className={`story-ring ${group.has_unseen ? 'unseen' : 'seen'}`}>
                <Avatar user={group.author} size={62} />
              </span>
              <small>{group.author.username}</small>
            </button>
          );
        })}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={(event) => pickFile(event.target.files?.[0] || null)}
        />
      </div>

      {composeOpen && file && (
        <Dialog title="Đăng tin 24 giờ" onClose={closeCompose} busy={busy}>
          <div className="story-compose">
            <div className="story-compose-toolbar">
              <button
                type="button"
                className={`story-tool-btn ${selectedMusic ? 'active' : ''}`}
                onClick={() => setMusicOpen(true)}
                disabled={busy}
              >
                <Music2 size={15} />
                <span>{selectedMusic ? 'Đổi nhạc' : 'Nhạc'}</span>
              </button>
              <button
                type="button"
                className={`story-tool-btn ${showStyleTools ? 'active' : ''}`}
                onClick={() => {
                  setShowStyleTools((v) => !v);
                  setShowFilters(false);
                }}
                disabled={busy}
              >
                <Type size={15} />
                <span>Kiểu chữ</span>
              </button>
              <button
                type="button"
                className={`story-tool-btn ${showFilters || filterCss !== 'none' ? 'active' : ''}`}
                onClick={() => {
                  setShowFilters((v) => !v);
                  setShowStyleTools(false);
                }}
                disabled={busy}
              >
                <Sparkles size={15} />
                <span>Bộ lọc</span>
              </button>
            </div>

            {showStyleTools && (
              <div className="story-style-panel">
                <div className="story-style-row">
                  <Palette size={14} />
                  {COLOR_OPTIONS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`story-color-dot ${captionColor === hex ? 'active' : ''}`}
                      style={{ backgroundColor: hex }}
                      onClick={() => setCaptionColor(hex)}
                      aria-label={`Màu chữ ${hex}`}
                    />
                  ))}
                </div>
                <div className="story-style-row">
                  {BG_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`story-tag-pill ${captionBg === opt.id ? 'active' : ''}`}
                      onClick={() => setCaptionBg(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showFilters && (
              <div className="story-filter-strip">
                {FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`story-tag-pill ${filterCss === opt.id ? 'active' : ''}`}
                    onClick={() => setFilterCss(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="story-compose-stage" ref={stageRef}>
              {file.type.startsWith('video/') ? (
                <video src={previewUrl} className={filterClass} controls playsInline muted />
              ) : (
                <img src={previewUrl} className={filterClass} alt="Xem trước tin" />
              )}

              {selectedMusic && (
                <div className="story-stage-music-pill">
                  <button
                    type="button"
                    className="story-stage-music-main"
                    onClick={() => setMusicOpen(true)}
                    title="Chỉnh đoạn nhạc"
                  >
                    {selectedMusic.track.artwork_url ? (
                      <img src={selectedMusic.track.artwork_url} alt={selectedMusic.track.title} />
                    ) : (
                      <Music2 size={14} />
                    )}
                    <span>
                      <b>{selectedMusic.track.title}</b>
                      <small>{selectedMusic.track.artist} · {selectedMusic.startSec}s–{selectedMusic.startSec + selectedMusic.durationSec}s</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="story-stage-music-remove"
                    onClick={() => setSelectedMusic(null)}
                    aria-label="Xóa nhạc"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {caption.trim() && (
                <div
                  className={`story-caption-sticker bg-${captionBg} draggable`}
                  style={{ top: `${captionY}%`, color: captionColor }}
                  onPointerDown={handleCaptionPointerDown}
                  onPointerMove={handleCaptionPointerMove}
                  onPointerUp={handleCaptionPointerUp}
                  onPointerCancel={handleCaptionPointerUp}
                  title="Kéo lên/xuống để đổi vị trí chữ"
                >
                  {caption}
                </div>
              )}
            </div>

            <input
              type="text"
              maxLength={300}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder="Thêm chú thích (kéo chữ trực tiếp trên ảnh để đổi vị trí)..."
              disabled={busy}
            />
            {error && <p className="form-error">{error}</p>}
            <div className="story-compose-actions">
              <button type="button" className="secondary-btn" onClick={closeCompose} disabled={busy}>
                Hủy
              </button>
              <button type="button" className="primary-btn" onClick={publishStory} disabled={busy}>
                {busy ? 'Đang đăng...' : 'Chia sẻ lên tin'}
              </button>
            </div>
          </div>

          {musicOpen && (
            <StoryMusicPicker
              initial={selectedMusic}
              onConfirm={(selection) => {
                setSelectedMusic(selection);
                setMusicOpen(false);
              }}
              onRemove={() => setSelectedMusic(null)}
              onClose={() => setMusicOpen(false)}
            />
          )}
        </Dialog>
      )}

      {viewerIndex !== null && groups[viewerIndex] && (
        <StoryViewer
          groups={groups}
          initialGroupIndex={viewerIndex}
          onClose={() => setViewerIndex(null)}
          onViewed={handleStoryViewed}
          onDeleted={handleStoryDeleted}
        />
      )}
    </>
  );
}
