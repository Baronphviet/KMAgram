import { ChevronLeft, ChevronRight, Eye, Pause, Play, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import type { StoryGroup, StoryViewer as StoryViewerItem } from '../types';
import { Avatar } from './Avatar';
import { useConfirm } from './ConfirmDialog';
import { UserBadges } from './UserBadges';
import { resolveMediaUrl } from '../utils/urls';

const IMAGE_DURATION_MS = 5000;

export function StoryViewer({
  groups,
  initialGroupIndex,
  onClose,
  onViewed,
  onDeleted,
}: {
  groups: StoryGroup[];
  initialGroupIndex: number;
  onClose: () => void;
  onViewed: (storyId: string) => void;
  onDeleted: (storyId: string) => void;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [groupIndex, setGroupIndex] = useState(initialGroupIndex);
  const [storyIndex, setStoryIndex] = useState(() => {
    const firstUnseen = groups[initialGroupIndex]?.stories.findIndex((s) => !s.viewed) ?? -1;
    return firstUnseen >= 0 ? firstUnseen : 0;
  });
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerItem[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);

  const currentGroup = groups[groupIndex];
  const currentStory = currentGroup?.stories[storyIndex];
  const isAuthor = currentStory && user?.id === currentStory.author.id;
  const isVideo = Boolean(currentStory?.mime_type.startsWith('video/'));

  const goNext = useCallback(() => {
    if (!currentGroup) {
      onClose();
      return;
    }
    if (storyIndex < currentGroup.stories.length - 1) {
      setStoryIndex((idx) => idx + 1);
      setProgress(0);
    } else if (groupIndex < groups.length - 1) {
      const nextGroupIdx = groupIndex + 1;
      const unseen = groups[nextGroupIdx]?.stories.findIndex((s) => !s.viewed) ?? -1;
      setGroupIndex(nextGroupIdx);
      setStoryIndex(unseen >= 0 ? unseen : 0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [currentGroup, groupIndex, groups, onClose, storyIndex]);

  const goPrev = useCallback(() => {
    if (storyIndex > 0) {
      setStoryIndex((idx) => idx - 1);
      setProgress(0);
    } else if (groupIndex > 0) {
      const prevIdx = groupIndex - 1;
      setGroupIndex(prevIdx);
      setStoryIndex(Math.max(0, groups[prevIdx].stories.length - 1));
      setProgress(0);
    }
  }, [groupIndex, groups, storyIndex]);

  useEffect(() => {
    if (!currentStory) return;
    setProgress(0);
    setViewersOpen(false);
    api(`/stories/${currentStory.id}/view`, { method: 'POST' })
      .then(() => onViewed(currentStory.id))
      .catch(() => undefined);
  }, [currentStory?.id, onViewed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'ArrowRight') goNext();
      else if (event.key === 'ArrowLeft') goPrev();
      else if (event.key === ' ') {
        event.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, onClose]);

  useEffect(() => {
    if (!currentStory || isVideo || paused || viewersOpen) return;
    const stepMs = 50;
    const increment = (stepMs / IMAGE_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev + increment >= 100) {
          window.clearInterval(timer);
          queueMicrotask(goNext);
          return 100;
        }
        return prev + increment;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [currentStory?.id, goNext, isVideo, paused, viewersOpen]);

  const openViewers = async () => {
    if (!currentStory || !isAuthor) return;
    setPaused(true);
    setViewersOpen(true);
    setViewersLoading(true);
    try {
      const data = await api<StoryViewerItem[]>(`/stories/${currentStory.id}/viewers`);
      setViewers(data);
    } catch {
      setViewers([]);
    } finally {
      setViewersLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!currentStory) return;
    setPaused(true);
    const ok = await confirm({
      title: 'Xóa tin',
      message: 'Bạn có chắc muốn xóa tin này?',
      confirmLabel: 'Xóa tin',
      danger: true,
    });
    if (!ok) {
      setPaused(false);
      return;
    }
    try {
      await api(`/stories/${currentStory.id}`, { method: 'DELETE' });
      onDeleted(currentStory.id);
    } catch {
      setPaused(false);
    }
  };

  if (!currentGroup || !currentStory) return null;

  return (
    <div className="story-viewer-backdrop" role="dialog" aria-modal="true" aria-label={`Tin của ${currentGroup.author.username}`}>
      <div className="story-viewer-stage">
        <div className="story-progress-bars">
          {currentGroup.stories.map((item, index) => (
            <span key={item.id} className="story-progress-track">
              <i
                style={{
                  width: index < storyIndex ? '100%' : index === storyIndex ? `${progress}%` : '0%',
                }}
              />
            </span>
          ))}
        </div>

        <header className="story-viewer-header">
          <Link to={`/${currentGroup.author.username}`} className="story-viewer-author" onClick={onClose}>
            <Avatar user={currentGroup.author} size={36} />
            <div>
              <b>{currentGroup.author.username}<UserBadges user={currentGroup.author} compact /></b>
              <small>{formatRelative(currentStory.created_at)}</small>
            </div>
          </Link>
          <div className="story-viewer-controls">
            {isVideo && (
              <button
                type="button"
                className="story-ctrl-btn"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            )}
            <button
              type="button"
              className="story-ctrl-btn"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? 'Tiếp tục' : 'Tạm dừng'}
            >
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </button>
            {isAuthor && (
              <button
                type="button"
                className="story-ctrl-btn"
                onClick={handleDelete}
                aria-label="Xóa tin"
                title="Xóa tin"
              >
                <Trash2 size={18} />
              </button>
            )}
            <button type="button" className="story-ctrl-btn" onClick={onClose} aria-label="Đóng">
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="story-media-wrap">
          {isVideo ? (
            <video
              key={currentStory.id}
              src={resolveMediaUrl(currentStory.media_url)}
              autoPlay
              playsInline
              muted={muted}
              onTimeUpdate={(event) => {
                const video = event.currentTarget;
                if (video.duration > 0) {
                  setProgress(Math.min(100, (video.currentTime / video.duration) * 100));
                }
              }}
              onEnded={goNext}
              ref={(el) => {
                if (!el) return;
                if (paused || viewersOpen) el.pause();
                else el.play().catch(() => undefined);
              }}
            />
          ) : (
            <img key={currentStory.id} src={resolveMediaUrl(currentStory.media_url)} alt={currentStory.caption || 'Tin 24 giờ'} />
          )}

          <button type="button" className="story-tap-zone prev" onClick={goPrev} aria-label="Tin trước">
            <ChevronLeft size={24} />
          </button>
          <button type="button" className="story-tap-zone next" onClick={goNext} aria-label="Tin tiếp theo">
            <ChevronRight size={24} />
          </button>
        </div>

        {(currentStory.caption || isAuthor) && (
          <footer className="story-viewer-footer">
            {currentStory.caption && <p className="story-caption">{currentStory.caption}</p>}
            {isAuthor && (
              <button type="button" className="story-viewers-btn" onClick={openViewers}>
                <Eye size={16} />
                <span>{currentStory.views_count} lượt xem</span>
              </button>
            )}
          </footer>
        )}

        {viewersOpen && (
          <div className="story-viewers-drawer">
            <div className="story-viewers-head">
              <b>Người đã xem ({viewers.length})</b>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setViewersOpen(false);
                  setPaused(false);
                }}
                aria-label="Đóng danh sách lượt xem"
              >
                <X size={18} />
              </button>
            </div>
            {viewersLoading ? (
              <p className="story-viewers-empty">Đang tải...</p>
            ) : viewers.length === 0 ? (
              <p className="story-viewers-empty">Chưa có ai xem tin này.</p>
            ) : (
              <div className="story-viewers-list">
                {viewers.map((item) => (
                  <Link
                    to={`/${item.viewer.username}`}
                    key={item.viewer.id}
                    className="story-viewer-row"
                    onClick={onClose}
                  >
                    <Avatar user={item.viewer} size={36} />
                    <div>
                      <b>{item.viewer.display_name}</b>
                      <small>@{item.viewer.username}</small>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function formatRelative(value: string): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHours = Math.floor(diffMin / 60);
  return `${diffHours} giờ trước`;
}
