import type { User } from '../types';
import { resolveMediaUrl } from '../utils/urls';

export function Avatar({ user, size = 42 }: { user: Pick<User, 'avatar_url' | 'display_name'>; size?: number }) {
  const initials = (user.display_name || '?').split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase() || '?';
  const src = resolveMediaUrl(user.avatar_url);
  return src ? (
    <img className="avatar" src={src} alt={user.display_name} style={{ width: size, height: size }} />
  ) : (
    <span className="avatar avatar-fallback" style={{ width: size, height: size, fontSize: Math.max(11, size / 3) }}>{initials}</span>
  );
}
