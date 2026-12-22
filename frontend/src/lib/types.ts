export type Category = {
  id: string;
  name: string;
  slug: string;
};

export type Pin = {
  id: string;
  title: string;
  description: string;
  categoryId: string | null;
  category: string;
  creator: string;
  creatorId: string | null;
  initials: string;
  image: string;
  mediaType: string;
  isVideo: boolean;
  createdAt: string;
  height: number;
};

export type EventArchive = {
  id: string;
  title: string;
  description: string;
  eventDate: string;
  creator: string;
  creatorId: string;
  mediaUrl: string | null;
  sourceUrl: string | null;
  mediaType: string | null;
  isVideo: boolean;
  isWebPreview: boolean;
  createdAt: string;
};

export type Writing = {
  id: string;
  title: string;
  content: string;
  themeColor: string;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  creator: string;
  creatorId: string;
  createdAt: string;
  updatedAt: string;
};

export type UserProfile = {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type DashboardUser = {
  userId: string;
  displayName: string;
  images: number;
  videos: number;
  writings: number;
  archives: number;
};

export type RelationshipType = "Teman" | "Sahabat" | "Pasangan";

export type Connection = {
  id: string;
  type: RelationshipType;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
  isRequester: boolean;
  user: UserProfile;
};

export type SharedItem = {
  type: "pin" | "writing" | "archive";
  id: string;
  title: string;
  previewUrl: string | null;
  isVideo: boolean;
  isWebPreview: boolean;
};

export type ChatMessage = {
  id: string;
  senderId: string;
  recipientId: string;
  content: string;
  createdAt: string;
  sharedItem: SharedItem | null;
};
