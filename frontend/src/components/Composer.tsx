import { ImagePlus, LoaderCircle, Send, Video, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import type { Media, Post } from '../types';
import { resolveMediaUrl } from '../utils/urls';
import { Avatar } from './Avatar';
import { MentionTextarea } from './MentionTextarea';
import { countWords, MAX_POST_CHARS, MAX_POST_WORDS } from '../utils/text';

const MAX_MEDIA = 10;
const MAX_SHORT_SECONDS = 60;

function getVideoDuration(file: File) {
  return new Promise<number>((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    let settled = false;
    const finish = (duration: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    const timer = window.setTimeout(() => finish(0), 4000);
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = () => finish(0);
    video.src = url;
  });
}

export function Composer({ onCreated, variant = 'post' }: { onCreated: (post: Post) => void; variant?: 'post' | 'short' }) {
  const { user } = useAuth();
  const [content, setContent] = useState('');
  const [media, setMedia] = useState<Media[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const isShort = variant === 'short';
  const maxMedia = isShort ? 1 : MAX_MEDIA;

  const upload = async (files?: FileList | null) => {
    if (!files?.length || busy) return;
    const selected = Array.from(files);
    if (media.length + selected.length > maxMedia) {
      setError(isShort ? 'Mỗi short chỉ gồm một video.' : `Mỗi bài viết được đăng tối đa ${MAX_MEDIA} ảnh hoặc video.`);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    const uploaded: Media[] = [];
    try {
      setBusy(true); setError('');
      if (isShort) {
        const file = selected[0];
        const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name);
        if (!isVideo) throw new Error('Short chỉ hỗ trợ tệp video.');
        const duration = await getVideoDuration(file);
        if (duration > MAX_SHORT_SECONDS) throw new Error('Short không được dài quá 60 giây.');
      }
      for (const file of selected) {
        const body = new FormData();
        body.append('file', file);
        uploaded.push(await api<Media>('/media', { method: 'POST', body }));
      }
      setMedia((current) => [...current, ...uploaded]);
    } catch (reason) {
      setMedia((current) => [...current, ...uploaded]);
      setError((reason as Error).message);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeMedia = async (item: Media) => {
    setMedia((current) => current.filter(({ id }) => id !== item.id));
    try {
      await api(`/media/${item.id}`, { method: 'DELETE' });
    } catch (reason) {
      setMedia((current) => current.some(({ id }) => id === item.id) ? current : [...current, item]);
      setError((reason as Error).message);
    }
  };

  const wordCount = countWords(content);
  const overWordLimit = wordCount > MAX_POST_WORDS;

  const submit = async () => {
    if (isShort && media.length !== 1) {
      setError('Hãy chọn một video trước khi đăng short.');
      return;
    }
    if (overWordLimit) {
      setError(`Bài viết không được vượt quá ${MAX_POST_WORDS.toLocaleString('vi-VN')} từ (hiện tại: ${wordCount.toLocaleString('vi-VN')} từ).`);
      return;
    }
    if (!content.trim() && !media.length) return;
    try {
      setBusy(true); setError('');
      const post = await api<Post>('/posts', {
        method: 'POST',
        body: JSON.stringify({ content, media_ids: media.map(({ id }) => id), is_short: isShort }),
      });
      setContent(''); setMedia([]); onCreated(post);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!user) return null;
  return (
    <section className={`composer surface ${isShort ? 'short-composer' : ''}`}>
      <Avatar user={user} />
      <div className="composer-body">
        {isShort && <p className="short-upload-hint"><Video /> Chọn video dọc, tối đa 60 giây</p>}
        <MentionTextarea
          value={content}
          onChange={(next) => setContent(next)}
          placeholder={isShort ? 'Viết chú thích cho short... (gõ @ để nhắc bạn bè)' : 'Bạn đang nghĩ gì? (tối đa 9.999 từ, gõ @ để nhắc bạn bè)'}
          rows={4}
          maxLength={MAX_POST_CHARS}
          disabled={busy}
          includeAi={false}
          className="composer-textarea"
        />
        {media.length > 0 && (
          <div className={`media-preview-grid ${media.length === 1 ? 'single' : ''}`}>
            {media.map((item) => (
              <div className="media-preview" key={item.id}>
                {item.mime_type.startsWith('video/')
                  ? <video src={resolveMediaUrl(item.url)} controls playsInline preload="metadata" />
                  : <img src={resolveMediaUrl(item.url)} alt="Ảnh chuẩn bị đăng" />}
                <button className="media-remove" onClick={() => removeMedia(item)} aria-label="Xóa tệp"><X /></button>
              </div>
            ))}
          </div>
        )}
        {error && <p className="form-error" role="alert" aria-live="assertive">{error}</p>}
        <div className="composer-actions">
          <button type="button" className="icon-btn accent" disabled={busy || media.length >= maxMedia} onClick={() => fileRef.current?.click()} aria-label={isShort ? 'Thêm short video' : 'Thêm ảnh hoặc video'}>{isShort ? <Video size={20} /> : <ImagePlus size={20} />}</button>
          <input ref={fileRef} type="file" accept={isShort ? 'video/*' : 'image/*,video/*'} multiple={!isShort} hidden onChange={(event) => upload(event.target.files)} />
          <span className={overWordLimit ? 'counter over' : wordCount >= 9000 ? 'counter warn' : 'counter'}>
            {wordCount.toLocaleString('vi-VN')} / {MAX_POST_WORDS.toLocaleString('vi-VN')} từ
          </span>
          <button type="button" className="primary-btn" disabled={busy || overWordLimit || (isShort ? media.length !== 1 : (!content.trim() && !media.length))} onClick={submit}>
            {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />} {isShort ? 'Đăng short' : 'Đăng'}
          </button>
        </div>
      </div>
    </section>
  );
}
