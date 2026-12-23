from unittest.mock import AsyncMock, MagicMock, patch

from app.music_service import clear_music_cache
from tests.conftest import register_user


def _make_admin(client, email: str, username: str, display_name: str):
    from app.models import User, UserRole
    from tests.conftest import TestingSession

    data, headers = register_user(client, email, username, display_name)
    with TestingSession() as db:
        user = db.get(User, __import__("uuid").UUID(data["user"]["id"]))
        user.role = UserRole.ADMIN
        db.commit()
    return data, headers


def test_stories_music_search_and_cache(client, registered):
    _, headers = registered
    clear_music_cache()

    fake_response = MagicMock()
    fake_response.raise_for_status = MagicMock()
    fake_response.json = MagicMock(
        return_value={
            "results": [
                {
                    "trackId": 12345,
                    "trackName": "Lạc Trôi",
                    "artistName": "Sơn Tùng M-TP",
                    "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg",
                    "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/sample.m4a",
                    "trackViewUrl": "https://music.apple.com/vn/album/lac-troi/12345",
                },
                {
                    "trackId": 99999,
                    "trackName": "Evil Track",
                    "artistName": "Attacker",
                    "previewUrl": "https://evil.example.com/payload.m4a",
                },
            ]
        }
    )

    mock_get = AsyncMock(return_value=fake_response)
    with patch("app.music_service.httpx.AsyncClient.get", mock_get):
        res1 = client.get("/api/v1/stories/music/search?q=lac+troi", headers=headers)
        res2 = client.get("/api/v1/stories/music/search?q=lac+troi", headers=headers)

    assert res1.status_code == 200, res1.text
    items = res1.json()
    assert len(items) == 1
    assert items[0]["track_id"] == "12345"
    assert items[0]["artwork_url"] == "https://is1-ssl.mzstatic.com/image/thumb/300x300bb.jpg"
    assert res2.status_code == 200
    assert mock_get.await_count == 1  # served from TTL cache

    # Create story with music + styling
    story_res = client.post(
        "/api/v1/stories",
        headers=headers,
        json={
            "media_url": "/uploads/test.webp",
            "mime_type": "image/webp",
            "caption": "Chill tối nay",
            "caption_color": "#fde047",
            "caption_bg": "dark",
            "caption_y": 35,
            "filter_css": "warm",
            "music_track_id": "12345",
            "music_title": "Lạc Trôi",
            "music_artist": "Sơn Tùng M-TP",
            "music_artwork_url": "https://is1-ssl.mzstatic.com/image/thumb/300x300bb.jpg",
            "music_preview_url": "https://audio-ssl.itunes.apple.com/itunes-assets/sample.m4a",
            "music_start_sec": 10,
            "music_duration_sec": 15,
        },
    )
    assert story_res.status_code == 201, story_res.text
    story = story_res.json()
    assert story["music_title"] == "Lạc Trôi"
    assert story["music_start_sec"] == 10
    assert story["caption_y"] == 35
    assert story["filter_css"] == "warm"

    # Reject untrusted music preview URL
    bad_res = client.post(
        "/api/v1/stories",
        headers=headers,
        json={
            "media_url": "/uploads/test.webp",
            "mime_type": "image/webp",
            "music_preview_url": "https://evil.example.com/bad.m4a",
        },
    )
    assert bad_res.status_code == 400


def test_stories_music_search_upstream_error_returns_503(client, registered):
    import httpx

    _, headers = registered
    clear_music_cache()
    with patch(
        "app.music_service.httpx.AsyncClient.get",
        AsyncMock(side_effect=httpx.ConnectError("network down")),
    ):
        res = client.get("/api/v1/stories/music/search?q=no-net", headers=headers)
    assert res.status_code == 503


