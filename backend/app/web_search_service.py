import asyncio
import html
import logging
import re
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Literal
from urllib.parse import quote

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

SearchKind = Literal["entity_lookup", "realtime_news"]

_CACHE_MAX_SIZE = 200
_TTL_NEWS_SECONDS = 10 * 60
_TTL_WIKI_SECONDS = 60 * 60
_MAX_CONTEXT_CHARS = 1400

_SEARCH_CACHE: dict[tuple[str, str], tuple[float, float, str]] = {}

_USER_AGENT = "KMAgramBot/1.0 (+https://kmagram.local; contact: kmai@system.kmagram.local)"

_MENTION_PREFIX_RE = re.compile(r"^\s*(?:@kmai[\s,!?.:;\-–—]*)+", re.IGNORECASE)
_URL_RE = re.compile(r"https?://\S+", re.IGNORECASE)
_SPACE_RE = re.compile(r"\s+")

_INTERNAL_ONLY_RE = re.compile(
    r"(tóm\s*tắt\s*(bài\s*(viết|này)?|nội\s*dung|comment|bình\s*luận)|"
    r"dịch\s*(bài|đoạn|nội\s*dung|sang)|"
    r"bài\s*(viết|này)\s*(nói\s*gì|viết\s*gì|là\s*gì|có\s*gì)|"
    r"ảnh\s*(này|số\s*\d+|thứ\s*\d+|đầu|cuối)?\s*(có\s*gì|là\s*gì|nói\s*gì|mô\s*tả)|"
    r"bình\s*luận\s*(nói\s*gì|có\s*gì)|"
    r"summarize\s+this\s+post|translate\s+this\s+post)",
    re.IGNORECASE,
)

_WEATHER_QUERY_RE = re.compile(
    r"(thời\s*tiết|nhiệt\s*độ|bao\s*nhiêu\s*độ|dự\s*báo\s*thời\s*tiết|"
    r"trời\s*(mưa|nắng|lạnh|nóng)|độ\s*ẩm|weather|forecast)",
    re.IGNORECASE,
)

_REALTIME_NEWS_RE = re.compile(
    r"(tin\s*tức|mới\s*nhất|hôm\s*nay|tuần\s*này|tháng\s*này|gần\s*đây|vừa\s*ra\s*mắt|"
    r"vừa\s*xảy\s*ra|cập\s*nhật|giá\s*vàng|tỷ\s*giá|tỉ\s*giá|tỉ\s*số|tỷ\s*số|"
    r"kết\s*quả\s*(bóng\s*đá|trận|giải)|lịch\s*thi\s*đấu|bảng\s*xếp\s*hạng|"
    r"sự\s*kiện|drama|hot\s*trend|latest\s+news|breaking\s+news|today\s+news)",
    re.IGNORECASE,
)

_ENTITY_LOOKUP_RE = re.compile(
    r"(ca\s*sĩ|nghệ\s*sĩ|rapper|nhạc\s*sĩ|nhóm\s*nhạc|ban\s*nhạc|diễn\s*viên|"
    r"đạo\s*diễn|tác\s*giả|nhà\s*văn|nhà\s*khoa\s*học|cầu\s*thủ|vận\s*động\s*viên|"
    r"bài\s*hát|album|mv\s+|bộ\s*phim|phim\s+|series|anime|manga|"
    r"là\s*ai|ai\s*là|tiểu\s*sử|sinh\s*năm|quê\s*(ở\s*đâu|quán)|bao\s*nhiêu\s*tuổi|"
    r"thủ\s*đô\s*(của)?|dân\s*số|diện\s*tích|đất\s*nước|quốc\s*gia|"
    r"học\s*viện|trường\s*đại\s*học|công\s*ty|tập\s*đoàn|"
    r"là\s*gì\??$|giải\s*thích\s+về|thông\s*tin\s+về|cho\s+(mình|tôi)\s+biết\s+về|"
    r"who\s+is|what\s+is|biography|wiki)",
    re.IGNORECASE,
)

