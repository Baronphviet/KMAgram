import { Check, ShieldCheck, Sparkles } from 'lucide-react';

type BadgeUser = {
  username?: string;
  is_verified?: boolean;
  role?: 'user' | 'admin';
  is_bot?: boolean;
};

export function UserBadges({
  user,
  showRole = true,
  compact = false,
}: {
  user?: BadgeUser | null;
  showRole?: boolean;
  compact?: boolean;
}) {
  if (!user) return null;
  const isAdmin = user.role === 'admin';
  const isBot = Boolean(user.is_bot || user.username?.toLowerCase() === 'kmai');
  const isVerified = Boolean(user.is_verified || isAdmin || isBot);

  if (!isVerified && !isAdmin && !isBot) return null;

  return (
    <span className={`user-badges ${compact ? 'compact' : ''}`}>
      {isVerified && (
        <span className="verified-badge" title="Tài khoản đã xác minh" aria-label="Đã xác minh">
          <Check size={compact ? 9 : 10} strokeWidth={3.2} />
        </span>
      )}
      {showRole && isAdmin && (
        <span className="role-badge admin-badge" title="Quản trị viên hệ thống">
          <ShieldCheck size={compact ? 10 : 11} />
          ADMIN
        </span>
      )}
      {showRole && isBot && (
        <span className="role-badge ai-badge" title="Trợ lý AI chính thức của KMAgram">
          <Sparkles size={compact ? 10 : 11} />
          AI
        </span>
      )}
    </span>
  );
}
