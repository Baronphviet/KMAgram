import { formatDistanceToNowStrict } from 'date-fns';
import { vi } from 'date-fns/locale';
import { CornerDownRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { ProfileReply } from '../types';
import { Avatar } from './Avatar';
import { RichText } from './RichText';
import { UserBadges } from './UserBadges';

export function ProfileReplyCard({ reply }: { reply: ProfileReply }) {
  const postAge = formatDistanceToNowStrict(new Date(reply.post.created_at), {
    addSuffix: true,
    locale: vi,
  });
  const replyAge = formatDistanceToNowStrict(new Date(reply.created_at), {
    addSuffix: true,
    locale: vi,
  });

  return (
    <article className="profile-reply surface">
      {reply.post.is_deleted ? (
        <div className="profile-reply-parent is-deleted">
          <div className="profile-reply-meta">
            <Link to={`/posts/${reply.post.id}`}>
              {reply.post.deleted_reason === 'moderator'
                ? 'Bài viết gốc đã bị quản trị viên gỡ bỏ'
                : 'Bài viết gốc đã bị tác giả xóa'}
            </Link>
          </div>
        </div>
      ) : (
        <div className="profile-reply-parent">
          <Link to={`/${reply.post.author.username}`}>
            <Avatar user={reply.post.author} size={34} />
          </Link>
          <div>
            <div className="profile-reply-meta">
              <Link to={`/${reply.post.author.username}`}>@{reply.post.author.username}<UserBadges user={reply.post.author} compact /></Link>
              <span>{postAge}</span>
            </div>
            <p className="profile-reply-parent-text"><RichText text={reply.post.content} /></p>
          </div>
        </div>
      )}
      <div className="profile-reply-answer">
        <div className="profile-reply-connector"><CornerDownRight /></div>
        <Link to={`/${reply.author.username}`}>
          <Avatar user={reply.author} size={38} />
        </Link>
        <div>
          <div className="profile-reply-meta">
            <Link to={`/${reply.author.username}`}>@{reply.author.username}<UserBadges user={reply.author} compact /></Link>
            <span>đã trả lời {replyAge}</span>
          </div>
          <p><RichText text={reply.content} /></p>
        </div>
      </div>
    </article>
  );
}