_QUESTION_TAIL_RE = re.compile(
    r"\s+(là\s*ai|ai\s*vậy|là\s*gì|gì\s*vậy|sinh\s*năm\s*nào|bao\s*nhiêu\s*tuổi|"
    r"quê\s*ở\s*đâu|ở\s*đâu|có\s*gì\s*nổi\s*bật|có\s*gì\s*mới|có\s*gì\s*hot|"
    r"mới\s*nhất\s*hôm\s*nay|hôm\s*nay\s*thế\s*nào|thế\s*nào|như\s*thế\s*nào|"
    r"không\??|vậy\??|nhỉ\??|nhé\??|ạ\??)+$",
    re.IGNORECASE,
)

_NEWS_FILLER_RE = re.compile(
    r"\b(tin\s*tức|mới\s*nhất|hôm\s*nay|gần\s*đây|tuần\s*này|tháng\s*này|"
    r"hiện\s*nay|hiện\s*tại|có\s*gì\s*nổi\s*bật|có\s*gì\s*mới|có\s*gì\s*hot|"
    r"về|cập\s*nhật|cho\s*mình|cho\s*tôi|giúp\s*mình|latest|news|today)\b",
    re.IGNORECASE,
)

_QUERY_PREFIX_RE = re.compile(
    r"^\s*(?:cho\s+(?:mình|tôi|em|anh|chị)\s+(?:hỏi|biết|xem)(?:\s+về)?|"
    r"hãy\s+(?:tìm|tra\s*cứu|giới\s*thiệu|cho\s*biết)(?:\s+về)?|"
    r"tìm\s*(?:kiếm|hiểu|thông\s*tin)(?:\s+về)?|"
    r"tra\s*cứu(?:\s+về)?|"
    r"thông\s*tin\s+về|"
    r"tin\s*tức(?:\s+về)?|"
    r"tiểu\s*sử(?:\s+của)?|"
    r"hỏi\s+về|"
    r"ai\s+là|"
    r"who\s+is|what\s+is)\s+",
    re.IGNORECASE,
)

_GENERIC_ENTITY_PREFIX_RE = re.compile(
    r"^\s*(?:ca\s*sĩ|nghệ\s*sĩ|rapper|nhạc\s*sĩ|nhóm\s*nhạc|ban\s*nhạc|"
    r"diễn\s*viên|đạo\s*diễn|tác\s*giả|cầu\s*thủ|bài\s*hát|bộ\s*phim|phim)\s+",
    re.IGNORECASE,
)

_RSS_TAG_RE = re.compile(r"<[^>]+>")


@dataclass(frozen=True)
class SearchPlan:
    kind: SearchKind
    query: str
    wiki_query: str


def reset_search_cache() -> None:
    _SEARCH_CACHE.clear()


def _clean_prompt_text(prompt: str) -> str:
    text = _MENTION_PREFIX_RE.sub("", prompt or "")
    text = _URL_RE.sub(" ", text)
    return _SPACE_RE.sub(" ", text).strip(" ?!.,;:")


def _extract_wiki_query(cleaned: str) -> str:
    q = _QUERY_PREFIX_RE.sub("", cleaned).strip(" ?!.,;:")
    q = _QUESTION_TAIL_RE.sub("", q).strip(" ?!.,;:")
    q = _GENERIC_ENTITY_PREFIX_RE.sub("", q).strip(" ?!.,;:")
    # Drop trailing filler words
    q = re.sub(r"\s+(là\s*ai|là\s*gì|của\s*nước\s*nào|ở\s*đâu)$", "", q, flags=re.IGNORECASE).strip()
    if not q:
        q = cleaned
    return q[:100]


def _extract_news_query(cleaned: str) -> str:
    q = _QUERY_PREFIX_RE.sub("", cleaned).strip(" ?!.,;:")
    q = _QUESTION_TAIL_RE.sub("", q).strip(" ?!.,;:")
    focused = _SPACE_RE.sub(" ", _NEWS_FILLER_RE.sub(" ", q)).strip(" ?!.,;:-")
    if len(focused) >= 2:
        return focused[:100]
    return (q or cleaned)[:100]


