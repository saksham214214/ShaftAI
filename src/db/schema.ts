import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().default(''),
  displayName: text('display_name').notNull().default('Deep AI User'),
  homeAddress: text('home_address').notNull().default(''),
  bio: text('bio').notNull().default(''),
  preferredVoice: text('preferred_voice').notNull().default('Zephyr'),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaceNotes = pgTable('workspace_notes', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  content: text('content').notNull(),
  category: text('category').notNull().default('note'),
  embeddingJson: text('embedding_json').notNull().default('[]'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const decisionLogs = pgTable('decision_logs', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  mode: text('mode').notNull().default('choice'),
  prompt: text('prompt').notNull(),
  optionsJson: text('options_json').notNull().default('[]'),
  verdict: text('verdict').notNull(),
  confidence: text('confidence').notNull().default(''),
  rationale: text('rationale').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const savedPlaces = pgTable('saved_places', {
  id: serial('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  latitude: text('latitude').notNull(),
  longitude: text('longitude').notNull(),
  placeId: text('place_id').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminCredentials = pgTable('admin_credentials', {
  id: integer('id').primaryKey(),
  username: text('username').notNull(),
  adminId: text('admin_id').notNull(),
  passwordHash: text('password_hash').notNull(),
  salt: text('salt').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const appConfig = pgTable('app_config', {
  id: integer('id').primaryKey(),
  appName: text('app_name').notNull().default('ShaftAI'),
  developerName: text('developer_name').notNull().default('Saksham Creations'),
  announcementBanner: text('announcement_banner').notNull().default(''),
  welcomeHeadline: text('welcome_headline')
    .notNull()
    .default('Think, search, code, and create in one workspace.'),
  welcomeSubtitle: text('welcome_subtitle')
    .notNull()
    .default(
      'Real-time search, interactive Google Maps, 3D worlds, 2D games, editable vector layers, translator, and document intelligence.'
    ),
  customSystemPrompt: text('custom_system_prompt').notNull().default(''),
  uploadedFileName: text('uploaded_file_name').notNull().default(''),
  uploadedKnowledgeText: text('uploaded_knowledge_text').notNull().default(''),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  allowGuestMode: boolean('allow_guest_mode').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const chatAuditLogs = pgTable('chat_audit_logs', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull().default('guest'),
  userEmail: text('user_email').notNull().default(''),
  userName: text('user_name').notNull().default('Guest'),
  guestSessionId: text('guest_session_id').notNull().default(''),
  mode: text('mode').notNull().default('chat'),
  userPrompt: text('user_prompt').notNull(),
  assistantResponse: text('assistant_response').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const activityEvents = pgTable('activity_events', {
  id: serial('id').primaryKey(),
  userId: text('user_id').notNull().default('guest'),
  userEmail: text('user_email').notNull().default(''),
  userName: text('user_name').notNull().default('Guest'),
  guestSessionId: text('guest_session_id').notNull().default(''),
  eventType: text('event_type').notNull(),
  detail: text('detail').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
