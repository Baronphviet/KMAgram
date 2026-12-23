import { formatDistanceToNowStrict } from 'date-fns';
import { vi } from 'date-fns/locale';
import { AlertTriangle, Bookmark, ChevronLeft, ChevronRight, Heart, Languages, LoaderCircle, MessageCircle, MoreHorizontal, Pencil, Repeat2, Send, Shield, Trash2 } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import type { AITranslateResponse, Post } from '../types';
import { countWords, isLongPost, MAX_POST_CHARS, MAX_POST_WORDS } from '../utils/text';
import { resolveMediaUrl } from '../utils/urls';
import { playLikeSound, playRepostSound } from '../utils/sound';
import { Avatar } from './Avatar';
import { useConfirm } from './ConfirmDialog';
import { Dialog } from './Dialog';
import { FeedVideo } from './FeedVideo';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MediaDetailsDialog } from './MediaDetailsDialog';
import { MentionTextarea } from './MentionTextarea';
import { ModerationActions } from './ModerationActions';
import { RepliesPanel } from './RepliesPanel';
import { ReportDialog } from './ReportDialog';
import { extractFirstUrl, RichText } from './RichText';
import { SharePostDialog } from './SharePostDialog';
import { UserBadges } from './UserBadges';
import { UserListDialog } from './UserListDialog';

