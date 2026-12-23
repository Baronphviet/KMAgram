import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.config import settings
from app.database import SessionLocal, engine
from app.kmai_service import ensure_kmai_bot_user
from app.realtime import set_event_loop
from app.routers import (
    ai,
    auth,
    feed,
    links,
    media,
    messages,
    moderation,
    notifications,
    posts,
    search,
    social,
    stories,
    users,
)
from app.schemas import Health

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    set_event_loop(asyncio.get_running_loop())
    try:
        with SessionLocal() as db:
            ensure_kmai_bot_user(db)
    except Exception:
        logger.warning("Could not ensure @KMAI bot user on startup (migrations may not be ready yet).")
    yield


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Production-oriented REST API for a Threads-style social network.",
    openapi_url=f"{settings.api_prefix}/openapi.json",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|"
        r"172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$"
        r"|^https://[a-z0-9-]+\.trycloudflare\.com$"
        r"|^https://[a-z0-9.-]+\.ts\.net$"
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

upload_dir = Path(settings.upload_dir)
upload_dir.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=upload_dir), name="uploads")

for router in (
    auth.router,
    users.router,
    posts.router,
    social.router,
    feed.router,
    media.router,
    links.router,
    stories.router,
    messages.router,
    notifications.router,
    search.router,
    ai.router,
    moderation.reports_router,
    moderation.admin_router,
):
    app.include_router(router, prefix=settings.api_prefix)


@app.get("/health", response_model=Health, tags=["System"])
def health():
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return Health(status="ok", database="connected")


@app.get("/", include_in_schema=False)
def root():
    return {"name": settings.app_name, "docs": "/docs", "health": "/health"}
