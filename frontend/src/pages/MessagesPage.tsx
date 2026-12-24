import { ArrowLeft, Clapperboard, Flag, Image as ImageIcon, MessageCircle, MoreHorizontal, Plus, RotateCcw, Search, Send, SmilePlus, Sparkles, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, getWsUrl } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { useConfirm } from '../components/ConfirmDialog';
import { Dialog } from '../components/Dialog';
import { EmojiPicker } from '../components/EmojiPicker';
import { readStoredSidebarWidth, ResizeHandle } from '../components/ResizeHandle';
import { RichText } from '../components/RichText';
import { Empty, ErrorState, Loading } from '../components/States';
import { UserBadges } from '../components/UserBadges';
import type { Conversation, DirectMessage, Media, MessageReaction, Page, User } from '../types';
import { playLikeSound, playMessageSound } from '../utils/sound';
import { resolveMediaUrl } from '../utils/urls';

const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
const EXTRA_REACTIONS = ['🔥', '👏', '🎉', '💯', '🙏', '😍'];
const DM_SIDEBAR_STORAGE_KEY = 'kmagram_dm_sidebar_width';
const DM_SIDEBAR_DEFAULT = 340;
const DM_SIDEBAR_MIN = 220;
const DM_SIDEBAR_MAX = 560;

