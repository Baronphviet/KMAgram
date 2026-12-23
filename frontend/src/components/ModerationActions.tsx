import { useState } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import { useConfirm } from './ConfirmDialog';

export function ModerationActions({ target, onRemoved }: {
  target: { kind: 'posts' | 'users'; id: string }; onRemoved?: () => void;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  if (user?.role !== 'admin') return null;
  const self = target.kind === 'users' && target.id === user.id;

  const act = async (action: 'block' | 'unblock' | 'delete' | 'ban' | 'unban' | 'deactivate') => {
    if (busy) return;
    const labels: Record<typeof action, string> = {
      block: 'Ẩn bài viết',
      unblock: 'Bỏ ẩn bài viết',
      delete: target.kind === 'posts' ? 'Xóa vĩnh viễn bài viết' : 'Xóa vĩnh viễn tài khoản',
      ban: 'Khóa tài khoản',
      unban: 'Mở khóa tài khoản',
      deactivate: 'Vô hiệu hóa tài khoản',
    };
    if (['block', 'delete', 'ban', 'deactivate'].includes(action)) {
      const ok = await confirm({
        title: labels[action],
        message: `${labels[action]} này?${action === 'delete' ? ' Thao tác này không thể hoàn tác.' : ''}`,
        confirmLabel: labels[action],
        danger: ['delete', 'ban'].includes(action),
      });
      if (!ok) return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      await api(`/admin/${target.kind}/${target.id}${action === 'delete' ? '' : `/${action}`}`, {
        method: action === 'delete' ? 'DELETE' : 'PATCH',
        ...(target.kind === 'users' && action !== 'delete' ? { body: JSON.stringify({ reason: reason.trim() || null }) } : {}),
      });
      setMessage(`${labels[action]} thành công.`);
      if (action === 'delete' || action === 'block') onRemoved?.();
    } catch (reasonErr) { setError((reasonErr as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="moderation-actions">
      <b>{target.kind === 'posts' ? 'Kiểm duyệt bài viết' : 'Kiểm duyệt tài khoản'}</b>
      {target.kind === 'users' && (
        <label>
          Lý do (tùy chọn)
          <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={busy || self} placeholder="Nhập lý do xử lý (không bắt buộc)..." />
        </label>
      )}
      <div>
        {target.kind === 'posts' ? (
          <>
            <button className="secondary-btn" disabled={busy} onClick={() => act('block')}>Ẩn bài</button>
            <button className="secondary-btn" disabled={busy} onClick={() => act('unblock')}>Bỏ ẩn</button>
            <button className="secondary-btn danger" disabled={busy} onClick={() => act('delete')}>Xóa bài</button>
          </>
        ) : (
          <>
            <button className="secondary-btn" disabled={busy || self} onClick={() => act('deactivate')}>Vô hiệu hóa</button>
            <button className="secondary-btn danger" disabled={busy || self} onClick={() => act('ban')}>Khóa tài khoản</button>
            <button className="secondary-btn" disabled={busy || self} onClick={() => act('unban')}>Mở khóa</button>
            <button className="secondary-btn danger" disabled={busy || self} onClick={() => act('delete')}>Xóa tài khoản</button>
          </>
        )}
      </div>
      {busy && <p role="status">Đang xử lý...</p>}
      {message && <p className="form-success" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {self && <small>Bạn không thể tự vô hiệu hóa, khóa hoặc xóa chính tài khoản của mình tại đây.</small>}
    </div>
  );
}
