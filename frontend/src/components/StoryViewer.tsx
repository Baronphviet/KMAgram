import { ChevronLeft, ChevronRight, Clapperboard, Eye, Heart, Music2, Pause, Play, Trash2, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import type { MusicTrack, StoryGroup, StoryViewer as StoryViewerItem } from '../types';
import { Avatar } from './Avatar';
import { useConfirm } from './ConfirmDialog';
import { UserBadges } from './UserBadges';
import { resolveMediaUrl } from '../utils/urls';

const DEFAULT_IMAGE_DURATION_MS = 5000;

export function StoryViewer({
  groups,
  initialGroupIndex,
  onClose,
  onViewed,
  onLikeChanged,
  onDeleted,
}: {
  groups: StoryGroup[];
  initialGroupIndex: number;
  onClose: () => void;
  onViewed: (storyId: string) => void;
  onLikeChanged?: (storyId: string, liked: boolean, likesCount: number) => void;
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
  const [muted, setMuted] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [refreshedPreviewUrl, setRefreshedPreviewUrl] = useState<string | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StoryViewerItem[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [heartBurst, setHeartBurst] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lookupTriedRef = useRef<Set<string>>(new Set());
  const burstTimerRef = useRef<number | null>(null);
  const loadedStoryAudioRef = useRef<string>('');

  const currentGroup = groups[groupIndex];
  const currentStory = currentGroup?.stories[storyIndex];
  const isAuthor = currentStory && user?.id === currentStory.author.id;
  const storyType = currentStory?.story_type || 'media';
  const isVideo = storyType === 'media' && Boolean(currentStory?.mime_type?.startsWith('video/'));
  const hasMusic = !isVideo && Boolean(currentStory?.music_preview_url);
  const activeAudioUrl = hasMusic ? refreshedPreviewUrl || currentStory?.music_preview_url || '' : '';
  const musicStartSec = Math.max(0, currentStory?.music_start_sec || 0);
  const musicDurationSec = Math.max(5, Math.min(30, currentStory?.music_duration_sec || 15));
  const slideDurationMs = hasMusic
    ? musicDurationSec * 1000
    : storyType === 'text' || storyType === 'post'
      ? 7000
      : DEFAULT_IMAGE_DURATION_MS;

  const [likedState, setLikedState] = useState<boolean>(Boolean(currentStory?.liked));
  const [likesCountState, setLikesCountState] = useState<number>(currentStory?.likes_count || 0);

  useEffect(() => {
    setLikedState(Boolean(currentStory?.liked));
    setLikesCountState(currentStory?.likes_count || 0);
  }, [currentStory?.id, currentStory?.liked, currentStory?.likes_count]);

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
    setRefreshedPreviewUrl(null);
    setAudioBlocked(false);
    api(`/stories/${currentStory.id}/view`, { method: 'POST' })
      .then(() => onViewed(currentStory.id))
      .catch(() => undefined);
  }, [currentStory?.id, onViewed]);

  // Properly wait for loadedmetadata before seeking audio.currentTime = musicStartSec
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentStory || !activeAudioUrl) {
      audio.pause();
      audio.removeAttribute('src');
      loadedStoryAudioRef.current = '';
      return;
    }

    const key = `${currentStory.id}|${activeAudioUrl}`;
    let cancelled = false;

    const startPlayback = () => {
      if (cancelled) return;
      audio.muted = muted;
      if (paused || viewersOpen || muted) {
        audio.pause();
        return;
      }
      audio
        .play()
        .then(() => {
          if (!cancelled) setAudioBlocked(false);
        })
        .catch(() => {
          if (!cancelled) {
            setMuted(true);
            setAudioBlocked(true);
          }
        });
    };

    const seekToStartAndPlay = () => {
      if (cancelled) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30;
      const safeStart = Math.max(0, Math.min(musicStartSec, Math.max(0, dur - 1)));
      try {
        audio.currentTime = safeStart;
      } catch {
        // ignore transient seek errors
      }
      startPlayback();
    };

    if (loadedStoryAudioRef.current !== key) {
      loadedStoryAudioRef.current = key;
      audio.pause();
      audio.src = activeAudioUrl;
      audio.addEventListener('loadedmetadata', seekToStartAndPlay, { once: true });
      audio.load();
    } else if (audio.readyState >= 1) {
      startPlayback();
    }

    return () => {
      cancelled = true;
      audio.removeEventListener('loadedmetadata', seekToStartAndPlay);
    };
  }, [activeAudioUrl, currentStory?.id, musicStartSec, muted, paused, viewersOpen]);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
      }
    };
  }, []);

  const handleAudioTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio || !hasMusic) return;
    const endSec = musicStartSec + musicDurationSec;
    if (audio.currentTime >= endSec - 0.05) {
      audio.currentTime = musicStartSec;
    }
  };

  const handleAudioError = () => {
    if (!currentStory?.music_track_id) return;
    if (lookupTriedRef.current.has(currentStory.id)) return;
    lookupTriedRef.current.add(currentStory.id);
    api<MusicTrack>(`/stories/music/lookup?track_id=${encodeURIComponent(currentStory.music_track_id)}`)
      .then((track) => {
        if (track?.preview_url) setRefreshedPreviewUrl(track.preview_url);
      })
      .catch(() => undefined);
  };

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
    const increment = (stepMs / slideDurationMs) * 100;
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
  }, [currentStory?.id, goNext, isVideo, paused, slideDurationMs, viewersOpen]);

  const toggleLike = async (forceLike = false) => {
    if (!currentStory || likeBusy) return;
    const nextLiked = forceLike ? true : !likedState;
    if (nextLiked === likedState && !forceLike) return;
    const prevLiked = likedState;
    const prevCount = likesCountState;
    const optimisticCount = Math.max(0, prevCount + (nextLiked === prevLiked ? 0 : nextLiked ? 1 : -1));

    if (nextLiked) {
      setHeartBurst(false);
      queueMicrotask(() => setHeartBurst(true));
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = window.setTimeout(() => setHeartBurst(false), 700);
    }

    setLikedState(nextLiked);
    setLikesCountState(optimisticCount);
    setLikeBusy(true);
    try {
      const res = await api<{ likes_count: number; liked: boolean }>(`/stories/${currentStory.id}/like`, {
        method: nextLiked ? 'POST' : 'DELETE',
      });
      setLikedState(res.liked);
      setLikesCountState(res.likes_count);
      onLikeChanged?.(currentStory.id, res.liked, res.likes_count);
    } catch {
      setLikedState(prevLiked);
      setLikesCountState(prevCount);
    } finally {
      setLikeBusy(false);
    }
  };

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

  const filterClass =
    currentStory.filter_css && currentStory.filter_css !== 'none'
      ? `story-filter-${currentStory.filter_css}`
      : '';
  const hasCaption = Boolean(currentStory.caption && currentStory.caption.trim());
  const hasStyledCaption =
    storyType === 'media' &&
    hasCaption &&
    (currentStory.caption_y != null || currentStory.caption_bg || currentStory.caption_color);
  const gradientClass = `story-bg-${currentStory.bg_gradient || 'sunset'}`;
  const sharedMedia = currentStory.shared_post?.media?.[0];

  return (
    <div className="story-viewer-backdrop" role="dialog" aria-modal="true" aria-label={`Tin của ${currentGroup.author.username}`}>
      <audio
        ref={audioRef}
        onTimeUpdate={handleAudioTimeUpdate}
        onError={handleAudioError}
        preload="auto"
      />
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
            {(isVideo || hasMusic) && (
              <button
                type="button"
                className={`story-ctrl-btn ${audioBlocked ? 'pulse-hint' : ''}`}
                onClick={() => {
                  setMuted((m) => !m);
                  setAudioBlocked(false);
                }}
                aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
                title={muted ? 'Bật tiếng' : 'Tắt tiếng'}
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

        {hasMusic && (
          <div className={`story-music-badge ${!paused && !muted && !viewersOpen ? 'playing' : ''}`}>
            <span className="story-music-disc">
              {currentStory.music_artwork_url ? (
                <img src={currentStory.music_artwork_url} alt={currentStory.music_title || 'Nhạc'} />
              ) : (
                <Music2 size={12} />
              )}
            </span>
            <div className="story-music-badge-text">
              <b>{currentStory.music_title || 'Âm thanh gốc'}</b>
              {currentStory.music_artist && (
                <small>{currentStory.music_artist} · {musicStartSec}s–{musicStartSec + musicDurationSec}s</small>
              )}
            </div>
            <span className="story-eq-bars" aria-hidden="true">
              <i /><i /><i />
            </span>
          </div>
        )}

        <div
          className={`story-media-wrap ${storyType !== 'media' ? gradientClass : ''}`}
          onDoubleClick={() => toggleLike(true)}
        >
          {storyType === 'text' ? (
            <div className="story-text-viewer-card">
              <p style={{ color: currentStory.caption_color || '#ffffff' }}>{currentStory.caption}</p>
            </div>
          ) : storyType === 'post' ? (
            <div className="story-shared-post-wrap">
              {currentStory.shared_post ? (
                <Link
                  to={`/posts/${currentStory.shared_post.id}`}
                  className="story-shared-post-card"
                  onClick={onClose}
                >
                  <div className="shared-post-head">
                    <Avatar user={currentStory.shared_post.author} size={28} />
                    <b>
                      @{currentStory.shared_post.author.username}
                      <UserBadges user={currentStory.shared_post.author} compact />
                    </b>
                  </div>
                  {sharedMedia && (
                    <div className="story-shared-post-media">
                      {sharedMedia.mime_type.startsWith('video/') ? (
                        <div className="shared-post-video-placeholder">
                          <Clapperboard size={20} />
                          <span>{currentStory.shared_post.is_short ? 'Short video' : 'Video'}</span>
                        </div>
                      ) : (
                        <img src={resolveMediaUrl(sharedMedia.url)} alt="Bài viết trên tin" />
                      )}
                    </div>
                  )}
                  {currentStory.shared_post.content && (
                    <p className="story-shared-post-excerpt">{currentStory.shared_post.content}</p>
                  )}
                  <small className="shared-post-cta">Xem bài viết gốc →</small>
                </Link>
              ) : (
                <div className="story-shared-post-unavailable">Bài viết gốc đã bị xóa hoặc không còn khả dụng.</div>
              )}
              {hasCaption && <p className="story-shared-post-note">{currentStory.caption}</p>}
            </div>
          ) : isVideo && currentStory.media_url ? (
            <video
              key={currentStory.id}
              className={filterClass}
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
          ) : currentStory.media_url ? (
            <img
              key={currentStory.id}
              className={filterClass}
              src={resolveMediaUrl(currentStory.media_url)}
              alt={currentStory.caption || 'Tin 24 giờ'}
            />
          ) : null}

          {hasStyledCaption && currentStory.caption && (
            <div
              className={`story-caption-sticker bg-${currentStory.caption_bg || 'dark'}`}
              style={{
                top: `${currentStory.caption_y ?? 78}%`,
                color: currentStory.caption_color || '#ffffff',
              }}
            >
              {currentStory.caption}
            </div>
          )}

          {heartBurst && (
            <span className="heart-burst story-heart-burst" aria-hidden="true">
              <Heart fill="#ef4444" color="#ef4444" size={76} />
            </span>
          )}

          <button type="button" className="story-tap-zone prev" onClick={goPrev} aria-label="Tin trước">
            <ChevronLeft size={24} />
          </button>
          <button type="button" className="story-tap-zone next" onClick={goNext} aria-label="Tin tiếp theo">
            <ChevronRight size={24} />
          </button>
        </div>

        <footer className="story-viewer-footer">
          <div className="story-footer-left">
            {storyType === 'media' && !hasStyledCaption && hasCaption && (
              <p className="story-caption">{currentStory.caption}</p>
            )}
            {isAuthor && (
              <button type="button" className="story-viewers-btn" onClick={openViewers}>
                <Eye size={16} />
                <span>{currentStory.views_count} lượt xem</span>
              </button>
            )}
          </div>
          <button
            type="button"
            className={`story-like-btn ${likedState ? 'liked' : ''}`}
            onClick={() => toggleLike(false)}
            aria-label={likedState ? 'Bỏ thả tim tin' : 'Thả tim tin'}
            title={likedState ? 'Bỏ tim' : 'Thả tim tin'}
          >
            <Heart size={22} fill={likedState ? '#ef4444' : 'none'} color={likedState ? '#ef4444' : '#ffffff'} />
            {likesCountState > 0 && <span>{likesCountState}</span>}
          </button>
        </footer>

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
                    {item.liked && (
                      <span className="story-viewer-liked-badge" title="Đã thả tim tin">
                        <Heart size={15} fill="#ef4444" color="#ef4444" />
                      </span>
                    )}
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
