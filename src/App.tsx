import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  ArrowUp,
  AudioLines,
  Box,
  Compass,
  Cpu,
  FileText,
  Gamepad2,
  Globe,
  Image as ImageIcon,
  Languages,
  Loader2,
  MapPin,
  Menu,
  MessageSquareText,
  Mic,
  MicOff,
  Music,
  Paperclip,
  Scale,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  appendMessagesToChat,
  auth,
  consumeRedirectSignIn,
  createChatWithMessages,
  deleteChatSession,
  fetchChatMessages,
  makeSafeId,
  renameChatSession,
  saveUserPreferences,
  signInWithGoogle,
  signOutUser,
  subscribeUserChats,
  upsertUserProfile,
} from './firebase';
import { WelcomeGate } from './components/WelcomeGate';
import { Sidebar } from './components/Sidebar';
import { MessageBubble } from './components/MessageBubble';
import { ArtifactPreview, type ActiveArtifact } from './components/ArtifactPreview';
import { VoiceLiveModal } from './components/VoiceLiveModal';
import { LiveTranslateModal } from './components/LiveTranslateModal';
import { AccountModal } from './components/AccountModal';
import { GoogleMapsWorkspace } from './components/GoogleMapsWorkspace';
import { ThreeWorldStudio } from './components/ThreeWorldStudio';
import { InteractiveGameStudio } from './components/InteractiveGameStudio';
import { DecisionMatcherModal } from './components/DecisionMatcherModal';
import { ControlPanelModal, type PublicAppConfig } from './components/ControlPanelModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import type {
  AttachmentItem,
  ChatMessage,
  ChatMode,
  ChatSession,
  SessionAccessMode,
  UserProfile,
} from './types';

interface ModeOption {
  id: ChatMode;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  placeholder: string;
}

const MODES: ModeOption[] = [
  {
    id: 'chat',
    label: 'Chat',
    icon: MessageSquareText,
    placeholder: 'Ask anything, search the web, or attach PDF/Office/code files...',
  },
  {
    id: 'search',
    label: 'Web Search',
    icon: Globe,
    placeholder: 'Search real-time news, facts, docs, or live events...',
  },
  {
    id: 'research',
    label: 'Deep Research',
    icon: Compass,
    placeholder: 'Enter a topic for deep multi-step analysis and report...',
  },
  {
    id: 'maps',
    label: 'Maps & Directions',
    icon: MapPin,
    placeholder: 'Ask for directions, places nearby, or travel routes...',
  },
  {
    id: 'arduino',
    label: 'Arduino',
    icon: Cpu,
    placeholder: 'Describe an Arduino / ESP32 circuit, sensor, or sketch...',
  },
  {
    id: 'studio',
    label: 'Games & Apps',
    icon: Gamepad2,
    placeholder: 'Build a playable game, interactive app, or website...',
  },
  {
    id: 'visual',
    label: 'Visuals & Layers',
    icon: ImageIcon,
    placeholder: 'Describe vector artwork or diagrams with editable layers...',
  },
  {
    id: 'audio',
    label: 'Motion & Audio',
    icon: Sparkles,
    placeholder: 'Create an animated motion scene with sound or voiceover...',
  },
];

const QUICK_PROMPTS: Array<{ mode: ChatMode; title: string; prompt: string }> = [
  {
    mode: 'search',
    title: 'Real-Time Web Search',
    prompt: 'What are the biggest breakthroughs in robotics and AI this week?',
  },
  {
    mode: 'maps',
    title: 'Maps & Directions',
    prompt: 'Find top-rated coffee shops near me and give driving and walking directions.',
  },
  {
    mode: 'arduino',
    title: 'Arduino Engineering',
    prompt: 'Write Arduino Uno code and pin wiring for an HC-SR04 ultrasonic sensor with an OLED display and buzzer alarm.',
  },
  {
    mode: 'visual',
    title: 'Editable Vector Layers',
    prompt: 'Create a clean architectural solar smart-home diagram with separate background, structure, accents, and text layers.',
  },
  {
    mode: 'research',
    title: 'Deep Research Report',
    prompt: 'Conduct deep research comparing solid-state batteries vs lithium-ion for electric vehicles in 2026.',
  },
  {
    mode: 'studio',
    title: 'Playable Game Studio',
    prompt: 'Create a complete retro Brick Breaker arcade game with score, levels, and smooth paddle physics.',
  },
];

