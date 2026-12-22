from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    app_name: str = "KMA Threads"
    api_prefix: str = "/api/v1"
    database_url: str = "postgresql+psycopg://threads:threads@localhost:5432/threads"
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 30
    frontend_url: str = "http://localhost:5173"
    cors_origins: str = "http://localhost:5173,kmagram://app,capacitor://localhost,https://localhost,http://localhost"
    debug: bool = False
    upload_dir: str = "uploads"
    media_base_url: str = "http://localhost:8000/uploads"
    max_upload_mb: int = 50
    image_model_path: str = str(PROJECT_ROOT / "best_model.pth")
    ai_generated_threshold: float = Field(default=0.5, ge=0, le=1)
    image_model_device: str = "cpu"
    api_key_encryption_secret: SecretStr | None = None
    gemini_model: str = "gemini-2.5-flash"
    florence_model: str = "florence-community/Florence-2-large"
    ai_max_context_replies: int = Field(default=100, ge=1, le=500)
    ai_max_context_chars: int = Field(default=30000, ge=1000, le=100000)
    nvidia_api_key: SecretStr | None = None
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_model: str = "qwen/qwen4-35b-a3b"
    nvidia_fallback_models: str = "nvidia/nemotron-3.5-lightning-30b-a3b,z-ai/glm-5.3-flash"
    nvidia_vision_models: str = "nvidia/nemotron-3.5-super-vl-120b-a12b,qwen/qwen4-35b-a3b"
    nvidia_timeout_seconds: float = Field(default=15.0, ge=2.0, le=120.0)
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_user: str = ""
    smtp_password: SecretStr | None = None
    smtp_from: str = "KMAgram <no-reply@kmagram.local>"
    smtp_use_tls: bool = True
    forgot_password_cooldown_hours: int = Field(default=5, ge=1, le=72)
    otp_expire_minutes: int = Field(default=10, ge=1, le=60)
    kmai_rate_limit_count: int = Field(default=10, ge=1, le=100)
    kmai_rate_limit_window_minutes: int = Field(default=10, ge=1, le=120)

    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"), env_prefix="THREADS_", extra="ignore"
    )

    @property
    def fallback_models(self) -> list[str]:
        return [item.strip() for item in self.nvidia_fallback_models.split(",") if item.strip()]

    @property
    def vision_models(self) -> list[str]:
        return [item.strip() for item in self.nvidia_vision_models.split(",") if item.strip()]

    @property
    def allowed_origins(self) -> list[str]:
        raw = [self.frontend_url, "kmagram://app", *self.cors_origins.split(",")]
        seen: list[str] = []
        for item in raw:
            origin = item.strip()
            if origin and origin not in seen:
                seen.append(origin)
        return seen


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
