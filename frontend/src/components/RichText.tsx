import { Fragment } from 'react';
import { Link } from 'react-router-dom';

const TOKEN_RE = /(^|[^\p{L}\p{N}_.])(#[\p{L}\p{N}_]+|@[a-zA-Z0-9_.]{3,30})/gu;

export function RichText({ text }: { text: string }) {
  if (!text) return null;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(TOKEN_RE)) {
    const fullIndex = match.index ?? 0;
    const prefix = match[1] ?? '';
    const token = match[2];
    const tokenStart = fullIndex + prefix.length;

    if (tokenStart > lastIndex) {
      nodes.push(text.slice(lastIndex, tokenStart));
    }

    if (token.startsWith('#')) {
      const cleanTag = token.slice(1);
      nodes.push(
        <Link key={`${tokenStart}-${token}`} to={`/tags/${encodeURIComponent(cleanTag)}`} className="rich-tag">
          {token}
        </Link>,
      );
    } else {
      const username = token.slice(1).toLowerCase();
      nodes.push(
        <Link key={`${tokenStart}-${token}`} to={`/${encodeURIComponent(username)}`} className="rich-mention">
          {token}
        </Link>,
      );
    }

    lastIndex = tokenStart + token.length;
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