function createGreetingMessage(
  accessMode: SessionAccessMode,
  displayName?: string | null,
  bio?: string | null
): ChatMessage {
  if (accessMode === 'authenticated' && displayName) {
    const firstName = displayName.trim().split(/\s+/)[0] || displayName;
    const contextNote = bio?.trim()
      ? ' I also have your personal profile notes loaded so I can tailor my answers to you.'
      : ' You can add your personal interests, home address, or hardware setup anytime in Account settings.';
    return {
      id: makeSafeId('msg'),
      role: 'assistant',
      mode: 'chat',
      content: `Hi ${firstName}! Great to see you.${contextNote}\n\nAsk me anything or launch a workspace below — interactive Google Maps, 3D Worlds, 2D Games, Editable Vector Layers, Sort & Decide, Semantic Search, Live Speech Translation, or Document & Media analysis (.pdf, .docx, .xlsx, .pptx, images, audio, code).`,
    };
  }
  return {
    id: makeSafeId('msg'),
    role: 'assistant',
    mode: 'chat',
    content:
      "Hi! You're in a quick guest session without an account. Ask me anything or launch any interactive studio — Google Maps, 3D Worlds, 2D Games, Editable Layers, Sort & Decide, Semantic Search, Live Translation, or file analysis. Note: chat history is not saved in guest mode.",
  };
}

function isControlPanelUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname || '/';
  const h = window.location.hash || '';
  return (
    /^\/(c(\/control-panel)?|control-panel)\/?$/i.test(p) ||
    /^#\/?(c(\/control-panel)?|control-panel)\/?$/i.test(h)
  );
}

