import { formatDistanceToNow } from 'date-fns';
import { vi } from 'date-fns/locale';
import { BadgeCheck, CheckCircle2, Clock, Hand, Lock, Search, Send, ShieldAlert, ShieldCheck, ShieldOff, Trash2, UserCheck, UserMinus, UserX } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { useConfirm } from '../components/ConfirmDialog';
import { ModerationActions } from '../components/ModerationActions';
import { Empty, ErrorState, Loading } from '../components/States';
import { UserBadges } from '../components/UserBadges';
import type { AdminUserPage, Conversation, Page, User, UserSummary } from '../types';

type ReportTab = 'open' | 'processing' | 'resolved';
type Report = {
  id: string;
  reporter_id: string;
  reporter?: UserSummary | null;
  category?: string;
  post_id?: string;
  user_id?: string;
  reason: string;
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'rejected';
  moderator_id?: string | null;
  moderator?: UserSummary | null;
  resolution_note?: string;
  resolved_at?: string | null;
  message_sent?: boolean;
  email_sent?: boolean;
  created_at: string;
  updated_at?: string;
};
type ReportPage = Page<Report> & {
  open_count: number;
  processing_count: number;
  resolved_count: number;
  auto_delete_days: number;
};
type Target = { kind: 'posts' | 'users'; id: string };

const STATUS_LABELS: Record<string, string> = {
  active: 'Hoạt động',
  deactivated: 'Vô hiệu hóa',
  banned: 'Bị khóa',
};

const REPORT_CATEGORY_LABEL: Record<string, string> = {
  system: 'BÁO CÁO / HỖ TRỢ TỪ CÀI ĐẶT',
  post: 'BÁO CÁO BÀI VIẾT',
  user: 'BÁO CÁO NGƯỜI DÙNG',
};

function formatRelativeVi(iso: string): string {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: vi });
  } catch {
    return new Date(iso).toLocaleString('vi-VN');
  }
}

