import { Smile } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const EMOJI_GROUPS: { label: string; emojis: string[] }[] = [
  {
    label: 'Phổ biến',
    emojis: ['😀', '😂', '🥹', '😍', '🥰', '😎', '🤔', '😭', '👍', '❤️', '🔥', '✨', '🎉', '🙏', '💯', '👏'],
  },
  {
    label: 'Cảm xúc',
    emojis: ['😊', '😁', '🤣', '😅', '😉', '😌', '🤗', '😘', '😋', '😜', '🤪', '🤩', '🥳', '😴', '🤯', '😱'],
  },
  {
    label: 'Cử chỉ',
    emojis: ['👋', '👌', '✌️', '🤞', '🫶', '💪', '🤝', '🙌', '👀', '🫡', '🤷', '🤦', '💖', '💙', '💚', '💜'],
  },
  {
    label: 'Vui chơi & Đồ uống',
    emojis: ['☕', '🧋', '🍕', '🍜', '🍰', '🎵', '🎮', '💻', '📸', '🚀', '🌟', '🌈', '🐱', '🐶', '🍀', '☀️'],
  },
];

export function EmojiPicker({
  onSelect,
  disabled,
}: {
  onSelect: (emoji: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const group = EMOJI_GROUPS[tab] || EMOJI_GROUPS[0];

  return (
    <div className="emoji-picker-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-btn"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Chọn emoji"
        title="Chèn emoji"
        aria-expanded={open}
      >
        <Smile size={20} />
      </button>
      {open && (
        <div className="emoji-picker-popover" role="dialog" aria-label="Bảng emoji">
          <div className="emoji-picker-tabs">
            {EMOJI_GROUPS.map((item, idx) => (
              <button
                type="button"
                key={item.label}
                className={idx === tab ? 'active' : ''}
                onClick={() => setTab(idx)}
              >
                {item.emojis[0]}
              </button>
            ))}
          </div>
          <p className="emoji-picker-label">{group.label}</p>
          <div className="emoji-picker-grid">
            {group.emojis.map((emoji) => (
              <button
                type="button"
                key={emoji}
                className="emoji-cell"
                onClick={() => {
                  onSelect(emoji);
                  setOpen(false);
                }}
                aria-label={`Chèn ${emoji}`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