def test_message_unsend_and_delete_for_me(client):
    alice_data, alice_headers = register_user(client, "alice@example.com", "alice.dev", "Alice")
    bob_data, bob_headers = register_user(client, "bob@example.com", "bob.dev", "Bob")

    conv = client.post(
        f"/api/v1/messages/conversations/{bob_data['user']['id']}",
        headers=alice_headers,
    ).json()
    conv_id = conv["id"]

    # Alice sends 2 messages
    msg1 = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages",
        headers=alice_headers,
        json={"content": "Bí mật số 1"},
    ).json()
    msg2 = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages",
        headers=alice_headers,
        json={"content": "Tin nhắn thứ 2"},
    ).json()

    # Bob reacts to msg1
    react = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages/{msg1['id']}/reactions",
        headers=bob_headers,
        json={"emoji": "❤️"},
    )
    assert react.status_code == 200

    # Bob cannot unsend Alice's message
    forbid = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages/{msg1['id']}/unsend",
        headers=bob_headers,
    )
    assert forbid.status_code == 403

    # Bob has 2 unread before unsend
    assert client.get("/api/v1/messages/unread-count", headers=bob_headers).json()["unread_count"] == 2

    # Alice unsends msg1 -> content/reactions wiped, unread decrements
    unsend = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages/{msg1['id']}/unsend",
        headers=alice_headers,
    )
    assert unsend.status_code == 200, unsend.text
    unsent_msg = unsend.json()["message"]
    assert unsent_msg["is_unsent"] is True
    assert unsent_msg["content"] == ""
    assert unsent_msg["reactions"] == []

    assert client.get("/api/v1/messages/unread-count", headers=bob_headers).json()["unread_count"] == 1

    # Cannot react to unsent message
    react_unsent = client.post(
        f"/api/v1/messages/conversations/{conv_id}/messages/{msg1['id']}/reactions",
        headers=bob_headers,
        json={"emoji": "😂"},
    )
    assert react_unsent.status_code == 409

    # Bob deletes msg2 for himself only; Alice still sees msg2
    del_res = client.delete(
        f"/api/v1/messages/conversations/{conv_id}/messages/{msg2['id']}",
        headers=bob_headers,
    )
    assert del_res.status_code == 200, del_res.text
    bob_msgs = client.get(
        f"/api/v1/messages/conversations/{conv_id}/messages", headers=bob_headers
    ).json()
    alice_msgs = client.get(
        f"/api/v1/messages/conversations/{conv_id}/messages", headers=alice_headers
    ).json()
    assert [m["id"] for m in bob_msgs] == [msg1["id"]]
    assert {m["id"] for m in alice_msgs} == {msg1["id"], msg2["id"]}
    assert del_res.json()["last_message"]["id"] == msg1["id"]
    assert del_res.json()["unread_count"] == 0


