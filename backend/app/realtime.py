import asyncio
import uuid
from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self):
        self.active: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)
        self.post_rooms: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)
        self.ws_posts: dict[WebSocket, set[uuid.UUID]] = defaultdict(set)

    async def connect(self, user_id: uuid.UUID, websocket: WebSocket):
        await websocket.accept()
        self.active[user_id].add(websocket)

    def disconnect(self, user_id: uuid.UUID, websocket: WebSocket):
        sockets = self.active.get(user_id)
        if sockets:
            sockets.discard(websocket)
            if not sockets:
                self.active.pop(user_id, None)
        post_ids = self.ws_posts.pop(websocket, None)
        if post_ids:
            for post_id in post_ids:
                room = self.post_rooms.get(post_id)
                if room:
                    room.discard(websocket)
                    if not room:
                        self.post_rooms.pop(post_id, None)

    def subscribe_post(self, websocket: WebSocket, post_id: uuid.UUID):
        self.post_rooms[post_id].add(websocket)
        self.ws_posts[websocket].add(post_id)

    def unsubscribe_post(self, websocket: WebSocket, post_id: uuid.UUID):
        room = self.post_rooms.get(post_id)
        if room:
            room.discard(websocket)
            if not room:
                self.post_rooms.pop(post_id, None)
        posts = self.ws_posts.get(websocket)
        if posts:
            posts.discard(post_id)
            if not posts:
                self.ws_posts.pop(websocket, None)

    async def send_to_user(self, user_id: uuid.UUID, payload: dict):
        sockets = list(self.active.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)

    async def broadcast_post_event(self, post_id: uuid.UUID, payload: dict):
        sockets = list(self.post_rooms.get(post_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                room = self.post_rooms.get(post_id)
                if room:
                    room.discard(ws)
                    if not room:
                        self.post_rooms.pop(post_id, None)
                posts = self.ws_posts.get(ws)
                if posts:
                    posts.discard(post_id)
                    if not posts:
                        self.ws_posts.pop(ws, None)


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


def broadcast_post_event_sync(post_id: uuid.UUID, payload: dict) -> None:
    if _loop is None or _loop.is_closed():
        return
    if not manager.post_rooms.get(post_id):
        return
    try:
        asyncio.run_coroutine_threadsafe(manager.broadcast_post_event(post_id, payload), _loop)
    except RuntimeError:
        pass
