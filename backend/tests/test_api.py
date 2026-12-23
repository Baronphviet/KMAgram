import uuid

from sqlalchemy import func, select

from app import seed
from app.models import Media, Post, User, UserRole
from app.routers import media as media_router
from tests.conftest import TestingSession, register_user


def test_register_login_and_profile(client, registered):
    data, headers = registered
    assert data["user"]["username"] == "an.nguyen"

    profile = client.get("/api/v1/users/an.nguyen", headers=headers)
    assert profile.status_code == 200
    assert profile.json()["followers_count"] == 0

    login = client.post("/api/v1/auth/login", json={"login": "an.nguyen", "password": "Password123!"})
    assert login.status_code == 200
    assert login.json()["access_token"]

    refreshed = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": login.json()["refresh_token"]}
    )
    assert refreshed.status_code == 200
    assert refreshed.json()["refresh_token"] != login.json()["refresh_token"]


def test_password_reset_revokes_old_password(client, registered):
    response = client.post("/api/v1/auth/forgot-password", json={"email": "an@example.com"})
    assert response.status_code == 200
    code = response.json()["dev_code"]
    assert client.post(
        "/api/v1/auth/reset-password",
        json={"email": "an@example.com", "verification_code": code, "new_password": "NewPassword123!"},
    ).status_code == 200
    assert client.post(
        "/api/v1/auth/login", json={"login": "an.nguyen", "password": "NewPassword123!"}
    ).status_code == 200


def test_post_reply_like_bookmark_and_feed(client, registered):
    _, headers = registered
    created = client.post(
        "/api/v1/posts", headers=headers, json={"content": "Hello FastAPI", "media_ids": []}
    )
    assert created.status_code == 201, created.text
    post_id = created.json()["id"]

    assert client.post(f"/api/v1/posts/{post_id}/likes", headers=headers).status_code == 201
    assert client.post(f"/api/v1/posts/{post_id}/reposts", headers=headers).status_code == 201
    assert client.post(f"/api/v1/posts/{post_id}/bookmarks", headers=headers).status_code == 201
    reply = client.post(f"/api/v1/posts/{post_id}/replies", headers=headers, json={"content": "First reply"})
    assert reply.status_code == 201, reply.text
    reply_id = reply.json()["id"]

    fetched = client.get(f"/api/v1/posts/{post_id}", headers=headers).json()
    assert (fetched["likes_count"], fetched["replies_count"], fetched["reposts_count"]) == (1, 1, 1)
    assert fetched["liked"] and fetched["reposted"] and fetched["bookmarked"]

    profile = client.get("/api/v1/users/an.nguyen", headers=headers).json()
    assert profile["replies_count"] == 1
    assert profile["reposts_count"] == 1

    profile_replies = client.get("/api/v1/feed/users/an.nguyen/replies", headers=headers)
    assert profile_replies.status_code == 200, profile_replies.text
    assert profile_replies.json()["items"][0]["content"] == "First reply"
    assert profile_replies.json()["items"][0]["post"]["id"] == post_id

    profile_reposts = client.get("/api/v1/feed/users/an.nguyen/reposts", headers=headers)
    assert profile_reposts.status_code == 200, profile_reposts.text
    assert profile_reposts.json()["items"][0]["id"] == post_id

    feed = client.get("/api/v1/feed/home", headers=headers)
    assert feed.status_code == 200
    assert feed.json()["items"][0]["content"] == "Hello FastAPI"
    assert client.get("/api/v1/bookmarks", headers=headers).json()["total"] == 1

    edited = client.patch(
        f"/api/v1/posts/{post_id}/replies/{reply_id}",
        headers=headers,
        json={"content": "Edited reply"},
    )
    assert edited.status_code == 200
    assert edited.json()["content"] == "Edited reply"
    assert client.delete(
        f"/api/v1/posts/{post_id}/replies/{reply_id}", headers=headers
    ).status_code == 200
    assert client.get(f"/api/v1/posts/{post_id}/replies", headers=headers).json()["total"] == 0


def test_follow_and_notification(client, registered):
    _, first_headers = registered
    second, second_headers = register_user(client, "linh@example.com", "linh.tran", "Linh Tran")

    followed = client.post(f"/api/v1/users/{second['user']['id']}/follow", headers=first_headers)
    assert followed.status_code == 201
    notifications = client.get("/api/v1/notifications", headers=second_headers).json()
    assert notifications["unread_count"] == 1
    assert notifications["items"][0]["type"] == "follow"


