import { api } from '../api';
import type { Conversation } from '../types';

export async function openKmaiChat(navigate: (to: string, opts?: { replace?: boolean }) => void, replace = false): Promise<void> {
  const conv = await api<Conversation>('/messages/kmai', { method: 'POST' });
  navigate(`/messages/${conv.id}`, { replace });
}
