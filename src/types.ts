export type ChatMode =
  | 'chat'
  | 'search'
  | 'research'
  | 'maps'
  | 'arduino'
  | 'studio'
  | 'visual'
  | 'audio';

export type ArtifactType =
  | 'none'
  | 'code_preview'
  | 'svg_art'
  | 'motion_scene'
  | 'arduino_sketch'
  | 'audio_tts';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  data: string; // base64 or plain text
  isText?: boolean;
  previewUrl?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  bio?: string;
  homeAddress?: string;
  preferredVoice?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  mode: ChatMode;
  messageCount: number;
  lastMessagePreview?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  userId?: string;
  chatId?: string;
  role: 'user' | 'assistant';
  content: string;
  mode: ChatMode;
  thoughts?: string;
  sources?: GroundingSource[];
  artifactType?: ArtifactType;
  artifactTitle?: string;
  artifactCode?: string;
  attachments?: Array<{ name: string; mimeType: string; previewUrl?: string }>;
  audioUrl?: string;
  createdAt?: unknown;
}

export type SessionAccessMode = 'unselected' | 'authenticated' | 'guest';
