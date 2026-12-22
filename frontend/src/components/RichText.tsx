import { Fragment } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { openKmaiChat } from '../utils/kmai';
import { openExternalLink } from '../utils/urls';

const URL_FIND_RE = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
const TRAILING_PUNCT = /[.,;:!?)\]}>'"]$/;

function cleanUrl(raw: string): string {
  let url = raw.trim();
  while (url && TRAILING_PUNCT.test(url)) {
    const last = url[url.length - 1];
    if (last === ')' && (url.match(/\(/g)?.length || 0) >= (url.match(/\)/g)?.length || 0)) {
      break;
    }
    url = url.slice(0, -1);
  }
  return url;
}

function normalizeHref(cleaned: string): string {
  return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
}

export function extractFirstUrl(text?: string | null): string | null {
  if (!text) return null;
  const match = text.match(URL_FIND_RE);
  if (!match || !match[0]) return null;
  const cleaned = cleanUrl(match[0]);
  if (!cleaned) return null;
  const normalized = normalizeHref(cleaned);
  return normalized.startsWith('http://') || normalized.startsWith('https://') ? normalized : null;
}

const COMBINED_TOKEN_RE = /((?:https?:\/\/|www\.)[^\s<>"']+)|(^|[^\p{L}\p{N}_.])(#[\p{L}\p{N}_]+|@[a-zA-Z0-9_.]{3,30})/gu;

export function RichText({ text }: { text: string }) {
  const navigate = useNavigate();
  if (!text) return null;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(COMBINED_TOKEN_RE)) {
    const fullIndex = match.index ?? 0;
    const urlToken = match[1];
    const prefix = match[2] ?? '';
    const socialToken = match[3];

    if (urlToken) {
      if (fullIndex > lastIndex) {
        nodes.push(text.slice(lastIndex, fullIndex));
      }
      const cleaned = cleanUrl(urlToken);
      const href = normalizeHref(cleaned);
      const trailing = urlToken.slice(cleaned.length);
      nodes.push(
        <a
          key={`url-${fullIndex}`}
          href={href}
          className="rich-link"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            openExternalLink(href);
          }}
        >
          {cleaned}
        </a>,
      );
      if (trailing) nodes.push(trailing);
      lastIndex = fullIndex + urlToken.length;
      continue;
    }

    if (socialToken) {
      const tokenStart = fullIndex + prefix.length;
      if (tokenStart > lastIndex) {
        nodes.push(text.slice(lastIndex, tokenStart));
      }
      if (socialToken.startsWith('#')) {
        const cleanTag = socialToken.slice(1);
        nodes.push(
          <Link key={`tag-${tokenStart}-${socialToken}`} to={`/tags/${encodeURIComponent(cleanTag)}`} className="rich-tag">
            {socialToken}
          </Link>,
        );
      } else {
        const username = socialToken.slice(1).toLowerCase();
        if (username === 'kmai') {
          nodes.push(
            <button
              type="button"
              key={`ai-${tokenStart}-${socialToken}`}
              className="rich-mention rich-mention-ai rich-mention-btn"
              onClick={(event) => {
                event.stopPropagation();
                openKmaiChat(navigate).catch(() => undefined);
              }}
              title="Mở trò chuyện với KMAI Chatbot"
            >
              {socialToken}
            </button>,
          );
        } else {
          nodes.push(
            <Link key={`m-${tokenStart}-${socialToken}`} to={`/${encodeURIComponent(username)}`} className="rich-mention">
              {socialToken}
            </Link>,
          );
        }
      }
      lastIndex = tokenStart + socialToken.length;
    }
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return (
    <>
      {nodes.map((node, index) => (
        <Fragment key={index}>{node}</Fragment>
      ))}
    </>
  );
}
