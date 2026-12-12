import { Hash } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { PostCard } from '../components/PostCard';
import { Empty, ErrorState, Loading } from '../components/States';
import type { Page, Post } from '../types';

export function TagPage() {
  const { tag = '' } = useParams();
  const cleanTag = decodeURIComponent(tag).replace(/^#/, '');
  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [moreBusy, setMoreBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!cleanTag) return;
    setLoading(true);
    setError('');
    try {
      const data = await api<Page<Post>>(`/search/tags/${encodeURIComponent(cleanTag)}?limit=20`);
      setPosts(data.items);
      setTotal(data.total);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, [cleanTag]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async () => {
    if (moreBusy) return;
    setMoreBusy(true);
    setError('');
    try {
      const data = await api<Page<Post>>(
        `/search/tags/${encodeURIComponent(cleanTag)}?offset=${posts.length}&limit=20`,
      );
      setPosts((current) => [...current, ...data.items]);
      setTotal(data.total);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setMoreBusy(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <p className="eyebrow">CHỦ ĐỀ HASHTAG</p>
        <h1 className="tag-page-title">
          <Hash size={24} />
          {cleanTag}
        </h1>
        {!loading && <small className="tag-page-count muted">{total.toLocaleString('vi-VN')} bài viết</small>}
      </div>
      {error && <ErrorState message={error} retry={posts.length ? loadMore : load} />}
      {loading ? (
        <Loading />
      ) : posts.length ? (
        <div className="post-list">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              initial={post}
              onUpdate={(updated) => setPosts((current) => current.map((item) => (item.id === updated.id ? updated : item)))}
              onDelete={(id) => {
                setPosts((current) => current.filter((item) => item.id !== id));
                setTotal((count) => Math.max(0, count - 1));
              }}
            />
          ))}
        </div>
      ) : (
        !error && <Empty title={`Chưa có bài viết với #${cleanTag}`} text="Hãy là người đầu tiên chia sẻ bài viết gắn thẻ này." />
      )}
      {!loading && posts.length < total && !error && (
        <button className="secondary-btn load-more" disabled={moreBusy} onClick={loadMore}>
          {moreBusy ? 'Đang tải...' : 'Xem thêm'}
        </button>
      )}
    </>
  );
}