export function PostCard({
  initial,
  onDelete,
  onUpdate,
  defaultRepliesOpen = false,
  highlightReplyId = null,
}: {
  initial: Post;
  onDelete?: (id: string) => void;
  onUpdate?: (post: Post) => void;
  defaultRepliesOpen?: boolean;
  highlightReplyId?: string | null;
}) {
  const [post, setPost] = useState(initial);
  const [repliesOpen, setRepliesOpen] = useState(defaultRepliesOpen || Boolean(initial.is_deleted));
  const [expanded, setExpanded] = useState(false);
  const [liveUnavailable, setLiveUnavailable] = useState<'author' | 'moderator' | 'blocked' | null>(null);
  const [menu, setMenu] = useState(false);
  const { user } = useAuth();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [people, setPeople] = useState<'likes' | 'reposts' | null>(null);
  const [reporting, setReporting] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [mediaDetails, setMediaDetails] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [heartBurst, setHeartBurst] = useState(false);
  const [likePop, setLikePop] = useState(false);
  const [repostPop, setRepostPop] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translation, setTranslation] = useState<AITranslateResponse | null>(null);
  const [translationVisible, setTranslationVisible] = useState(false);
  const [translateError, setTranslateError] = useState('');
  const mediaGridRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastMediaTapRef = useRef(0);
  const burstTimerRef = useRef<number | null>(null);

  useEffect(() => { setPost(initial); }, [initial]);
  useEffect(() => {
    if (defaultRepliesOpen || initial.is_deleted) setRepliesOpen(true);
  }, [defaultRepliesOpen, initial.is_deleted]);
  useEffect(() => {
    const onDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ post_id?: string; deleted_by?: string }>).detail;
      if (!detail || detail.post_id !== post.id) return;
      const reason = detail.deleted_by === 'moderator' ? 'moderator' : 'author';
      setLiveUnavailable(reason);
      setPost((current) => ({ ...current, is_deleted: true, deleted_reason: reason, content: '', media: [] }));
    };
    const onBlocked = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; post_id?: string }>).detail;
      if (!detail || detail.post_id !== post.id) return;
      if (detail.type === 'post.blocked') setLiveUnavailable('blocked');
      else if (detail.type === 'post.unblocked') setLiveUnavailable((cur) => (cur === 'blocked' ? null : cur));
    };
    window.addEventListener('kma:post-deleted-live', onDeleted);
    window.addEventListener('kma:post-blocked-live', onBlocked);
    return () => {
      window.removeEventListener('kma:post-deleted-live', onDeleted);
      window.removeEventListener('kma:post-blocked-live', onBlocked);
    };
  }, [post.id]);
  const handlePostUnavailable = useCallback((reason: 'author' | 'moderator' | 'blocked') => {
    setLiveUnavailable(reason);
    if (reason !== 'blocked') {
      setPost((current) => ({ ...current, is_deleted: true, deleted_reason: reason, content: '', media: [] }));
    }
  }, []);
  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenu(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu]);
  useEffect(() => () => {
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
  }, []);

  const scrollSlide = (direction: -1 | 1) => {
    const grid = mediaGridRef.current;
    if (!grid) return;
    const next = Math.max(0, Math.min(post.media.length - 1, activeSlide + direction));
    grid.scrollTo({ left: next * grid.clientWidth, behavior: 'smooth' });
    setActiveSlide(next);
  };

  const removeFromView = () => {
    setRemoved(true);
    window.dispatchEvent(new CustomEvent('kma:post-deleted', { detail: post.id }));
    onDelete?.(post.id);
  };
  const draftWords = countWords(draft);
  const savePost = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !draft.trim() || draftWords > MAX_POST_WORDS) return;
    setBusy(true); setError('');
    try {
      const updated = await api<Post>(`/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify({ content: draft.trim() }) });
      setPost(updated);
      window.dispatchEvent(new CustomEvent('kma:post-updated', { detail: updated }));
      onUpdate?.(updated);
      setEditing(false); setTranslation(null); setTranslationVisible(false); setMessage('Đã lưu bài viết.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  const toggle = async (kind: 'likes' | 'reposts' | 'bookmarks', active: boolean) => {
    const previous = post;
    if (!active && kind === 'likes') {
      setLikePop(false);
      queueMicrotask(() => setLikePop(true));
      window.setTimeout(() => setLikePop(false), 450);
      playLikeSound();
    } else if (!active && kind === 'reposts') {
      setRepostPop(false);
      queueMicrotask(() => setRepostPop(true));
      window.setTimeout(() => setRepostPop(false), 450);
      playRepostSound();
    }
    setPost((current) => ({
      ...current,
      [kind === 'likes' ? 'liked' : kind === 'reposts' ? 'reposted' : 'bookmarked']: !active,
      ...(kind === 'likes' ? { likes_count: current.likes_count + (active ? -1 : 1) } : {}),
      ...(kind === 'reposts' ? { reposts_count: current.reposts_count + (active ? -1 : 1) } : {}),
    }));
    try { await api(`/posts/${post.id}/${kind}`, { method: active ? 'DELETE' : 'POST' }); }
    catch { setPost(previous); }
  };

  const triggerHeartBurst = () => {
    setHeartBurst(false);
    queueMicrotask(() => setHeartBurst(true));
    if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    burstTimerRef.current = window.setTimeout(() => setHeartBurst(false), 700);
    if (!post.liked) toggle('likes', false);
  };

  const handleMediaDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    triggerHeartBurst();
  };

  const handleImageTouchEnd = () => {
    const now = Date.now();
    if (now - lastMediaTapRef.current < 280) {
      lastMediaTapRef.current = 0;
      triggerHeartBurst();
    } else {
      lastMediaTapRef.current = now;
    }
  };

  const deletePost = async () => {
    if (busy) return;
    setMenu(false);
    const ok = await confirm({
      title: 'Xóa bài viết',
      message: 'Bạn có chắc muốn xóa bài viết này? Thao tác này không thể hoàn tác.',
      confirmLabel: 'Xóa bài viết',
      danger: true,
    });
    if (!ok) return;
    setBusy(true); setError('');
    try { await api(`/posts/${post.id}`, { method: 'DELETE' }); removeFromView(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  const handleTranslate = async () => {
    if (translation && translationVisible) {
      setTranslationVisible(false);
      return;
    }
    if (translation && translation.target_language === (user?.preferred_language || 'vi')) {
      setTranslationVisible(true);
      return;
    }
    if (translating) return;
    setTranslating(true);
    setTranslateError('');
    try {
      const res = await api<AITranslateResponse>(`/ai/posts/${post.id}/translate`, {
        method: 'POST',
        body: JSON.stringify({ target_language: user?.preferred_language || 'vi' }),
      });
      setTranslation(res);
      setTranslationVisible(true);
    } catch (reason) {
      setTranslateError((reason as Error).message);
    } finally {
      setTranslating(false);
    }
  };

  const ago = formatDistanceToNowStrict(new Date(post.created_at), { addSuffix: false, locale: vi });

  const isTextOnly = post.media.length === 0 && Boolean(post.content);
  const firstUrl = post.content ? extractFirstUrl(post.content) : null;
  const collapsible = !defaultRepliesOpen && isLongPost(post.content);
  const clamped = collapsible && !expanded;
  const contentBlock = post.content ? (
    <>
      {isTextOnly ? (
        <div className={`post-text-frame ${post.content.trim().length <= 60 ? 'is-short' : ''} ${collapsible ? 'is-long' : ''}`}>
          <p className={`post-content ${clamped ? 'clamped' : ''}`}><RichText text={post.content} /></p>
        </div>
      ) : (
        <p className={`post-content ${clamped ? 'clamped' : ''}`}><Link to={`/${post.author.username}`}>{post.author.username}</Link> <RichText text={post.content} /></p>
      )}
      {collapsible && (
        <button
          type="button"
          className="post-readmore-btn"
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Thu gọn' : `Xem thêm (${countWords(post.content).toLocaleString('vi-VN')} từ)`}
        </button>
      )}
      {firstUrl && <LinkPreviewCard url={firstUrl} />}
      <div className="post-translate-row">
        <button type="button" className="post-translate-btn" onClick={handleTranslate} disabled={translating}>
          {translating ? <LoaderCircle size={13} className="spin" /> : <Languages size={13} />}
          <span>{translating ? 'Đang dịch...' : translationVisible ? 'Ẩn bản dịch' : 'Dịch bài viết'}</span>
        </button>
        {translateError && <small className="form-error">{translateError}</small>}
      </div>
      {translationVisible && translation && (
        <div className="post-translation-box" role="status">
          <small>Bản dịch AI ({translation.target_language_label})</small>
          {translation.link_note && (
            <p className="translation-link-note">🔗 {translation.link_note}</p>
          )}
          <p><RichText text={translation.translated_content} /></p>
        </div>
      )}
    </>
  ) : null;

  if (removed) return <p className="action-feedback" role="status">Bài viết đã được gỡ khỏi giao diện.</p>;
  if (post.is_deleted || liveUnavailable) {
    const reason = liveUnavailable || (post.deleted_reason === 'moderator' ? 'moderator' : 'author');
    const tombstoneText =
      reason === 'moderator'
        ? 'Bài viết gốc đã bị quản trị viên gỡ bỏ.'
        : reason === 'blocked'
          ? 'Bài viết gốc hiện đang bị quản trị viên tạm ẩn.'
          : 'Bài viết gốc đã bị tác giả xóa.';
    return (
      <article className="post surface post-tombstone-card">
        <div className="post-body">
          <div className="post-tombstone-banner" role="status">
            <AlertTriangle size={18} />
            <span>{tombstoneText}</span>
            {onDelete && !defaultRepliesOpen && (
              <button type="button" className="secondary-btn" onClick={removeFromView}>
                Ẩn khỏi bảng tin
              </button>
            )}
          </div>
          {repliesOpen && (
            <RepliesPanel
              postId={post.id}
              authorUsername={post.author.username}
              highlightReplyId={highlightReplyId}
              isPostDeleted={true}
              deletedReason={reason}
              onPostUnavailable={handlePostUnavailable}
              onCountChange={(change) => setPost((current) => ({
                ...current,
                replies_count: Math.max(0, current.replies_count + change),
              }))}
            />
          )}
        </div>
      </article>
    );
  }
  return (
    <article className="post surface">
      <div className="post-body">
        <header className="post-meta">
          <Link to={`/${post.author.username}`} className="post-avatar"><Avatar user={post.author} size={34} /></Link>
          <Link to={`/${post.author.username}`} className="author">
            {post.author.username}
            <UserBadges user={post.author} compact />
          </Link>
          <span className="post-dot">·</span><Link className="muted post-permalink" to={`/posts/${post.id}`}><time dateTime={post.created_at}>{ago}</time></Link>
          {post.updated_at !== post.created_at && <small className="muted">đã sửa</small>}
          <div className="post-menu" ref={menuRef}>
            <button type="button" className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Tùy chọn bài viết" aria-expanded={menu}><MoreHorizontal size={19} /></button>
            {menu && (
              <div className="dropdown">
                {user?.id === post.author.id ? (
                  <><button type="button" onClick={() => { setDraft(post.content); setEditing(true); setMenu(false); setError(''); }}><Pencil size={16} />Chỉnh sửa</button><button type="button" className="danger" disabled={busy} onClick={deletePost}><Trash2 size={16} />Xóa</button></>
                ) : (
                  <button type="button" onClick={() => { setReporting(true); setMenu(false); }}>Báo cáo</button>
                )}
                {user?.role === 'admin' && <button type="button" onClick={() => { setModerating(true); setMenu(false); }}><Shield size={16} />Kiểm duyệt</button>}
                {post.media.length > 0 && <button type="button" onClick={() => { setMediaDetails(true); setMenu(false); }}>Thông tin tệp đính kèm</button>}
              </div>
            )}
          </div>
        </header>
        {isTextOnly && contentBlock}
        {post.media.length > 0 && (
          <div className="post-media-wrap" onDoubleClick={handleMediaDoubleClick}>
            <div
              ref={mediaGridRef}
              className={`post-media-grid ${post.media.length === 1 ? 'single' : ''}`}
              onScroll={(event) => {
                const grid = event.currentTarget;
                if (grid.clientWidth > 0) {
                  setActiveSlide(Math.round(grid.scrollLeft / grid.clientWidth));
                }
              }}
            >
              {post.media.map((media) => media.mime_type.startsWith('video/') ? (
                <FeedVideo
                  key={media.id}
                  src={media.url}
                  poster={media.thumbnail_url ? resolveMediaUrl(media.thumbnail_url) : undefined}
                  label={`Video của ${post.author.display_name}`}
                />
              ) : (
                <div key={media.id} className="post-image-frame" onTouchEnd={handleImageTouchEnd}>
                  <img className="post-media" src={resolveMediaUrl(media.url)} alt={`Bài viết của ${post.author.display_name}`} loading="lazy" />
                </div>
              ))}
            </div>
            {heartBurst && (
              <span className="heart-burst feed-heart-burst" aria-hidden="true">
                <Heart fill="currentColor" size={68} />
              </span>
            )}
            {post.media.length > 1 && (
              <>
                <span className="carousel-badge" aria-live="polite">{activeSlide + 1} / {post.media.length}</span>
                {activeSlide > 0 && (
                  <button type="button" className="carousel-nav prev" onClick={() => scrollSlide(-1)} aria-label="Ảnh trước">
                    <ChevronLeft size={18} />
                  </button>
                )}
                {activeSlide < post.media.length - 1 && (
                  <button type="button" className="carousel-nav next" onClick={() => scrollSlide(1)} aria-label="Ảnh tiếp theo">
                    <ChevronRight size={18} />
                  </button>
                )}
              </>
            )}
          </div>
        )}
        {post.media.length > 1 && (
          <div className="carousel-dots" aria-hidden="true">
            {post.media.map((media, index) => <span key={media.id} className={index === activeSlide ? 'active' : ''} />)}
          </div>
        )}
        <div className="post-actions">
          <button className={`${post.liked ? 'active-like' : ''} ${likePop ? 'like-pop' : ''}`} onClick={() => toggle('likes', post.liked)}>
            <Heart fill={post.liked ? 'currentColor' : 'none'} /><span>{post.likes_count || ''}</span>
          </button>
          <button
            className={repliesOpen ? 'comments-open' : ''}
            onClick={() => setRepliesOpen((open) => !open)}
            aria-expanded={repliesOpen}
            aria-label={repliesOpen ? 'Đóng bình luận' : 'Xem bình luận'}
          >
            <MessageCircle /><span>{post.replies_count || ''}</span>
          </button>
          <button className={`${post.reposted ? 'active-repost' : ''} ${repostPop ? 'repost-pop' : ''}`} onClick={() => toggle('reposts', post.reposted)}>
            <Repeat2 /><span>{post.reposts_count || ''}</span>
          </button>
          <button onClick={() => setSharing(true)} aria-label="Chia sẻ bài viết" title="Chia sẻ"><Send /></button>
          <button className={`bookmark-action ${post.bookmarked ? 'active-bookmark' : ''}`} onClick={() => toggle('bookmarks', post.bookmarked)}>
            <Bookmark fill={post.bookmarked ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="post-interaction-counts">
          <button className="post-likes text-btn" onClick={() => setPeople('likes')}>{post.likes_count.toLocaleString('vi-VN')} lượt thích</button>
          <button className="text-btn" onClick={() => setPeople('reposts')}>{post.reposts_count.toLocaleString('vi-VN')} lượt đăng lại</button>
        </div>
        {error && !editing && <p className="form-error action-feedback" role="alert">{error}</p>}
        {message && <p className="form-success action-feedback" role="status">{message}</p>}
        {!isTextOnly && contentBlock}
        {post.replies_count > 0 && !repliesOpen && (
          <button className="conversation-trigger" onClick={() => setRepliesOpen(true)}>
            Xem {post.replies_count} bình luận
          </button>
        )}
        {repliesOpen && (
          <RepliesPanel
            postId={post.id}
            authorUsername={post.author.username}
            highlightReplyId={highlightReplyId}
            isPostDeleted={Boolean(post.is_deleted)}
            deletedReason={post.deleted_reason}
            onPostUnavailable={handlePostUnavailable}
            onCountChange={(change) => setPost((current) => ({
              ...current,
              replies_count: Math.max(0, current.replies_count + change),
            }))}
          />
        )}
      </div>
      {sharing && <SharePostDialog post={post} onClose={() => setSharing(false)} />}
      {people && <UserListDialog key={people} title={people === 'likes' ? 'Người thích bài viết' : 'Người đăng lại bài viết'} path={`/posts/${post.id}/${people}`} onClose={() => setPeople(null)} />}
      {mediaDetails && <MediaDetailsDialog media={post.media} onClose={() => setMediaDetails(false)} />}
      {reporting && <ReportDialog target={{ post_id: post.id }} onClose={() => setReporting(false)} onReported={() => { setReporting(false); setMessage('Đã gửi báo cáo cho quản trị viên.'); }} />}
      {moderating && <Dialog title="Kiểm duyệt bài viết" onClose={() => setModerating(false)}><ModerationActions target={{ kind: 'posts', id: post.id }} onRemoved={() => { setModerating(false); removeFromView(); }} /></Dialog>}
      {editing && <Dialog title="Chỉnh sửa bài viết" onClose={() => setEditing(false)} busy={busy}><form className="feature-form" onSubmit={savePost}>
        <label>Nội dung
          <MentionTextarea
            autoFocus
            value={draft}
            onChange={setDraft}
            maxLength={MAX_POST_CHARS}
            rows={8}
            required
            disabled={busy}
            placeholder="Chỉnh sửa nội dung bài viết (tối đa 9.999 từ)... (gõ @ để nhắc bạn bè)"
          />
        </label>
        <small className={draftWords > MAX_POST_WORDS ? 'form-error' : ''}>
          {draftWords.toLocaleString('vi-VN')} / {MAX_POST_WORDS.toLocaleString('vi-VN')} từ
          {draftWords > MAX_POST_WORDS ? ' · Vượt quá giới hạn số từ!' : ' · Chỉnh sửa nội dung văn bản'}
        </small>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer><button type="button" className="secondary-btn" disabled={busy} onClick={() => setEditing(false)}>Hủy</button><button className="primary-btn" disabled={busy || !draft.trim() || draftWords > MAX_POST_WORDS}>{busy ? 'Đang lưu...' : 'Lưu thay đổi'}</button></footer>
      </form></Dialog>}
    </article>
  );
}
