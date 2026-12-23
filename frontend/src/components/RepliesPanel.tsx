import { formatDistanceToNowStrict } from 'date-fns';
import { vi } from 'date-fns/locale';
import { AlertTriangle, Check, Copy, CornerDownRight, Heart, LoaderCircle, Pencil, Send, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../App';
import type { Page, Reply } from '../types';
import { openKmaiChat } from '../utils/kmai';
import { Avatar } from './Avatar';
import { useConfirm } from './ConfirmDialog';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MentionTextarea } from './MentionTextarea';
import { extractFirstUrl, RichText } from './RichText';
import { UserBadges } from './UserBadges';

type Props = {
  postId: string;
  authorUsername: string;
  highlightReplyId?: string | null;
  isPostDeleted?: boolean;
  deletedReason?: 'author' | 'moderator' | string | null;
  onPostUnavailable?: (reason: 'author' | 'moderator' | 'blocked') => void;
  onCountChange: (change: number) => void;
};

export function RepliesPanel({
  postId,
  authorUsername,
  highlightReplyId,
  isPostDeleted = false,
  deletedReason = null,
  onPostUnavailable,
  onCountChange,
}: Props) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [replies, setReplies] = useState<Reply[]>([]);
  const [content, setContent] = useState('');
  const [replyingTo, setReplyingTo] = useState<Reply | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [kmaiWaiting, setKmaiWaiting] = useState(false);
  const [kmaiStatusText, setKmaiStatusText] = useState('');
  const [kmaiSlowMode, setKmaiSlowMode] = useState(false);
  const [error, setError] = useState('');
  const [threadClosedReason, setThreadClosedReason] = useState<'author' | 'moderator' | 'blocked' | null>(
    isPostDeleted ? (deletedReason === 'moderator' ? 'moderator' : 'author') : null,
  );
  const [parentDeletedNotice, setParentDeletedNotice] = useState('');
  const [copiedDraft, setCopiedDraft] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const replyRefs = useRef<Map<string, HTMLElement>>(new Map());
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isPostDeleted) {
      setThreadClosedReason(deletedReason === 'moderator' ? 'moderator' : 'author');
    }
  }, [isPostDeleted, deletedReason]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('kma:ws-send', { detail: { type: 'post.subscribe', post_id: postId } }));
    return () => {
      window.dispatchEvent(new CustomEvent('kma:ws-send', { detail: { type: 'post.unsubscribe', post_id: postId } }));
    };
  }, [postId]);

  useEffect(() => {
    let active = true;
    api<Page<Reply>>(`/posts/${postId}/replies?limit=100`)
      .then((data) => active && setReplies(data.items))
      .catch((reason) => active && setError((reason as Error).message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [postId]);

  useEffect(() => {
    if (!highlightReplyId || loading) return;
    const el = replyRefs.current.get(highlightReplyId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightReplyId, loading, replies.length]);

  useEffect(() => {
    const onLiveReply = (event: Event) => {
      const detail = (event as CustomEvent<{ post_id: string; reply: Reply }>).detail;
      if (!detail || detail.post_id !== postId || !detail.reply) return;
      setReplies((current) => {
        if (current.some((item) => item.id === detail.reply.id)) return current;
        onCountChange(1);
        return [...current, detail.reply];
      });
      if (detail.reply.author?.is_bot || detail.reply.author?.username?.toLowerCase() === 'kmai') {
        setKmaiWaiting(false);
        setKmaiStatusText('');
        setKmaiSlowMode(false);
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }
    };
    const onKmaiStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ post_id?: string; stage?: string; message?: string }>).detail;
      if (!detail || detail.post_id !== postId || !detail.message) return;
      setKmaiWaiting(true);
      setKmaiStatusText(detail.message);
      setKmaiSlowMode(detail.stage === 'analyzing_image');
    };
    const onPostDeletedLive = (event: Event) => {
      const detail = (event as CustomEvent<{ post_id?: string; deleted_by?: string }>).detail;
      if (!detail || detail.post_id !== postId) return;
      const reason = detail.deleted_by === 'moderator' ? 'moderator' : 'author';
      setThreadClosedReason(reason);
      setKmaiWaiting(false);
      setKmaiStatusText('');
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      onPostUnavailable?.(reason);
    };
    const onPostBlockedLive = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string; post_id?: string }>).detail;
      if (!detail || detail.post_id !== postId) return;
      if (detail.type === 'post.blocked') {
        setThreadClosedReason('blocked');
        onPostUnavailable?.('blocked');
      } else if (detail.type === 'post.unblocked') {
        setThreadClosedReason((cur) => (cur === 'blocked' ? null : cur));
      }
    };
    const onReplyDeletedLive = (event: Event) => {
      const detail = (event as CustomEvent<{ post_id?: string; removed_ids?: string[] }>).detail;
      if (!detail || detail.post_id !== postId || !detail.removed_ids?.length) return;
      const removedSet = new Set(detail.removed_ids);
      setReplies((current) => {
        const next = current.filter((item) => !removedSet.has(item.id));
        const delta = current.length - next.length;
        if (delta > 0) onCountChange(-delta);
        return next;
      });
      setReplyingTo((cur) => {
        if (cur && removedSet.has(cur.id)) {
          setParentDeletedNotice('Bình luận bạn đang trả lời vừa bị xóa. Bạn vẫn có thể giữ nội dung để đăng như bình luận gốc.');
          return null;
        }
        return cur;
      });
    };
    window.addEventListener('kma:reply-created', onLiveReply);
    window.addEventListener('kma:kmai-status', onKmaiStatus);
    window.addEventListener('kma:post-deleted-live', onPostDeletedLive);
    window.addEventListener('kma:post-blocked-live', onPostBlockedLive);
    window.addEventListener('kma:reply-deleted-live', onReplyDeletedLive);
    return () => {
      window.removeEventListener('kma:reply-created', onLiveReply);
      window.removeEventListener('kma:kmai-status', onKmaiStatus);
      window.removeEventListener('kma:post-deleted-live', onPostDeletedLive);
      window.removeEventListener('kma:post-blocked-live', onPostBlockedLive);
      window.removeEventListener('kma:reply-deleted-live', onReplyDeletedLive);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [postId, onCountChange, onPostUnavailable]);

  const startKmaiPollingFallback = (knownCount: number, isSlow = false) => {
    if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    let ticks = 0;
    const maxTicks = isSlow ? 75 : 15;
    pollTimerRef.current = window.setInterval(() => {
      ticks += 1;
      api<Page<Reply>>(`/posts/${postId}/replies?limit=100`)
        .then((data) => {
          setReplies((current) => {
            const added = data.items.filter((item) => !current.some((c) => c.id === item.id));
            if (added.length > 0) {
              onCountChange(added.length);
              const gotBot = added.some((item) => item.author?.is_bot || item.author?.username === 'kmai');
              if (gotBot || data.items.length > knownCount) {
                setKmaiWaiting(false);
                setKmaiStatusText('');
                setKmaiSlowMode(false);
                if (pollTimerRef.current) {
                  window.clearInterval(pollTimerRef.current);
                  pollTimerRef.current = null;
                }
              }
              return data.items;
            }
            return current;
          });
        })
        .catch(() => undefined);
      if (ticks >= maxTicks) {
        setKmaiWaiting(false);
        setKmaiStatusText('');
        setKmaiSlowMode(false);
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }
    }, 2000);
  };

  const copyDraft = async () => {
    if (!content.trim()) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedDraft(true);
      window.setTimeout(() => setCopiedDraft(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const createReply = async () => {
    if (!content.trim() || busy || threadClosedReason) return;
    setBusy(true); setError(''); setParentDeletedNotice('');
    try {
      const created = await api<Reply>(`/posts/${postId}/replies`, {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          parent_id: replyingTo ? (replyingTo.parent_id || replyingTo.id) : null,
        }),
      });
      const nextCount = replies.length + 1;
      setReplies((current) => (current.some((item) => item.id === created.id) ? current : [...current, created]));
      setContent('');
      setReplyingTo(null);
      onCountChange(1);
      if (created.kmai_triggered) {
        const isSlow = Boolean(created.kmai_notice);
        setKmaiWaiting(true);
        setKmaiStatusText(created.kmai_notice || '');
        setKmaiSlowMode(isSlow);
        startKmaiPollingFallback(nextCount, isSlow);
      }
    } catch (reason) {
      if (reason instanceof ApiError) {
        if (reason.code === 'POST_DELETED' || reason.status === 410) {
          const closedKind = reason.code === 'POST_BLOCKED' ? 'blocked' : 'author';
          setThreadClosedReason(closedKind);
          onPostUnavailable?.(closedKind);
          return;
        }
        if (reason.code === 'PARENT_REPLY_DELETED' || reason.status === 409) {
          const missingId = replyingTo?.id;
          if (missingId) {
            setReplies((current) => current.filter((item) => item.id !== missingId && item.parent_id !== missingId));
          }
          setReplyingTo(null);
          setParentDeletedNotice('Bình luận bạn đang trả lời vừa bị xóa. Bạn vẫn có thể đăng lại như bình luận gốc.');
          return;
        }
      }
      setError((reason as Error).message);
    }
    finally { setBusy(false); }
  };

  const saveReply = async (replyId: string) => {
    if (!editingContent.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const updated = await api<Reply>(`/posts/${postId}/replies/${replyId}`, {
        method: 'PATCH', body: JSON.stringify({ content: editingContent.trim() }),
      });
      setReplies((current) => current.map((reply) => reply.id === replyId ? updated : reply));
      setEditingId(null); setEditingContent('');
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  const deleteReply = async (replyId: string) => {
    const ok = await confirm({
      title: 'Xóa bình luận',
      message: 'Bạn có chắc muốn xóa bình luận này?',
      confirmLabel: 'Xóa bình luận',
      danger: true,
    });
    if (!ok) return;
    setBusy(true); setError('');
    try {
      const removedCount = 1 + replies.filter((r) => r.parent_id === replyId).length;
      await api(`/posts/${postId}/replies/${replyId}`, { method: 'DELETE' });
      setReplies((current) => current.filter((reply) => reply.id !== replyId && reply.parent_id !== replyId));
      onCountChange(-removedCount);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };

  const toggleReplyLike = async (reply: Reply) => {
    const wasLiked = Boolean(reply.liked);
    const prevCount = reply.likes_count || 0;
    setReplies((current) =>
      current.map((item) =>
        item.id === reply.id
          ? { ...item, liked: !wasLiked, likes_count: Math.max(0, prevCount + (wasLiked ? -1 : 1)) }
          : item,
      ),
    );
    try {
      await api(`/posts/${postId}/replies/${reply.id}/likes`, { method: wasLiked ? 'DELETE' : 'POST' });
    } catch {
      setReplies((current) =>
        current.map((item) => (item.id === reply.id ? { ...item, liked: wasLiked, likes_count: prevCount } : item)),
      );
    }
  };

  const startReplyTo = (target: Reply) => {
    setReplyingTo(target);
    if (!content.trim()) {
      setContent(`@${target.author.username} `);
    }
    inputRef.current?.focus();
  };

  const rootReplies = replies.filter((r) => !r.parent_id || !replies.some((p) => p.id === r.parent_id));
  const childrenByParent = new Map<string, Reply[]>();
  for (const r of replies) {
    if (r.parent_id && replies.some((p) => p.id === r.parent_id)) {
      const list = childrenByParent.get(r.parent_id) || [];
      list.push(r);
      childrenByParent.set(r.parent_id, list);
    }
  }

  const renderReplyItem = (reply: Reply, nested = false) => {
    const editing = editingId === reply.id;
    const edited = reply.updated_at !== reply.created_at;
    const likesCount = reply.likes_count || 0;
    const isHighlighted = highlightReplyId === reply.id;
    const isBot = Boolean(reply.author.is_bot || reply.author.username.toLowerCase() === 'kmai');
    const firstUrl = extractFirstUrl(reply.content);
    return (
      <article
        className={`reply-item ${nested ? 'nested' : ''} ${isHighlighted ? 'highlighted' : ''} ${isBot ? 'ai-reply' : ''}`}
        key={reply.id}
        ref={(el) => {
          if (el) replyRefs.current.set(reply.id, el);
          else replyRefs.current.delete(reply.id);
        }}
      >
        {isBot ? (
          <button
            type="button"
            className="kmai-avatar-btn"
            onClick={() => openKmaiChat(navigate).catch(() => undefined)}
            title="Chat với KMAI"
          >
            <Avatar user={reply.author} size={nested ? 26 : 32} />
          </button>
        ) : (
          <Link to={`/${reply.author.username}`}><Avatar user={reply.author} size={nested ? 26 : 32} /></Link>
        )}
        <div className="reply-body">
          <div className="reply-meta">
            {isBot ? (
              <button
                type="button"
                className="reply-author-link kmai-name-btn"
                onClick={() => openKmaiChat(navigate).catch(() => undefined)}
                title="Mở khung chat KMAI"
              >
                {reply.author.username}
                <UserBadges user={reply.author} compact />
              </button>
            ) : (
              <Link to={`/${reply.author.username}`} className="reply-author-link">
                {reply.author.username}
                <UserBadges user={reply.author} compact />
              </Link>
            )}
            <span>{formatDistanceToNowStrict(new Date(reply.created_at), { addSuffix: true, locale: vi })}</span>
            {edited && <span>· đã sửa</span>}
            {user?.id === reply.author.id && !editing && (
              <div className="reply-tools">
                {!threadClosedReason && (
                  <button onClick={() => { setEditingId(reply.id); setEditingContent(reply.content); }} aria-label="Sửa bình luận"><Pencil /></button>
                )}
                <button onClick={() => deleteReply(reply.id)} aria-label="Xóa bình luận"><Trash2 /></button>
              </div>
            )}
          </div>
          {editing ? (
            <div className="reply-editor">
              <textarea autoFocus value={editingContent} maxLength={500} placeholder="Chỉnh sửa bình luận..." onChange={(event) => setEditingContent(event.target.value)} />
              <button onClick={() => saveReply(reply.id)} disabled={busy || !editingContent.trim()} aria-label="Lưu"><Check /></button>
              <button onClick={() => setEditingId(null)} aria-label="Hủy"><X /></button>
            </div>
          ) : (
            <>
              <p><RichText text={reply.content} /></p>
              {firstUrl && <LinkPreviewCard url={firstUrl} compact />}
              {!threadClosedReason && (
                <div className="reply-actions-bar">
                  <button
                    type="button"
                    className={reply.liked ? 'liked' : ''}
                    onClick={() => toggleReplyLike(reply)}
                    aria-label={reply.liked ? 'Bỏ thích bình luận' : 'Thích bình luận'}
                  >
                    <Heart size={13} fill={reply.liked ? 'currentColor' : 'none'} />
                    {likesCount > 0 && <span>{likesCount}</span>}
                  </button>
                  <button type="button" onClick={() => startReplyTo(reply)}>
                    <CornerDownRight size={13} /> Trả lời
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </article>
    );
  };

  const closedMessage =
    threadClosedReason === 'moderator'
      ? 'Bài viết này đã bị quản trị viên gỡ bỏ nên không thể gửi thêm bình luận.'
      : threadClosedReason === 'blocked'
        ? 'Bài viết này hiện đang bị tạm ẩn nên tạm khóa bình luận mới.'
        : 'Bài viết này đã bị tác giả xóa nên không thể gửi thêm bình luận.';

  return (
    <section className="replies-panel" aria-label="Bình luận">
      {threadClosedReason ? (
        <div className="thread-closed-banner" role="alert">
          <div className="thread-closed-head">
            <AlertTriangle size={16} />
            <span>{closedMessage}</span>
          </div>
          {content.trim() && (
            <div className="thread-draft-rescue">
              <small>Bản nháp bạn đang viết vẫn được giữ nguyên:</small>
              <p>{content}</p>
              <button type="button" className="secondary-btn" onClick={copyDraft}>
                {copiedDraft ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedDraft ? 'Đã sao chép!' : 'Sao chép nội dung'}</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {parentDeletedNotice && (
            <div className="reply-parent-deleted-banner" role="status">
              <AlertTriangle size={14} />
              <span>{parentDeletedNotice}</span>
              <button type="button" className="icon-btn" onClick={() => setParentDeletedNotice('')} aria-label="Đóng thông báo">
                <X size={14} />
              </button>
            </div>
          )}
          {replyingTo && (
            <div className="replying-banner">
              <span>Đang trả lời <b>@{replyingTo.author.username}</b></span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setReplyingTo(null)}
                aria-label="Hủy trả lời bình luận"
              >
                <X size={14} />
              </button>
            </div>
          )}
          <div className="reply-composer">
            {user && <Avatar user={user} size={32} />}
            <div className="reply-composer-input">
              <MentionTextarea
                textareaRef={inputRef}
                value={content}
                onChange={(next) => setContent(next.slice(0, 500))}
                onSubmitShortcut={createReply}
                placeholder={replyingTo ? `Trả lời @${replyingTo.author.username}... (gõ @ để gọi bạn bè hoặc @KMAI)` : `Trả lời @${authorUsername}... (gõ @ để nhắc tên hoặc @KMAI)`}
                rows={1}
                maxLength={500}
                includeAi={true}
                disabled={busy}
              />
              <span>{content.length}/500</span>
            </div>
            <button className="reply-send" disabled={!content.trim() || busy} onClick={createReply} aria-label="Gửi bình luận">
              {busy ? <LoaderCircle className="spin" /> : <Send />}
            </button>
          </div>
        </>
      )}

      {kmaiWaiting && (
        <div className={`kmai-thinking-row ${kmaiSlowMode ? 'is-slow' : ''}`} role="status">
          <Sparkles size={14} className="spin-slow" />
          <span>{kmaiStatusText || 'KMAI đang suy nghĩ và soạn phản hồi công khai...'}</span>
        </div>
      )}

      {error && <p className="reply-error">{error}</p>}
      {loading ? (
        <div className="replies-loading"><LoaderCircle className="spin" /> Đang tải bình luận...</div>
      ) : replies.length === 0 ? (
        <div className="replies-empty"><b>Chưa có bình luận</b><span>Hãy bắt đầu cuộc trò chuyện hoặc thử gọi @KMAI.</span></div>
      ) : (
        <div className="reply-list">
          {rootReplies.map((reply) => {
            const children = childrenByParent.get(reply.id) || [];
            return (
              <div key={reply.id} className="reply-thread">
                {renderReplyItem(reply, false)}
                {children.length > 0 && (
                  <div className="reply-children">
                    {children.map((child) => renderReplyItem(child, true))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
