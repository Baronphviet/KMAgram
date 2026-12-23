import { Ban, Clapperboard, Copy, Grid3X3, Link as LinkIcon, MessageCircle, MoreHorizontal, Repeat2, Send, Settings, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { useConfirm } from '../components/ConfirmDialog';
import { PostCard } from '../components/PostCard';
import { ProfileReplyCard } from '../components/ProfileReplyCard';
import { Empty, ErrorState, Loading } from '../components/States';
import { Dialog } from '../components/Dialog';
import { UserListDialog } from '../components/UserListDialog';
import { ReportDialog } from '../components/ReportDialog';
import { ModerationActions } from '../components/ModerationActions';
import { UserBadges } from '../components/UserBadges';
import { openKmaiChat } from '../utils/kmai';
import { openExternalLink, resolveMediaUrl } from '../utils/urls';
import type { Conversation, Page, Post, ProfileReply, User } from '../types';

type ProfileTab = 'threads' | 'replies' | 'reposts';

const emptyCopy: Record<ProfileTab, { title: string; text: string }> = {
  threads: { title: 'Chưa có bài đăng', text: 'Các bài viết mới sẽ xuất hiện tại đây.' },
  replies: { title: 'Chưa có câu trả lời', text: 'Các câu trả lời mới sẽ xuất hiện tại đây.' },
  reposts: { title: 'Chưa có bài đăng lại', text: 'Các bài được đăng lại sẽ xuất hiện tại đây.' },
};

export function ProfilePage() {
  const { username } = useParams();
  const navigate = useNavigate();
  const { user: me } = useAuth();
  const confirm = useConfirm();
  const [profile, setProfile] = useState<User | null>(null);
  const [tab, setTab] = useState<ProfileTab>('threads');
  const [posts, setPosts] = useState<Post[]>([]);
  const [replies, setReplies] = useState<ProfileReply[]>([]);
  const [profileLoading, setProfileLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [relation, setRelation] = useState<'followers' | 'following' | null>(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [followingBusy, setFollowingBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!selectedPost) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedPost(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPost]);

  useEffect(() => {
    if (username?.toLowerCase() === 'kmai') {
      openKmaiChat(navigate, true).catch(() => navigate('/messages', { replace: true }));
      return;
    }
    let active = true;
    setTab('threads');
    setProfileLoading(true);
    setError('');
    api<User>(`/users/${username}`)
      .then((user) => active && setProfile(user))
      .catch((reason) => active && setError((reason as Error).message))
      .finally(() => active && setProfileLoading(false));
    return () => { active = false; };
  }, [username, navigate]);

  useEffect(() => {
    const onCreated = (event: Event) => {
      const created = (event as CustomEvent<Post>).detail;
      if (!created || !me || username?.toLowerCase() !== me.username.toLowerCase()) return;
      if (tab === 'threads') {
        setPosts((current) => (current.some((p) => p.id === created.id) ? current : [created, ...current]));
      }
      setProfile((prev) => (prev ? { ...prev, posts_count: prev.posts_count + 1 } : prev));
    };
    const onDeleted = (event: Event) => {
      const deletedId = (event as CustomEvent<string>).detail;
      if (!deletedId) return;
      setPosts((current) => current.filter((item) => item.id !== deletedId));
      setProfile((prev) =>
        prev && me && username?.toLowerCase() === me.username.toLowerCase()
          ? { ...prev, posts_count: Math.max(0, prev.posts_count - 1) }
          : prev,
      );
    };
    window.addEventListener('kma:post-created', onCreated);
    window.addEventListener('kma:post-deleted', onDeleted);
    return () => {
      window.removeEventListener('kma:post-created', onCreated);
      window.removeEventListener('kma:post-deleted', onDeleted);
    };
  }, [me, username, tab]);

  useEffect(() => {
    if (username?.toLowerCase() === 'kmai') return;
    let active = true;
    setContentLoading(true);
    setError('');
    const path = tab === 'threads' ? '' : `/${tab}`;
    if (tab === 'replies') {
      api<Page<ProfileReply>>(`/feed/users/${username}${path}?limit=100`)
        .then((page) => active && setReplies(page.items))
        .catch((reason) => active && setError((reason as Error).message))
        .finally(() => active && setContentLoading(false));
    } else {
      api<Page<Post>>(`/feed/users/${username}${path}?limit=100`)
        .then((page) => active && setPosts(page.items))
        .catch((reason) => active && setError((reason as Error).message))
        .finally(() => active && setContentLoading(false));
    }
    return () => { active = false; };
  }, [tab, username]);

  const toggleFollow = async () => {
    if (!profile || followingBusy) return;
    setFollowingBusy(true); setActionError('');
    try {
      const wasActiveOrPending = profile.is_following || profile.has_pending_follow_request;
      if (wasActiveOrPending) {
        await api(`/users/${profile.id}/follow`, { method: 'DELETE' });
        setProfile({
          ...profile,
          is_following: false,
          has_pending_follow_request: false,
          followers_count: Math.max(0, profile.followers_count + (profile.is_following ? -1 : 0)),
        });
      } else {
        const res = await api<{ message: string }>(`/users/${profile.id}/follow`, { method: 'POST' });
        if (res.message === 'Requested') {
          setProfile({ ...profile, has_pending_follow_request: true });
        } else {
          setProfile({
            ...profile,
            is_following: true,
            has_pending_follow_request: false,
            followers_count: profile.followers_count + 1,
          });
        }
      }
    } catch (reason) { setActionError((reason as Error).message); }
    finally { setFollowingBusy(false); }
  };

  const openChat = async () => {
    if (!profile || chatBusy) return;
    setChatBusy(true); setActionError('');
    try {
      const conv = await api<Conversation>(`/messages/conversations/${profile.id}`, { method: 'POST' });
      navigate(`/messages/${conv.id}`);
    } catch (reason) {
      setActionError((reason as Error).message);
    } finally {
      setChatBusy(false);
    }
  };

  const toggleBlock = async () => {
    if (!profile || blockBusy) return;
    const blocking = !profile.is_blocked_by_me;
    setMenu(false);
    if (blocking) {
      const ok = await confirm({
        title: `Chặn @${profile.username}`,
        message: 'Hai bạn sẽ không thấy bài viết hay nhắn tin cho nhau.',
        confirmLabel: 'Chặn',
        danger: true,
      });
      if (!ok) return;
    }
    setBlockBusy(true);
    setActionError('');
    try {
      await api(`/users/${profile.id}/block`, { method: blocking ? 'POST' : 'DELETE' });
      setProfile({
        ...profile,
        is_blocked_by_me: blocking,
        is_following: blocking ? false : profile.is_following,
        has_pending_follow_request: blocking ? false : profile.has_pending_follow_request,
      });
      if (blocking) {
        setPosts([]);
        setReplies([]);
        setMessage(`Đã chặn @${profile.username}.`);
      } else {
        setMessage(`Đã bỏ chặn @${profile.username}.`);
      }
    } catch (reason) {
      setActionError((reason as Error).message);
    } finally {
      setBlockBusy(false);
    }
  };

  if (profileLoading) return <Loading />;
  if (!profile) return <ErrorState message={error || 'Không tìm thấy người dùng'} />;

  const hasItems = tab === 'replies' ? replies.length > 0 : posts.length > 0;
  const allTextOnly = tab !== 'replies' && posts.length > 0 && posts.every((p) => p.media.length === 0);

  return <>
    <section className="profile-head surface">
      <div className="profile-title">
        <Avatar user={profile} size={150} />
        <div>
          <div className="profile-identity"><h1>{profile.username}</h1><UserBadges user={profile} /></div>
          <div className="profile-buttons">
            {me?.id === profile.id
              ? <>
                  <Link className="secondary-btn" to="/edit-profile">Chỉnh sửa trang cá nhân</Link>
                  <Link className="secondary-btn square" to="/settings" aria-label="Cài đặt tài khoản" title="Cài đặt"><Settings size={18} /></Link>
                </>
              : profile.is_blocked_by_me
                ? <button className="secondary-btn" onClick={toggleBlock} disabled={blockBusy}>
                    <Ban size={15} /> {blockBusy ? 'Đang xử lý...' : 'Bỏ chặn'}
                  </button>
                : <>
                    <button className={profile.is_following || profile.has_pending_follow_request ? 'secondary-btn' : 'primary-btn wide'} onClick={toggleFollow} disabled={followingBusy}>
                      {profile.is_following ? 'Đang theo dõi' : profile.has_pending_follow_request ? 'Đã gửi yêu cầu' : <><UserPlus size={17} /> Theo dõi</>}
                    </button>
                    {(profile.role !== 'admin' || me?.role === 'admin') && !profile.is_bot && (
                      <button className="secondary-btn" onClick={openChat} disabled={chatBusy}>
                        <Send size={15} /> Nhắn tin
                      </button>
                    )}
                  </>}
            <div className="profile-options" ref={menuRef}><button type="button" className="secondary-btn square" aria-label="Tùy chọn trang cá nhân" aria-expanded={menu} onClick={() => setMenu(!menu)}><MoreHorizontal /></button>
              {menu && <div className="dropdown">
                <button type="button" onClick={() => { navigator.clipboard.writeText(`${window.location.origin}/${profile.username}`).then(() => setMessage('Đã sao chép liên kết trang cá nhân.')).catch(() => setActionError('Không thể sao chép liên kết.')); setMenu(false); }}>Sao chép liên kết</button>
                {me?.id !== profile.id && <button type="button" className={profile.is_blocked_by_me ? '' : 'danger'} onClick={toggleBlock}>{profile.is_blocked_by_me ? 'Bỏ chặn người dùng' : 'Chặn người dùng'}</button>}
                {me?.id !== profile.id && <button type="button" onClick={() => { setReporting(true); setMenu(false); }}>Báo cáo người dùng</button>}
                {me?.role === 'admin' && me.id !== profile.id && <button type="button" onClick={() => { setModerating(true); setMenu(false); }}>Kiểm duyệt tài khoản</button>}
              </div>}
            </div>
          </div>
          <div className="profile-stats">
            <span><b>{profile.posts_count}</b> bài viết</span>
            <button onClick={() => setRelation('followers')}><b>{profile.followers_count}</b> người theo dõi</button>
            <button onClick={() => setRelation('following')}>Đang theo dõi <b>{profile.following_count}</b> người</button>
          </div>
          <div className="profile-copy"><b>{profile.display_name}</b>
            {profile.bio && <p className="profile-bio">{profile.bio}</p>}
            {profile.website && (() => {
              const safeUrl = /^https?:\/\//i.test(profile.website.trim())
                ? profile.website.trim()
                : `https://${profile.website.trim()}`;
              return (
                <a
                  href={safeUrl}
                  className="profile-website-link"
                  onClick={(event) => {
                    event.preventDefault();
                    openExternalLink(safeUrl);
                  }}
                >
                  <LinkIcon size={13} /> {safeUrl.replace(/^https?:\/\//i, '')}
                </a>
              );
            })()}
          </div>
        </div>
      </div>
      {message && <p className="form-success action-feedback" role="status">{message}</p>}
      {actionError && <p className="form-error action-feedback" role="alert">{actionError}</p>}
      <div className="profile-tabs" role="tablist" aria-label="Nội dung trang cá nhân">
        <button className={tab === 'threads' ? 'active' : ''} onClick={() => setTab('threads')} role="tab" aria-selected={tab === 'threads'}><Grid3X3 /> BÀI VIẾT</button>
        <button className={tab === 'replies' ? 'active' : ''} onClick={() => setTab('replies')} role="tab" aria-selected={tab === 'replies'}><MessageCircle /> BÌNH LUẬN</button>
        <button className={tab === 'reposts' ? 'active' : ''} onClick={() => setTab('reposts')} role="tab" aria-selected={tab === 'reposts'}><Repeat2 /> ĐĂNG LẠI</button>
      </div>
    </section>
    {profile.is_blocked_by_me ? (
      <Empty title={`Bạn đã chặn @${profile.username}`} text="Bỏ chặn tài khoản này để xem lại bài viết và nhắn tin." />
    ) : contentLoading ? <Loading /> : error ? <ErrorState message={error} /> : !hasItems ? (
      <Empty title={emptyCopy[tab].title} text={emptyCopy[tab].text} />
    ) : tab === 'replies' ? (
      <div className="profile-reply-list">{replies.map((reply) => <ProfileReplyCard key={reply.id} reply={reply} />)}</div>
    ) : (
      <div className={`profile-grid ${allTextOnly ? 'text-only-grid' : ''}`}>{posts.map((post) => {
        const first = post.media[0];
        const isVideo = first?.mime_type.startsWith('video/');
        const isText = post.media.length === 0;
        return (
          <button
            type="button"
            className={isText ? 'profile-tile text-tile' : 'profile-tile'}
            key={`${tab}-${post.id}`}
            onClick={() => setSelectedPost(post)}
            aria-label={`Xem bài viết của ${post.author.username}`}
          >
            {isVideo ? (
              <video
                src={resolveMediaUrl(first.url)}
                poster={first.thumbnail_url ? resolveMediaUrl(first.thumbnail_url) : undefined}
                muted
                playsInline
                preload="metadata"
              />
            ) : first ? (
              <img src={resolveMediaUrl(first.url)} alt="" loading="lazy" />
            ) : (
              <div className={`text-tile-card ${post.content.trim().length <= 60 ? 'is-short' : ''}`}>
                <div className="text-tile-head">@{post.author.username}</div>
                <p className="text-tile-body">{post.content}</p>
                <div className="text-tile-foot">
                  <span>♥ {post.likes_count}</span>
                  <span><MessageCircle size={12} /> {post.replies_count}</span>
                </div>
              </div>
            )}
            {isVideo && (
              <span className="profile-tile-badge" aria-hidden="true">
                <Clapperboard size={14} />
              </span>
            )}
            {!isVideo && post.media.length > 1 && (
              <span className="profile-tile-badge" aria-hidden="true">
                <Copy size={13} />
              </span>
            )}
            {!isText && <i><HeartCount count={post.likes_count} /><MessageCircle /> {post.replies_count}</i>}
          </button>
        );
      })}</div>
    )}
    {selectedPost && <div className="post-view-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSelectedPost(null)}>
      <div className="post-view-dialog" role="dialog" aria-modal="true" aria-label="Chi tiết bài viết"><button className="post-view-close" onClick={() => setSelectedPost(null)} aria-label="Đóng"><X /></button><PostCard initial={selectedPost} onUpdate={(updated) => { setPosts((current) => current.map((post) => post.id === updated.id ? updated : post)); setSelectedPost(updated); }} onDelete={(id) => { setPosts((current) => current.filter((item) => item.id !== id)); setSelectedPost(null); }} /></div>
    </div>}
    {relation && <UserListDialog key={relation} title={relation === 'followers' ? 'Người theo dõi' : 'Đang theo dõi'} path={`/users/${profile.id}/${relation}`} onClose={() => setRelation(null)} />}
    {reporting && <ReportDialog target={{ user_id: profile.id }} onClose={() => setReporting(false)} onReported={() => { setReporting(false); setMessage('Đã gửi báo cáo người dùng cho quản trị viên.'); }} />}
    {moderating && <Dialog title="Kiểm duyệt tài khoản" onClose={() => setModerating(false)}><ModerationActions target={{ kind: 'users', id: profile.id }} /></Dialog>}
  </>;
}

function HeartCount({ count }: { count: number }) {
  return <><span aria-hidden="true">♥</span> {count}</>;
}
