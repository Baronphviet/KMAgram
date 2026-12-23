import logging
import time
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

ITUNES_SEARCH_URL = "https://itunes.apple.com/search"
ITUNES_LOOKUP_URL = "https://itunes.apple.com/lookup"
ALLOWED_MUSIC_HOSTS = ("mzstatic.com", "apple.com")
CACHE_TTL_SECONDS = 900.0
CACHE_MAX_ENTRIES = 200

_cache: dict[tuple[str, str, str, int], tuple[float, list[dict]]] = {}


class MusicServiceError(RuntimeError):
    """Raised when the upstream iTunes API cannot be reached or returns invalid data."""


def is_allowed_music_url(url: str | None) -> bool:
    if not url:
        return False
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    if parsed.scheme != "https":
        return False
    host = (parsed.hostname or "").lower()
    if not host:
        return False
    return any(host == allowed or host.endswith(f".{allowed}") for allowed in ALLOWED_MUSIC_HOSTS)


def _normalize_artwork(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    upgraded = raw_url.replace("100x100bb", "300x300bb").replace("60x60bb", "300x300bb")
    return upgraded if is_allowed_music_url(upgraded) else None


def _normalize_track(item: dict) -> dict | None:
    preview_url = (item.get("previewUrl") or "").strip()
    track_id = item.get("trackId")
    if not track_id or not is_allowed_music_url(preview_url):
        return None
    title = (item.get("trackName") or "").strip()
    artist = (item.get("artistName") or "").strip()
    if not title:
        return None
    track_view_url = (item.get("trackViewUrl") or "").strip() or None
    if track_view_url and not is_allowed_music_url(track_view_url):
        track_view_url = None
    return {
        "track_id": str(track_id),
        "title": title[:160],
        "artist": artist[:160] or "Unknown Artist",
        "artwork_url": _normalize_artwork(item.get("artworkUrl100") or item.get("artworkUrl60")),
        "preview_url": preview_url,
        "track_view_url": track_view_url,
        "duration_sec": 30,
    }


def _cache_get(key: tuple[str, str, str, int]) -> list[dict] | None:
    entry = _cache.get(key)
    if not entry:
        return None
    ts, data = entry
    if time.monotonic() - ts > CACHE_TTL_SECONDS:
        _cache.pop(key, None)
        return None
    return data


def _cache_set(key: tuple[str, str, str, int], data: list[dict]) -> None:
    if len(_cache) >= CACHE_MAX_ENTRIES:
        oldest_key = min(_cache.items(), key=lambda item: item[1][0])[0]
        _cache.pop(oldest_key, None)
    _cache[key] = (time.monotonic(), data)


def clear_music_cache() -> None:
    _cache.clear()


async def search_itunes_tracks(query: str, country: str = "VN", limit: int = 12) -> list[dict]:
    normalized_q = " ".join(query.strip().lower().split())
    normalized_country = (country or "VN").strip().upper()[:2] or "VN"
    safe_limit = max(1, min(20, int(limit)))
    cache_key = ("search", normalized_q, normalized_country, safe_limit)
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    params = {
        "term": query.strip(),
        "media": "music",
        "entity": "song",
        "country": normalized_country,
        "limit": safe_limit,
    }
    try:
        async with httpx.AsyncClient(
            timeout=6.0,
            headers={"User-Agent": "KMAgram/1.0 (Story Music Search)"},
        ) as client:
            response = await client.get(ITUNES_SEARCH_URL, params=params)
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("iTunes search failed for query=%r: %s", query, exc)
        raise MusicServiceError("Upstream iTunes Search API unavailable") from exc

    raw_items = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(raw_items, list):
        raise MusicServiceError("Invalid iTunes Search API response")

    tracks: list[dict] = []
    seen: set[str] = set()
    for item in raw_items:
        if not isinstance(item, dict):
            continue
        normalized = _normalize_track(item)
        if not normalized or normalized["track_id"] in seen:
            continue
        seen.add(normalized["track_id"])
        tracks.append(normalized)

    _cache_set(cache_key, tracks)
    return tracks


async def lookup_itunes_track(track_id: str) -> dict | None:
    cleaned_id = track_id.strip()
    if not cleaned_id:
        return None
    cache_key = ("lookup", cleaned_id, "", 1)
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached[0] if cached else None

    try:
        async with httpx.AsyncClient(
            timeout=6.0,
            headers={"User-Agent": "KMAgram/1.0 (Story Music Lookup)"},
        ) as client:
            response = await client.get(
                ITUNES_LOOKUP_URL,
                params={"id": cleaned_id, "entity": "song"},
            )
            response.raise_for_status()
            payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("iTunes lookup failed for track_id=%r: %s", cleaned_id, exc)
        raise MusicServiceError("Upstream iTunes Lookup API unavailable") from exc

    raw_items = payload.get("results") if isinstance(payload, dict) else None
    if not isinstance(raw_items, list):
        return None

    for item in raw_items:
        if not isinstance(item, dict):
            continue
        normalized = _normalize_track(item)
        if normalized:
            _cache_set(cache_key, [normalized])
            return normalized

    _cache_set(cache_key, [])
    return None
