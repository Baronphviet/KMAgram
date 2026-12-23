export const MAX_POST_WORDS = 9999;
export const MAX_POST_CHARS = 150000;

export function countWords(text: string): number {
  const trimmed = (text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function isLongPost(text: string): boolean {
  if (!text) return false;
  if (text.length > 600) return true;
  return text.split('\n').length > 8;
}
