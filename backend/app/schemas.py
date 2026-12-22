import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr, model_validator

from app.models import NotificationType, ReportStatus, UserRole, UserStatus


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
    email: EmailStr | None = None
    verification_code: str | None = Field(default=None, min_length=6, max_length=6, pattern=r"^\d{6}$")
    token: str | None = None
    new_password: str = Field(min_length=8, max_length=128)

    @model_validator(mode="after")
    def validate_reset_method(self):
        has_otp = bool(self.email and self.verification_code)
        has_token = bool(self.token and self.token.strip())
        if not has_otp and not has_token:
            raise ValueError("Cần cung cấp email kèm mã OTP 6 chữ số hoặc mã xác nhận đặt lại mật khẩu.")
        return self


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
    ai_assistant_enabled: bool | None = None
    is_private: bool | None = None
    preferred_language: Literal["vi", "en", "ja", "ko", "zh", "fr", "de", "es", "th"] | None = None
    google_api_key: SecretStr | None = Field(default=None, max_length=500)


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
    ai_assistant_enabled: bool = False
    has_google_api_key: bool = False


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
    content: str = Field(default="", max_length=500)
    media_ids: list[uuid.UUID] = Field(default_factory=list, max_length=10)
    is_short: bool = False

    @model_validator(mode="after")
    def content_or_media(self):
        if not self.content.strip() and not self.media_ids:
            raise ValueError("A post needs text or media")
        if self.is_short and len(self.media_ids) != 1:
            raise ValueError("A short video needs exactly one media item")
        return self


class PostUpdate(BaseModel):
    content: str = Field(min_length=1, max_length=500)


class PostOut(ORMModel):
    id: uuid.UUID
    content: str
    author: UserSummary
    media: list[MediaOut] = []
    is_short: bool = False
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


class AIWritingRequest(BaseModel):
    content: str = Field(min_length=1, max_length=500)
    action: Literal["rewrite", "spellcheck", "shorten", "tone"]
    tone: str | None = Field(default=None, max_length=50)

    @model_validator(mode="after")
    def tone_is_required_for_tone_action(self):
        if self.action == "tone" and not (self.tone and self.tone.strip()):
            raise ValueError("Tone is required when action is tone")
        return self


class AIPostQuestionRequest(BaseModel):
    question: str = Field(min_length=2, max_length=500)


class AIImageCaptionRequest(BaseModel):
    media_id: uuid.UUID
    instruction: str = Field(min_length=2, max_length=500)
    image_description: str | None = Field(default=None, min_length=1, max_length=500)
    previous_caption: str | None = Field(default=None, min_length=1, max_length=500)

    @model_validator(mode="after")
    def validate_caption_context(self):
        self.instruction = self.instruction.strip()
        if len(self.instruction) < 2:
            raise ValueError("Caption instruction cannot be blank")
        if (self.image_description is None) != (self.previous_caption is None):
            raise ValueError("Image description and previous caption must be provided together")
        return self


class AIImageCaptionResponse(BaseModel):
    content: str
    image_description: str


class AISource(BaseModel):
    title: str
    url: str


class AIAssistantResponse(BaseModel):
    content: str
    sources: list[AISource] = Field(default_factory=list)
    disclaimer: str | None = None


class AITranslateRequest(BaseModel):
    target_language: Literal["vi", "en", "ja", "ko", "zh", "fr", "de", "es", "th"] | None = None


class AITranslateResponse(BaseModel):
    translated_content: str
    target_language: str
    target_language_label: str
    cached: bool = False
    link_note: str | None = None


class StoryCreate(BaseModel):
    media_url: str = Field(min_length=1, max_length=500)
    mime_type: str = Field(min_length=3, max_length=100)
    caption: str | None = Field(default=None, max_length=300)


class StoryOut(ORMModel):
    id: uuid.UUID
    author: UserSummary
    media_url: str
    mime_type: str
    caption: str | None = None
    expires_at: datetime
    created_at: datetime
    views_count: int = 0
    viewed: bool = False


class StoryGroupOut(BaseModel):
    author: UserSummary
    stories: list[StoryOut]
    has_unseen: bool = False
    latest_at: datetime


class StoryViewerOut(BaseModel):
    viewer: UserSummary
    viewed_at: datetime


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
    created_at: datetime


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
