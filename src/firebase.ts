import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type { ChatMessage, ChatMode, ChatSession, UserProfile } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

testConnection();

export async function consumeRedirectSignIn(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user || null;
  } catch {
    return null;
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error: any) {
    const code = String(error?.code || '');
    const msg = String(error?.message || '');
    const isTopWindow = typeof window !== 'undefined' && window.self === window.top;
    if (
      isTopWindow &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        msg.includes('popup-blocked'))
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Google Sign-In is not enabled for this preview domain yet. Tap "Continue without account" below to use ShaftAI right away.'
      );
    }
    throw error;
  }
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export function makeSafeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export async function upsertUserProfile(user: User, extraBio?: string): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'User').slice(0, 120);
    const email = (user.email || '').slice(0, 200);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (!snap.exists()) {
      const payload = {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        bio: (extraBio || '').slice(0, 1000),
        homeAddress: '',
        preferredVoice: 'Zephyr',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        bio: payload.bio,
        homeAddress: '',
        preferredVoice: 'Zephyr',
      };
    }

    const existing = snap.data() as UserProfile;
    const updatedPayload = {
      displayName,
      email,
      photoURL,
      bio: (extraBio !== undefined ? extraBio : existing.bio || '').slice(0, 1000),
      homeAddress: (existing.homeAddress || '').slice(0, 300),
      preferredVoice: (existing.preferredVoice || 'Zephyr').slice(0, 40),
      updatedAt: serverTimestamp(),
    };
    await updateDoc(ref, updatedPayload);
    return {
      ...existing,
      ...updatedPayload,
      uid: user.uid,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveUserPreferences(
  uid: string,
  updates: { displayName?: string; bio?: string; homeAddress?: string; preferredVoice?: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) {
      payload.displayName = updates.displayName.trim().slice(0, 120) || 'User';
    }
    if (updates.bio !== undefined) {
      payload.bio = updates.bio.slice(0, 1000);
    }
    if (updates.homeAddress !== undefined) {
      payload.homeAddress = updates.homeAddress.trim().slice(0, 300);
    }
    if (updates.preferredVoice !== undefined) {
      payload.preferredVoice = updates.preferredVoice.slice(0, 40);
    }
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserChats(
  uid: string,
  onUpdate: (chats: ChatSession[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/chats`;
  const q = query(
    collection(db, 'users', uid, 'chats'),
    where('userId', '==', uid),
    orderBy('updatedAt', 'desc'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatSession[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatSession, 'id'>),
      }));
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function fetchChatMessages(uid: string, chatId: string): Promise<ChatMessage[]> {
  const path = `users/${uid}/chats/${chatId}/messages`;
  try {
    const q = query(
      collection(db, 'users', uid, 'chats', chatId, 'messages'),
      where('userId', '==', uid),
      where('chatId', '==', chatId),
      orderBy('createdAt', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ChatMessage, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createChatWithMessages(
  uid: string,
  chatId: string,
  title: string,
  mode: ChatMode,
  messages: ChatMessage[]
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const batch = writeBatch(db);
    const chatRef = doc(db, 'users', uid, 'chats', chatId);
    const lastMsg = messages[messages.length - 1];
    batch.set(chatRef, {
      userId: uid,
      title: title.slice(0, 120) || 'New Chat',
      mode,
      messageCount: messages.length,
      lastMessagePreview: (lastMsg?.content || '').replace(/\s+/g, ' ').slice(0, 240),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const msg of messages) {
      const msgRef = doc(db, 'users', uid, 'chats', chatId, 'messages', msg.id);
      batch.set(msgRef, buildFirestoreMessagePayload(uid, chatId, msg));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function appendMessagesToChat(
  uid: string,
  chatId: string,
  mode: ChatMode,
  newTotalCount: number,
  newMessages: ChatMessage[],
  newTitle?: string
): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const batch = writeBatch(db);
    const chatRef = doc(db, 'users', uid, 'chats', chatId);
    const lastMsg = newMessages[newMessages.length - 1];
    const chatUpdate: Record<string, unknown> = {
      mode,
      messageCount: newTotalCount,
      lastMessagePreview: (lastMsg?.content || '').replace(/\s+/g, ' ').slice(0, 240),
      updatedAt: serverTimestamp(),
    };
    if (newTitle) {
      chatUpdate.title = newTitle.slice(0, 120);
    }
    batch.update(chatRef, chatUpdate);

    for (const msg of newMessages) {
      const msgRef = doc(db, 'users', uid, 'chats', chatId, 'messages', msg.id);
      batch.set(msgRef, buildFirestoreMessagePayload(uid, chatId, msg));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function buildFirestoreMessagePayload(uid: string, chatId: string, msg: ChatMessage) {
  const payload: Record<string, unknown> = {
    userId: uid,
    chatId,
    role: msg.role,
    content: (msg.content || '').slice(0, 32000),
    mode: msg.mode,
    createdAt: serverTimestamp(),
  };
  if (msg.sources && msg.sources.length > 0) {
    payload.sources = msg.sources.slice(0, 20).map((s) => ({
      title: String(s.title || s.uri).slice(0, 200),
      uri: String(s.uri).slice(0, 1000),
    }));
  }
  if (msg.artifactType && msg.artifactType !== 'none') {
    payload.artifactType = msg.artifactType;
    if (msg.artifactTitle) {
      payload.artifactTitle = msg.artifactTitle.slice(0, 140);
    }
    if (msg.artifactCode) {
      payload.artifactCode = msg.artifactCode.slice(0, 64000);
    }
  }
  return payload;
}

export async function renameChatSession(uid: string, chatId: string, title: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'chats', chatId), {
      title: title.trim().slice(0, 120) || 'Untitled Chat',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChatSession(uid: string, chatId: string): Promise<void> {
  const path = `users/${uid}/chats/${chatId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'chats', chatId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
