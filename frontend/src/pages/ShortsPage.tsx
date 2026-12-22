import { Bookmark, Clapperboard, Heart, MessageCircle, Play, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Avatar } from '../components/Avatar';
import { RepliesPanel } from '../components/RepliesPanel';
import { SharePostDialog } from '../components/SharePostDialog';
import { Empty, ErrorState, Loading } from '../components/States';
import { UserBadges } from '../components/UserBadges';
import { resolveMediaUrl } from '../utils/urls';
import type { Page, Post } from '../types';

function ShortCard({ initial }: { initial: Post }) {
  const [post, setPost] = useState(initial);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [heartBurst, setHeartBurst] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastTapRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
        video.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
      } else {
        video.pause();
        setPlaying(false);
      }
    }, { threshold: [0, 0.65, 1] });
    observer.observe(video);
    return () => observer.disconnect();
  }, []);

  const toggleVideo = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().then(() => setPlaying(true)).catch(() => null);
    else { video.pause(); setPlaying(false); }
  };

  const toggle = async (kind: 'likes' | 'bookmarks', active: boolean) => {
    const previous = post;
    setPost((current) => ({
      ...current,
      [kind === 'likes' ? 'liked' : 'bookmarked']: !active,
      ...(kind === 'likes' ? { likes_count: current.likes_count + (active ? -1 : 1) } : {}),
    }));
    try { await api(`/posts/${post.id}/${kind}`, { method: active ? 'DELETE' : 'POST' }); }
    catch { setPost(previous); }
  };

  const handleStageTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 260) {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      lastTapRef.current = 0;
      setHeartBurst(true);
      window.setTimeout(() => setHeartBurst(false), 650);
      if (!post.liked) toggle('likes', false);
      return;
    }
    lastTapRef.current = now;
    tapTimerRef.current = window.setTimeout(() => {
      toggleVideo();
    }, 240);
  };

  const video = post.media[0];
  return (
    <article className="short-card">
      <div className="short-stage">
        <video
          ref={videoRef}
          src={resolveMediaUrl(video.url)}
          muted={muted}
          loop
          playsInline
          preload="metadata"
          onClick={handleStageTap}
          onTimeUpdate={() => {
            const el = videoRef.current;
            if (el && el.duration) setProgress(Math.min(100, (el.currentTime / el.duration) * 100));
          }}
          aria-label={`Short của ${post.author.display_name}`}
        />
        {!playing && <button type="button" className="short-play" onClick={toggleVideo} aria-label="Phát video"><Play fill="currentColor" /></button>}
        {heartBurst && <span className="short-heart-burst" aria-hidden="true"><Heart size={76} fill="#e11d48" /></span>}
        <div className="short-gradient" />
        <div className="short-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>
        <div className="short-copy">
          <Link to={`/${post.author.username}`} className="short-author"><Avatar user={post.author} size={38} /><b>{post.author.username}</b><UserBadges user={post.author} compact /></Link>
          {post.content && <p>{post.content}</p>}
          <Link className="short-detail-link" to={`/posts/${post.id}`}>Chi tiết và tùy chọn bài viết</Link>
        </div>
        <div className="short-actions">
          <button className={post.liked ? 'active-like' : ''} onClick={() => toggle('likes', post.liked)} aria-label="Thích"><Heart fill={post.liked ? 'currentColor' : 'none'} /><span>{post.likes_count || ''}</span></button>
          <button onClick={() => setRepliesOpen(true)} aria-label="Bình luận" title="Bình luận"><MessageCircle /><span>{post.replies_count || ''}</span></button>
          <button onClick={() => setSharing(true)} aria-label="Chia sẻ"><Send /></button>
          <button className={post.bookmarked ? 'active-bookmark' : ''} onClick={() => toggle('bookmarks', post.bookmarked)} aria-label="Lưu"><Bookmark fill={post.bookmarked ? 'currentColor' : 'none'} /></button>
          <button onClick={() => setMuted((current) => !current)} aria-label={muted ? 'Bật âm thanh' : 'Tắt âm thanh'} title={muted ? 'Bật âm thanh' : 'Tắt âm thanh'}>{muted ? <VolumeX /> : <Volume2 />}</button>
        </div>
        {repliesOpen && <div className="short-replies">
          <header><b>Bình luận</b><button onClick={() => setRepliesOpen(false)} aria-label="Đóng bình luận"><X /></button></header>
          <RepliesPanel postId={post.id} authorUsername={post.author.username} onCountChange={(change) => setPost((current) => ({ ...current, replies_count: Math.max(0, current.replies_count + change) }))} />
        </div>}
      </div>
      {sharing && <SharePostDialog post={post} onClose={() => setSharing(false)} />}
    </article>
  );
}

export function ShortsPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const data = await api<Page<Post>>('/feed/shorts');
      setPosts(data.items);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const addShort = (event: Event) => {
      const post = (event as CustomEvent<Post>).detail;
      if (post.is_short) setPosts((current) => [post, ...current]);
    };
    window.addEventListener('kma:post-created', addShort);
    return () => window.removeEventListener('kma:post-created', addShort);
  }, []);

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={load} />;
  return (
    <section className="shorts-page">
      <div className="shorts-heading">
        <div><h1>Shorts</h1><p>Video ngắn từ cộng đồng KMAgram</p></div>
        <button className="short-create-btn" onClick={() => window.dispatchEvent(new Event('kma:create-short'))}><Clapperboard size={17} /> Tạo short</button>
      </div>
      {posts.length ? (
        <div className="shorts-feed">{posts.map((post) => <ShortCard key={post.id} initial={post} />)}</div>
      ) : (
        <Empty title="Chưa có video ngắn" text="Nhấn nút Tạo short để đăng video ngắn đầu tiên của bạn." />
      )}
    </section>
  );
}
