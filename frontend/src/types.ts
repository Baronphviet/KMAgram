export type User = {
  id: string; email?: string; username: string; display_name: string; bio?: string | null;
  avatar_url?: string | null; website?: string | null; role: 'user' | 'admin'; status: string;
  is_verified: boolean; followers_count: number; following_count: number; posts_count: number;
  replies_count: number; reposts_count: number;
  is_following: boolean;
  has_pending_follow_request?: boolean;
  is_blocked_by_me?: boolean;
  created_at: string; ai_assistant_enabled?: boolean;
  is_private?: boolean;
  has_google_api_key?: boolean;
};

export type Media = { id: string; url: string; thumbnail_url?: string | null; mime_type: string; size_bytes: number; is_ai_generated?: boolean | null; created_at: string };
export type Post = {
  id: string; content: string; author: User; media: Media[]; created_at: string; updated_at: string;
  is_short: boolean;
  likes_count: number; replies_count: number; reposts_count: number;
  liked: boolean; reposted: boolean; bookmarked: boolean;
};
export type Reply = {
  id: string; post_id: string; parent_id?: string | null; content: string; author: User;
  likes_count?: number; liked?: boolean;
  created_at: string; updated_at: string;
};
export type ProfileReply = Reply & { post: Post };
export type Page<T> = { items: T[]; total: number; offset: number; limit: number };
export type Notification = {
  id: string; actor: User | null; target_user?: User | null; type: string; message: string; post_id?: string | null;
  is_read: boolean; created_at: string;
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
};

export type Story = {
  id: string;
  author: UserSummary;
  media_url: string;
  mime_type: string;
  caption?: string | null;
  expires_at: string;
  created_at: string;
  views_count: number;
  viewed: boolean;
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
};

export type DirectMessage = {
  id: string;
  conversation_id: string;
  sender: UserSummary;
  content: string;
  media_url?: string | null;
  shared_post_id?: string | null;
  read_at?: string | null;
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