export function MessagesPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { user: me } = useAuth();
  const confirm = useConfirm();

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
  const [kmaiWaiting, setKmaiWaiting] = useState(false);
  const [kmaiStatusText, setKmaiStatusText] = useState('');
  const [kmaiSlowMode, setKmaiSlowMode] = useState(false);
  const [reactingMsgId, setReactingMsgId] = useState<string | null>(null);
  const [showExtraReacts, setShowExtraReacts] = useState(false);
  const [actionMenuMsgId, setActionMenuMsgId] = useState<string | null>(null);
  const [popoverPlacement, setPopoverPlacement] = useState<'up' | 'down'>('up');
  const [popoverAlign, setPopoverAlign] = useState<'align-left' | 'align-right'>('align-left');
  const [dmSidebarWidth, setDmSidebarWidth] = useState(() =>
    readStoredSidebarWidth(DM_SIDEBAR_STORAGE_KEY, DM_SIDEBAR_DEFAULT, DM_SIDEBAR_MIN, DM_SIDEBAR_MAX),
  );

  const shellRef = useRef<HTMLDivElement>(null);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const threadBodyRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const msgInputRef = useRef<HTMLInputElement>(null);
  const activeConvIdRef = useRef(conversationId);
  activeConvIdRef.current = conversationId;

  const activeConversation = conversations.find((c) => c.id === conversationId) || null;
  const isKmaiChat = Boolean(
    activeConversation?.peer.is_bot || activeConversation?.peer.username.toLowerCase() === 'kmai',
  );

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
      setKmaiWaiting(false);
      setKmaiStatusText('');
      setKmaiSlowMode(false);
      return;
    }
    let active = true;
    setLoadingMsgs(true);
    setKmaiWaiting(false);
    setKmaiStatusText('');
    setKmaiSlowMode(false);
    setError('');
    api<DirectMessage[]>(`/messages/conversations/${conversationId}/messages?limit=100`)
      .then((data) => {
        if (!active) return;
        setMessages(data);
        markRead(conversationId);
        setConversations((prev) => {
          if (!prev.some((c) => c.id === conversationId)) {
            loadConversations();
          }
          return prev;
        });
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
              if (incoming.sender.is_bot || incoming.sender.username?.toLowerCase() === 'kmai') {
                setKmaiWaiting(false);
                setKmaiStatusText('');
                setKmaiSlowMode(false);
              }
              if (incoming.sender.id !== me?.id) {
                playMessageSound();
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
          } else if (payload.type === 'kmai.status') {
            if (payload.conversation_id === activeConvIdRef.current && payload.message) {
              setKmaiWaiting(true);
              setKmaiStatusText(String(payload.message));
              setKmaiSlowMode(payload.stage === 'analyzing_image');
            }
          } else if (payload.type === 'message.reaction_updated' && payload.message_id) {
            if (payload.conversation_id === activeConvIdRef.current) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === payload.message_id
                    ? { ...m, reactions: (payload.reactions || []) as MessageReaction[] }
                    : m,
                ),
              );
            }
          } else if (payload.type === 'message.unsent' && payload.message_id) {
            const updatedMsg = payload.message as DirectMessage | undefined;
            if (payload.conversation_id === activeConvIdRef.current) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === payload.message_id
                    ? {
                        ...m,
                        ...(updatedMsg || {}),
                        content: '',
                        media_url: null,
                        shared_post_id: null,
                        shared_post: null,
                        reactions: [],
                        unsent_at: payload.unsent_at || new Date().toISOString(),
                        is_unsent: true,
                      }
                    : m,
                ),
              );
              setReactingMsgId((cur) => (cur === payload.message_id ? null : cur));
              setActionMenuMsgId((cur) => (cur === payload.message_id ? null : cur));
            }
            setConversations((prev) =>
              prev.map((c) => {
                if (c.id !== payload.conversation_id) return c;
                const isLast = c.last_message?.id === payload.message_id;
                const wasUnread =
                  isLast && c.last_message?.sender.id !== me?.id && !c.last_message?.read_at;
                return {
                  ...c,
                  last_message: isLast
                    ? {
                        ...c.last_message!,
                        content: '',
                        media_url: null,
                        shared_post_id: null,
                        shared_post: null,
                        reactions: [],
                        unsent_at: payload.unsent_at || new Date().toISOString(),
                        is_unsent: true,
                      }
                    : c.last_message,
                  unread_count: wasUnread ? Math.max(0, c.unread_count - 1) : c.unread_count,
                };
              }),
            );
            window.dispatchEvent(new Event('kma:messages-changed'));
          } else if (payload.type === 'message.deleted_for_me' && payload.message_id) {
            if (payload.conversation_id === activeConvIdRef.current) {
              setMessages((prev) => prev.filter((m) => m.id !== payload.message_id));
            }
            setConversations((prev) =>
              prev.map((c) =>
                c.id === payload.conversation_id
                  ? {
                      ...c,
                      last_message: (payload.last_message ?? null) as DirectMessage | null,
                      unread_count:
                        typeof payload.unread_count === 'number'
                          ? payload.unread_count
                          : c.unread_count,
                    }
                  : c,
              ),
            );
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
          res.items.filter(
            (u) => u.id !== me?.id && !u.is_bot && (me?.role === 'admin' || u.role !== 'admin'),
          ),
        ),
      )
      .catch(() => active && setSearchUsers([]))
      .finally(() => active && setSearching(false));
    return () => {
      active = false;
    };
  }, [me?.id, me?.role, newChatOpen, searchQuery]);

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

  const syncConvAfterSend = (created: DirectMessage) => {
    setConversations((prev) => {
      const updated = prev.map((c) =>
        c.id === created.conversation_id
          ? { ...c, last_message: created, updated_at: created.created_at }
          : c,
      );
      updated.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
      return updated;
    });
  };

  const insertEmoji = (emoji: string) => {
    const el = msgInputRef.current;
    if (!el) {
      setText((prev) => (prev + emoji).slice(0, 2000));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const next = (text.slice(0, start) + emoji + text.slice(end)).slice(0, 2000);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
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
      syncConvAfterSend(created);
      setText('');
      playMessageSound();
      if (isKmaiChat) {
        setKmaiWaiting(true);
        setKmaiStatusText('');
        setKmaiSlowMode(false);
      }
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
      syncConvAfterSend(created);
      setText('');
      playMessageSound();
      if (isKmaiChat) {
        setKmaiWaiting(true);
        setKmaiStatusText(
          'Có hình ảnh cần phân tích — KMAI sẽ mất thêm thời gian và phản hồi lâu hơn bình thường, bạn vui lòng chờ một chút nhé...',
        );
        setKmaiSlowMode(true);
      }
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setSending(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleReaction = async (messageId: string, emoji: string) => {
    if (!conversationId) return;
    setReactingMsgId(null);
    setShowExtraReacts(false);
    try {
      const updated = await api<{ message_id: string; reactions: MessageReaction[] }>(
        `/messages/conversations/${conversationId}/messages/${messageId}/reactions`,
        {
          method: 'POST',
          body: JSON.stringify({ emoji }),
        },
      );
      setMessages((prev) =>
        prev.map((m) => (m.id === updated.message_id ? { ...m, reactions: updated.reactions } : m)),
      );
      playLikeSound();
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  useEffect(() => {
    if (!actionMenuMsgId && !reactingMsgId) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.message-actions-cluster')) {
        setActionMenuMsgId(null);
        setReactingMsgId(null);
        setShowExtraReacts(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActionMenuMsgId(null);
        setReactingMsgId(null);
        setShowExtraReacts(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [actionMenuMsgId, reactingMsgId]);

  const unsendMessage = async (msg: DirectMessage) => {
    if (!conversationId) return;
    setActionMenuMsgId(null);
    const ok = await confirm({
      title: 'Thu hồi tin nhắn',
      message: 'Tin nhắn này sẽ bị thu hồi cho tất cả mọi người trong cuộc trò chuyện.',
      confirmLabel: 'Thu hồi',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api<{ message_id: string; unsent_at: string; message: DirectMessage }>(
        `/messages/conversations/${conversationId}/messages/${msg.id}/unsend`,
        { method: 'POST' },
      );
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? res.message : m)));
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId && c.last_message?.id === msg.id
            ? { ...c, last_message: res.message }
            : c,
        ),
      );
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const deleteMessageForMe = async (msg: DirectMessage) => {
    if (!conversationId) return;
    setActionMenuMsgId(null);
    try {
      const res = await api<{
        message_id: string;
        last_message: DirectMessage | null;
        unread_count: number;
      }>(`/messages/conversations/${conversationId}/messages/${msg.id}`, {
        method: 'DELETE',
      });
      setMessages((prev) => prev.filter((m) => m.id !== msg.id));
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? { ...c, last_message: res.last_message, unread_count: res.unread_count }
            : c,
        ),
      );
      window.dispatchEvent(new Event('kma:messages-changed'));
    } catch (reason) {
      setError((reason as Error).message);
    }
  };

  const renderLastPreview = (conv: Conversation) => {
    const last = conv.last_message;
    if (!last) return `@${conv.peer.username}`;
    if (last.is_unsent || last.unsent_at) return 'Đã thu hồi một tin nhắn';
    if (last.content) return last.content.replace(/\s+/g, ' ').trim();
    if (last.shared_post_id) return '[Đã chia sẻ một bài viết]';
    if (last.media_url) return '[Hình ảnh]';
    return `@${conv.peer.username}`;
  };

  const computePopoverPos = (
    btn: HTMLElement,
    mine: boolean,
    estimatedWidth: number,
  ): { vertical: 'up' | 'down'; align: 'align-left' | 'align-right' } => {
    const container = threadBodyRef.current;
    if (!container) return { vertical: 'up', align: mine ? 'align-left' : 'align-right' };
    const cRect = container.getBoundingClientRect();
    const bRect = btn.getBoundingClientRect();
    const vertical: 'up' | 'down' = bRect.top - cRect.top < 120 ? 'down' : 'up';
    // align-left anchors right:0 (opens leftward); align-right anchors left:0 (opens rightward)
    let align: 'align-left' | 'align-right' = mine ? 'align-left' : 'align-right';
    const roomLeft = bRect.right - cRect.left;
    const roomRight = cRect.right - bRect.left;
    if (align === 'align-left' && roomLeft < estimatedWidth && roomRight > roomLeft) {
      align = 'align-right';
    } else if (align === 'align-right' && roomRight < estimatedWidth && roomLeft > roomRight) {
      align = 'align-left';
    }
    return { vertical, align };
  };

  return (
    <div
      ref={shellRef}
      className={`messages-shell ${conversationId ? 'has-active' : ''}`}
      style={{ '--dm-sidebar-width': `${dmSidebarWidth}px` } as React.CSSProperties}
    >
      <aside className="messages-list-pane">
        <div className="messages-pane-header">
          <div>
            <p className="eyebrow">HỘP THƯ TRỰC TIẾP</p>
            <h1>Tin nhắn</h1>
          </div>
          <div className="messages-header-actions">
            <button
              type="button"
              className="secondary-btn kmai-chat-btn"
              onClick={async () => {
                try {
                  const conv = await api<Conversation>('/messages/kmai', { method: 'POST' });
                  setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
                  navigate(`/messages/${conv.id}`);
                } catch (reason) {
                  setError((reason as Error).message);
                }
              }}
              title="Trò chuyện với Chatbot AI KMAI"
            >
              <Sparkles size={15} /> KMAI
            </button>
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
        </div>

        <div className="messages-conv-list">
          {loadingConvs ? (
            <Loading />
          ) : conversations.length === 0 ? (
            <Empty
              title="Chưa có cuộc trò chuyện"
              text="Bấm dấu + hoặc chia sẻ bài viết cho bạn bè để nhắn tin ngay."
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
                    <b>
                      {conv.peer.display_name}
                      <UserBadges user={conv.peer} compact />
                    </b>
                    <small>{formatShortTime(conv.updated_at)}</small>
                  </div>
                  <p className={conv.unread_count > 0 ? 'unread' : ''}>{renderLastPreview(conv)}</p>
                </div>
                {conv.unread_count > 0 && <b className="nav-badge">{conv.unread_count}</b>}
              </Link>
            ))
          )}
        </div>
        <ResizeHandle
          value={dmSidebarWidth}
          min={DM_SIDEBAR_MIN}
          max={() => {
            const shellW = shellRef.current?.getBoundingClientRect().width || 1000;
            return Math.min(DM_SIDEBAR_MAX, Math.max(DM_SIDEBAR_MIN, Math.floor(shellW * 0.6)));
          }}
          defaultValue={DM_SIDEBAR_DEFAULT}
          direction="right"
          storageKey={DM_SIDEBAR_STORAGE_KEY}
          label="Kéo để chỉnh độ rộng danh sách tin nhắn"
          onChange={setDmSidebarWidth}
        />
      </aside>

      <section className="messages-thread-pane">
        {!conversationId ? (
          <div className="messages-empty-state">
            <MessageCircle size={48} />
            <h2>Tin nhắn của bạn</h2>
            <p>Gửi ảnh, chia sẻ bài viết và trò chuyện riêng tư theo thời gian thực với thành viên KMAgram.</p>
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
                isKmaiChat ? (
                  <div className="thread-peer kmai-thread-peer">
                    <Avatar user={activeConversation.peer} size={38} />
                    <div>
                      <b>
                        {activeConversation.peer.display_name}
                        <UserBadges user={activeConversation.peer} compact />
                      </b>
                      <small>Chatbot AI chính thức của KMAgram</small>
                    </div>
                  </div>
                ) : (
                  <Link to={`/${activeConversation.peer.username}`} className="thread-peer">
                    <Avatar user={activeConversation.peer} size={38} />
                    <div>
                      <b>
                        {activeConversation.peer.display_name}
                        <UserBadges user={activeConversation.peer} compact />
                      </b>
                      <small>@{activeConversation.peer.username}</small>
                    </div>
                  </Link>
                )
              )}
            </header>

            <div className="thread-body" ref={threadBodyRef}>
              {error && <ErrorState message={error} />}
              {loadingMsgs ? (
                <Loading />
              ) : messages.length === 0 ? (
                <Empty title="Hãy gửi lời chào" text="Tin nhắn đầu tiên sẽ xuất hiện tại đây." />
              ) : (
                messages.map((msg) => {
                  const mine = msg.sender.id === me?.id;
                  const isUnsent = Boolean(msg.is_unsent || msg.unsent_at);
                  const sharedMedia = msg.shared_post?.media?.[0];
                  const reactions = isUnsent ? [] : msg.reactions || [];
                  const grouped = reactions.reduce<Record<string, { emoji: string; count: number; mine: boolean; users: string[] }>>((acc, item) => {
                    const entry = acc[item.emoji] || { emoji: item.emoji, count: 0, mine: false, users: [] };
                    entry.count += 1;
                    if (item.user_id === me?.id) entry.mine = true;
                    entry.users.push(item.display_name || item.username);
                    acc[item.emoji] = entry;
                    return acc;
                  }, {});
                  const reactionGroups = Object.values(grouped);
                  const pickerOpen = reactingMsgId === msg.id;
                  const menuOpen = actionMenuMsgId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`message-row ${mine ? 'mine' : 'theirs'} ${reactionGroups.length ? 'has-reactions' : ''} ${isUnsent ? 'is-unsent' : ''} ${pickerOpen || menuOpen ? 'has-open-popover' : ''}`}
                    >
                      {!mine && <Avatar user={msg.sender} size={28} />}
                      <div className="message-bubble-wrap">
                        <div className="message-bubble-line">
                          <div className={`message-bubble ${isUnsent ? 'unsent' : ''}`}>
                            {isUnsent ? (
                              <p className="message-unsent-text">
                                {mine ? 'Bạn đã thu hồi một tin nhắn' : `@${msg.sender.username} đã thu hồi một tin nhắn`}
                              </p>
                            ) : (
                              <>
                                {msg.shared_post ? (
                                  <Link to={`/posts/${msg.shared_post.id}`} className="shared-post-card">
                                    <div className="shared-post-head">
                                      <Avatar user={msg.shared_post.author} size={22} />
                                      <b>
                                        @{msg.shared_post.author.username}
                                        <UserBadges user={msg.shared_post.author} compact />
                                      </b>
                                    </div>
                                    {sharedMedia && (
                                      <div className="shared-post-media">
                                        {sharedMedia.mime_type.startsWith('video/') ? (
                                          <div className="shared-post-video-placeholder">
                                            <Clapperboard size={18} />
                                            <span>{msg.shared_post.is_short ? 'Short video' : 'Video'}</span>
                                          </div>
                                        ) : (
                                          <img src={resolveMediaUrl(sharedMedia.url)} alt="Bài viết được chia sẻ" loading="lazy" />
                                        )}
                                      </div>
                                    )}
                                    {msg.shared_post.content && (
                                      <p className="shared-post-excerpt">{msg.shared_post.content}</p>
                                    )}
                                    <small className="shared-post-cta">Xem bài viết →</small>
                                  </Link>
                                ) : msg.shared_post_id ? (
                                  <div className="shared-post-unavailable">Bài viết này đã bị xóa hoặc không còn khả dụng.</div>
                                ) : null}
                                {msg.media_url && (
                                  <a href={resolveMediaUrl(msg.media_url)} target="_blank" rel="noreferrer" className="message-media-link">
                                    <img src={resolveMediaUrl(msg.media_url)} alt="Ảnh đính kèm" className="message-media" loading="lazy" />
                                  </a>
                                )}
                                {msg.content && <p><RichText text={msg.content} /></p>}
                              </>
                            )}
                            <small className="message-time">
                              {new Date(msg.created_at).toLocaleTimeString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {mine && msg.read_at && !isUnsent ? ' · Đã xem' : ''}
                            </small>
                          </div>

                          <div className={`message-actions-cluster ${pickerOpen || menuOpen ? 'open' : ''}`}>
                            {!isUnsent && (
                              <div className={`message-react-anchor ${pickerOpen ? 'open' : ''}`}>
                                <button
                                  type="button"
                                  className="message-react-trigger"
                                  aria-label="Thả cảm xúc cho tin nhắn"
                                  title="Thả cảm xúc"
                                  onClick={(event) => {
                                    setActionMenuMsgId(null);
                                    if (pickerOpen) {
                                      setReactingMsgId(null);
                                      setShowExtraReacts(false);
                                    } else {
                                      const pos = computePopoverPos(event.currentTarget, mine, 260);
                                      setPopoverPlacement(pos.vertical);
                                      setPopoverAlign(pos.align);
                                      setReactingMsgId(msg.id);
                                      setShowExtraReacts(false);
                                    }
                                  }}
                                >
                                  <SmilePlus size={16} />
                                </button>
                                {pickerOpen && (
                                  <div className={`message-react-bar ${popoverAlign} ${popoverPlacement === 'down' ? 'open-down' : ''}`} role="menu" aria-label="Chọn biểu tượng cảm xúc">
                                    <div className="message-react-quick">
                                      {QUICK_REACTIONS.map((emoji) => (
                                        <button
                                          key={emoji}
                                          type="button"
                                          className={grouped[emoji]?.mine ? 'selected' : ''}
                                          onClick={() => toggleReaction(msg.id, emoji)}
                                          aria-label={`Thả ${emoji}`}
                                        >
                                          {emoji}
                                        </button>
                                      ))}
                                      <button
                                        type="button"
                                        className="react-more-btn"
                                        onClick={() => setShowExtraReacts((v) => !v)}
                                        title="Thêm cảm xúc"
                                        aria-label="Thêm cảm xúc"
                                      >
                                        {showExtraReacts ? '−' : '+'}
                                      </button>
                                    </div>
                                    {showExtraReacts && (
                                      <div className="message-react-extra">
                                        {EXTRA_REACTIONS.map((emoji) => (
                                          <button
                                            key={emoji}
                                            type="button"
                                            className={grouped[emoji]?.mine ? 'selected' : ''}
                                            onClick={() => toggleReaction(msg.id, emoji)}
                                            aria-label={`Thả ${emoji}`}
                                          >
                                            {emoji}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className={`message-menu-anchor ${menuOpen ? 'open' : ''}`}>
                              <button
                                type="button"
                                className="message-react-trigger"
                                aria-label="Tùy chọn tin nhắn"
                                title="Tùy chọn"
                                onClick={(event) => {
                                  setReactingMsgId(null);
                                  setShowExtraReacts(false);
                                  if (menuOpen) {
                                    setActionMenuMsgId(null);
                                  } else {
                                    const pos = computePopoverPos(event.currentTarget, mine, 170);
                                    setPopoverPlacement(pos.vertical);
                                    setPopoverAlign(pos.align);
                                    setActionMenuMsgId(msg.id);
                                  }
                                }}
                              >
                                <MoreHorizontal size={16} />
                              </button>
                              {menuOpen && (
                                <div className={`message-action-menu ${popoverAlign} ${popoverPlacement === 'down' ? 'open-down' : ''}`} role="menu">
                                  {mine && !isUnsent && (
                                    <button type="button" className="danger" onClick={() => unsendMessage(msg)}>
                                      <RotateCcw size={14} /> Thu hồi
                                    </button>
                                  )}
                                  <button type="button" onClick={() => deleteMessageForMe(msg)}>
                                    <Trash2 size={14} /> Xóa ở phía tôi
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {reactionGroups.length > 0 && (
                          <div className={`message-reactions-row ${mine ? 'mine' : 'theirs'}`}>
                            {reactionGroups.map((group) => (
                              <button
                                key={group.emoji}
                                type="button"
                                className={`message-reaction-pill ${group.mine ? 'mine-reacted' : ''}`}
                                onClick={() => toggleReaction(msg.id, group.emoji)}
                                title={group.users.join(', ')}
                              >
                                <span>{group.emoji}</span>
                                {group.count > 1 && <small>{group.count}</small>}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              {kmaiWaiting && (
                <div className={`kmai-thinking-row ${kmaiSlowMode ? 'is-slow' : ''}`} role="status">
                  <Sparkles size={14} className="spin-slow" />
                  <span>{kmaiStatusText || 'KMAI đang soạn câu trả lời...'}</span>
                </div>
              )}
              <div ref={threadEndRef} />
            </div>

            {activeConversation?.peer.role === 'admin' && me?.role !== 'admin' ? (
              <div className="thread-readonly-notice" role="status">
                <span>Tài khoản quản trị viên chỉ gửi tin nhắn đi và không nhận tin nhắn phản hồi.</span>
                <Link to="/settings?report=1" className="secondary-btn">
                  <Flag size={14} /> Gửi báo cáo / hỗ trợ trong Cài đặt
                </Link>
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
                <EmojiPicker onSelect={insertEmoji} disabled={sending} />
                <input
                  ref={msgInputRef}
                  type="text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder={isKmaiChat ? 'Hỏi KMAI bất cứ điều gì...' : 'Nhập tin nhắn...'}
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
                placeholder="Tìm người dùng để nhắn tin..."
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
                      <b>
                        {person.display_name}
                        <UserBadges user={person} compact />
                      </b>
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
