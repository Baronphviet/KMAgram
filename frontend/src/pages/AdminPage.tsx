import { CheckCircle2, Flag, Search, Send, ShieldAlert, ShieldCheck, Trash2, UserCheck, UserMinus, UserX } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import { Avatar } from '../components/Avatar';
import { ModerationActions } from '../components/ModerationActions';
import { Empty, ErrorState, Loading } from '../components/States';
import type { Conversation, Page, User } from '../types';

type Report = {
  id: string;
  reporter_id: string;
  post_id?: string;
  user_id?: string;
  reason: string;
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'rejected';
  resolution_note?: string;
  created_at: string;
};
type Target = { kind: 'posts' | 'users'; id: string };

const STATUS_LABELS: Record<string, string> = {
  active: 'Hoạt động',
  deactivated: 'Vô hiệu hóa',
  banned: 'Bị khóa',
};

function ReportCard({ report, onUpdate }: { report: Report; onUpdate: (report: Report) => void }) {
  const [note, setNote] = useState(report.resolution_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resolve = async (status: Report['status']) => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const next = await api<Report>(`/admin/reports/${report.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolution_note: note.trim() || null }),
      });
      onUpdate(next);
    } catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  };
  const target: Target | null = report.post_id
    ? { kind: 'posts', id: report.post_id }
    : report.user_id
      ? { kind: 'users', id: report.user_id }
      : null;
  return (
    <article className="report-card surface">
      <div className="report-icon"><ShieldAlert /></div>
      <div className="report-content">
        <p className="eyebrow">{report.post_id ? 'BÁO CÁO BÀI VIẾT' : 'BÁO CÁO NGƯỜI DÙNG'}</p>
        <h3>{report.reason}</h3>
        <p>{report.details || 'Không có mô tả bổ sung.'}</p>
        <small>
          {new Date(report.created_at).toLocaleString('vi-VN')} ·{' '}
          {report.status === 'open' ? 'Đang chờ' : report.status === 'reviewing' ? 'Đang xem xét' : report.status === 'resolved' ? 'Đã xử lý' : 'Đã bỏ qua'}
        </small>
        {target && (
          <p className="report-target">
            {target.kind === 'posts' ? 'Mã bài viết' : 'Mã tài khoản'}: <code>{target.id}</code>
          </p>
        )}
        {report.post_id && <Link className="notification-post-link" to={`/posts/${report.post_id}`}>Xem bài viết</Link>}
        {target && <ModerationActions target={target} />}
        <label className="resolution-note">
          Ghi chú xử lý
          <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={2} disabled={busy} />
        </label>
        <div className="report-actions">
          {report.status !== 'open' && <button className="secondary-btn" disabled={busy} onClick={() => resolve('open')}>Mở lại</button>}
          {report.status !== 'reviewing' && <button className="secondary-btn" disabled={busy} onClick={() => resolve('reviewing')}>Đang xem xét</button>}
          <button className="secondary-btn" disabled={busy} onClick={() => resolve('rejected')}>Bỏ qua</button>
          <button className="primary-btn" disabled={busy} onClick={() => resolve('resolved')}>{busy ? 'Đang lưu...' : 'Đã xử lý'}</button>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
    </article>
  );
}

export function AdminPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState<'users' | 'reports'>('users');

  // Users management state
  const [users, setUsers] = useState<User[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userQuery, setUserQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [actingUserId, setActingUserId] = useState('');

  // Reports state
  const [reports, setReports] = useState<Report[]>([]);
  const [filter, setFilter] = useState('');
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
      const page = await api<Page<User>>(`/admin/users?${params.toString()}`);
      setUsers((current) => (offset ? [...current, ...page.items] : page.items));
      setUsersTotal(page.total);
    } catch (reason) {
      setUsersError((reason as Error).message);
    } finally {
      setUsersLoading(false);
    }
  }, [user?.role, userQuery, userStatusFilter]);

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
      const page = await api<Page<Report>>(
        `/admin/reports?offset=${offset}&limit=20${filter ? `&report_status=${filter}` : ''}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setReports((current) => (offset ? [...current, ...page.items] : page.items));
      setTotal(page.total);
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [user?.role, filter]);

  useEffect(() => {
    if (section !== 'reports') return;
    setReports([]);
    loadReports();
    return () => loadRequest.current?.abort();
  }, [section, loadReports]);

  if (user?.role !== 'admin') return <Navigate to="/" replace />;

  const handleUserAction = async (targetUser: User, action: 'deactivate' | 'ban' | 'unban' | 'delete') => {
    if (actingUserId) return;
    const confirmText: Record<typeof action, string> = {
      deactivate: `Vô hiệu hóa tài khoản @${targetUser.username}?`,
      ban: `Khóa tài khoản @${targetUser.username}?`,
      unban: `Kích hoạt / mở khóa lại tài khoản @${targetUser.username}?`,
      delete: `XÓA VĨNH VIỄN tài khoản @${targetUser.username}? Mọi bài viết, tin nhắn và dữ liệu liên quan sẽ bị xóa sạch và không thể khôi phục.`,
    };
    if (!window.confirm(confirmText[action])) return;
    setActingUserId(targetUser.id);
    setUsersError('');
    try {
      if (action === 'delete') {
        await api(`/admin/users/${targetUser.id}`, { method: 'DELETE' });
        setUsers((prev) => prev.filter((item) => item.id !== targetUser.id));
        setUsersTotal((count) => Math.max(0, count - 1));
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
      }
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

  const updateReport = (next: Report) => {
    setReports((current) =>
      current.map((report) => (report.id === next.id ? next : report)).filter((report) => !filter || report.status === filter),
    );
    if (filter && next.status !== filter) setTotal((value) => Math.max(0, value - 1));
  };

  return (
    <>
      <div className="page-header">
        <p className="eyebrow">QUẢN TRỊ VIÊN DUY NHẤT (@{user.username})</p>
        <h1>Quản trị hệ thống</h1>
        <div className="admin-summary">
          <span><ShieldCheck size={15} /> Chỉ 1 tài khoản Admin có quyền truy cập khu vực này</span>
          <span><CheckCircle2 size={15} /> Tài khoản Admin chỉ gửi tin nhắn đi, không nhận tin nhắn đến</span>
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
            BÁO CÁO & KIỂM DUYỆT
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
                placeholder="Tìm theo username, tên hiển thị..."
              />
            </form>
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

          {usersError && <ErrorState message={usersError} retry={() => loadUsers(0)} />}

          <div className="admin-users-list">
            {users.map((person) => {
              const isBusy = actingUserId === person.id;
              return (
                <article key={person.id} className="admin-user-card surface">
                  <div className="admin-user-info">
                    <Link to={`/${person.username}`} className="admin-user-identity">
                      <Avatar user={person} size={46} />
                      <div>
                        <b>{person.display_name}</b>
                        <small>@{person.username}</small>
                      </div>
                    </Link>
                    <span className={`status-pill status-${person.status}`}>
                      {STATUS_LABELS[person.status] || person.status}
                    </span>
                  </div>

                  <div className="admin-user-actions">
                    {person.status === 'active' && (
                      <button
                        type="button"
                        className="secondary-btn"
                        disabled={isBusy}
                        onClick={() => openAdminMessage(person.id)}
                      >
                        <Send size={14} /> Nhắn tin
                      </button>
                    )}
                    {person.status === 'active' ? (
                      <>
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={isBusy}
                          onClick={() => handleUserAction(person, 'deactivate')}
                        >
                          <UserMinus size={14} /> Vô hiệu hóa
                        </button>
                        <button
                          type="button"
                          className="secondary-btn danger"
                          disabled={isBusy}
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
                      disabled={isBusy}
                      onClick={() => handleUserAction(person, 'delete')}
                    >
                      <Trash2 size={14} /> Xóa tài khoản
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {usersLoading ? (
            <Loading />
          ) : !users.length && !usersError ? (
            <Empty title="Chưa có tài khoản thành viên" text="Chưa có tài khoản người dùng nào phù hợp bộ lọc." />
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
                  placeholder="Dán mã bài viết hoặc tài khoản"
                  title="Mã UUID gồm 36 ký tự"
                />
              </label>
              <button className="secondary-btn">Mở công cụ kiểm duyệt</button>
            </form>
            {target && <ModerationActions key={`${target.kind}-${target.id}`} target={target} />}
          </section>

          <div className="admin-filter">
            <label>
              Trạng thái báo cáo ({total})
              <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                <option value="">Tất cả</option>
                <option value="open">Đang chờ</option>
                <option value="reviewing">Đang xem xét</option>
                <option value="resolved">Đã xử lý</option>
                <option value="rejected">Đã bỏ qua</option>
              </select>
            </label>
          </div>
          {error && <ErrorState message={error} retry={() => loadReports(reports.length)} />}
          <div className="report-list">
            {reports.map((report) => (
              <ReportCard key={report.id} report={report} onUpdate={updateReport} />
            ))}
          </div>
          {busy ? (
            <Loading />
          ) : !reports.length && !error ? (
            <Empty title="Không có báo cáo" text="Không có báo cáo nào phù hợp với bộ lọc hiện tại." />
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