function ReportCard({
  report,
  tab,
  onClaimed,
  onResolved,
  onDeleted,
}: {
  report: Report;
  tab: ReportTab;
  onClaimed: (report: Report) => void;
  onResolved: (report: Report, feedback: string) => void;
  onDeleted: (reportId: string) => void;
}) {
  const confirm = useConfirm();
  const [note, setNote] = useState(report.resolution_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const category = report.category || (report.post_id ? 'post' : report.user_id ? 'user' : 'system');

  const claim = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const claimed = await api<Report>(`/admin/reports/${report.id}/claim`, { method: 'POST' });
      onClaimed(claimed);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const complete = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const next = await api<Report>(`/admin/reports/${report.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'resolved', resolution_note: note.trim() || null }),
      });
      const channels: string[] = [];
      if (next.message_sent) channels.push('Tin nhắn');
      if (next.email_sent) channels.push('Email');
      const feedback = channels.length
        ? `Đã hoàn thành báo cáo và gửi phản hồi qua ${channels.join(' & ')}.`
        : 'Đã hoàn thành xử lý báo cáo.';
      onResolved(next, feedback);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    const ok = await confirm({
      title: 'Xóa báo cáo',
      message: 'Xóa vĩnh viễn thẻ báo cáo đã hoàn thành này?',
      confirmLabel: 'Xóa báo cáo',
      danger: true,
    });
    if (!ok) return;
    setBusy(true); setError('');
    try {
      await api(`/admin/reports/${report.id}`, { method: 'DELETE' });
      onDeleted(report.id);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const target: Target | null = report.post_id
    ? { kind: 'posts', id: report.post_id }
    : report.user_id
      ? { kind: 'users', id: report.user_id }
      : null;

  return (
    <article className={`report-card surface ${category === 'system' ? 'system-report' : ''} ${tab === 'processing' ? 'claimed-report' : ''}`}>
      <div className="report-icon">
        {tab === 'resolved' ? <CheckCircle2 /> : <ShieldAlert />}
      </div>
      <div className="report-content">
        <div className="report-card-head">
          <p className="eyebrow">{REPORT_CATEGORY_LABEL[category] || 'BÁO CÁO'}</p>
          <span className="report-time-pill" title={new Date(report.created_at).toLocaleString('vi-VN')}>
            <Clock size={12} /> {formatRelativeVi(report.created_at)}
          </span>
        </div>
        <h3>{report.reason}</h3>
        {report.reporter && (
          <p className="report-reporter">
            Người gửi:{' '}
            <Link to={`/${report.reporter.username}`}>
              @{report.reporter.username}
              <UserBadges user={report.reporter} compact />
            </Link>
          </p>
        )}
        <p>{report.details || 'Không có mô tả bổ sung.'}</p>
        <small>
          Gửi lúc: {new Date(report.created_at).toLocaleString('vi-VN')}
          {tab === 'resolved' && report.resolved_at && (
            <> · Hoàn thành {formatRelativeVi(report.resolved_at)} ({new Date(report.resolved_at).toLocaleString('vi-VN')})</>
          )}
          {report.moderator && tab === 'resolved' && (
            <> · Bởi <b>@{report.moderator.username}</b></>
          )}
        </small>
        {tab === 'processing' && (
          <p className="report-owner-badge">
            <Lock size={13} /> Bạn đang nhận xử lý thẻ này — các quản trị viên khác không thể xem hoặc chỉnh sửa.
          </p>
        )}
        {target && (
          <p className="report-target">
            {target.kind === 'posts' ? 'Mã bài viết' : 'Mã tài khoản'}: <code>{target.id}</code>
          </p>
        )}
        {report.post_id && <Link className="notification-post-link" to={`/posts/${report.post_id}`}>Xem bài viết</Link>}

        {tab === 'open' && (
          <div className="report-actions">
            <button type="button" className="primary-btn" disabled={busy} onClick={claim}>
              <Hand size={15} /> {busy ? 'Đang nhận...' : 'Nhận xử lý'}
            </button>
          </div>
        )}

        {tab === 'processing' && (
          <>
            {target && <ModerationActions target={target} />}
            <label className="resolution-note">
              Phản hồi gửi người báo cáo (gửi đồng thời qua Tin nhắn &amp; Email)
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={2000}
                rows={3}
                disabled={busy}
                placeholder="Nhập kết quả xử lý hoặc phản hồi cho người gửi..."
              />
            </label>
            <div className="report-actions">
              <button type="button" className="primary-btn" disabled={busy} onClick={complete}>
                <CheckCircle2 size={15} /> {busy ? 'Đang gửi...' : 'Hoàn thành & Gửi phản hồi'}
              </button>
            </div>
          </>
        )}

        {tab === 'resolved' && (
          <>
            {report.resolution_note && (
              <div className="report-resolved-note">
                <b>Phản hồi đã gửi:</b> {report.resolution_note}
              </div>
            )}
            <div className="report-actions">
              <button type="button" className="secondary-btn danger" disabled={busy} onClick={remove}>
                <Trash2 size={14} /> {busy ? 'Đang xóa...' : 'Xóa thẻ'}
              </button>
            </div>
          </>
        )}

        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

export function AdminPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [section, setSection] = useState<'users' | 'reports'>('users');

  // Users management state
  const [users, setUsers] = useState<User[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [adminCount, setAdminCount] = useState(0);
  const [activeAdminCount, setActiveAdminCount] = useState(0);
  const [userQuery, setUserQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [usersNotice, setUsersNotice] = useState('');
  const [actingUserId, setActingUserId] = useState('');

  // Reports state (3 unified tabs: open -> processing -> resolved)
  const [reports, setReports] = useState<Report[]>([]);
  const [reportTab, setReportTab] = useState<ReportTab>('open');
  const [reportCounts, setReportCounts] = useState({ open: 0, processing: 0, resolved: 0 });
  const [autoDeleteDays, setAutoDeleteDays] = useState(10);
  const [autoDeleteDraft, setAutoDeleteDraft] = useState('10');
  const [autoDeleteBusy, setAutoDeleteBusy] = useState(false);
  const [reportsNotice, setReportsNotice] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [targetKind, setTargetKind] = useState<Target['kind']>('posts');
  const [target, setTarget] = useState<Target | null>(null);
  const loadRequest = useRef<AbortController | null>(null);

  const loadUsers = useCallback(async (offset = 0) => {
    if (user?.role !== 'admin') return;
    setUsersLoading(true);
    setUsersError('');
    try {
      const params = new URLSearchParams({ offset: String(offset), limit: '30' });
      if (userQuery.trim()) params.set('q', userQuery.trim());
      if (userStatusFilter) params.set('user_status', userStatusFilter);
      if (userRoleFilter) params.set('role', userRoleFilter);
      const page = await api<AdminUserPage>(`/admin/users?${params.toString()}`);
      setUsers((current) => (offset ? [...current, ...page.items] : page.items));
      setUsersTotal(page.total);
      setAdminCount(page.admin_count);
      setActiveAdminCount(page.active_admin_count);
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setUsersLoading(false);
    }
  }, [user?.role, userQuery, userStatusFilter, userRoleFilter]);

  useEffect(() => {
    if (section === 'users') loadUsers(0);
  }, [section, loadUsers]);

  const loadReports = useCallback(async (offset = 0) => {
    if (user?.role !== 'admin') return;
    loadRequest.current?.abort();
    const controller = new AbortController();
    loadRequest.current = controller;
    setBusy(true); setError('');
    try {
      const params = new URLSearchParams({ offset: String(offset), limit: '20', tab: reportTab });
      if (categoryFilter) params.set('category', categoryFilter);
      const page = await api<ReportPage>(`/admin/reports?${params.toString()}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setReports((current) => (offset ? [...current, ...page.items] : page.items));
      setTotal(page.total);
      setReportCounts({
        open: page.open_count ?? 0,
        processing: page.processing_count ?? 0,
        resolved: page.resolved_count ?? 0,
      });
      if (typeof page.auto_delete_days === 'number') {
        setAutoDeleteDays(page.auto_delete_days);
        setAutoDeleteDraft(String(page.auto_delete_days));
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [user?.role, reportTab, categoryFilter]);

  useEffect(() => {
    if (section !== 'reports') return;
    setReports([]);
    loadReports();
    return () => loadRequest.current?.abort();
  }, [section, loadReports]);

  if (user?.role !== 'admin') return <Navigate to="/" replace />;

  const adminLocked = adminCount <= 2;

  const handleUserAction = async (targetUser: User, action: 'deactivate' | 'ban' | 'unban' | 'delete') => {
    if (actingUserId) return;
    const confirmText: Record<typeof action, string> = {
      deactivate: `Vô hiệu hóa tài khoản @${targetUser.username}?`,
      ban: `Khóa tài khoản @${targetUser.username}?`,
      unban: `Kích hoạt / mở khóa lại tài khoản @${targetUser.username}?`,
      delete: `XÓA VĨNH VIỄN tài khoản @${targetUser.username}? Mọi bài viết, tin nhắn và dữ liệu liên quan sẽ bị xóa sạch và không thể khôi phục.`,
    };
    const ok = await confirm({
      title: action === 'delete' ? 'Xóa vĩnh viễn tài khoản' : 'Xác nhận thao tác',
      message: confirmText[action],
      confirmLabel: action === 'delete' ? 'Xóa vĩnh viễn' : 'Xác nhận',
      danger: action === 'delete' || action === 'ban',
    });
    if (!ok) return;
    setActingUserId(targetUser.id);
    setUsersError('');
    setUsersNotice('');
    try {
      if (action === 'delete') {
        await api(`/admin/users/${targetUser.id}`, { method: 'DELETE' });
        setUsers((prev) => prev.filter((item) => item.id !== targetUser.id));
        setUsersTotal((count) => Math.max(0, count - 1));
        if (targetUser.role === 'admin') {
          setAdminCount((c) => Math.max(0, c - 1));
          if (targetUser.status === 'active') setActiveAdminCount((c) => Math.max(0, c - 1));
        }
        setUsersNotice(`Đã xóa vĩnh viễn tài khoản @${targetUser.username}.`);
      } else {
        const updated = await api<User>(`/admin/users/${targetUser.id}/${action}`, {
          method: 'PATCH',
          body: JSON.stringify({ reason: null }),
        });
        setUsers((prev) =>
          prev
            .map((item) => (item.id === targetUser.id ? updated : item))
            .filter((item) => !userStatusFilter || item.status === userStatusFilter),
        );
        if (targetUser.role === 'admin' && targetUser.status !== updated.status) {
          setActiveAdminCount((c) => (updated.status === 'active' ? c + 1 : Math.max(0, c - 1)));
        }
        setUsersNotice(`Đã cập nhật trạng thái tài khoản @${targetUser.username}.`);
      }
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setActingUserId('');
    }
  };

  const handleToggleRole = async (targetUser: User) => {
    if (actingUserId) return;
    const nextRole = targetUser.role === 'admin' ? 'user' : 'admin';
    const prompt = nextRole === 'admin'
      ? `Cấp quyền Quản trị viên (ADMIN) cho @${targetUser.username}? Tài khoản sẽ mặc định có tích xanh.`
      : `Gỡ quyền Quản trị viên của @${targetUser.username}?`;
    const ok = await confirm({
      title: nextRole === 'admin' ? 'Cấp quyền Admin' : 'Gỡ quyền Admin',
      message: prompt,
      confirmLabel: nextRole === 'admin' ? 'Cấp quyền' : 'Gỡ quyền',
      danger: nextRole !== 'admin',
    });
    if (!ok) return;

    setActingUserId(targetUser.id);
    setUsersError('');
    setUsersNotice('');
    try {
      const updated = await api<User>(`/admin/users/${targetUser.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      setUsers((prev) =>
        prev
          .map((item) => (item.id === targetUser.id ? updated : item))
          .filter((item) => !userRoleFilter || item.role === userRoleFilter),
      );
      if (nextRole === 'admin') {
        setAdminCount((c) => c + 1);
        if (updated.status === 'active') setActiveAdminCount((c) => c + 1);
        setUsersNotice(`Đã thêm quyền Admin (kèm tích xanh) cho @${targetUser.username}.`);
      } else {
        setAdminCount((c) => Math.max(0, c - 1));
        if (updated.status === 'active') setActiveAdminCount((c) => Math.max(0, c - 1));
        setUsersNotice(`Đã gỡ quyền Admin của @${targetUser.username}.`);
      }
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setActingUserId('');
    }
  };

  const handleToggleVerify = async (targetUser: User) => {
    if (actingUserId) return;
    const nextVerified = !targetUser.is_verified;
    setActingUserId(targetUser.id);
    setUsersError('');
    setUsersNotice('');
    try {
      const updated = await api<User>(`/admin/users/${targetUser.id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ is_verified: nextVerified }),
      });
      setUsers((prev) => prev.map((item) => (item.id === targetUser.id ? updated : item)));
      setUsersNotice(
        nextVerified
          ? `Đã gắn tích xanh cho @${targetUser.username}.`
          : `Đã gỡ tích xanh của @${targetUser.username}.`,
      );
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setActingUserId('');
    }
  };

  const openAdminMessage = async (targetUserId: string) => {
    if (actingUserId) return;
    setActingUserId(targetUserId);
    try {
      const conv = await api<Conversation>(`/messages/conversations/${targetUserId}`, { method: 'POST' });
      navigate(`/messages/${conv.id}`);
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setActingUserId('');
    }
  };

  const selectTarget = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setTarget({ kind: targetKind, id: String(values.get('target_id')).trim() });
  };

  const handleClaimed = (claimed: Report) => {
    setReports((current) => current.filter((item) => item.id !== claimed.id));
    setTotal((value) => Math.max(0, value - 1));
    setReportCounts((prev) => ({
      ...prev,
      open: Math.max(0, prev.open - 1),
      processing: prev.processing + 1,
    }));
    setReportsNotice(`Đã nhận xử lý báo cáo "${claimed.reason}". Thẻ đã chuyển sang mục Xử lý của tôi.`);
  };

  const handleResolved = (resolved: Report, feedback: string) => {
    setReports((current) => current.filter((item) => item.id !== resolved.id));
    setTotal((value) => Math.max(0, value - 1));
    setReportCounts((prev) => ({
      ...prev,
      processing: Math.max(0, prev.processing - 1),
      resolved: prev.resolved + 1,
    }));
    setReportsNotice(feedback);
  };

  const handleDeletedReport = (reportId: string) => {
    setReports((current) => current.filter((item) => item.id !== reportId));
    setTotal((value) => Math.max(0, value - 1));
    setReportCounts((prev) => ({
      ...prev,
      resolved: Math.max(0, prev.resolved - 1),
    }));
    setReportsNotice('Đã xóa thẻ báo cáo đã hoàn thành.');
  };

  const saveAutoDeleteDays = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = Number.parseInt(autoDeleteDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      setError('Số ngày tự động xóa phải nằm trong khoảng 1 đến 365 ngày.');
      return;
    }
    setAutoDeleteBusy(true);
    setError('');
    setReportsNotice('');
    try {
      const res = await api<{ auto_delete_days: number; purged_count: number }>('/admin/reports/settings', {
        method: 'PATCH',
        body: JSON.stringify({ auto_delete_days: parsed }),
      });
      setAutoDeleteDays(res.auto_delete_days);
      setAutoDeleteDraft(String(res.auto_delete_days));
      setReportsNotice(
        res.purged_count > 0
          ? `Đã lưu: tự động xóa báo cáo đã xử lý sau ${res.auto_delete_days} ngày (đã dọn ${res.purged_count} thẻ cũ).`
          : `Đã lưu: tự động xóa báo cáo đã xử lý sau ${res.auto_delete_days} ngày.`,
      );
      if (res.purged_count > 0) loadReports(0);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setAutoDeleteBusy(false);
    }
  };

  return (
    <>
      <div className="page-header">
        <p className="eyebrow">HỆ THỐNG ĐA QUẢN TRỊ VIÊN (@{user.username})</p>
        <h1>Quản trị hệ thống</h1>
        <div className="admin-summary">
          <span>
            <ShieldCheck size={15} /> Hiện có <b>{adminCount}</b> Quản trị viên ({activeAdminCount} đang hoạt động)
          </span>
          <span className={adminLocked ? 'admin-lock-pill' : ''}>
            <Lock size={14} />{' '}
            {adminLocked
              ? 'Đang khóa cứng xóa / gỡ quyền Admin (số lượng <= 2)'
              : 'Khóa bảo vệ tự động bật khi số lượng Admin còn <= 2'}
          </span>
          <span>
            <Send size={14} /> Admin gửi tin nhắn 1 chiều · người dùng gửi yêu cầu qua Báo cáo trong Cài đặt
          </span>
        </div>
        <div className="profile-tabs admin-tabs" role="tablist" aria-label="Khu vực quản trị">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'users'}
            className={section === 'users' ? 'active' : ''}
            onClick={() => setSection('users')}
          >
            QUẢN LÝ TÀI KHOẢN ({usersTotal})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'reports'}
            className={section === 'reports' ? 'active' : ''}
            onClick={() => setSection('reports')}
          >
            BÁO CÁO &amp; KIỂM DUYỆT
          </button>
        </div>
      </div>

      {section === 'users' ? (
        <>
          <div className="admin-users-toolbar">
            <form
              className="search-box"
              onSubmit={(event) => {
                event.preventDefault();
                loadUsers(0);
              }}
            >
              <Search size={18} />
              <input
                value={userQuery}
                onChange={(event) => setUserQuery(event.target.value)}
                placeholder="Tìm username, tên hoặc email..."
              />
            </form>
            <select
              aria-label="Lọc vai trò"
              value={userRoleFilter}
              onChange={(event) => setUserRoleFilter(event.target.value)}
            >
              <option value="">Tất cả vai trò</option>
              <option value="admin">Quản trị viên</option>
              <option value="user">Thành viên</option>
            </select>
            <select
              aria-label="Lọc trạng thái tài khoản"
              value={userStatusFilter}
              onChange={(event) => setUserStatusFilter(event.target.value)}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="active">Đang hoạt động</option>
              <option value="deactivated">Đã vô hiệu hóa</option>
              <option value="banned">Đã bị khóa</option>
            </select>
          </div>

          {usersNotice && <p className="form-success action-feedback" role="status">{usersNotice}</p>}
          {usersError && <ErrorState message={usersError} retry={() => loadUsers(0)} />}

          <div className="admin-users-list">
            {users.map((person) => {
              const isBusy = actingUserId === person.id;
              const isSelf = person.id === user.id;
              const isPersonAdmin = person.role === 'admin';
              const lockProtected = isPersonAdmin && (adminLocked || isSelf);
              const lockTip = isSelf
                ? 'Không thể thao tác lên chính tài khoản của bạn'
                : isPersonAdmin && adminLocked
                  ? 'Khóa cứng: số lượng Admin đang <= 2'
                  : undefined;

              return (
                <article key={person.id} className="admin-user-card surface">
                  <div className="admin-user-info">
                    <Link to={`/${person.username}`} className="admin-user-identity">
                      <Avatar user={person} size={46} />
                      <div>
                        <b>
                          {person.display_name}
                          <UserBadges user={person} />
                        </b>
                        <small>@{person.username}</small>
                      </div>
                    </Link>
                    <span className={`status-pill status-${person.status}`}>
                      {STATUS_LABELS[person.status] || person.status}
                    </span>
                  </div>

                  <div className="admin-user-actions">
                    {!isSelf && person.status === 'active' && (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => openAdminMessage(person.id)}
                      >
                        <Send size={14} /> Nhắn tin
                      </button>
                    )}

                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={isBusy || isPersonAdmin}
                      title={isPersonAdmin ? 'Tài khoản Admin luôn có tích xanh mặc định' : undefined}
                      onClick={() => handleToggleVerify(person)}
                    >
                      <BadgeCheck size={14} />
                      {isPersonAdmin
                        ? 'Tích xanh (Mặc định)'
                        : person.is_verified
                          ? 'Gỡ tích xanh'
                          : 'Gắn tích xanh'}
                    </button>

                    <button
                      type="button"
                      className="secondary-btn"
                      disabled={isBusy || lockProtected}
                      title={lockTip}
                      onClick={() => handleToggleRole(person)}
                    >
                      {isPersonAdmin ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
                      {isPersonAdmin ? 'Gỡ Admin' : 'Thêm Admin'}
                    </button>

                    {person.status === 'active' ? (
                      <>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={isBusy || lockProtected}
                          title={lockTip}
                          onClick={() => handleUserAction(person, 'deactivate')}
                        >
                          <UserMinus size={14} /> Vô hiệu hóa
                        </button>
                        <button
                          type="button"
                          className="secondary-btn danger"
                          disabled={isBusy || lockProtected}
                          title={lockTip}
                          onClick={() => handleUserAction(person, 'ban')}
                        >
                          <UserX size={14} /> Khóa
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => handleUserAction(person, 'unban')}
                      >
                        <UserCheck size={14} /> Kích hoạt lại
                      </button>
                    )}

                    <button
                      type="button"
                      className="secondary-btn danger"
                      disabled={isBusy || lockProtected}
                      title={lockTip}
                      onClick={() => handleUserAction(person, 'delete')}
                    >
                      <Trash2 size={14} /> Xóa
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {usersLoading ? (
            <Loading />
          ) : !users.length && !usersError ? (
            <Empty title="Chưa có tài khoản phù hợp" text="Thử thay đổi bộ lọc vai trò hoặc từ khóa tìm kiếm." />
          ) : null}

          {!usersLoading && !usersError && users.length < usersTotal && (
            <button className="secondary-btn load-more" onClick={() => loadUsers(users.length)}>
              Xem thêm
            </button>
          )}
        </>
      ) : (
        <>
          <section className="admin-target surface">
            <h2>Quản lý nhanh theo mã UUID</h2>
            <p>Dán mã bài viết hoặc tài khoản từ báo cáo để xử lý.</p>
            <form className="feature-form" onSubmit={selectTarget}>
              <label>
                Đối tượng
                <select value={targetKind} onChange={(event) => setTargetKind(event.target.value as Target['kind'])}>
                  <option value="posts">Bài viết</option>
                  <option value="users">Tài khoản</option>
                </select>
              </label>
              <label>
                Mã đối tượng
                <input
                  name="target_id"
                  required
                  pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                  placeholder="Dán mã UUID bài viết hoặc tài khoản..."
                  title="Mã UUID gồm 36 ký tự"
                />
              </label>
              <button className="secondary-btn">Mở công cụ kiểm duyệt</button>
            </form>
            {target && <ModerationActions key={`${target.kind}-${target.id}`} target={target} />}
          </section>

          <div className="report-subtabs" role="tablist" aria-label="Trạng thái xử lý báo cáo">
            <button
              type="button"
              role="tab"
              aria-selected={reportTab === 'open'}
              className={reportTab === 'open' ? 'active' : ''}
              onClick={() => { setReportsNotice(''); setReportTab('open'); }}
            >
              Chưa xử lý <span>{reportCounts.open}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reportTab === 'processing'}
              className={reportTab === 'processing' ? 'active' : ''}
              onClick={() => { setReportsNotice(''); setReportTab('processing'); }}
            >
              Xử lý của tôi <span>{reportCounts.processing}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={reportTab === 'resolved'}
              className={reportTab === 'resolved' ? 'active' : ''}
              onClick={() => { setReportsNotice(''); setReportTab('resolved'); }}
            >
              Đã xử lý <span>{reportCounts.resolved}</span>
            </button>
          </div>

          <div className="admin-filter admin-filter-row report-toolbar">
            <label>
              Phân loại báo cáo
              <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                <option value="">Tất cả loại</option>
                <option value="system">Từ mục Cài đặt / Hỗ trợ</option>
                <option value="post">Báo cáo bài viết</option>
                <option value="user">Báo cáo người dùng</option>
              </select>
            </label>
            <form className="report-autodelete-form" onSubmit={saveAutoDeleteDays}>
              <span>Tự động xóa thẻ <b>đã xử lý</b> cũ hơn</span>
              <input
                type="number"
                min={1}
                max={365}
                value={autoDeleteDraft}
                onChange={(event) => setAutoDeleteDraft(event.target.value)}
                aria-label="Số ngày tự động xóa báo cáo đã xử lý"
                disabled={autoDeleteBusy}
              />
              <span>ngày</span>
              <button
                type="submit"
                className="secondary-btn"
                disabled={autoDeleteBusy || autoDeleteDraft === String(autoDeleteDays)}
              >
                {autoDeleteBusy ? 'Đang lưu...' : 'Lưu'}
              </button>
            </form>
          </div>
          {reportsNotice && <p className="form-success action-feedback" role="status">{reportsNotice}</p>}
          {error && <ErrorState message={error} retry={() => loadReports(reports.length)} />}
          <div className="report-list">
            {reports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                tab={reportTab}
                onClaimed={handleClaimed}
                onResolved={handleResolved}
                onDeleted={handleDeletedReport}
              />
            ))}
          </div>
          {busy ? (
            <Loading />
          ) : !reports.length && !error ? (
            <Empty
              title={
                reportTab === 'open'
                  ? 'Không có báo cáo chưa xử lý'
                  : reportTab === 'processing'
                    ? 'Bạn chưa nhận thẻ báo cáo nào'
                    : 'Chưa có báo cáo đã hoàn thành'
              }
              text={
                reportTab === 'open'
                  ? 'Các báo cáo mới sẽ hiển thị theo thứ tự lâu nhất trước.'
                  : reportTab === 'processing'
                    ? 'Chọn "Nhận xử lý" ở tab Chưa xử lý để bắt đầu phản hồi.'
                    : `Các thẻ đã hoàn thành quá ${autoDeleteDays} ngày sẽ tự động được dọn sạch.`
              }
            />
          ) : null}
          {!busy && !error && reports.length < total && (
            <button className="secondary-btn load-more" onClick={() => loadReports(reports.length)}>
              Xem thêm
            </button>
          )}
        </>
      )}
    </>
  );
}
