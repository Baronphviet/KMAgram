import asyncio
import html
import ipaddress
import logging
import re
import socket
import time
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import httpx

logger = logging.getLogger(__name__)

URL_RE = re.compile(r"(?:https?://|www\.)[^\s<>\"']+", re.IGNORECASE)
_TRAILING_PUNCT = ".,;:!?)]}>'\""
_PREVIEW_CACHE: dict[str, tuple[float, "LinkPreviewData"]] = {}
_CACHE_TTL_SECONDS = 3600
_CACHE_MAX_SIZE = 500
_MAX_HTML_BYTES = 512 * 1024
_MAX_REDIRECTS = 3


class UnsafeURLError(ValueError):
    pass


@dataclass(frozen=True)
class LinkPreviewData:
    url: str
    domain: str
    site_name: str | None = None
    title: str | None = None
    description: str | None = None
    image: str | None = None
    is_accessible: bool = True


def _clean_url(raw: str) -> str:
    url = raw.strip()
    while url and url[-1] in _TRAILING_PUNCT:
        if url[-1] == ")" and url.count("(") >= url.count(")"):
            break
        url = url[:-1]
    if url.lower().startswith("www."):
        url = f"https://{url}"
    return url


def extract_urls(text: str, limit: int = 3) -> list[str]:
    if not text:
        return []
    found: list[str] = []
    seen: set[str] = set()
    for match in URL_RE.findall(text):
        cleaned = _clean_url(match)
        if not cleaned or cleaned in seen:
            continue
        parsed = urlparse(cleaned)
        if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
            continue
        seen.add(cleaned)
        found.append(cleaned)
        if len(found) >= limit:
            break
    return found


def _known_service_hint(url: str, domain: str) -> tuple[str | None, str | None]:
    low_domain = domain.lower().removeprefix("www.")
    low_path = urlparse(url).path.lower()
    if low_domain == "docs.google.com":
        if "/spreadsheets" in low_path:
            return "Google Sheets", "Bảng tính Google Sheets"
        if "/document" in low_path:
            return "Google Docs", "Tài liệu Google Docs"
        if "/presentation" in low_path:
            return "Google Slides", "Bản trình bày Google Slides"
        if "/forms" in low_path:
            return "Google Forms", "Biểu mẫu Google Forms"
        return "Google Docs", "Tài liệu Google"
    if low_domain == "drive.google.com":
        return "Google Drive", "Tệp hoặc thư mục Google Drive"
    if low_domain == "github.com":
        return "GitHub", "Kho mã nguồn hoặc trang GitHub"
    if low_domain in ("youtube.com", "youtu.be", "m.youtube.com"):
        return "YouTube", "Video YouTube"
    if low_domain in ("facebook.com", "fb.watch", "m.facebook.com"):
        return "Facebook", "Nội dung trên Facebook"
    if low_domain in ("x.com", "twitter.com"):
        return "X", "Bài viết trên X"
    if low_domain == "tiktok.com":
        return "TikTok", "Video trên TikTok"
    if low_domain == "wikipedia.org" or low_domain.endswith(".wikipedia.org"):
        return "Wikipedia", "Bài viết trên Wikipedia"
    return None, None


def _check_ip_global(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    return (
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


def _validate_public_url_sync(url: str) -> tuple[str, str]:
    parsed = urlparse(url)
    if parsed.scheme.lower() not in ("http", "https"):
        raise UnsafeURLError("Chỉ hỗ trợ liên kết http hoặc https.")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise UnsafeURLError("URL không hợp lệ.")
    if (
        host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
        or ("." not in host and ":" not in host)
    ):
        raise UnsafeURLError("Không cho phép truy cập địa chỉ nội bộ.")

    # Direct IP literal check
    try:
        ipaddress.ip_address(host)
        if not _check_ip_global(host):
            raise UnsafeURLError("Không cho phép truy cập địa chỉ IP nội bộ.")
        return url, host
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise UnsafeURLError("Không thể phân giải tên miền.") from exc

    ips = {info[4][0] for info in infos if info and info[4]}
    if not ips or not all(_check_ip_global(ip) for ip in ips):
        raise UnsafeURLError("Liên kết trỏ tới địa chỉ nội bộ không an toàn.")

    return url, host


class _MetaHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_title = False
        self.title_parts: list[str] = []
        self.og: dict[str, str] = {}
        self.meta: dict[str, str] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]):
        t = tag.lower()
        if t == "title":
            self.in_title = True
            return
        if t == "meta":
            attr_map = {k.lower(): (v or "").strip() for k, v in attrs}
            content = attr_map.get("content", "")
            if not content:
                return
            prop = attr_map.get("property", "").lower()
            name = attr_map.get("name", "").lower()
            if prop and prop not in self.og:
                self.og[prop] = content
            if name and name not in self.meta:
                self.meta[name] = content

    def handle_endtag(self, tag: str):
        if tag.lower() == "title":
            self.in_title = False

    def handle_data(self, data: str):
        if self.in_title and data:
            self.title_parts.append(data)

    @property
    def parsed_title(self) -> str:
        raw = "".join(self.title_parts).strip()
        return html.unescape(re.sub(r"\s+", " ", raw))