def plan_external_search(user_prompt: str, *, dm_mode: bool = False) -> SearchPlan | None:
    if not settings.kmai_web_search_enabled:
        return None
    cleaned = _clean_prompt_text(user_prompt)
    if len(cleaned) < 4:
        return None

    # Weather lookup is intentionally omitted per product scope
    if _WEATHER_QUERY_RE.search(cleaned) and not re.search(r"(tin\s*tức|news)", cleaned, re.IGNORECASE):
        return None

    # Ignore pure post/image internal actions unless user explicitly asks external news/entity
    is_news = bool(_REALTIME_NEWS_RE.search(cleaned))
    is_entity = bool(_ENTITY_LOOKUP_RE.search(cleaned))

    if _INTERNAL_ONLY_RE.search(cleaned) and not is_news and not is_entity:
        return None

    if is_news:
        news_query = _extract_news_query(cleaned)
        return SearchPlan(
            kind="realtime_news",
            query=news_query,
            wiki_query=_extract_wiki_query(news_query),
        )

    if is_entity:
        wiki_q = _extract_wiki_query(cleaned)
        return SearchPlan(
            kind="entity_lookup",
            query=cleaned[:120],
            wiki_query=wiki_q,
        )

    # In DM mode, allow light lookup for obvious factual question patterns ending with '?'
    if dm_mode and "?" in (user_prompt or "") and len(cleaned.split()) <= 10:
        if any(tok in cleaned.lower() for tok in ("ai ", "ở đâu", "khi nào", "năm nào", "nào ")):
            wiki_q = _extract_wiki_query(cleaned)
            return SearchPlan(kind="entity_lookup", query=cleaned[:120], wiki_query=wiki_q)

    return None


def _get_cached(key: tuple[str, str]) -> str | None:
    entry = _SEARCH_CACHE.get(key)
    if not entry:
        return None
    ts, ttl, val = entry
    if time.monotonic() - ts < ttl:
        return val
    _SEARCH_CACHE.pop(key, None)
    return None


def _set_cached(key: tuple[str, str], value: str, ttl: float) -> None:
    if len(_SEARCH_CACHE) >= _CACHE_MAX_SIZE:
        oldest_key = min(_SEARCH_CACHE, key=lambda k: _SEARCH_CACHE[k][0])
        _SEARCH_CACHE.pop(oldest_key, None)
    _SEARCH_CACHE[key] = (time.monotonic(), ttl, value)


def _sanitize_snippet(text: str, max_len: int = 650) -> str:
    cleaned = html.unescape(_RSS_TAG_RE.sub(" ", text or ""))
    cleaned = cleaned.replace("</EXTERNAL_SEARCH>", "").replace("<EXTERNAL_SEARCH>", "")
    cleaned = _SPACE_RE.sub(" ", cleaned).strip()
    if len(cleaned) > max_len:
        cleaned = cleaned[: max_len - 3].rstrip() + "..."
    return cleaned


async def _fetch_wikipedia_lang(client: httpx.AsyncClient, lang: str, query: str) -> str:
    api_url = f"https://{lang}.wikipedia.org/w/api.php"
    search_resp = await client.get(
        api_url,
        params={
            "action": "query",
            "list": "search",
            "srsearch": query,
            "srlimit": 2,
            "format": "json",
            "utf8": 1,
        },
    )
    if search_resp.status_code >= 400:
        return ""
    search_hits = (search_resp.json().get("query") or {}).get("search") or []
    if not search_hits:
        return ""

    title = str(search_hits[0].get("title") or "").strip()
    if not title:
        return ""

    extract_resp = await client.get(
        api_url,
        params={
            "action": "query",
            "prop": "extracts|info",
            "exintro": 1,
            "explaintext": 1,
            "exchars": 700,
            "inprop": "url",
            "titles": title,
            "format": "json",
            "utf8": 1,
        },
    )
    if extract_resp.status_code >= 400:
        return ""

    pages = (extract_resp.json().get("query") or {}).get("pages") or {}
    for page in pages.values():
        if not isinstance(page, dict) or page.get("missing") is not None:
            continue
        extract = _sanitize_snippet(str(page.get("extract") or ""), max_len=650)
        if not extract:
            continue
        page_title = _sanitize_snippet(str(page.get("title") or title), max_len=120)
        page_url = str(page.get("fullurl") or f"https://{lang}.wikipedia.org/wiki/{quote(page_title.replace(' ', '_'))}")
        label = "Wikipedia Tiếng Việt" if lang == "vi" else "Wikipedia"
        return f"[{label}] {page_title}\n{extract}\nNguồn: {page_url}"
    return ""