def test_thread_tombstone_and_parent_reply_deleted(client):
    alice_data, alice_headers = register_user(client, "author@example.com", "author.one", "Author")
    _, bob_headers = register_user(client, "commenter@example.com", "commenter.one", "Commenter")

    # 1. Post without replies -> hard delete
    empty_post = client.post(
        "/api/v1/posts",
        headers=alice_headers,
        json={"content": "Không có comment"},
    ).json()
    assert client.delete(f"/api/v1/posts/{empty_post['id']}", headers=alice_headers).status_code == 200
    assert client.get(f"/api/v1/posts/{empty_post['id']}", headers=bob_headers).status_code == 404

    # 2. Post with replies -> soft-delete tombstone
    post = client.post("/api/v1/posts", headers=alice_headers, json={"content": "Bài gốc sẽ bị xóa"}).json()
    reply = client.post(
        f"/api/v1/posts/{post['id']}/replies",
        headers=bob_headers,
        json={"content": "Bình luận của Bob"},
    ).json()

    del_post = client.delete(f"/api/v1/posts/{post['id']}", headers=alice_headers)
    assert del_post.status_code == 200

    # Hidden from public feed & search
    feed_ids = [p["id"] for p in client.get("/api/v1/posts", headers=bob_headers).json()["items"]]
    assert post["id"] not in feed_ids

    # Accessible directly as tombstone
    tombstone = client.get(f"/api/v1/posts/{post['id']}", headers=bob_headers)
    assert tombstone.status_code == 200
    tomb_json = tombstone.json()
    assert tomb_json["is_deleted"] is True
    assert tomb_json["deleted_reason"] == "author"
    assert tomb_json["content"] == ""
    assert tomb_json["replies_count"] == 1

    # Bob's profile replies still show the context with tombstone marker
    bob_replies = client.get(
        "/api/v1/feed/users/commenter.one/replies", headers=bob_headers
    ).json()["items"]
    assert any(item["id"] == reply["id"] and item["post"]["is_deleted"] is True for item in bob_replies)

    # New reply blocked with 410 POST_DELETED
    new_reply = client.post(
        f"/api/v1/posts/{post['id']}/replies",
        headers=bob_headers,
        json={"content": "Cố gửi bình luận mới"},
    )
    assert new_reply.status_code == 410
    assert new_reply.headers.get("X-Error-Code") == "POST_DELETED"

    # Bob can still delete his own reply on the tombstone post
    assert client.delete(
        f"/api/v1/posts/{post['id']}/replies/{reply['id']}", headers=bob_headers
    ).status_code == 200

    # 3. Replying to deleted parent reply returns 409 PARENT_REPLY_DELETED
    post2 = client.post("/api/v1/posts", headers=alice_headers, json={"content": "Thread mới"}).json()
    parent_reply = client.post(
        f"/api/v1/posts/{post2['id']}/replies",
        headers=alice_headers,
        json={"content": "Bình luận cha"},
    ).json()
    client.delete(f"/api/v1/posts/{post2['id']}/replies/{parent_reply['id']}", headers=alice_headers)
    orphan = client.post(
        f"/api/v1/posts/{post2['id']}/replies",
        headers=bob_headers,
        json={"content": "Trả lời muộn", "parent_id": parent_reply["id"]},
    )
    assert orphan.status_code == 409
    assert orphan.headers.get("X-Error-Code") == "PARENT_REPLY_DELETED"

    # 4. Admin deleting post with replies sets deleted_reason=moderator
    _, admin_headers = _make_admin(client, "mod@example.com", "mod.admin", "Mod")
    client.post(
        f"/api/v1/posts/{post2['id']}/replies",
        headers=bob_headers,
        json={"content": "Comment giữ thread"},
    )
    assert client.delete(f"/api/v1/admin/posts/{post2['id']}", headers=admin_headers).status_code == 200
    tomb2 = client.get(f"/api/v1/posts/{post2['id']}", headers=bob_headers).json()
    assert tomb2["is_deleted"] is True
    assert tomb2["deleted_reason"] == "moderator"


def test_post_9999_words_limit_and_dm_preview_truncation(client):
    alice_data, alice_headers = register_user(client, "writer@example.com", "writer.one", "Writer")
    bob_data, bob_headers = register_user(client, "reader@example.com", "reader.one", "Reader")

    content_9999 = " ".join(["tu"] * 9999)
    res_ok = client.post("/api/v1/posts", headers=alice_headers, json={"content": content_9999})
    assert res_ok.status_code == 201, res_ok.text
    post = res_ok.json()
    assert len(post["content"].split()) == 9999

    # Update with 9999 words succeeds
    res_upd_ok = client.patch(
        f"/api/v1/posts/{post['id']}",
        headers=alice_headers,
        json={"content": content_9999},
    )
    assert res_upd_ok.status_code == 200

    # 10000 words fails on create and update
    content_10000 = " ".join(["tu"] * 10000)
    too_long_res = client.post(
        "/api/v1/posts",
        headers=alice_headers,
        json={"content": content_10000},
    )
    assert too_long_res.status_code == 422
    assert (
        client.patch(
            f"/api/v1/posts/{post['id']}",
            headers=alice_headers,
            json={"content": content_10000},
        ).status_code
        == 422
    )

    # Sharing long post into DM truncates SharedPostPreview.content
    share = client.post(
        "/api/v1/messages/share-post",
        headers=alice_headers,
        json={"post_id": post["id"], "recipient_ids": [bob_data["user"]["id"]], "note": "Đọc bài dài nhé"},
    )
    assert share.status_code == 201, share.text
    conv_id = share.json()["conversations"][0]["id"]
    msgs = client.get(f"/api/v1/messages/conversations/{conv_id}/messages", headers=bob_headers).json()
    assert len(msgs[0]["shared_post"]["content"]) <= 300


