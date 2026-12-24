import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { Page, Post } from '../types';
import { PostCard } from '../components/PostCard';
import { Empty, ErrorState, Loading } from '../components/States';
import { Link } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { readStoredSidebarWidth, ResizeHandle } from '../components/ResizeHandle';
import { StoryBar } from '../components/StoryBar';
import { UserBadges } from '../components/UserBadges';
import { useAuth } from '../App';

const SUGGESTIONS_STORAGE_KEY = 'kmagram_suggestions_width';
const SUGGESTIONS_DEFAULT = 287;
const SUGGESTIONS_MIN = 220;
const SUGGESTIONS_MAX = 420;

export function FeedPage({ mode }: { mode: 'home' | 'following' | 'saved' | 'all' }) {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [total, setTotal] = useState(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const [suggestionsWidth, setSuggestionsWidth] = useState(() =>
    readStoredSidebarWidth(SUGGESTIONS_STORAGE_KEY, SUGGESTIONS_DEFAULT, SUGGESTIONS_MIN, SUGGESTIONS_MAX),
  );
  const { user } = useAuth();
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await api<Page<Post>>(mode === 'all' ? '/posts' : mode === 'saved' ? '/bookmarks' : `/feed/${mode}`); setPosts(data.items); setTotal(data.total); }
    catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, [mode]);
  useEffect(() => { load(); }, [load]);
  const loadMore = async () => {
    setMoreBusy(true); setError('');
    try {
      const path = mode === 'all' ? '/posts' : mode === 'saved' ? '/bookmarks' : `/feed/${mode}`;
      const data = await api<Page<Post>>(`${path}?offset=${posts.length}&limit=20`);
      setPosts((current) => [...current, ...data.items]); setTotal(data.total);
    } catch (reason) { setError((reason as Error).message); }
    finally { setMoreBusy(false); }
  };
  useEffect(() => {
    const addPost = (event: Event) => {
      const created = (event as CustomEvent<Post>).detail;
      if (!created || mode === 'saved' || mode === 'following') return;
      setPosts((current) => {
        if (current.some((item) => item.id === created.id)) return current;
        setTotal((t) => t + 1);
        return [created, ...current];
      });
    };
    const updatePost = (event: Event) => {
      const updated = (event as CustomEvent<Post>).detail;
      if (!updated) return;
      setPosts((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    };
    const deletePost = (event: Event) => {
      const deletedId = (event as CustomEvent<string>).detail;
      if (!deletedId) return;
      setPosts((current) => current.filter((item) => item.id !== deletedId));
      setTotal((t) => Math.max(0, t - 1));
    };
    window.addEventListener('kma:post-created', addPost);
    window.addEventListener('kma:post-updated', updatePost);
    window.addEventListener('kma:post-deleted', deletePost);
    return () => {
      window.removeEventListener('kma:post-created', addPost);
      window.removeEventListener('kma:post-updated', updatePost);
      window.removeEventListener('kma:post-deleted', deletePost);
    };
  }, [mode]);

  const suggested = Array.from(new Map(posts.filter((post) => post.author.id !== user?.id).map((post) => [post.author.id, post.author])).values()).slice(0, 5);
  return <div
    className="feed-layout"
    style={{ '--suggestions-width': `${suggestionsWidth}px` } as React.CSSProperties}
  >
    <section className="feed-main">
      <div className="page-header feed-header">
        <div className="feed-tabs"><Link className={mode === 'home' ? 'active' : ''} to="/">Dành cho bạn</Link><Link className={mode === 'following' ? 'active' : ''} to="/following">Đang theo dõi</Link><Link className={mode === 'all' ? 'active' : ''} to="/posts">Tất cả bài viết</Link></div>
        {mode === 'saved' && <><p className="eyebrow">THƯ VIỆN CỦA BẠN</p><h1>Đã lưu</h1></>}
      </div>
      {mode === 'home' && <StoryBar />}
      {loading ? <Loading /> : posts.length ? <div className="post-list">{posts.map((post) => <PostCard key={post.id} initial={post} onUpdate={(updated) => setPosts((current) => current.map((item) => item.id === updated.id ? updated : item))} onDelete={(id) => { setPosts((old) => old.filter((p) => p.id !== id)); setTotal((current) => Math.max(0, current - 1)); }} />)}</div> : !error && <Empty title={mode === 'saved' ? 'Chưa có bài viết đã lưu' : 'Bảng tin đang yên tĩnh'} text={mode === 'saved' ? 'Nhấn biểu tượng lưu trên một bài viết để xem lại tại đây.' : 'Theo dõi thêm người hoặc chia sẻ bài viết đầu tiên.'} />}
      {error && <ErrorState message={error} retry={posts.length ? loadMore : load} />}
      {!loading && posts.length < total && !error && <button className="secondary-btn load-more" disabled={moreBusy} onClick={loadMore}>{moreBusy ? 'Đang tải...' : 'Xem thêm'}</button>}
    </section>
    {mode !== 'saved' && <aside className="suggestions">
      <ResizeHandle
        value={suggestionsWidth}
        min={SUGGESTIONS_MIN}
        max={SUGGESTIONS_MAX}
        defaultValue={SUGGESTIONS_DEFAULT}
        direction="left"
        storageKey={SUGGESTIONS_STORAGE_KEY}
        label="Kéo để chỉnh độ rộng cột gợi ý"
        onChange={setSuggestionsWidth}
      />
      {user && <Link className="current-account" to={`/${user.username}`}><Avatar user={user} size={44} /><span><b>{user.username}<UserBadges user={user} compact /></b><small>{user.display_name}</small></span><em>Trang cá nhân</em></Link>}
      <div className="suggestions-title"><b>Gợi ý cho bạn</b><Link to="/search">Xem tất cả</Link></div>
      {suggested.map((person) => <Link className="suggestion-row" to={`/${person.username}`} key={person.id}><Avatar user={person} size={36} /><span><b>{person.username}<UserBadges user={person} compact /></b><small>{person.followers_count != null ? `${person.followers_count} người theo dõi` : person.display_name}</small></span><em>Xem</em></Link>)}
      <p className="suggestions-footer">Giới thiệu · Trợ giúp · Quyền riêng tư<br />© 2026 KMAGRAM</p>
    </aside>}
  </div>;
}

