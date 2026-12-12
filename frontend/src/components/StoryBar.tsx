import { Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import type { Media, Story, StoryGroup } from '../types';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { StoryViewer } from './StoryViewer';

export function StoryBar() {
  const { user } = useAuth();
  const [groups, setGroups] = useState<StoryGroup[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const pickFile = (picked: File | null) => {
    if (!picked) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(picked);
    setPreviewUrl(URL.createObjectURL(picked));
    setCaption('');
    setError('');
    setComposeOpen(true);
  };

  const closeCompose = () => {
    if (busy) return;
    setComposeOpen(false);
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setCaption('');
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const publishStory = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await api<Media>('/media/upload', { method: 'POST', body: formData });
      await api<Story>('/stories', {
        method: 'POST',
        body: JSON.stringify({
          media_url: uploaded.url,
          mime_type: uploaded.mime_type,
          caption: caption.trim() || null,
        }),
      });
      await loadStories();
      setComposeOpen(false);
      setFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
      setCaption('');
      if (fileInputRef.current) fileInputRef.current.value = '';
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
            <div className="story-compose-preview">
              {file.type.startsWith('video/') ? (
                <video src={previewUrl} controls playsInline muted />
              ) : (
                <img src={previewUrl} alt="Xem trước tin" />
              )}
            </div>
            <input
              type="text"
              maxLength={300}
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder="Thêm chú thích cho tin (tùy chọn)..."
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