def test_story_v110_fixes_text_post_like_duration_and_video_rule(client):
    alice_data, alice_headers = register_user(client, "story.a@example.com", "story.alice", "Story Alice")
    bob_data, bob_headers = register_user(client, "story.b@example.com", "story.bob", "Story Bob")
    preview = "https://audio-ssl.itunes.apple.com/itunes-assets/sample.m4a"

    # 1. Image story without caption + music 7s succeeds
    img_story = client.post(
        "/api/v1/stories",
        headers=alice_headers,
        json={
            "story_type": "media",
            "media_url": "/uploads/pic.webp",
            "mime_type": "image/webp",
            "caption": None,
            "filter_css": "vintage",
            "music_track_id": "101",
            "music_title": "Test Song",
            "music_artist": "Artist",
            "music_preview_url": preview,
            "music_start_sec": 12,
            "music_duration_sec": 7,
        },
    )
    assert img_story.status_code == 201, img_story.text
    assert img_story.json()["caption"] is None
    assert img_story.json()["music_duration_sec"] == 7
    assert img_story.json()["music_start_sec"] == 12
    assert img_story.json()["filter_css"] == "vintage"

    # 2. Invalid music duration (e.g. 20s) rejected
    bad_dur = client.post(
        "/api/v1/stories",
        headers=alice_headers,
        json={
            "story_type": "media",
            "media_url": "/uploads/pic.webp",
            "mime_type": "image/webp",
            "music_preview_url": preview,
            "music_duration_sec": 20,
        },
    )
    assert bad_dur.status_code == 422

    # 3. Video story with music rejected (422)
    vid_music = client.post(
        "/api/v1/stories",
        headers=alice_headers,
        json={
            "story_type": "media",
            "media_url": "/uploads/clip.mp4",
            "mime_type": "video/mp4",
            "music_preview_url": preview,
            "music_duration_sec": 10,
        },
    )
    assert vid_music.status_code == 422

    # 4. Text-only story (bài viết) with gradient + music 10s succeeds
    txt_story = client.post(
        "/api/v1/stories",
        headers=alice_headers,
        json={
            "story_type": "text",
            "caption": "Hôm nay trời đẹp quá!",
            "bg_gradient": "aurora",
            "caption_color": "#ffffff",
            "music_preview_url": preview,
            "music_duration_sec": 10,
            "music_start_sec": 8,
        },
    )
    assert txt_story.status_code == 201, txt_story.text
    assert txt_story.json()["story_type"] == "text"
    assert txt_story.json()["bg_gradient"] == "aurora"

    # 5. Share existing post to story
    post = client.post("/api/v1/posts", headers=alice_headers, json={"content": "Bài viết gốc"}).json()
    post_story = client.post(
        "/api/v1/stories",
        headers=bob_headers,
        json={
            "story_type": "post",
            "shared_post_id": post["id"],
            "bg_gradient": "ocean",
            "caption": "Đáng đọc!",
        },
    )
    assert post_story.status_code == 201, post_story.text
    assert post_story.json()["shared_post"]["id"] == post["id"]

    # 6. Story view + Heart (like / unlike) + viewers drawer shows liked=True
    sid = img_story.json()["id"]
    assert client.post(f"/api/v1/stories/{sid}/view", headers=bob_headers).status_code == 200
    like_res = client.post(f"/api/v1/stories/{sid}/like", headers=bob_headers)
    assert like_res.status_code == 200
    assert like_res.json() == {"story_id": sid, "likes_count": 1, "liked": True}

    viewers = client.get(f"/api/v1/stories/{sid}/viewers", headers=alice_headers).json()
    assert len(viewers) == 1
    assert viewers[0]["viewer"]["id"] == bob_data["user"]["id"]
    assert viewers[0]["liked"] is True

    unlike_res = client.delete(f"/api/v1/stories/{sid}/like", headers=bob_headers)
    assert unlike_res.status_code == 200
    assert unlike_res.json() == {"story_id": sid, "likes_count": 0, "liked": False}