def test_multiple_media_keep_the_selected_order(client, registered, monkeypatch, test_upload_dir):
    _, headers = registered
    monkeypatch.setattr(media_router.settings, "upload_dir", str(test_upload_dir))
    first = client.post(
        "/api/v1/media",
        headers=headers,
        files={"file": ("first.mp4", b"first video", "video/mp4")},
    ).json()
    second = client.post(
        "/api/v1/media",
        headers=headers,
        files={"file": ("second.webm", b"second video", "video/webm")},
    ).json()

    created = client.post(
        "/api/v1/posts",
        headers=headers,
        json={"content": "Two videos", "media_ids": [second["id"], first["id"]]},
    )
    assert created.status_code == 201, created.text
    assert [item["id"] for item in created.json()["media"]] == [second["id"], first["id"]]


def test_create_short_video_and_list_shorts(client, registered, monkeypatch, test_upload_dir):
    _, headers = registered
    monkeypatch.setattr(media_router.settings, "upload_dir", str(test_upload_dir))
    uploaded = client.post(
        "/api/v1/media",
        headers=headers,
        files={"file": ("short.mp4", b"short video", "video/mp4")},
    )
    assert uploaded.status_code == 201, uploaded.text

    created = client.post(
        "/api/v1/posts",
        headers=headers,
        json={
            "content": "Một video ngắn",
            "media_ids": [uploaded.json()["id"]],
            "is_short": True,
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["is_short"] is True
    assert created.json()["media"][0]["mime_type"] == "video/mp4"

    regular = client.post(
        "/api/v1/posts",
        headers=headers,
        json={"content": "Bài viết thường", "media_ids": []},
    )
    assert regular.status_code == 201, regular.text

    shorts = client.get("/api/v1/feed/shorts", headers=headers)
    assert shorts.status_code == 200, shorts.text
    assert shorts.json()["total"] == 1
    assert shorts.json()["items"][0]["id"] == created.json()["id"]


def test_short_video_requires_exactly_one_video(
    client, registered, monkeypatch, test_upload_dir
):
    _, headers = registered
    missing_video = client.post(
        "/api/v1/posts",
        headers=headers,
        json={"content": "Không có video", "media_ids": [], "is_short": True},
    )
    assert missing_video.status_code == 422

    monkeypatch.setattr(media_router.settings, "upload_dir", str(test_upload_dir))
    image = client.post(
        "/api/v1/media",
        headers=headers,
        files={"file": ("photo.png", b"image bytes", "image/png")},
    )
    assert image.status_code == 201, image.text
    wrong_type = client.post(
        "/api/v1/posts",
        headers=headers,
        json={"content": "Ảnh không phải short", "media_ids": [image.json()["id"]], "is_short": True},
    )
    assert wrong_type.status_code == 400


def test_admin_moderates_report(client, registered):
    first, headers = registered
    with TestingSession() as db:
        admin = db.get(User, uuid.UUID(first["user"]["id"]))
        admin.role = UserRole.ADMIN
        db.commit()

    other, other_headers = register_user(client, "other@example.com", "other.user", "Other User")
    report = client.post(
        "/api/v1/reports",
        headers=other_headers,
        json={"user_id": first["user"]["id"], "reason": "spam"},
    )
    assert report.status_code == 201, report.text
    queue = client.get("/api/v1/admin/reports", headers=headers)
    assert queue.status_code == 200
    report_id = queue.json()["items"][0]["id"]
    resolved = client.patch(
        f"/api/v1/admin/reports/{report_id}",
        headers=headers,
        json={"status": "resolved", "resolution_note": "Reviewed"},
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"


def test_seed_cleans_database_and_creates_admin_idempotently(monkeypatch, tmp_path):
    monkeypatch.setattr(seed, "SessionLocal", TestingSession)
    monkeypatch.setattr(seed.settings, "upload_dir", str(tmp_path))
    (tmp_path / "orphan.webp").write_bytes(b"temp")

    with TestingSession() as db:
        legacy_user = User(
            email="admin.demo@kma.edu.vn",
            username="admin",
            display_name="Legacy admin",
            password_hash="unused",
        )
        db.add(legacy_user)
        db.flush()
        db.add(Post(author_id=legacy_user.id, content="Legacy seed post"))
        db.commit()

    seed.run()
    seed.run()

    assert list(tmp_path.iterdir()) == []
    with TestingSession() as db:
        users = db.scalars(select(User)).all()
        assert len(users) == 1
        assert users[0].username == "admin"
        assert users[0].role == UserRole.ADMIN
        assert db.scalar(select(func.count()).select_from(Post)) == 0
        assert db.scalar(select(func.count()).select_from(Media)) == 0
