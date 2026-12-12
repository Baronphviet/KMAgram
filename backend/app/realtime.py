import asyncio
import uuid
from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self):
        self.active: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: uuid.UUID, websocket: WebSocket):
        await websocket.accept()
        self.active[user_id].add(websocket)

    def disconnect(self, user_id: uuid.UUID, websocket: WebSocket):
        sockets = self.active.get(user_id)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self.active.pop(user_id, None)

    async def send_to_user(self, user_id: uuid.UUID, payload: dict):
        sockets = list(self.active.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)


manager = ConnectionManager()
_loop: asyncio.AbstractEventLoop | None = None


def set_event_loop(loop: asyncio.AbstractEventLoop) -> None:
    global _loop
    _loop = loop


def push_to_user_sync(user_id: uuid.UUID, payload: dict) -> None:
    if _loop is None or _loop.is_closed():
        return
    if not manager.active.get(user_id):
        return
    try:
        asyncio.run_coroutine_threadsafe(manager.send_to_user(user_id, payload), _loop)
    except RuntimeError:
        pass
