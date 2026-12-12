import { ArrowLeft, Image as ImageIcon, MessageCircle, Plus, Search, Send } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, getWsUrl } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { Dialog } from '../components/Dialog';
import { Empty, ErrorState, Loading } from '../components/States';
import type { Conversation, DirectMessage, Media, Page, User } from '../types';

export function MessagesPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { user: me } = useAuth();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchUsers, setSearchUsers] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeConvIdRef = useRef(conversationId);
  activeConvIdRef.current = conversationId;

  const activeConversation = conversations.find((c) => c.id === conversationId) || null;

  const loadConversations = useCallback(async () => {
    try {
      const data = await api<Conversation[]>('/messages/conversations');
      setConversations(data);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoadingConvs(false);
    }
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  const markRead = useCallback(async (convId: string) => {
    try {
      await api(`/messages/conversations/${convId}/read`, { method: 'PATCH' });
      setConversations((current) =>
        current.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c)),
      );
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch {
      // ignore non-critical mark-read error
    }
  }, []);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingMsgs(true);
    setError('');
    api<DirectMessage[]>(`/messages/conversations/${conversationId}/messages?limit=100`)
      .then((data) => {
        if (!active) return;
        setMessages(data);
        markRead(conversationId);
      })
      .catch((reason) => active && setError((reason as Error).message))
      .finally(() => active && setLoadingMsgs(false));
    return () => {
      active = false;
    };
  }, [conversationId, markRead]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, conversationId]);

  // Realtime WebSocket connection with automatic reconnect
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      const token = localStorage.getItem('access_token');
      if (!token || closed) return;
      ws = new WebSocket(`${getWsUrl('/ws/chat')}?token=${encodeURIComponent(token)}`);

      ws.onopen = () => {
        attempt = 0;
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'message.created' && payload.message) {
            const incoming = payload.message as DirectMessage;
            const currentId = activeConvIdRef.current;

            if (incoming.conversation_id === currentId) {
              setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
              if (incoming.sender.id !== me?.id) {
                markRead(currentId);
              }
            }

            setConversations((prev) => {
              const exists = prev.some((c) => c.id === incoming.conversation_id);
              if (!exists) {
                loadConversations();
                return prev;
              }
              const updated = prev.map((c) => {
                if (c.id !== incoming.conversation_id) return c;
                const isUnread =
                  incoming.sender.id !== me?.id && incoming.conversation_id !== currentId;
                return {
                  ...c,
                  last_message: incoming,
                  unread_count: isUnread ? c.unread_count + 1 : c.unread_count,
                  updated_at: incoming.created_at,
                };
              });
              updated.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
              return updated;
            });
            window.dispatchEvent(new Event('kma:messages-changed'));
          } else if (payload.type === 'conversation.read') {
            if (payload.conversation_id === activeConvIdRef.current && payload.reader_id !== me?.id) {
              setMessages((prev) =>
                prev.map((m) => (m.sender.id === me?.id && !m.read_at ? { ...m, read_at: payload.read_at } : m)),
              );
            }
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (closed) return;
        const delay = Math.min(10000, 1000 * Math.pow(2, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (ws) ws.close();
    };
  }, [loadConversations, markRead, me?.id]);

  useEffect(() => {
    if (!newChatOpen) return;
    let active = true;
    setSearching(true);
    const endpoint = searchQuery.trim()
      ? `/search/users?q=${encodeURIComponent(searchQuery.trim())}`
      : '/users/suggestions?limit=12';
    api<Page<User>>(endpoint)
      .then((res) =>
        active &&
        setSearchUsers(
          res.items.filter((u) => u.id !== me?.id && (me?.role === 'admin' || u.role !== 'admin')),
        ),
      )
      .catch(() => active && setSearchUsers([]))
      .finally(() => active && setSearching(false));
    return () => {
      active = false;
    };
  }, [me?.id, newChatOpen, searchQuery]);

  const startConversation = async (targetUserId: string) => {
    try {
      const conv = await api<Conversation>(`/messages/conversations/${targetUserId}`, { method: 'POST' });
      setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      setNewChatOpen(false);
      navigate(`/messages/${conv.id}`);
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const sendText = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!conversationId || !text.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      const created = await api<DirectMessage>(`/messages/conversations/${conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text.trim() }),
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setText('');
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSending(false);
    }
  };

  const sendImage = async (file: File | null) => {
    if (!file || !conversationId || sending) return;
    setSending(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await api<Media>('/media', { method: 'POST', body: formData });
      const created = await api<DirectMessage>(`/messages/conversations/${conversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: text.trim(), media_url: uploaded.url }),
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setText('');
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSending(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className={`messages-shell ${conversationId ? 'has-active' : ''}`}>
      <aside className="messages-list-pane">
        <div className="messages-pane-header">
          <div>
            <p className="eyebrow">HỘP THƯ TRỰC TIẾP</p>
            <h1>Tin nhắn</h1>
          </div>
          <button
            type="button"
            className="secondary-btn square"
            onClick={() => {
              setSearchQuery('');
              setNewChatOpen(true);
            }}
            aria-label="Tin nhắn mới"
            title="Tin nhắn mới"
          >
            <Plus size={18} />
          </button>
        </div>

        <div className="messages-conv-list">
          {loadingConvs ? (
            <Loading />
          ) : conversations.length === 0 ? (
            <Empty
              title="Chưa có cuộc trò chuyện"
              text="Bấm dấu + hoặc ghé trang cá nhân của bạn bè để nhắn tin ngay."
            />
          ) : (
            conversations.map((conv) => (
              <Link
                key={conv.id}
                to={`/messages/${conv.id}`}
                className={`conv-row ${conv.id === conversationId ? 'active' : ''}`}
              >
                <Avatar user={conv.peer} size={46} />
                <div className="conv-meta">
                  <div className="conv-top">
                    <b>{conv.peer.display_name}</b>
                    <small>{formatShortTime(conv.updated_at)}</small>
                  </div>
                  <p className={conv.unread_count > 0 ? 'unread' : ''}>
                    {conv.last_message
                      ? conv.last_message.media_url && !conv.last_message.content
                        ? '[Hình ảnh]'
                        : conv.last_message.content
                      : `@${conv.peer.username}`}
                  </p>
                </div>
                {conv.unread_count > 0 && <b className="nav-badge">{conv.unread_count}</b>}
              </Link>
            ))
          )}
        </div>
      </aside>

      <section className="messages-thread-pane">
        {!conversationId ? (
          <div className="messages-empty-state">
            <MessageCircle size={48} />
            <h2>Tin nhắn của bạn</h2>
            <p>Gửi ảnh và trò chuyện riêng tư theo thời gian thực với thành viên KMAgram.</p>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                setSearchQuery('');
                setNewChatOpen(true);
              }}
            >
              Bắt đầu trò chuyện
            </button>
          </div>
        ) : (
          <>
            <header className="thread-header">
              <button
                type="button"
                className="icon-btn mobile-only-back"
                onClick={() => navigate('/messages')}
                aria-label="Quay lại danh sách"
              >
                <ArrowLeft size={20} />
              </button>
              {activeConversation && (
                <Link to={`/${activeConversation.peer.username}`} className="thread-peer">
                  <Avatar user={activeConversation.peer} size={38} />
                  <div>
                    <b>{activeConversation.peer.display_name}</b>
                    <small>@{activeConversation.peer.username}</small>
                  </div>
                </Link>
              )}
            </header>

            <div className="thread-body">
              {error && <ErrorState message={error} />}
              {loadingMsgs ? (
                <Loading />
              ) : messages.length === 0 ? (
                <Empty title="Hãy gửi lời chào" text="Tin nhắn đầu tiên sẽ xuất hiện tại đây." />
              ) : (
                messages.map((msg) => {
                  const mine = msg.sender.id === me?.id;
                  return (
                    <div key={msg.id} className={`message-row ${mine ? 'mine' : 'theirs'}`}>
                      {!mine && <Avatar user={msg.sender} size={28} />}
                      <div className="message-bubble">
                        {msg.media_url && (
                          <a href={msg.media_url} target="_blank" rel="noreferrer" className="message-media-link">
                            <img src={msg.media_url} alt="Ảnh đính kèm" className="message-media" loading="lazy" />
                          </a>
                        )}
                        {msg.content && <p>{msg.content}</p>}
                        <small className="message-time">
                          {new Date(msg.created_at).toLocaleTimeString('vi-VN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          {mine && msg.read_at ? ' · Đã xem' : ''}
                        </small>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={threadEndRef} />
            </div>

            {activeConversation?.peer.role === 'admin' && me?.role !== 'admin' ? (
              <div className="thread-readonly-notice" role="status">
                Tài khoản quản trị viên chỉ gửi tin nhắn đi và không nhận tin nhắn phản hồi.
              </div>
            ) : (
              <form className="thread-composer" onSubmit={sendText}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(event) => sendImage(event.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  aria-label="Gửi hình ảnh"
                  title="Gửi hình ảnh"
                >
                  <ImageIcon size={20} />
                </button>
                <input
                  type="text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Nhắn tin..."
                  maxLength={2000}
                  disabled={sending}
                />
                <button
                  type="submit"
                  className="primary-btn thread-send-btn"
                  disabled={sending || !text.trim()}
                  aria-label="Gửi tin nhắn"
                >
                  <Send size={17} />
                </button>
              </form>
            )}
          </>
        )}
      </section>

      {newChatOpen && (
        <Dialog title="Tin nhắn mới" onClose={() => setNewChatOpen(false)}>
          <div className="new-chat-dialog">
            <div className="search-box">
              <Search size={18} />
              <input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Tìm người dùng..."
                autoFocus
              />
            </div>
            <div className="new-chat-results">
              {searching ? (
                <Loading />
              ) : searchUsers.length === 0 ? (
                <p className="story-viewers-empty">Không tìm thấy thành viên phù hợp.</p>
              ) : (
                searchUsers.map((person) => (
                  <button
                    type="button"
                    key={person.id}
                    className="story-viewer-row"
                    onClick={() => startConversation(person.id)}
                  >
                    <Avatar user={person} size={40} />
                    <div>
                      <b>{person.display_name}</b>
                      <small>@{person.username}</small>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  const diffDays = Math.floor((Date.now() - date.getTime()) / 86400000);
  if (diffDays === 0) {
    return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}
