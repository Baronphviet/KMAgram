import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models import NotificationType, ReportStatus, UserRole, UserStatus

MAX_POST_WORDS = 9999
MAX_POST_CHARS = 150_000


def count_words(text: str) -> int:
    stripped = (text or "").strip()
    return len(re.findall(r"\S+", stripped)) if stripped else 0


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Message(BaseModel):
    message: str


class RegisterOTPRequest(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=30, pattern=r"^[a-zA-Z0-9_.]+$")


class UserCreate(BaseModel):
    email: EmailStr
    username: str = Field(min_length=3, max_length=30, pattern=r"^[a-zA-Z0-9_.]+$")
    display_name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=8, max_length=128)
    verification_code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class LoginRequest(BaseModel):
    login: str = Field(min_length=3, max_length=320)
    password: str


class RefreshRequest(BaseModel):
    refresh_token: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    verification_code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
    verification_code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class ChangeEmailOTPRequest(BaseModel):
    new_email: EmailStr


class ChangeEmailConfirmRequest(BaseModel):
    new_email: EmailStr
    verification_code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class LinkPreviewOut(BaseModel):
    url: str
    domain: str
    site_name: str | None = None
    title: str | None = None
    description: str | None = None
    image: str | None = None
    is_accessible: bool = True


class UserUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=80)
    bio: str | None = Field(default=None, max_length=500)
    avatar_url: str | None = Field(default=None, max_length=500)
    website: str | None = Field(default=None, max_length=500)
    username: str | None = Field(default=None, min_length=3, max_length=30, pattern=r"^[a-zA-Z0-9_.]+$")
    is_private: bool | None = None
    preferred_language: Literal["vi", "en", "ja", "ko", "zh", "fr", "de", "es", "th"] | None = None


class UserSummary(ORMModel):
    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None
    is_verified: bool
    role: UserRole = UserRole.USER
    is_bot: bool = False


class UserPublic(UserSummary):
    bio: str | None
    website: str | None
    role: UserRole
    status: UserStatus
    created_at: datetime
    followers_count: int = 0
    following_count: int = 0
    posts_count: int = 0
    replies_count: int = 0
    reposts_count: int = 0
    is_following: bool = False
    has_pending_follow_request: bool = False
    is_blocked_by_me: bool = False
    is_private: bool = False


class UserMe(UserPublic):
    email: EmailStr
    email_verified: bool = True
    preferred_language: str = "vi"


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserMe


class MediaOut(ORMModel):
    id: uuid.UUID
    url: str
    thumbnail_url: str | None = None
    mime_type: str
    size_bytes: int
    is_ai_generated: bool | None = None
    created_at: datetime


class PostCreate(BaseModel):
    content: str = Field(default="", max_length=MAX_POST_CHARS)
    media_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)
    is_short: bool = False

    @field_validator("content")
    @classmethod
    def validate_word_count(cls, value: str) -> str:
        words = count_words(value)
        if words > MAX_POST_WORDS:
            raise ValueError(
                f"Bài viết không được vượt quá {MAX_POST_WORDS:,} từ (hiện tại: {words:,} từ)."
            )
        return value

    @model_validator(mode="after")
    def content_or_media(self):
        if not self.content.strip() and not self.media_ids:
            raise ValueError("A post needs text or media")
        if self.is_short and len(self.media_ids) != 1:
            raise ValueError("A short video needs exactly one media item")
        return self


class PostUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=MAX_POST_CHARS)

    @field_validator("content")
    @classmethod
    def validate_word_count(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Nội dung bài viết không được để trống.")
        words = count_words(value)
        if words > MAX_POST_WORDS:
            raise ValueError(
                f"Bài viết không được vượt quá {MAX_POST_WORDS:,} từ (hiện tại: {words:,} từ)."
            )
        return value


class PostOut(ORMModel):
    id: uuid.UUID
    content: str
    author: UserSummary
    media: list[MediaOut] = []
    is_short: bool = False
    is_deleted: bool = False
    deleted_at: datetime | None = None
    deleted_reason: str | None = None
    created_at: datetime
    updated_at: datetime
    likes_count: int = 0
    replies_count: int = 0
    reposts_count: int = 0
    liked: bool = False
    reposted: bool = False
    bookmarked: bool = False


class ReplyCreate(BaseModel):
    content: str = Field(min_length=1, max_length=500)
    parent_id: uuid.UUID | None = None


class ReplyOut(ORMModel):
    id: uuid.UUID
    post_id: uuid.UUID
    parent_id: uuid.UUID | None = None
    content: str
    author: UserSummary
    likes_count: int = 0
    liked: bool = False
    kmai_triggered: bool = False
    kmai_notice: str | None = None
    created_at: datetime
    updated_at: datetime


class UserList(BaseModel):
    items: list[UserPublic]
    total: int
    offset: int
    limit: int


class AdminUserList(UserList):
    admin_count: int = 0
    active_admin_count: int = 0


class PostList(BaseModel):
    items: list[PostOut]
    total: int
    offset: int
    limit: int


class ReplyList(BaseModel):
    items: list[ReplyOut]
    total: int
    offset: int
    limit: int


class ProfileReplyOut(ReplyOut):
    post: PostOut


class ProfileReplyList(BaseModel):
    items: list[ProfileReplyOut]
    total: int
    offset: int
    limit: int


class NotificationOut(ORMModel):
    id: uuid.UUID
    actor: UserSummary | None
    target_user: UserSummary | None = None
    type: NotificationType
    message: str
    post_id: uuid.UUID | None
    reply_id: uuid.UUID | None = None
    is_read: bool
    created_at: datetime


class NotificationList(BaseModel):
    items: list[NotificationOut]
    unread_count: int
    offset: int
    limit: int


class ReportCreate(BaseModel):
    category: Literal["post", "user", "system"] | None = None
    post_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    reason: str = Field(min_length=3, max_length=80)
    details: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def validate_target(self):
        if self.category == "system":
            if self.post_id is not None or self.user_id is not None:
                raise ValueError("System report cannot specify post_id or user_id")
            return self
        if (self.post_id is None) == (self.user_id is None):
            raise ValueError("Choose exactly one report target")
        self.category = "post" if self.post_id is not None else "user"
        return self


class ReportModerate(BaseModel):
    status: ReportStatus
    resolution_note: str | None = Field(default=None, max_length=2000)


class ReportOut(ORMModel):
    id: uuid.UUID
    reporter_id: uuid.UUID
    reporter: UserSummary | None = None
    category: str = "post"
    post_id: uuid.UUID | None
    user_id: uuid.UUID | None
    reason: str
    details: str | None
    status: ReportStatus
    moderator_id: uuid.UUID | None
    moderator: UserSummary | None = None
    resolution_note: str | None
    resolved_at: datetime | None = None
    message_sent: bool = False
    email_sent: bool = False
    created_at: datetime
    updated_at: datetime


class ReportList(BaseModel):
    items: list[ReportOut]
    total: int
    offset: int
    limit: int
    open_count: int = 0
    processing_count: int = 0
    resolved_count: int = 0
    auto_delete_days: int = 10


class ReportSettingsOut(BaseModel):
    auto_delete_days: int
    purged_count: int = 0


class ReportSettingsUpdate(BaseModel):
    auto_delete_days: int = Field(ge=1, le=365)


class AdminUserAction(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class AdminRoleUpdate(BaseModel):
    role: UserRole


class AdminVerifyUpdate(BaseModel):
    is_verified: bool


class Health(BaseModel):
    status: str
    database: str


class AITranslateRequest(BaseModel):
    target_language: Literal["vi", "en", "ja", "ko", "zh", "fr", "de", "es", "th"] | None = None


class AITranslateResponse(BaseModel):
    translated_content: str
    target_language: str
    target_language_label: str
    cached: bool = False
    link_note: str | None = None


class MusicTrackOut(BaseModel):
    track_id: str
    title: str
    artist: str
    artwork_url: str | None = None
    preview_url: str
    track_view_url: str | None = None
    duration_sec: int = 30


class StoryCreate(BaseModel):
    story_type: Literal["media", "text", "post"] = "media"
    media_url: str | None = Field(default=None, max_length=500)
    mime_type: str | None = Field(default=None, max_length=100)
    caption: str | None = Field(default=None, max_length=1000)
    bg_gradient: Literal["sunset", "ocean", "aurora", "midnight", "rose", "emerald"] | None = None
    shared_post_id: uuid.UUID | None = None
    music_track_id: str | None = Field(default=None, max_length=64)
    music_title: str | None = Field(default=None, max_length=160)
    music_artist: str | None = Field(default=None, max_length=160)
    music_artwork_url: str | None = Field(default=None, max_length=500)
    music_preview_url: str | None = Field(default=None, max_length=500)
    music_start_sec: int = Field(default=0, ge=0, le=23)
    music_duration_sec: Literal[7, 10, 15] = 15
    caption_color: str | None = Field(default=None, max_length=24)
    caption_bg: Literal["none", "dark", "light", "gradient"] | None = None
    caption_y: int | None = Field(default=None, ge=12, le=88)
    filter_css: Literal["none", "warm", "cool", "mono", "vintage", "vivid"] | None = None

    @model_validator(mode="after")
    def validate_story_payload(self):
        has_media = bool(self.media_url and self.media_url.strip())
        has_mime = bool(self.mime_type and self.mime_type.strip())
        if self.story_type == "media":
            if not has_media or not has_mime:
                raise ValueError("Tin ảnh/video cần có tệp phương tiện hợp lệ.")
        elif self.story_type == "text":
            if not self.caption or not self.caption.strip():
                raise ValueError("Tin bài viết cần có nội dung chữ.")
        elif self.story_type == "post":
            if not self.shared_post_id:
                raise ValueError("Cần chọn bài viết để chia sẻ lên tin.")
        if self.music_preview_url and self.music_preview_url.strip():
            if self.story_type == "media" and (self.mime_type or "").strip().startswith("video/"):
                raise ValueError("Nhạc nền chỉ áp dụng cho tin ảnh hoặc tin bài viết, không áp dụng cho video.")
            if self.music_start_sec + self.music_duration_sec > 30:
                self.music_start_sec = max(0, 30 - self.music_duration_sec)
        return self


class StoryOut(ORMModel):
    id: uuid.UUID
    author: UserSummary
    story_type: str = "media"
    media_url: str | None = None
    mime_type: str | None = None
    caption: str | None = None
    bg_gradient: str | None = None
    shared_post_id: uuid.UUID | None = None
    shared_post: "SharedPostPreview | None" = None
    music_track_id: str | None = None
    music_title: str | None = None
    music_artist: str | None = None
    music_artwork_url: str | None = None
    music_preview_url: str | None = None
    music_start_sec: int = 0
    music_duration_sec: int = 15
    caption_color: str | None = None
    caption_bg: str | None = None
    caption_y: int | None = None
    filter_css: str | None = None
    expires_at: datetime
    created_at: datetime
    views_count: int = 0
    viewed: bool = False
    likes_count: int = 0
    liked: bool = False


class StoryLikeOut(BaseModel):
    story_id: uuid.UUID
    likes_count: int
    liked: bool


class StoryGroupOut(BaseModel):
    author: UserSummary
    stories: list[StoryOut]
    has_unseen: bool = False
    latest_at: datetime


class StoryViewerOut(BaseModel):
    viewer: UserSummary
    viewed_at: datetime
    liked: bool = False


class DirectMessageCreate(BaseModel):
    content: str = Field(default="", max_length=2000)
    media_url: str | None = Field(default=None, max_length=500)
    shared_post_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def require_payload(self):
        self.content = self.content.strip()
        if not self.content and not self.media_url and not self.shared_post_id:
            raise ValueError("Tin nhắn không được để trống")
        return self


class SharedPostPreview(ORMModel):
    id: uuid.UUID
    content: str
    author: UserSummary
    media: list[MediaOut] = []
    is_short: bool = False
    created_at: datetime


class MessageReactionIn(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)

    @model_validator(mode="after")
    def strip_emoji(self):
        self.emoji = self.emoji.strip()
        if not self.emoji:
            raise ValueError("Biểu tượng cảm xúc không được để trống")
        return self


class MessageReactionOut(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    emoji: str


class MessageReactionUpdateOut(BaseModel):
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    reactions: list[MessageReactionOut] = Field(default_factory=list)


class DirectMessageOut(ORMModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    sender: UserSummary
    content: str
    media_url: str | None = None
    shared_post_id: uuid.UUID | None = None
    shared_post: SharedPostPreview | None = None
    reactions: list[MessageReactionOut] = Field(default_factory=list)
    read_at: datetime | None = None
    unsent_at: datetime | None = None
    is_unsent: bool = False
    created_at: datetime


class MessageUnsendOut(BaseModel):
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    unsent_at: datetime
    message: DirectMessageOut


class MessageDeleteForMeOut(BaseModel):
    conversation_id: uuid.UUID
    message_id: uuid.UUID
    last_message: DirectMessageOut | None = None
    unread_count: int = 0


class SharePostToMessagesRequest(BaseModel):
    post_id: uuid.UUID
    recipient_ids: list[uuid.UUID] = Field(min_length=1, max_length=10)
    note: str = Field(default="", max_length=1000)


class SharePostToMessagesOut(BaseModel):
    shared_count: int
    conversations: list["ConversationOut"]


class ConversationOut(BaseModel):
    id: uuid.UUID
    peer: UserSummary
    last_message: DirectMessageOut | None = None
    unread_count: int = 0
    updated_at: datetime


class UnreadCountOut(BaseModel):
    unread_count: int


class FollowRequestOut(BaseModel):
    requester: UserSummary
    created_at: datetime


class FollowRequestList(BaseModel):
    items: list[FollowRequestOut]
    total: int
