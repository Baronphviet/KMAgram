export type User = {
  id: string; email?: string; username: string; display_name: string; bio?: string | null;
  avatar_url?: string | null; website?: string | null; role: 'user' | 'admin'; status: string;
  is_verified: boolean; followers_count: number; following_count: number; posts_count: number;
  replies_count: number; reposts_count: number;
  is_following: boolean;
  has_pending_follow_request?: boolean;
  is_blocked_by_me?: boolean;
  created_at: string;
  is_private?: boolean;
  email_verified?: boolean;
  preferred_language?: string;
  is_bot?: boolean;
};

export type Media = { id: string; url: string; thumbnail_url?: string | null; mime_type: string; size_bytes: number; is_ai_generated?: boolean | null; created_at: string };
export type Post = {
  id: string; content: string; author: User; media: Media[]; created_at: string; updated_at: string;
  is_short: boolean;
  is_deleted?: boolean;
  deleted_at?: string | null;
  deleted_reason?: 'author' | 'moderator' | string | null;
  likes_count: number; replies_count: number; reposts_count: number;
  liked: boolean; reposted: boolean; bookmarked: boolean;
};
export type Reply = {
  id: string; post_id: string; parent_id?: string | null; content: string; author: User;
  likes_count?: number; liked?: boolean; kmai_triggered?: boolean; kmai_notice?: string | null;
  created_at: string; updated_at: string;
};
export type ProfileReply = Reply & { post: Post };
export type Page<T> = { items: T[]; total: number; offset: number; limit: number };
export type AdminUserPage = Page<User> & { admin_count: number; active_admin_count: number };
export type Notification = {
  id: string; actor: User | null; target_user?: User | null; type: string; message: string;
  post_id?: string | null; reply_id?: string | null;
  is_read: boolean; created_at: string;
};
export type AITranslateResponse = {
  translated_content: string;
  target_language: string;
  target_language_label: string;
  cached: boolean;
  link_note?: string | null;
};
export type LinkPreview = {
  url: string;
  domain: string;
  site_name?: string | null;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  is_accessible: boolean;
};
export type AISource = { title: string; url: string };
export type AIResponse = { content: string; sources: AISource[]; disclaimer?: string | null };
export type AIImageCaptionResponse = { content: string; image_description: string };

export type UserSummary = {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  is_verified: boolean;
  role?: 'user' | 'admin';
  is_bot?: boolean;
};

export type MusicTrack = {
  track_id: string;
  title: string;
  artist: string;
  artwork_url?: string | null;
  preview_url: string;
  track_view_url?: string | null;
  duration_sec: number;
};

export type StoryType = 'media' | 'text' | 'post';
export type StoryGradient = 'sunset' | 'ocean' | 'aurora' | 'midnight' | 'rose' | 'emerald';
export type StoryCaptionBg = 'none' | 'dark' | 'light' | 'gradient';
export type StoryFilter = 'none' | 'warm' | 'cool' | 'mono' | 'vintage' | 'vivid';

export type Story = {
  id: string;
  author: UserSummary;
  story_type?: StoryType | string;
  media_url?: string | null;
  mime_type?: string | null;
  caption?: string | null;
  bg_gradient?: StoryGradient | string | null;
  shared_post_id?: string | null;
  shared_post?: SharedPostPreview | null;
  music_track_id?: string | null;
  music_title?: string | null;
  music_artist?: string | null;
  music_artwork_url?: string | null;
  music_preview_url?: string | null;
  music_start_sec?: number;
  music_duration_sec?: number;
  caption_color?: string | null;
  caption_bg?: StoryCaptionBg | string | null;
  caption_y?: number | null;
  filter_css?: StoryFilter | string | null;
  expires_at: string;
  created_at: string;
  views_count: number;
  viewed: boolean;
  likes_count?: number;
  liked?: boolean;
};

export type StoryGroup = {
  author: UserSummary;
  stories: Story[];
  has_unseen: boolean;
  latest_at: string;
};

export type StoryViewer = {
  viewer: UserSummary;
  viewed_at: string;
  liked?: boolean;
};

export type SharedPostPreview = {
  id: string;
  content: string;
  author: UserSummary;
  media: Media[];
  is_short: boolean;
  created_at: string;
};

export type MessageReaction = {
  user_id: string;
  username: string;
  display_name: string;
  emoji: string;
};

export type DirectMessage = {
  id: string;
  conversation_id: string;
  sender: UserSummary;
  content: string;
  media_url?: string | null;
  shared_post_id?: string | null;
  shared_post?: SharedPostPreview | null;
  reactions?: MessageReaction[];
  read_at?: string | null;
  unsent_at?: string | null;
  is_unsent?: boolean;
  created_at: string;
};

export type Conversation = {
  id: string;
  peer: UserSummary;
  last_message?: DirectMessage | null;
  unread_count: number;
  updated_at: string;
};

export type FollowRequest = {
  requester: UserSummary;
  created_at: string;
};
