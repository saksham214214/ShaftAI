import { and, count, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityEvents,
  adminCredentials,
  appConfig,
  chatAuditLogs,
  decisionLogs,
  savedPlaces,
  users,
  workspaceNotes,
} from './schema.ts';

export async function upsertSqlUser(params: {
  id: string;
  email?: string;
  displayName?: string;
  homeAddress?: string;
  bio?: string;
  preferredVoice?: string;
}) {
  const now = new Date();
  await db
    .insert(users)
    .values({
      id: params.id,
      email: params.email || '',
      displayName: params.displayName || 'ShaftAI User',
      homeAddress: params.homeAddress || '',
      bio: params.bio || '',
      preferredVoice: params.preferredVoice || 'Zephyr',
      lastSeenAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        ...(params.email !== undefined ? { email: params.email } : {}),
        ...(params.displayName !== undefined ? { displayName: params.displayName } : {}),
        ...(params.homeAddress !== undefined ? { homeAddress: params.homeAddress } : {}),
        ...(params.bio !== undefined ? { bio: params.bio } : {}),
        ...(params.preferredVoice !== undefined ? { preferredVoice: params.preferredVoice } : {}),
        lastSeenAt: now,
        updatedAt: now,
      },
    });
}

export async function listWorkspaceNotes(userId: string) {
  return db
    .select()
    .from(workspaceNotes)
    .where(eq(workspaceNotes.userId, userId))
    .orderBy(desc(workspaceNotes.createdAt))
    .limit(50);
}

export async function createWorkspaceNote(params: {
  userId: string;
  title: string;
  content: string;
  category?: string;
  embeddingJson?: string;
}) {
  await upsertSqlUser({ id: params.userId });
  const [row] = await db
    .insert(workspaceNotes)
    .values({
      userId: params.userId,
      title: params.title.slice(0, 180),
      content: params.content.slice(0, 15000),
      category: params.category || 'note',
      embeddingJson: params.embeddingJson || '[]',
    })
    .returning();
  return row;
}

export async function deleteWorkspaceNote(userId: string, noteId: number) {
  await db
    .delete(workspaceNotes)
    .where(and(eq(workspaceNotes.id, noteId), eq(workspaceNotes.userId, userId)));
}

export async function listDecisionLogs(userId: string) {
  return db
    .select()
    .from(decisionLogs)
    .where(eq(decisionLogs.userId, userId))
    .orderBy(desc(decisionLogs.createdAt))
    .limit(25);
}

export async function createDecisionLog(params: {
  userId: string;
  mode: string;
  prompt: string;
  optionsJson?: string;
  verdict: string;
  confidence?: string;
  rationale?: string;
}) {
  await upsertSqlUser({ id: params.userId });
  const [row] = await db
    .insert(decisionLogs)
    .values({
      userId: params.userId,
      mode: params.mode,
      prompt: params.prompt.slice(0, 2000),
      optionsJson: params.optionsJson || '[]',
      verdict: params.verdict.slice(0, 1000),
      confidence: params.confidence || '',
      rationale: (params.rationale || '').slice(0, 4000),
    })
    .returning();
  return row;
}

export async function listSavedPlaces(userId: string) {
  return db
    .select()
    .from(savedPlaces)
    .where(eq(savedPlaces.userId, userId))
    .orderBy(desc(savedPlaces.createdAt))
    .limit(30);
}

export async function createSavedPlace(params: {
  userId: string;
  name: string;
  address?: string;
  latitude: string;
  longitude: string;
  placeId?: string;
  notes?: string;
}) {
  await upsertSqlUser({ id: params.userId });
  const [row] = await db
    .insert(savedPlaces)
    .values({
      userId: params.userId,
      name: params.name.slice(0, 200),
      address: (params.address || '').slice(0, 400),
      latitude: params.latitude,
      longitude: params.longitude,
      placeId: params.placeId || '',
      notes: (params.notes || '').slice(0, 1000),
    })
    .returning();
  return row;
}

export async function deleteSavedPlace(userId: string, placeIdRow: number) {
  await db
    .delete(savedPlaces)
    .where(and(eq(savedPlaces.id, placeIdRow), eq(savedPlaces.userId, userId)));
}

// ---------- Owner Control Panel Queries ----------

export async function getAdminCredentialsRow() {
  const rows = await db
    .select()
    .from(adminCredentials)
    .where(eq(adminCredentials.id, 1))
    .limit(1);
  return rows[0] || null;
}