def _fallback_preview(url: str, domain: str, is_accessible: bool = False) -> LinkPreviewData:
    site_name, hint_title = _known_service_hint(url, domain)
    display_domain = domain.removeprefix("www.")
    description = (
        f"Liên kết dẫn tới {site_name or display_domain}. "
        "Trang này yêu cầu đăng nhập hoặc không cho phép trích xuất xem trước công khai."
    )
    return LinkPreviewData(
        url=url,
        domain=display_domain,
        site_name=site_name or display_domain,
        title=hint_title or display_domain,
        description=description,
        image=None,
        is_accessible=is_accessible,
    )


async def fetch_link_preview(raw_url: str) -> LinkPreviewData:
    cleaned = _clean_url(raw_url)
    validated_url, domain = await asyncio.to_thread(_validate_public_url_sync, cleaned)

    now = time.monotonic()
    cached = _PREVIEW_CACHE.get(validated_url)
    if cached and now - cached[0] < _CACHE_TTL_SECONDS:
        return cached[1]

    display_domain = domain.removeprefix("www.")
    hint_site, hint_title = _known_service_hint(validated_url, domain)
    headers = {
        "User-Agent": "Mozilla/5.0 (compatible; KMAgramBot/1.0; +https://kmagram.local)",
        "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "vi,en;q=0.8",
    }

    current_url = validated_url
    result: LinkPreviewData | None = None
    try:
        async with httpx.AsyncClient(timeout=4.0, follow_redirects=False, headers=headers) as client:
            for _ in range(_MAX_REDIRECTS + 1):
                await asyncio.to_thread(_validate_public_url_sync, current_url)
                async with client.stream("GET", current_url) as resp:
                    if resp.status_code in (301, 302, 303, 307, 308):
                        loc = resp.headers.get("location")
                        if not loc:
                            break
                        next_url = urljoin(current_url, loc)
                        next_host = (urlparse(next_url).hostname or "").lower()
                        if "accounts.google.com" in next_host or "login" in next_host:
                            result = _fallback_preview(validated_url, domain, is_accessible=False)
                            break
                        current_url = next_url
                        continue

                    if resp.status_code >= 400:
                        result = _fallback_preview(validated_url, domain, is_accessible=False)
                        break

                    ctype = (resp.headers.get("content-type") or "").lower()
                    if "text/html" not in ctype and "application/xhtml" not in ctype:
                        result = LinkPreviewData(
                            url=validated_url,
                            domain=display_domain,
                            site_name=hint_site or display_domain,
                            title=hint_title or display_domain,
                            description=f"Tài nguyên tại {display_domain}",
                            image=None,
                            is_accessible=True,
                        )
                        break

                    chunks: list[bytes] = []
                    total = 0
                    async for chunk in resp.aiter_bytes():
                        chunks.append(chunk)
                        total += len(chunk)
                        if total >= _MAX_HTML_BYTES:
                            break
                    raw_html = b"".join(chunks).decode(resp.encoding or "utf-8", errors="ignore")
                    parser = _MetaHTMLParser()
                    parser.feed(raw_html)

                    title = (
                        parser.og.get("og:title")
                        or parser.meta.get("twitter:title")
                        or parser.parsed_title
                        or hint_title
                        or display_domain
                    )
                    description = (
                        parser.og.get("og:description")
                        or parser.meta.get("twitter:description")
                        or parser.meta.get("description")
                        or ""
                    )
                    image = parser.og.get("og:image") or parser.meta.get("twitter:image") or None
                    if image:
                        image = urljoin(current_url, image)
                        if not image.lower().startswith(("http://", "https://")):
                            image = None
                    site_name = parser.og.get("og:site_name") or hint_site or display_domain

                    low_title = title.lower()
                    is_login_wall = any(
                        tok in low_title for tok in ("sign in", "đăng nhập", "log in to")
                    ) and bool(hint_site)

                    if is_login_wall:
                        result = _fallback_preview(validated_url, domain, is_accessible=False)
                    else:
                        result = LinkPreviewData(
                            url=validated_url,
                            domain=display_domain,
                            site_name=html.unescape(site_name)[:80],
                            title=html.unescape(title)[:180],
                            description=html.unescape(re.sub(r"\s+", " ", description)).strip()[:300] or None,
                            image=image,
                            is_accessible=True,
                        )
                    break
    except UnsafeURLError:
        raise
    except Exception as exc:
        logger.debug("Link preview fetch failed for %s: %s", validated_url, exc)
        result = _fallback_preview(validated_url, domain, is_accessible=False)

    if result is None:
        result = _fallback_preview(validated_url, domain, is_accessible=False)

    if len(_PREVIEW_CACHE) >= _CACHE_MAX_SIZE:
        oldest_key = min(_PREVIEW_CACHE, key=lambda k: _PREVIEW_CACHE[k][0])
        _PREVIEW_CACHE.pop(oldest_key, None)
    _PREVIEW_CACHE[validated_url] = (now, result)
    return result
