import logging
import re
from typing import Any

import httpx

from app.config import settings

logger = logging.getLogger(__name__)

THINK_TAG_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)


class AIUnavailableError(RuntimeError):
    pass


class AIProviderError(RuntimeError):
    pass


def strip_thinking_tags(text: str) -> str:
    cleaned = THINK_TAG_RE.sub("", text or "")
    return cleaned.strip()


def _candidate_models() -> list[str]:
    models: list[str] = []
    for candidate in (settings.nvidia_model, *settings.fallback_models):
        model = candidate.strip()
        if model and model not in models:
            models.append(model)
    return models


async def chat_completion(
    *,
    messages: list[dict[str, Any]],
    temperature: float = 0.25,
    max_tokens: int = 700,
    enable_thinking: bool = False,
) -> tuple[str, str]:
    api_key = settings.nvidia_api_key.get_secret_value().strip() if settings.nvidia_api_key else ""
    if not api_key:
        raise AIUnavailableError("NVIDIA API key chưa được cấu hình.")

    models = _candidate_models()
    if not models:
        raise AIUnavailableError("Chưa cấu hình model AI.")

    url = f"{settings.nvidia_base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=settings.nvidia_timeout_seconds) as client:
        for model in models:
            payload: dict[str, Any] = {
                "model": model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }
            if not enable_thinking:
                payload["chat_template_kwargs"] = {"enable_thinking": False}

            for attempt in range(2):
                try:
                    response = await client.post(url, headers=headers, json=payload)
                    if (
                        response.status_code in (400, 422)
                        and attempt == 0
                        and "chat_template_kwargs" in payload
                    ):
                        payload.pop("chat_template_kwargs", None)
                        continue
                    if response.status_code >= 400:
                        logger.warning(
                            "NVIDIA NIM model %s returned HTTP %s: %s",
                            model,
                            response.status_code,
                            response.text[:300],
                        )
                        last_error = AIProviderError(f"HTTP {response.status_code} from {model}")
                        break
                    data = response.json()
                    raw_content = data.get("choices", [{}])[0].get("message", {}).get("content") or ""
                    content = strip_thinking_tags(str(raw_content))
                    if not content:
                        logger.warning("NVIDIA NIM model %s returned empty content", model)
                        last_error = AIProviderError(f"Empty response from {model}")
                        break
                    return content, model
                except (httpx.TimeoutException, httpx.HTTPError, ValueError) as exc:
                    logger.warning(
                        "NVIDIA NIM model %s failed (%s), trying fallback...",
                        model,
                        type(exc).__name__,
                    )
                    last_error = exc
                    break

    raise AIProviderError("Tất cả model AI đều đang bận hoặc phản hồi quá chậm.") from last_error


async def vision_completion(
    *,
    messages: list[dict[str, Any]],
    models: list[str],
    timeout: float = 18.0,
    max_tokens: int = 500,
) -> tuple[str, str]:
    api_key = settings.nvidia_api_key.get_secret_value().strip() if settings.nvidia_api_key else ""
    if not api_key:
        raise AIUnavailableError("NVIDIA API key chưa được cấu hình.")

    url = f"{settings.nvidia_base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=timeout) as client:
        for model in models:
            payload: dict[str, Any] = {
                "model": model,
                "messages": messages,
                "temperature": 0.15,
                "max_tokens": max_tokens,
                "chat_template_kwargs": {"enable_thinking": False},
            }
            for attempt in range(2):
                try:
                    response = await client.post(url, headers=headers, json=payload)
                    if (
                        response.status_code in (400, 422)
                        and attempt == 0
                        and "chat_template_kwargs" in payload
                    ):
                        payload.pop("chat_template_kwargs", None)
                        continue
                    if response.status_code >= 400:
                        logger.warning(
                            "NVIDIA VL model %s returned HTTP %s: %s",
                            model,
                            response.status_code,
                            response.text[:250],
                        )
                        last_error = AIProviderError(f"HTTP {response.status_code} from {model}")
                        break
                    data = response.json()
                    raw_content = data.get("choices", [{}])[0].get("message", {}).get("content") or ""
                    content = strip_thinking_tags(str(raw_content))
                    if not content:
                        last_error = AIProviderError(f"Empty VL response from {model}")
                        break
                    return content, model
                except (httpx.TimeoutException, httpx.HTTPError, ValueError) as exc:
                    logger.warning("NVIDIA VL model %s failed (%s)", model, type(exc).__name__)
                    last_error = exc
                    break

    raise AIProviderError("All NVIDIA VL models unavailable") from last_error