const DEFAULT_PUBLIC_CONFIG: PublicAppConfig = {
  appName: 'ShaftAI',
  developerName: 'Saksham Creations',
  announcementBanner: '',
  welcomeHeadline: 'Think, search, code, and create in one workspace.',
  welcomeSubtitle:
    'Real-time search, interactive Google Maps, 3D worlds, 2D games, editable vector layers, voice translation, semantic matching, and document intelligence.',
  maintenanceMode: false,
  allowGuestMode: true,
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [accessMode, setAccessMode] = useState<SessionAccessMode>('unselected');
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [appConfig, setAppConfig] = useState<PublicAppConfig>(DEFAULT_PUBLIC_CONFIG);
  const [controlPanelOpen, setControlPanelOpen] = useState<boolean>(() => isControlPanelUrl());

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);

  const [mode, setMode] = useState<ChatMode>('chat');
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeArtifact, setActiveArtifact] = useState<ActiveArtifact | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [translateModalOpen, setTranslateModalOpen] = useState(false);
  const [mapsWorkspaceOpen, setMapsWorkspaceOpen] = useState(false);
  const [threeStudioOpen, setThreeStudioOpen] = useState(false);
  const [gameStudioOpen, setGameStudioOpen] = useState(false);
  const [toolsModalTab, setToolsModalTab] = useState<'decide' | 'match' | 'motion' | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const [isRecordingDictation, setIsRecordingDictation] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [userLocation, setUserLocation] = useState<{
    latitude: number;
    longitude: number;
    label?: string;
  } | null>(null);
  const [locationStatus, setLocationStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied'>('idle');
  const [ttsClipUrl, setTtsClipUrl] = useState<string | null>(null);

  const guestSessionIdRef = useRef<string>(makeSafeId('guest'));
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<any>(null);
  const liveTranscribeWsRef = useRef<WebSocket | null>(null);
  const liveTranscribeCtxRef = useRef<AudioContext | null>(null);
  const liveTranscribeStreamRef = useRef<MediaStream | null>(null);
  const dictationBaseRef = useRef<string>('');

  const loadAppConfig = async () => {
    try {
      const res = await fetch('/api/app-config');
      if (!res.ok) return;
      const data = await res.json();
      setAppConfig({
        appName: data.appName || 'ShaftAI',
        developerName: data.developerName || 'Saksham Creations',
        announcementBanner: data.announcementBanner || '',
        welcomeHeadline: data.welcomeHeadline || DEFAULT_PUBLIC_CONFIG.welcomeHeadline,
        welcomeSubtitle: data.welcomeSubtitle || DEFAULT_PUBLIC_CONFIG.welcomeSubtitle,
        maintenanceMode: Boolean(data.maintenanceMode),
        allowGuestMode: data.allowGuestMode !== false,
      });
      if (data.appName) {
        document.title = `${data.appName} — AI Assistant`;
      }
    } catch {
      // keep defaults
    }
  };

  useEffect(() => {
    loadAppConfig();
    const onRouteChange = () => {
      if (isControlPanelUrl()) {
        setControlPanelOpen(true);
      }
    };
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  const closeControlPanel = () => {
    setControlPanelOpen(false);
    if (isControlPanelUrl()) {
      window.history.replaceState(null, '', '/');
    }
  };

  const syncUserToSql = async (user: FirebaseUser, prof?: Partial<UserProfile>) => {
    try {
      const token = await user.getIdToken();
      await fetch('/api/activity/sync-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName: prof?.displayName || user.displayName || '',
          homeAddress: prof?.homeAddress ?? undefined,
          bio: prof?.bio ?? undefined,
          preferredVoice: prof?.preferredVoice ?? undefined,
        }),
      });
    } catch {
      // fail silent
    }
  };

  const trackActivity = async (eventType: string, detail = '') => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseUser) {
        const token = await firebaseUser.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      await fetch('/api/activity/track', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          eventType,
          detail,
          guestSessionId: guestSessionIdRef.current,
        }),
      });
    } catch {
      // fail silent
    }
  };

  // Google Maps Case A Quota Defense Listener
  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Complete any mobile redirect sign-in and guarantee authReady never hangs
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAuthReady(true);
    }, 1800);

    consumeRedirectSignIn().then((redirectUser) => {
      if (redirectUser) {
        enterAuthenticatedWorkspace(redirectUser);
      }
    });

    return () => window.clearTimeout(timer);
  }, []);

  // Watch Firebase auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user && accessMode === 'authenticated') {
        setAccessMode('unselected');
        setUserProfile(null);
        setChats([]);
        setMessages([]);
        setActiveChatId(null);
      }
    });
    return unsub;
  }, [accessMode]);

  // Subscribe to Firestore chats ONLY when authenticated
  useEffect(() => {
    if (accessMode !== 'authenticated' || !firebaseUser) {
      setChats([]);
      return;
    }
    const unsub = subscribeUserChats(firebaseUser.uid, (list) => {
      setChats(list);
    });
    return unsub;
  }, [accessMode, firebaseUser]);

  // Scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isStreaming]);

  const requestCurrentLocation = async (): Promise<{
    latitude: number;
    longitude: number;
    label?: string;
  } | null> => {
    if (!navigator.geolocation) {
      setLocationStatus('denied');
      return null;
    }
    setLocationStatus('requesting');
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const coords = {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          };
          let label = '';
          try {
            const revRes = await fetch(
              `/api/reverse-geocode?lat=${coords.latitude}&lon=${coords.longitude}`
            );
            const revData = await revRes.json();
            label = revData.cityHint || revData.address || '';
          } catch {
            // ignore reverse geocode failure
          }
          const loc = { ...coords, label };
          setUserLocation(loc);
          setLocationStatus('granted');
          resolve(loc);
        },
        () => {
          setLocationStatus('denied');
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
      );
    });
  };

  useEffect(() => {
    if (accessMode !== 'unselected' && !userLocation && locationStatus === 'idle') {
      requestCurrentLocation();
    }
  }, [accessMode, userLocation, locationStatus]);

  const enterAuthenticatedWorkspace = async (user: FirebaseUser) => {
    let profile: UserProfile;
    try {
      profile = await upsertUserProfile(user);
    } catch {
      profile = {
        uid: user.uid,
        displayName: user.displayName || user.email?.split('@')[0] || 'User',
        email: user.email || '',
        photoURL: user.photoURL || '',
        bio: '',
        homeAddress: '',
        preferredVoice: 'Zephyr',
      };
    }
    setUserProfile(profile);
    setAccessMode('authenticated');
    setActiveChatId(null);
    setMessages([createGreetingMessage('authenticated', profile.displayName, profile.bio)]);
    setActiveArtifact(null);
    void syncUserToSql(user, profile);
  };

  const enterGuestWorkspace = () => {
    setAccessMode('guest');
    setUserProfile(null);
    setChats([]);
    setActiveChatId(null);
    setMessages([createGreetingMessage('guest')]);
    setActiveArtifact(null);
  };

  const handleNewChat = () => {
    setActiveChatId(null);
    setStreamError(null);
    setActiveArtifact(null);
    setMessages([
      createGreetingMessage(accessMode, userProfile?.displayName, userProfile?.bio),
    ]);
    setSidebarOpen(false);
  };

  const handleSelectChat = async (chatId: string) => {
    if (accessMode !== 'authenticated' || !firebaseUser) return;
    setLoadingChat(true);
    setStreamError(null);
    setActiveArtifact(null);
    try {
      const loaded = await fetchChatMessages(firebaseUser.uid, chatId);
      setActiveChatId(chatId);
      setMessages(
        loaded.length > 0
          ? loaded
          : [createGreetingMessage('authenticated', userProfile?.displayName, userProfile?.bio)]
      );
      const session = chats.find((c) => c.id === chatId);
      if (session?.mode) {
        setMode(session.mode);
      }
    } finally {
      setLoadingChat(false);
    }
  };

  const handleDeleteChat = async (chatId: string) => {
    if (accessMode !== 'authenticated' || !firebaseUser) return;
    await deleteChatSession(firebaseUser.uid, chatId);
    if (activeChatId === chatId) {
      handleNewChat();
    }
  };

  const handleRenameChat = async (chatId: string, title: string) => {
    if (accessMode !== 'authenticated' || !firebaseUser) return;
    await renameChatSession(firebaseUser.uid, chatId, title);
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList) return;
    const next: AttachmentItem[] = [];
    for (const file of Array.from(fileList).slice(0, 5 - attachments.length)) {
      const isText =
        file.type.startsWith('text/') ||
        /\.(ino|cpp|c|h|py|js|ts|tsx|jsx|json|md|csv|html|css|svg)$/i.test(file.name);

      if (isText) {
        const textData = await file.text();
        next.push({
          id: makeSafeId('att'),
          name: file.name,
          mimeType: file.type || 'text/plain',
          size: file.size,
          data: textData,
          isText: true,
        });
      } else {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || '');
            resolve(res.split(',')[1] || '');
          };
          reader.onerror = () => reject(new Error('Failed to read file.'));
          reader.readAsDataURL(file);
        });
        next.push({
          id: makeSafeId('att'),
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          data: base64,
          isText: false,
          previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
        });
      }
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 5));
  };

  const stopAllDictation = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (liveTranscribeWsRef.current) {
      try {
        liveTranscribeWsRef.current.close();
      } catch {
        // ignore
      }
      liveTranscribeWsRef.current = null;
    }
    if (liveTranscribeStreamRef.current) {
      liveTranscribeStreamRef.current.getTracks().forEach((t) => t.stop());
      liveTranscribeStreamRef.current = null;
    }
    if (liveTranscribeCtxRef.current) {
      try {
        liveTranscribeCtxRef.current.close();
      } catch {
        // ignore
      }
      liveTranscribeCtxRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsRecordingDictation(false);
  };

  const handleDictationToggle = async () => {
    if (isRecordingDictation) {
      stopAllDictation();
      return;
    }

    setStreamError(null);

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRec) {
      try {
        const recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';
        dictationBaseRef.current = input.trim();

        recognition.onresult = (event: any) => {
          let interim = '';
          let finals = '';
          for (let i = 0; i < event.results.length; i++) {
            const res = event.results[i];
            if (res.isFinal) {
              finals += res[0].transcript + ' ';
            } else {
              interim += res[0].transcript;
            }
          }
          const combined = [dictationBaseRef.current, finals.trim(), interim.trim()]
            .filter(Boolean)
            .join(' ');
          setInput(combined);
        };

        recognition.onerror = (event: any) => {
          if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
            setStreamError('Microphone permission denied. Please allow microphone access.');
            stopAllDictation();
          } else if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
            speechRecRef.current = null;
            startAudioRecorderFallback();
          }
        };

        recognition.onend = () => {
          speechRecRef.current = null;
          setIsRecordingDictation(false);
        };

        speechRecRef.current = recognition;
        recognition.start();
        setIsRecordingDictation(true);
        return;
      } catch {
        // Fall through
      }
    }

    await startAudioRecorderFallback();
  };

  const startAudioRecorderFallback = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const rawMime = recorder.mimeType || 'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type: cleanMime });
        if (blob.size < 200) return;

        setIsTranscribing(true);
        const reader = new FileReader();
        reader.onload = async () => {
          const b64 = String(reader.result || '').split(',')[1];
          if (!b64) {
            setIsTranscribing(false);
            return;
          }
          try {
            const res = await fetch('/api/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: b64, mimeType: cleanMime }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Voice transcription failed.');
            if (data.text) {
              setInput((prev) => (prev ? `${prev} ${data.text.trim()}` : data.text.trim()));
            }
          } catch (err) {
            setStreamError(err instanceof Error ? err.message : 'Voice transcription failed.');
          } finally {
            setIsTranscribing(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      setIsRecordingDictation(true);
    } catch {
      setIsRecordingDictation(false);
      setStreamError('Microphone permission denied. Please allow microphone access to dictate.');
    }
  };

  const handleStopStream = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const sendMessage = async (overridePrompt?: string, overrideMode?: ChatMode) => {
    if (isRecordingDictation) {
      stopAllDictation();
    }
    const activeMode = overrideMode || mode;
    const text = (overridePrompt !== undefined ? overridePrompt : input).trim();
    if ((!text && attachments.length === 0) || isStreaming) return;

    // Hidden Owner Control Panel command shortcut (/c or /c control panel)
    if (/^\/(c(\s+control\s*panel|\s+panel)?|control[\s-]*panel)$/i.test(text)) {
      if (overridePrompt === undefined) setInput('');
      setControlPanelOpen(true);
      return;
    }

    setStreamError(null);
    if (overridePrompt === undefined) {
      setInput('');
    }
    const pendingAttachments = [...attachments];
    setAttachments([]);

    let latestLocation = userLocation;
    if (
      !latestLocation &&
      (activeMode === 'maps' || /\b(near me|nearby|my home|directions)\b/i.test(text))
    ) {
      latestLocation = await Promise.race([
        requestCurrentLocation(),
        new Promise<null>((r) => setTimeout(() => r(null), 2200)),
      ]);
    }

    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      role: 'user',
      content: text || `Analyze ${pendingAttachments.map((a) => a.name).join(', ')}`,
      mode: activeMode,
      attachments: pendingAttachments.map((a) => ({
        name: a.name,
        mimeType: a.mimeType,
        previewUrl: a.previewUrl,
      })),
    };

    const assistantMsgId = makeSafeId('msg');
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      mode: activeMode,
    };

    const priorMessages = [...messages];
    setMessages([...priorMessages, userMsg, placeholderAssistant]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let finalAssistantMsg: ChatMessage = { ...placeholderAssistant };

    try {
      const chatHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (firebaseUser) {
        try {
          const token = await firebaseUser.getIdToken();
          chatHeaders.Authorization = `Bearer ${token}`;
        } catch {
          // continue without token
        }
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: chatHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          message: userMsg.content,
          mode: activeMode,
          guestSessionId: guestSessionIdRef.current,
          history: priorMessages
            .filter((m) => m.content)
            .slice(-12)
            .map((m) => ({ role: m.role, content: m.content })),
          attachments: pendingAttachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            data: a.data,
            isText: a.isText,
          })),
          userContext:
            accessMode === 'authenticated' && userProfile
              ? {
                  displayName: userProfile.displayName,
                  email: userProfile.email,
                  bio: userProfile.bio,
                  homeAddress: userProfile.homeAddress,
                  location: latestLocation,
                }
              : {
                  location: latestLocation,
                },
        }),
      });

      if (!res.body) {
        throw new Error('No response stream received.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          const eventMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;

          const eventName = eventMatch[1].trim();
          const payload = JSON.parse(dataMatch[1]);

          if (eventName === 'reset') {
            finalAssistantMsg = {
              ...finalAssistantMsg,
              content: '',
              thoughts: undefined,
            };
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m))
            );
          } else if (eventName === 'thought' && payload.text) {
            finalAssistantMsg = {
              ...finalAssistantMsg,
              thoughts: (finalAssistantMsg.thoughts || '') + payload.text,
            };
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m))
            );
          } else if (eventName === 'chunk' && payload.text) {
            finalAssistantMsg = {
              ...finalAssistantMsg,
              content: (finalAssistantMsg.content || '') + payload.text,
            };
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m))
            );
          } else if (eventName === 'done') {
            finalAssistantMsg = {
              ...finalAssistantMsg,
              content: payload.fullText || finalAssistantMsg.content,
              sources: payload.sources || [],
              artifactType: payload.artifactType || 'none',
              artifactTitle: payload.artifactTitle || '',
              artifactCode: payload.artifactCode || '',
            };
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m))
            );

            if (
              finalAssistantMsg.artifactType &&
              finalAssistantMsg.artifactType !== 'none' &&
              finalAssistantMsg.artifactCode
            ) {
              setActiveArtifact({
                type: finalAssistantMsg.artifactType,
                title: finalAssistantMsg.artifactTitle || 'Interactive Preview',
                code: finalAssistantMsg.artifactCode,
              });
            }
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Generation error.');
          }
        }
      }

      if (accessMode === 'authenticated' && firebaseUser && finalAssistantMsg.content) {
        if (!activeChatId) {
          const newChatId = makeSafeId('chat');
          const title = userMsg.content.replace(/\s+/g, ' ').slice(0, 60) || 'New Conversation';
          const initialBatch = [...priorMessages, userMsg, finalAssistantMsg];
          await createChatWithMessages(
            firebaseUser.uid,
            newChatId,
            title,
            activeMode,
            initialBatch
          );
          setActiveChatId(newChatId);
        } else {
          await appendMessagesToChat(
            firebaseUser.uid,
            activeChatId,
            activeMode,
            priorMessages.length + 2,
            [userMsg, finalAssistantMsg]
          );
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Something went wrong.';
        setStreamError(msg);
        setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content));
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleGenerateVoiceover = async (title: string) => {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `Welcome to ${title}. Sit back and enjoy this motion scene.`,
          voiceName: userProfile?.preferredVoice || 'Kore',
        }),
      });
      const data = await res.json();
      if (res.ok && data.audioBase64) {
        setTtsClipUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      }
    } catch {
      // ignore
    }
  };

  if (appConfig.maintenanceMode && !controlPanelOpen) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#f8fafc] text-slate-900 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 space-y-3 shadow-xs">
          <h1 className="text-lg font-semibold text-slate-900">
            {appConfig.appName} is undergoing maintenance
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {appConfig.announcementBanner ||
              'Updates are currently being deployed by the developer. Please check back shortly.'}
          </p>
          <p className="text-xs text-slate-500">
            Developed and created by {appConfig.developerName}
          </p>
        </div>
        <ControlPanelModal
          isOpen={controlPanelOpen}
          onClose={closeControlPanel}
          onConfigUpdated={loadAppConfig}
        />
      </div>
    );
  }

  if (accessMode === 'unselected') {
    return (
      <>
        <WelcomeGate
          authReady={authReady}
          currentUser={firebaseUser}
          appConfig={appConfig}
          onContinueWithAccount={enterAuthenticatedWorkspace}
          onSignInGoogle={async () => {
            const u = await signInWithGoogle();
            return u;
          }}
          onContinueWithoutAccount={() => {
            void trackActivity('guest_enter', 'Started guest session');
            enterGuestWorkspace();
          }}
          onOpenControlPanel={() => setControlPanelOpen(true)}
        />
        <ControlPanelModal
          isOpen={controlPanelOpen}
          onClose={closeControlPanel}
          onConfigUpdated={loadAppConfig}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeModeObj = MODES.find((m) => m.id === mode) || MODES[0];
  const hasUserMessages = messages.some((m) => m.role === 'user');
  const activeChatTitle =
    chats.find((c) => c.id === activeChatId)?.title ||
    (accessMode === 'authenticated' ? 'New Conversation' : 'Guest Conversation');

  return (
    <div className="h-[100dvh] w-full bg-[#f8fafc] text-slate-900 flex flex-col overflow-hidden">
      {/* Google Maps Case A Quota Exceeded Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 w-full bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex items-center justify-between gap-3"
        >
          <span>
            Google Maps Platform request quota exceeded for this key. Map search or routing may be temporarily unavailable.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-900"
            >
              Learn how to resolve quota errors
            </a>
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="text-amber-800 hover:text-amber-950 p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Chat History Sidebar */}
        <Sidebar
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          accessMode={accessMode}
          userProfile={userProfile}
          chats={chats}
          activeChatId={activeChatId}
          onNewChat={handleNewChat}
          onSelectChat={handleSelectChat}
          onRenameChat={handleRenameChat}
          onDeleteChat={handleDeleteChat}
          onOpenAccount={() => setAccountModalOpen(true)}
          developerName={appConfig.developerName}
          onSignInClick={async () => {
            try {
              const u = await signInWithGoogle();
              if (u) await enterAuthenticatedWorkspace(u);
            } catch {
              // ignore
            }
          }}
        />

        {/* Main Chat Column */}
        <div className="flex-1 min-w-0 h-full flex flex-col">
          {/* Clean 3-zone Top Header */}
          <header className="h-14 px-4 sm:px-6 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0 bg-white">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open chat history"
                className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setControlPanelOpen(true)}
                className="font-display text-base font-semibold text-slate-900 whitespace-nowrap shrink-0 bg-transparent border-0 p-0 cursor-default select-none focus:outline-none"
              >
                {appConfig.appName}
              </button>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline text-xs text-slate-500 truncate max-w-[240px]">
                {activeChatTitle}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton />

              <button
                type="button"
                onClick={() => {
                  setTranslateModalOpen(true);
                  void trackActivity('open_translator', 'Opened 190+ Language Translator');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Languages className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden sm:inline">Translate</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setVoiceModalOpen(true);
                  void trackActivity('open_voice_live', 'Opened Voice Live');
                }}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <AudioLines className="w-3.5 h-3.5" />
                <span>Voice Live</span>
              </button>

              {accessMode === 'authenticated' && userProfile ? (
                <button
                  type="button"
                  onClick={() => setAccountModalOpen(true)}
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {userProfile.photoURL ? (
                    <img
                      src={userProfile.photoURL}
                      alt={userProfile.displayName}
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-full object-cover"
                    />
                  ) : null}
                  <span className="hidden sm:inline max-w-[110px] truncate">
                    {userProfile.displayName.split(' ')[0]}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const u = await signInWithGoogle();
                      if (u) await enterAuthenticatedWorkspace(u);
                    } catch {
                      // ignore
                    }
                  }}
                  className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign in
                </button>
              )}
            </div>
          </header>

          {appConfig.announcementBanner?.trim() && (
            <div className="px-4 sm:px-6 py-1.5 bg-blue-50 border-b border-blue-200 text-xs text-blue-900 font-medium text-center shrink-0">
              {appConfig.announcementBanner.trim()}
            </div>
          )}

          {/* Compact Interactive Studios Strip */}
          <div className="px-4 sm:px-6 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
            <button
              type="button"
              onClick={() => {
                setTranslateModalOpen(true);
                void trackActivity('open_translator', 'Opened 190+ Language Translator');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-blue-600" />
              <span>Translator (190+)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMapsWorkspaceOpen(true);
                void trackActivity('open_map', 'Opened Interactive Map');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-blue-600" />
              <span>Interactive Map</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setThreeStudioOpen(true);
                void trackActivity('open_3d', 'Opened 3D Worlds Studio');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Box className="w-3.5 h-3.5 text-blue-600" />
              <span>3D Worlds</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setGameStudioOpen(true);
                void trackActivity('open_game', 'Opened 2D Game Studio');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Gamepad2 className="w-3.5 h-3.5 text-blue-600" />
              <span>2D Game Studio</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolsModalTab('decide');
                void trackActivity('open_tools', 'Opened Sort & Decide');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5 text-blue-600" />
              <span>Sort &amp; Decide</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolsModalTab('match');
                void trackActivity('open_tools', 'Opened Smart Match');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-blue-600" />
              <span>Smart Match</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setToolsModalTab('motion');
                void trackActivity('open_tools', 'Opened Music & Motion Export');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-slate-800 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Music className="w-3.5 h-3.5 text-blue-600" />
              <span>Music &amp; Motion Export</span>
            </button>
          </div>

          {/* Scrollable Conversation Area */}
          <main
            className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 bg-[#f8fafc]"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFilesSelected(e.dataTransfer.files);
            }}
          >
            <div className="max-w-3xl mx-auto space-y-6">
              {loadingChat ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading conversation...</span>
                </div>
              ) : (
                messages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    userPhoto={userProfile?.photoURL}
                    userName={userProfile?.displayName}
                    preferredVoice={userProfile?.preferredVoice || 'Zephyr'}
                    onOpenArtifact={(art) => setActiveArtifact(art)}
                  />
                ))
              )}

              {!hasUserMessages && !loadingChat && (
                <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => {
                        setMode(item.mode);
                        sendMessage(item.prompt, item.mode);
                      }}
                      className="p-3.5 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-left transition-colors shadow-2xs cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-slate-900 mb-1">
                        {item.title}
                      </div>
                      <div className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {isStreaming && (
                <div className="flex items-center gap-2 text-xs text-slate-500 pl-11">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  <span>
                    {mode === 'research'
                      ? 'Researching across multiple sources...'
                      : mode === 'maps'
                      ? 'Checking locations & directions...'
                      : 'Generating response...'}
                  </span>
                </div>
              )}

              {ttsClipUrl && (
                <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3 shadow-xs">
                  <span className="text-xs font-medium text-slate-700 shrink-0">
                    Generated Voiceover
                  </span>
                  <audio controls autoPlay src={ttsClipUrl} className="h-8 flex-1" />
                  <button
                    type="button"
                    onClick={() => setTtsClipUrl(null)}
                    className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {streamError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl px-4 py-3">
                  {streamError}
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </main>

          {/* Bottom Mode Selector + Composer */}
          <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200 bg-white shrink-0">
            <div className="max-w-3xl mx-auto space-y-2.5">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {MODES.map((m) => {
                  const Icon = m.icon;
                  const active = mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-700 hover:text-slate-900 hover:bg-slate-200 border border-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="inline-flex items-center gap-2 px-2.5 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-800"
                    >
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="max-w-[160px] truncate">{att.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((x) => x.id !== att.id))
                        }
                        className="text-slate-400 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {(mode === 'maps' || isRecordingDictation || isTranscribing) && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                  {mode === 'maps' && (
                    <div className="flex items-center gap-2 text-slate-600">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>
                        {userLocation?.label
                          ? `Current location: ${userLocation.label}`
                          : userProfile?.homeAddress
                          ? `Home address: ${userProfile.homeAddress}`
                          : locationStatus === 'requesting'
                          ? 'Detecting your GPS location...'
                          : 'Location not set yet'}
                      </span>
                      {!userLocation && (
                        <button
                          type="button"
                          onClick={() => requestCurrentLocation()}
                          className="text-blue-600 hover:text-blue-700 font-medium underline cursor-pointer"
                        >
                          Allow GPS
                        </button>
                      )}
                      {accessMode === 'authenticated' && (
                        <button
                          type="button"
                          onClick={() => setAccountModalOpen(true)}
                          className="text-slate-700 hover:text-slate-900 underline cursor-pointer"
                        >
                          {userProfile?.homeAddress ? 'Edit Home' : 'Set Home Address'}
                        </button>
                      )}
                    </div>
                  )}

                  {(isRecordingDictation || isTranscribing) && (
                    <div className="flex items-center gap-2 text-blue-700 font-medium ml-auto">
                      <Mic className="w-3.5 h-3.5" />
                      <span>
                        {isTranscribing
                          ? 'Transcribing speech...'
                          : 'Listening... speak clearly, click mic to stop'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div className="bg-slate-50 border border-slate-300 focus-within:border-blue-600 rounded-2xl p-2.5 flex items-end gap-2 transition-colors">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,audio/*,video/*,.pdf,.docx,.xlsx,.pptx,.txt,.md,.ino,.cpp,.c,.h,.py,.js,.ts,.tsx,.json,.csv,.svg"
                  className="hidden"
                  onChange={(e) => {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload PDF, Word, Excel, PowerPoint, image, audio, video, or code file"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl transition-colors shrink-0 cursor-pointer"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  placeholder={activeModeObj.placeholder}
                  className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none max-h-36 py-2 leading-relaxed"
                />

                <button
                  type="button"
                  onClick={handleDictationToggle}
                  title={isRecordingDictation ? 'Stop dictation' : 'Dictate with microphone'}
                  className={`p-2 rounded-xl transition-colors shrink-0 cursor-pointer ${
                    isRecordingDictation
                      ? 'bg-red-100 text-red-700'
                      : 'text-slate-500 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                >
                  {isRecordingDictation ? (
                    <MicOff className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    title="Stop generating"
                    className="p-2 bg-slate-200 hover:bg-slate-300 text-slate-900 rounded-xl transition-colors shrink-0 cursor-pointer"
                  >
                    <Square className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!input.trim() && attachments.length === 0}
                    onClick={() => sendMessage()}
                    title="Send message"
                    className="p-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white rounded-xl transition-colors shrink-0 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Interactive Split Preview Panel (Games, Apps, Motion Scenes, Editable SVG Layers, Arduino) */}
        {activeArtifact && (
          <ArtifactPreview
            artifact={activeArtifact}
            onClose={() => setActiveArtifact(null)}
            onGenerateVoiceover={handleGenerateVoiceover}
          />
        )}
      </div>

      {/* Overlays & Interactive Workspaces */}
      <GoogleMapsWorkspace
        isOpen={mapsWorkspaceOpen}
        onClose={() => setMapsWorkspaceOpen(false)}
        userLocation={userLocation}
        homeAddress={userProfile?.homeAddress}
        isAuthenticated={accessMode === 'authenticated'}
        onRequestLocation={requestCurrentLocation}
      />

      <ThreeWorldStudio
        isOpen={threeStudioOpen}
        onClose={() => setThreeStudioOpen(false)}
      />

      <InteractiveGameStudio
        isOpen={gameStudioOpen}
        onClose={() => setGameStudioOpen(false)}
        onGenerateAiGame={(prompt) => {
          setMode('studio');
          sendMessage(`Build a complete playable 2D HTML5 game: ${prompt}`, 'studio');
        }}
      />

      <DecisionMatcherModal
        isOpen={toolsModalTab !== null}
        initialTab={toolsModalTab || 'decide'}
        onClose={() => setToolsModalTab(null)}
        isAuthenticated={accessMode === 'authenticated'}
      />

      <LiveTranslateModal
        isOpen={translateModalOpen}
        onClose={() => setTranslateModalOpen(false)}
      />

      <VoiceLiveModal
        isOpen={voiceModalOpen}
        userName={userProfile?.displayName}
        userBio={[
          userProfile?.bio,
          userProfile?.homeAddress ? `Home address: ${userProfile.homeAddress}` : '',
        ]
          .filter(Boolean)
          .join('. ')}
        preferredVoice={userProfile?.preferredVoice || 'Zephyr'}
        onClose={(summary) => {
          setVoiceModalOpen(false);
          if (summary) {
            setMessages((prev) => [
              ...prev,
              {
                id: makeSafeId('msg'),
                role: 'assistant',
                mode: 'chat',
                content: `**Voice Conversation Summary**\n\n${summary}`,
              },
            ]);
          }
        }}
      />

      {userProfile && (
        <AccountModal
          isOpen={accountModalOpen}
          onClose={() => setAccountModalOpen(false)}
          profile={userProfile}
          onSave={async (updates) => {
            if (!firebaseUser) return;
            await saveUserPreferences(firebaseUser.uid, updates);
            const nextProfile = { ...userProfile, ...updates };
            setUserProfile(nextProfile);
            void syncUserToSql(firebaseUser, nextProfile);
          }}
          onSignOut={async () => {
            setAccountModalOpen(false);
            await signOutUser();
            setAccessMode('unselected');
            setUserProfile(null);
            setChats([]);
            setMessages([]);
            setActiveChatId(null);
          }}
        />
      )}

      <ControlPanelModal
        isOpen={controlPanelOpen}
        onClose={closeControlPanel}
        onConfigUpdated={loadAppConfig}
      />
      <OfflineIndicator />
    </div>
  );
}