export async function claimInitialAdminCredentials(params: {
  username: string;
  adminId?: string;
  passwordHash: string;
  salt: string;
}) {
  const inserted = await db
    .insert(adminCredentials)
    .values({
      id: 1,
      username: params.username,
      adminId: params.adminId || 'owner',
      passwordHash: params.passwordHash,
      salt: params.salt,
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();
  return inserted[0] || null;
}

export async function updateStoredAdminCredentials(params: {
  username: string;
  adminId?: string;
  passwordHash: string;
  salt: string;
}) {
  const [row] = await db
    .insert(adminCredentials)
    .values({
      id: 1,
      username: params.username,
      adminId: params.adminId || 'owner',
      passwordHash: params.passwordHash,
      salt: params.salt,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: adminCredentials.id,
      set: {
        username: params.username,
        adminId: params.adminId || 'owner',
        passwordHash: params.passwordHash,
        salt: params.salt,
        updatedAt: new Date(),
      },
    })
    .returning();
  return row;
}

export async function getOrCreateAppConfig() {
  const rows = await db.select().from(appConfig).where(eq(appConfig.id, 1)).limit(1);
  if (rows[0]) return rows[0];
  await db.insert(appConfig).values({ id: 1 }).onConflictDoNothing();
  const created = await db.select().from(appConfig).where(eq(appConfig.id, 1)).limit(1);
  return created[0];
}

export async function updateAppConfigRow(updates: {
  appName?: string;
  developerName?: string;
  announcementBanner?: string;
  welcomeHeadline?: string;
  welcomeSubtitle?: string;
  customSystemPrompt?: string;
  uploadedFileName?: string;
  uploadedKnowledgeText?: string;
  maintenanceMode?: boolean;
  allowGuestMode?: boolean;
}) {
  await getOrCreateAppConfig();
  const [updated] = await db
    .update(appConfig)
    .set({
      ...(updates.appName !== undefined ? { appName: updates.appName.slice(0, 80) } : {}),
      ...(updates.developerName !== undefined
        ? { developerName: updates.developerName.slice(0, 120) }
        : {}),
      ...(updates.announcementBanner !== undefined
        ? { announcementBanner: updates.announcementBanner.slice(0, 400) }
        : {}),
      ...(updates.welcomeHeadline !== undefined
        ? { welcomeHeadline: updates.welcomeHeadline.slice(0, 240) }
        : {}),
      ...(updates.welcomeSubtitle !== undefined
        ? { welcomeSubtitle: updates.welcomeSubtitle.slice(0, 500) }
        : {}),
      ...(updates.customSystemPrompt !== undefined
        ? { customSystemPrompt: updates.customSystemPrompt.slice(0, 16000) }
        : {}),
      ...(updates.uploadedFileName !== undefined
        ? { uploadedFileName: updates.uploadedFileName.slice(0, 200) }
        : {}),
      ...(updates.uploadedKnowledgeText !== undefined
        ? { uploadedKnowledgeText: updates.uploadedKnowledgeText.slice(0, 30000) }
        : {}),
      ...(updates.maintenanceMode !== undefined
        ? { maintenanceMode: Boolean(updates.maintenanceMode) }
        : {}),
      ...(updates.allowGuestMode !== undefined
        ? { allowGuestMode: Boolean(updates.allowGuestMode) }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(appConfig.id, 1))
    .returning();
  return updated;
}

export async function recordChatAuditLog(params: {
  userId?: string;
  userEmail?: string;
  userName?: string;
  guestSessionId?: string;
  mode: string;
  userPrompt: string;
  assistantResponse: string;
}) {
  await db.insert(chatAuditLogs).values({
    userId: (params.userId || 'guest').slice(0, 128),
    userEmail: (params.userEmail || '').slice(0, 200),
    userName: (params.userName || 'Guest').slice(0, 120),
    guestSessionId: (params.guestSessionId || '').slice(0, 128),
    mode: params.mode.slice(0, 32),
    userPrompt: params.userPrompt.slice(0, 8000),
    assistantResponse: params.assistantResponse.slice(0, 16000),
  });
}

export async function recordActivityEvent(params: {
  userId?: string;
  userEmail?: string;
  userName?: string;
  guestSessionId?: string;
  eventType: string;
  detail?: string;
}) {
  await db.insert(activityEvents).values({
    userId: (params.userId || 'guest').slice(0, 128),
    userEmail: (params.userEmail || '').slice(0, 200),
    userName: (params.userName || 'Guest').slice(0, 120),
    guestSessionId: (params.guestSessionId || '').slice(0, 128),
    eventType: params.eventType.slice(0, 64),
    detail: (params.detail || '').slice(0, 500),
  });
}

export async function getControlOverviewData() {
  const [
    allUsers,
    allChats,
    allEvents,
    allNotes,
    allPlaces,
    configRow,
    [{ totalUsers }],
    [{ totalChats }],
    [{ totalEvents }],
    [{ totalNotes }],
    [{ totalPlaces }],
  ] = await Promise.all([
    db.select().from(users).orderBy(desc(users.lastSeenAt)).limit(200),
    db.select().from(chatAuditLogs).orderBy(desc(chatAuditLogs.createdAt)).limit(200),
    db.select().from(activityEvents).orderBy(desc(activityEvents.createdAt)).limit(200),
    db
      .select({
        id: workspaceNotes.id,
        userId: workspaceNotes.userId,
        title: workspaceNotes.title,
        category: workspaceNotes.category,
        createdAt: workspaceNotes.createdAt,
      })
      .from(workspaceNotes)
      .orderBy(desc(workspaceNotes.createdAt))
      .limit(100),
    db.select().from(savedPlaces).orderBy(desc(savedPlaces.createdAt)).limit(100),
    getOrCreateAppConfig(),
    db.select({ totalUsers: count() }).from(users),
    db.select({ totalChats: count() }).from(chatAuditLogs),
    db.select({ totalEvents: count() }).from(activityEvents),
    db.select({ totalNotes: count() }).from(workspaceNotes),
    db.select({ totalPlaces: count() }).from(savedPlaces),
  ]);

  return {
    stats: {
      totalUsers: Number(totalUsers || 0),
      totalChats: Number(totalChats || 0),
      totalEvents: Number(totalEvents || 0),
      totalNotes: Number(totalNotes || 0),
      totalPlaces: Number(totalPlaces || 0),
    },
    users: allUsers,
    chats: allChats,
    events: allEvents,
    notes: allNotes,
    places: allPlaces,
    config: configRow,
  };
}