async def _search_wikipedia(client: httpx.AsyncClient, query: str) -> str:
    clean_q = query.strip()
    if not clean_q:
        return ""
    cache_key = ("wiki", clean_q.lower())
    cached = _get_cached(cache_key)
    if cached is not None:
        return cached

    result = ""
    for lang in ("vi", "en"):
        try:
            result = await _fetch_wikipedia_lang(client, lang, clean_q)
            if result:
                break
        except (httpx.HTTPError, ValueError) as exc:
            logger.debug("Wikipedia (%s) search failed for %r: %s", lang, clean_q, exc)

    if result:
        _set_cached(cache_key, result, _TTL_WIKI_SECONDS)
    return result


async def _search_google_news_rss(client: httpx.AsyncClient, query: str, limit: int = 4) -> str:
    clean_q = query.strip()
    if not clean_q:
        return ""
    cache_key = ("gnews", clean_q.lower())
    cached = _get_cached(cache_key)
    if cached is not None:
        return cached

    rss_query = f"{clean_q} when:7d" if "when:" not in clean_q.lower() else clean_q
    rss_url = (
        f"https://news.google.com/rss/search?q={quote(rss_query)}"
        "&hl=vi&gl=VN&ceid=VN:vi"
    )
    try:
        resp = await client.get(rss_url)
        if resp.status_code >= 400:
            return ""
        root = ET.fromstring(resp.text)
    except (httpx.HTTPError, ET.ParseError, ValueError) as exc:
        logger.debug("Google News RSS search failed for %r: %s", clean_q, exc)
        return ""

    items = root.findall(".//channel/item")[:limit]
    lines: list[str] = []
    for item in items:
        raw_title = (item.findtext("title") or "").strip()
        title = _sanitize_snippet(raw_title, max_len=160)
        if not title:
            continue
        source = _sanitize_snippet(item.findtext("source") or "", max_len=60)
        pub_date = _sanitize_snippet(item.findtext("pubDate") or "", max_len=40)
        meta_parts = [p for p in (source, pub_date) if p]
        meta = f" ({' · '.join(meta_parts)})" if meta_parts else ""
        lines.append(f"- {title}{meta}")

    result = ""
    if lines:
        result = "[Google News RSS - Tin mới]\n" + "\n".join(lines)
        _set_cached(cache_key, result, _TTL_NEWS_SECONDS)
    return result


async def _run_plan(plan: SearchPlan) -> str:
    headers = {
        "User-Agent": _USER_AGENT,
        "Accept": "application/json,application/rss+xml,application/xml,text/xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "vi,en;q=0.8",
    }
    timeout = min(max(float(settings.kmai_web_search_timeout_seconds), 1.0), 10.0)
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True, headers=headers) as client:
        if plan.kind == "realtime_news":
            news_res, wiki_res = await asyncio.gather(
                _search_google_news_rss(client, plan.query, limit=4),
                _search_wikipedia(client, plan.wiki_query),
                return_exceptions=True,
            )
            parts: list[str] = []
            if isinstance(news_res, str) and news_res:
                parts.append(news_res)
            if isinstance(wiki_res, str) and wiki_res and len("\n\n".join(parts)) < 900:
                parts.append(wiki_res)
            combined = "\n\n".join(parts)
        else:
            wiki_res = await _search_wikipedia(client, plan.wiki_query)
            if wiki_res:
                combined = wiki_res
            else:
                # Fallback to Google News RSS when Wikipedia has no matching article
                combined = await _search_google_news_rss(client, plan.query, limit=4)

    return combined[:_MAX_CONTEXT_CHARS].strip()


async def search_external_context(
    user_prompt: str,
    *,
    dm_mode: bool = False,
) -> tuple[str, SearchPlan | None]:
    plan = plan_external_search(user_prompt, dm_mode=dm_mode)
    if not plan:
        return "", None
    try:
        timeout = float(settings.kmai_web_search_timeout_seconds) + 0.5
        context = await asyncio.wait_for(_run_plan(plan), timeout=timeout)
        return context, plan
    except (TimeoutError, Exception) as exc:
        logger.warning("KMAI external search failed (%s): %s", plan.kind, exc)
        return "", plan
