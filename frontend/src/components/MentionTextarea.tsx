import { Fragment, useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, RefObject } from 'react';
import { api } from '../api';
import type { UserSummary } from '../types';
import { Avatar } from './Avatar';
import { UserBadges } from './UserBadges';

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  required?: boolean;
  includeAi?: boolean;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  onSubmitShortcut?: () => void;
  className?: string;
};

type MentionToken = {
  start: number;
  end: number;
  query: string;
};

const HIGHLIGHT_RE = /(^|[^\p{L}\p{N}_.])(@[a-zA-Z0-9_.]{3,30})/gu;

function detectMention(value: string, cursor: number): MentionToken | null {
  const before = value.slice(0, cursor);
  const match = before.match(/(^|[^\p{L}\p{N}_.])@([a-zA-Z0-9_.]*)$/u);
  if (!match) return null;
  const query = match[2] ?? '';
  const start = cursor - query.length - 1;
  return { start, end: cursor, query };
}

function renderBackdrop(text: string) {
  if (!text) return null;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(HIGHLIGHT_RE)) {
    const fullIndex = match.index ?? 0;
    const prefix = match[1] ?? '';
    const token = match[2];
    const start = fullIndex + prefix.length;
    if (start > lastIndex) nodes.push(text.slice(lastIndex, start));
    const isAi = token.toLowerCase() === '@kmai';
    nodes.push(
      <mark key={`${start}-${token}`} className={isAi ? 'mention-inline-ai' : 'mention-inline-bold'}>
        {token}
      </mark>,
    );
    lastIndex = start + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  if (text.endsWith('\n')) nodes.push('\u200b');
  return nodes.map((node, i) => <Fragment key={i}>{node}</Fragment>);
}

export function MentionTextarea({
  value,
  onChange,
  placeholder,
  rows = 2,
  maxLength = 500,
  disabled,
  autoFocus,
  required,
  includeAi = false,
  textareaRef,
  onSubmitShortcut,
  className,
}: Props) {
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef || innerRef;
  const wrapRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const [mention, setMention] = useState<MentionToken | null>(null);
  const [items, setItems] = useState<UserSummary[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [openUpward, setOpenUpward] = useState(false);

  useEffect(() => {
    if (!mention) {
      setItems([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({
        q: mention.query,
        limit: '7',
        include_ai: includeAi ? 'true' : 'false',
      });
      api<UserSummary[]>(`/search/mentions?${params.toString()}`)
        .then((res) => {
          if (!active) return;
          setItems(res);
          setActiveIndex(0);
          const rect = wrapRef.current?.getBoundingClientRect();
          if (rect) {
            const spaceBelow = window.innerHeight - rect.bottom;
            setOpenUpward(spaceBelow < 240 && rect.top > 220);
          }
        })
        .catch(() => {
          if (active) setItems([]);
        });
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mention?.query, mention?.start, includeAi, Boolean(mention)]);

  const syncScroll = () => {
    if (backdropRef.current && ref.current) {
      backdropRef.current.scrollTop = ref.current.scrollTop;
      backdropRef.current.scrollLeft = ref.current.scrollLeft;
    }
  };

  useEffect(() => {
    syncScroll();
  }, [value]);

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value.slice(0, maxLength);
    onChange(nextValue);
    const cursor = event.target.selectionStart ?? nextValue.length;
    setMention(detectMention(nextValue, cursor));
    syncScroll();
  };

  const selectUser = (person: UserSummary) => {
    if (!mention) return;
    const before = value.slice(0, mention.start);
    const after = value.slice(mention.end);
    const insert = `@${person.username} `;
    const next = (before + insert + after).slice(0, maxLength);
    onChange(next);
    setMention(null);
    setItems([]);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (el) {
        const nextCursor = Math.min(next.length, before.length + insert.length);
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
        syncScroll();
      }
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && items.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((idx) => (idx + 1) % items.length);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((idx) => (idx - 1 + items.length) % items.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        selectUser(items[activeIndex] || items[0]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMention(null);
        setItems([]);
        return;
      }
    }

    if (event.key === 'Enter' && !event.shiftKey && onSubmitShortcut) {
      event.preventDefault();
      onSubmitShortcut();
    }
  };

  const usePlainMode = value.length > 5000;

  return (
    <div className="mention-field-wrap" ref={wrapRef}>
      <div className={`mention-editor-stack ${usePlainMode ? 'plain-mode' : ''}`}>
        {!usePlainMode && (
          <div
            ref={backdropRef}
            className={`mention-backdrop ${className || ''}`}
            aria-hidden="true"
          >
            {renderBackdrop(value)}
          </div>
        )}
        <textarea
          ref={ref}
          className={`mention-input-overlay ${usePlainMode ? 'plain-mode' : ''} ${className || ''}`}
          value={value}
          onChange={handleChange}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            window.setTimeout(() => {
              setMention(null);
              setItems([]);
            }, 160);
          }}
          placeholder={placeholder}
          rows={rows}
          maxLength={maxLength}
          disabled={disabled}
          autoFocus={autoFocus}
          required={required}
        />
      </div>
      {mention && items.length > 0 && (
        <div
          className={`mention-popover ${openUpward ? 'upward' : 'downward'}`}
          role="listbox"
          aria-label="Gợi ý nhắc tên"
        >
          {items.map((person, index) => (
            <button
              type="button"
              key={person.id}
              role="option"
              aria-selected={index === activeIndex}
              className={`mention-option ${index === activeIndex ? 'active' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                selectUser(person);
              }}
              onMouseEnter={() => setActiveIndex(index)}
            >
              <Avatar user={person} size={30} />
              <div className="mention-option-meta">
                <b>
                  {person.display_name}
                  <UserBadges user={person} compact />
                </b>
                <small>
                  @{person.username}
                  {person.is_bot ? ' · Chatbot AI (nhấp để chat)' : ''}
                </small>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
