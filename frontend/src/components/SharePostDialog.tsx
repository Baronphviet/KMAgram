import { Check, Copy, ExternalLink, LoaderCircle, Music2, Search, Send, Share2, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import type { Conversation, Page, Post, Story, StoryGradient, User, UserSummary } from '../types';
import { copyTextSafely, getPublicPostUrl, openExternalLink } from '../utils/urls';
import { Avatar } from './Avatar';
import { Dialog } from './Dialog';
import { STORY_GRADIENTS } from './StoryBar';
import { StoryMusicPicker } from './StoryMusicPicker';
import type { SelectedStoryMusic } from './StoryMusicPicker';
import { UserBadges } from './UserBadges';

type Props = {
  post: Post;
  onClose: () => void;
};

export function SharePostDialog({ post, onClose }: Props) {
  const { user: me } = useAuth();
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<UserSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<UserSummary[]>([]);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [dmError, setDmError] = useState('');
  const [sentConvId, setSentConvId] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [copied, setCopied] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [storyGradient, setStoryGradient] = useState<StoryGradient>('sunset');
  const [storyNote, setStoryNote] = useState('');
  const [storyMusic, setStoryMusic] = useState<SelectedStoryMusic | null>(null);
  const [storyMusicPicker, setStoryMusicPicker] = useState(false);
  const [storyBusy, setStoryBusy] = useState(false);
  const [storyError, setStoryError] = useState('');
  const [storyShared, setStoryShared] = useState(false);

  const shareUrl = getPublicPostUrl(post.id);
  const shareText = post.content
    ? `${post.author.username}: ${post.content.slice(0, 140)}`
    : `Xem bài viết của @${post.author.username} trên KMAgram`;

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const trimmed = query.trim();
        const isEligible = (u: UserSummary) =>
          u.id !== me?.id && !u.is_bot && (me?.role === 'admin' || u.role !== 'admin');

        if (trimmed) {
          const res = await api<Page<User>>(`/search/users?q=${encodeURIComponent(trimmed)}&limit=12`);
          if (active) setCandidates(res.items.filter(isEligible));
        } else {
          const [convs, suggested] = await Promise.all([
            api<Conversation[]>('/messages/conversations').catch(() => [] as Conversation[]),
            api<Page<User>>('/users/suggestions?limit=12').catch(() => ({
              items: [],
              total: 0,
              offset: 0,
              limit: 12,
            })),
          ]);
          const seen = new Set<string>();
          const merged: UserSummary[] = [];
          for (const conv of convs) {
            if (isEligible(conv.peer) && !seen.has(conv.peer.id)) {
              seen.add(conv.peer.id);
              merged.push(conv.peer);
            }
          }
          for (const person of suggested.items) {
            if (isEligible(person) && !seen.has(person.id)) {
              seen.add(person.id);
              merged.push(person);
            }
          }
          if (active) setCandidates(merged);
        }
      } catch {
        if (active) setCandidates([]);
      } finally {
        if (active) setLoading(false);
      }
    }, query.trim() ? 180 : 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, me?.id, me?.role]);

  const toggleRecipient = (person: UserSummary) => {
    setSentConvId(null);
    setDmError('');
    setSelected((prev) =>
      prev.some((item) => item.id === person.id)
        ? prev.filter((item) => item.id !== person.id)
        : prev.length >= 10
          ? prev
          : [...prev, person],
    );
  };

  const sendToMessages = async () => {
    if (!selected.length || sending) return;
    setSending(true);
    setDmError('');
    try {
      const res = await api<{ shared_count: number; conversations: Conversation[] }>('/messages/share-post', {
        method: 'POST',
        body: JSON.stringify({
          post_id: post.id,
          recipient_ids: selected.map((person) => person.id),
          note: note.trim(),
        }),
      });
      setSentCount(res.shared_count);
      setSentConvId(res.conversations[0]?.id || null);
      setSelected([]);
      setNote('');
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setDmError((reason as Error).message);
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async () => {
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSystemShare = async () => {
    if (navigator.share) {
      await navigator.share({ title: `Bài viết của @${post.author.username}`, text: shareText, url: shareUrl }).catch(() => null);
    }
  };

  const handleShareToStory = async () => {
    if (storyBusy) return;
    setStoryBusy(true);
    setStoryError('');
    try {
      await api<Story>('/stories', {
        method: 'POST',
        body: JSON.stringify({
          story_type: 'post',
          shared_post_id: post.id,
          bg_gradient: storyGradient,
          caption: storyNote.trim() || null,
          ...(storyMusic
            ? {
                music_track_id: storyMusic.track.track_id,
                music_title: storyMusic.track.title,
                music_artist: storyMusic.track.artist,
                music_artwork_url: storyMusic.track.artwork_url || null,
                music_preview_url: storyMusic.track.preview_url,
                music_start_sec: storyMusic.startSec,
                music_duration_sec: storyMusic.durationSec,
              }
            : {}),
        }),
      });
      setStoryShared(true);
      setStoryOpen(false);
      window.dispatchEvent(new Event('kma:story-created'));
    } catch (reason) {
      setStoryError((reason as Error).message);
    } finally {
      setStoryBusy(false);
    }
  };

  return (
    <Dialog title="Chia sẻ bài viết" onClose={onClose} busy={sending || storyBusy}>
      <div className="share-dialog">
        <section className="share-section">
          <div className="share-section-head">
            <p className="eyebrow">0. ĐĂNG LÊN TIN 24 GIỜ</p>
            <h3>Chia sẻ bài viết thành Tin</h3>
          </div>
          {storyShared ? (
            <div className="share-sent-banner" role="status">
              <span>Đã đăng bài viết lên Tin 24 giờ của bạn!</span>
            </div>
          ) : !storyOpen ? (
            <button
              type="button"
              className="secondary-btn share-send-btn"
              onClick={() => setStoryOpen(true)}
            >
              <Sparkles size={16} /> Đăng bài viết này lên Tin 24h
            </button>
          ) : (
            <div className="share-story-box">
              <div className="story-style-row">
                {STORY_GRADIENTS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`story-gradient-dot story-bg-${opt.id} ${storyGradient === opt.id ? 'active' : ''}`}
                    onClick={() => setStoryGradient(opt.id)}
                    title={opt.label}
                    aria-label={opt.label}
                  />
                ))}
                <button
                  type="button"
                  className={`story-tool-btn ${storyMusic ? 'active' : ''}`}
                  onClick={() => setStoryMusicPicker(true)}
                >
                  <Music2 size={14} />
                  <span>{storyMusic ? `${storyMusic.track.title} (${storyMusic.durationSec}s)` : 'Thêm nhạc'}</span>
                </button>
              </div>
              <input
                type="text"
                maxLength={200}
                value={storyNote}
                onChange={(e) => setStoryNote(e.target.value)}
                placeholder="Ghi chú thêm trên tin (không bắt buộc)..."
              />
              {storyError && <p className="form-error">{storyError}</p>}
              <div className="story-compose-actions">
                <button type="button" className="secondary-btn" onClick={() => setStoryOpen(false)} disabled={storyBusy}>
                  Hủy
                </button>
                <button type="button" className="primary-btn" onClick={handleShareToStory} disabled={storyBusy}>
                  {storyBusy ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
                  Chia sẻ lên Tin
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="share-section">
          <div className="share-section-head">
            <p className="eyebrow">1. TRONG HỆ SINH THÁI KMAGRAM</p>
            <h3>Gửi qua tin nhắn</h3>
          </div>

          <div className="search-box share-search">
            <Search size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm người nhận trong KMAgram..."
              autoFocus
            />
          </div>

          {selected.length > 0 && (
            <div className="share-selected-chips">
              {selected.map((person) => (
                <button
                  type="button"
                  key={person.id}
                  className="share-chip"
                  onClick={() => toggleRecipient(person)}
                >
                  @{person.username}
                  <X size={13} />
                </button>
              ))}
            </div>
          )}

          <div className="share-recipients-list">
            {loading ? (
              <div className="replies-loading"><LoaderCircle className="spin" size={16} /> Đang tải danh sách...</div>
            ) : candidates.length === 0 ? (
              <p className="story-viewers-empty">Không tìm thấy người nhận phù hợp.</p>
            ) : (
              candidates.map((person) => {
                const isPicked = selected.some((item) => item.id === person.id);
                return (
                  <button
                    type="button"
                    key={person.id}
                    className={`share-recipient-row ${isPicked ? 'selected' : ''}`}
                    onClick={() => toggleRecipient(person)}
                  >
                    <Avatar user={person} size={36} />
                    <div className="share-recipient-meta">
                      <b>
                        {person.display_name}
                        <UserBadges user={person} compact />
                      </b>
                      <small>@{person.username}</small>
                    </div>
                    <span className={`share-check ${isPicked ? 'active' : ''}`}>
                      {isPicked && <Check size={13} strokeWidth={3} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <textarea
            className="share-note-input"
            value={note}
            onChange={(event) => setNote(event.target.value.slice(0, 1000))}
            placeholder="Viết lời nhắn kèm theo (không bắt buộc)..."
            rows={2}
            disabled={sending}
          />

          {dmError && <p className="form-error" role="alert">{dmError}</p>}
          {sentCount > 0 && (
            <div className="share-sent-banner" role="status">
              <span>Đã gửi bài viết tới {sentCount} cuộc trò chuyện.</span>
              {sentConvId && (
                <Link to={`/messages/${sentConvId}`} onClick={onClose}>
                  Mở tin nhắn →
                </Link>
              )}
            </div>
          )}

          <button
            type="button"
            className="primary-btn share-send-btn"
            disabled={!selected.length || sending}
            onClick={sendToMessages}
          >
            {sending ? <LoaderCircle className="spin" size={16} /> : <Send size={16} />}
            {selected.length > 0 ? `Gửi tới ${selected.length} người nhận` : 'Chọn người nhận để gửi'}
          </button>
        </section>

        <section className="share-section share-external-section">
          <div className="share-section-head">
            <p className="eyebrow">2. CHIA SẺ RA NGOÀI</p>
            <h3>Nền tảng khác &amp; Liên kết</h3>
          </div>
          <div className="share-external-grid">
            <button type="button" className="secondary-btn" onClick={handleCopy}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied ? 'Đã sao chép' : 'Sao chép liên kết'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                openExternalLink(
                  `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
                )
              }
            >
              <ExternalLink size={15} /> Facebook
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                openExternalLink(
                  `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
                )
              }
            >
              <ExternalLink size={15} /> X (Twitter)
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                openExternalLink(
                  `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
                )
              }
            >
              <ExternalLink size={15} /> Telegram
            </button>
            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button type="button" className="secondary-btn" onClick={handleSystemShare}>
                <Share2 size={15} /> Chia sẻ khác
              </button>
            )}
          </div>
        </section>
      </div>
      {storyMusicPicker && (
        <StoryMusicPicker
          initial={storyMusic}
          onConfirm={(sel) => {
            setStoryMusic(sel);
            setStoryMusicPicker(false);
          }}
          onRemove={() => setStoryMusic(null)}
          onClose={() => setStoryMusicPicker(false)}
        />
      )}
    </Dialog>
  );
}
