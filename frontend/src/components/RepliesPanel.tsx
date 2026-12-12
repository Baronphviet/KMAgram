import { formatDistanceToNowStrict } from 'date-fns';
import { vi } from 'date-fns/locale';
import { Check, CornerDownRight, Heart, LoaderCircle, Pencil, Send, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import type { Page, Reply } from '../types';
import { Avatar } from './Avatar';
import { RichText } from './RichText';

type Props = {
  postId: string;
  authorUsername: string;
  onCountChange: (change: number) => void;
};

export function RepliesPanel({ postId, authorUsername, onCountChange }: Props) {
  const { user } = useAuth();
  const [replies, setReplies] = useState<Reply[]>([]);
  const [content, setContent] = useState('');
  const [replyingTo, setReplyingTo] = useState<Reply | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    api<Page<Reply>>(`/posts/${postId}/replies?limit=100`)
      .then((data) => active && setReplies(data.items))
      .catch((reason) => active && setError((reason as Error).message))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [postId]);

  const createReply = async () => {
    if (!content.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const created = await api<Reply>(`/posts/${postId}/replies`, {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          parent_id: replyingTo ? (replyingTo.parent_id || replyingTo.id) : null,
        }),
      });
      setReplies((current) => [...current, created]);
      setContent('');
      setReplyingTo(null);
      onCountChange(1);
    } catch (reason) { setError((reason as Error).message); }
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
    if (!window.confirm('Xóa bình luận này?')) return;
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
    return (
      <article className={`reply-item ${nested ? 'nested' : ''}`} key={reply.id}>
        <Link to={`/${reply.author.username}`}><Avatar user={reply.author} size={nested ? 26 : 32} /></Link>
        <div className="reply-body">
          <div className="reply-meta">
            <Link to={`/${reply.author.username}`}>{reply.author.username}</Link>
            <span>{formatDistanceToNowStrict(new Date(reply.created_at), { addSuffix: true, locale: vi })}</span>
            {edited && <span>· đã sửa</span>}
            {user?.id === reply.author.id && !editing && (
              <div className="reply-tools">
                <button onClick={() => { setEditingId(reply.id); setEditingContent(reply.content); }} aria-label="Sửa bình luận"><Pencil /></button>
                <button onClick={() => deleteReply(reply.id)} aria-label="Xóa bình luận"><Trash2 /></button>
              </div>
            )}
          </div>
          {editing ? (
            <div className="reply-editor">
              <textarea autoFocus value={editingContent} maxLength={500} onChange={(event) => setEditingContent(event.target.value)} />
              <button onClick={() => saveReply(reply.id)} disabled={busy || !editingContent.trim()} aria-label="Lưu"><Check /></button>
              <button onClick={() => setEditingId(null)} aria-label="Hủy"><X /></button>
            </div>
          ) : (
            <>
              <p><RichText text={reply.content} /></p>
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
            </>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="replies-panel" aria-label="Bình luận">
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
        <div>
          <textarea
            ref={inputRef}
            value={content}
            onChange={(event) => setContent(event.target.value.slice(0, 500))}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault(); createReply();
              }
            }}
            placeholder={replyingTo ? `Trả lời @${replyingTo.author.username}...` : `Trả lời @${authorUsername}...`}
            rows={1}
          />
          <span>{content.length}/500</span>
        </div>
        <button className="reply-send" disabled={!content.trim() || busy} onClick={createReply} aria-label="Gửi bình luận">
          {busy ? <LoaderCircle className="spin" /> : <Send />}
        </button>
      </div>

      {error && <p className="reply-error">{error}</p>}
      {loading ? (
        <div className="replies-loading"><LoaderCircle className="spin" /> Đang tải bình luận...</div>
      ) : replies.length === 0 ? (
        <div className="replies-empty"><b>Chưa có bình luận</b><span>Hãy bắt đầu cuộc trò chuyện.</span></div>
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
