import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  FileUp,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';

export interface PublicAppConfig {
  appName: string;
  developerName: string;
  announcementBanner: string;
  welcomeHeadline: string;
  welcomeSubtitle: string;
  maintenanceMode: boolean;
  allowGuestMode: boolean;
}

interface ControlUserRow {
  id: string;
  email: string;
  displayName: string;
  homeAddress: string;
  bio: string;
  preferredVoice: string;
  lastSeenAt: string;
  createdAt: string;
}

interface ControlChatRow {
  id: number;
  userId: string;
  userEmail: string;
  userName: string;
  guestSessionId: string;
  mode: string;
  userPrompt: string;
  assistantResponse: string;
  createdAt: string;
}

interface ControlEventRow {
  id: number;
  userId: string;
  userEmail: string;
  userName: string;
  guestSessionId: string;
  eventType: string;
  detail: string;
  createdAt: string;
}

interface ControlNoteRow {
  id: number;
  userId: string;
  title: string;
  category: string;
  createdAt: string;
}

interface ControlPlaceRow {
  id: number;
  userId: string;
  name: string;
  address: string;
  createdAt: string;
}

interface FullAppConfig extends PublicAppConfig {
  customSystemPrompt: string;
  uploadedFileName: string;
  uploadedKnowledgeText: string;
  updatedAt?: string;
}

interface OverviewPayload {
  stats: {
    totalUsers: number;
    totalChats: number;
    totalEvents: number;
    totalNotes: number;
    totalPlaces: number;
  };
  users: ControlUserRow[];
  chats: ControlChatRow[];
  events: ControlEventRow[];
  notes: ControlNoteRow[];
  places: ControlPlaceRow[];
  config: FullAppConfig;
  envLocked: boolean;
  owner: { username: string };
}

interface ControlPanelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigUpdated: () => Promise<void> | void;
}

type PanelTab = 'users' | 'chats' | 'activity' | 'config' | 'security';

function formatTimestamp(val?: string) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ControlPanelModal: React.FC<ControlPanelModalProps> = ({
  isOpen,
  onClose,
  onConfigUpdated,
}) => {
  // Keep admin token strictly in component memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [ownerMeta, setOwnerMeta] = useState<{ username: string } | null>(null);

  const [statusLoading, setStatusLoading] = useState(true);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [envLocked, setEnvLocked] = useState(false);

  // Auth form fields
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard state
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [panelNotice, setPanelNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<PanelTab>('users');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [expandedChatIds, setExpandedChatIds] = useState<Record<number, boolean>>({});

  // Config editor fields
  const [cfgAppName, setCfgAppName] = useState('ShaftAI');
  const [cfgDevName, setCfgDevName] = useState('Saksham Creations');
  const [cfgBanner, setCfgBanner] = useState('');
  const [cfgHeadline, setCfgHeadline] = useState('');
  const [cfgSubtitle, setCfgSubtitle] = useState('');
  const [cfgPrompt, setCfgPrompt] = useState('');
  const [cfgKnowledge, setCfgKnowledge] = useState('');
  const [cfgFileName, setCfgFileName] = useState('');
  const [cfgMaintenance, setCfgMaintenance] = useState(false);
  const [cfgAllowGuest, setCfgAllowGuest] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [appendUpload, setAppendUpload] = useState(false);

  // Security credential rotation fields
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  const uploadRef = useRef<HTMLInputElement | null>(null);

  const hydrateConfigFields = (cfg: FullAppConfig) => {
    setCfgAppName(cfg.appName || 'ShaftAI');
    setCfgDevName(cfg.developerName || 'Saksham Creations');
    setCfgBanner(cfg.announcementBanner || '');
    setCfgHeadline(cfg.welcomeHeadline || '');
    setCfgSubtitle(cfg.welcomeSubtitle || '');
    setCfgPrompt(cfg.customSystemPrompt || '');
    setCfgKnowledge(cfg.uploadedKnowledgeText || '');
    setCfgFileName(cfg.uploadedFileName || '');
    setCfgMaintenance(Boolean(cfg.maintenanceMode));
    setCfgAllowGuest(cfg.allowGuestMode !== false);
  };

  const fetchOverview = useCallback(async (tokenToUse: string) => {
    setLoadingOverview(true);
    setPanelError(null);
    try {
      const res = await fetch('/api/control/overview', {
        headers: { Authorization: `Bearer ${tokenToUse}` },
      });
      const data = await res.json();
      if (res.status === 401) {
        setAdminToken(null);
        setOverview(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Could not load control data.');
      setOverview(data);
      setEnvLocked(Boolean(data.envLocked));
      if (data.config) hydrateConfigFields(data.config);
      if (data.owner) {
        setOwnerMeta(data.owner);
        setNewUsername(data.owner.username || '');
      }
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Failed to load data.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setAuthError(null);
    setPanelNotice(null);

    if (adminToken) {
      fetchOverview(adminToken);
      return;
    }

    let cancelled = false;
    setStatusLoading(true);
    fetch('/api/control/status')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setEnvLocked(Boolean(data.envLocked));
        setRequiresSetup(Boolean(data.requiresSetup));
      })
      .catch(() => {
        if (!cancelled) setAuthError('Could not connect to control server.');
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, adminToken, fetchOverview]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (requiresSetup && password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = requiresSetup ? '/api/control/setup' : '/api/control/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      setPassword('');
      setConfirmPassword('');
      setRequiresSetup(false);
      setAdminToken(data.token);
      setOwnerMeta({ username: data.username });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingConfig(true);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const res = await fetch('/api/control/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          appName: cfgAppName.trim() || 'ShaftAI',
          developerName: cfgDevName.trim() || 'Saksham Creations',
          announcementBanner: cfgBanner,
          welcomeHeadline: cfgHeadline,
          welcomeSubtitle: cfgSubtitle,
          customSystemPrompt: cfgPrompt,
          uploadedFileName: cfgFileName,
          uploadedKnowledgeText: cfgKnowledge,
          maintenanceMode: cfgMaintenance,
          allowGuestMode: cfgAllowGuest,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      if (data.config) hydrateConfigFields(data.config);
      await onConfigUpdated();
      setPanelNotice('Live settings saved and applied across ShaftAI.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not save config.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file || !adminToken) return;
    setUploadingFile(true);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const isText =
        file.type.startsWith('text/') ||
        /\.(txt|md|csv|json|xml|yaml|yml|ini|log|js|ts|py|ino|cpp|html|css)$/i.test(file.name);

      let payloadData = '';
      if (isText) {
        payloadData = await file.text();
      } else {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          bin += String.fromCharCode(bytes[i]);
        }
        payloadData = btoa(bin);
      }

      const res = await fetch('/api/control/upload-file', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          fileName: file.name,
          data: payloadData,
          isText,
          append: appendUpload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'File upload failed.');
      if (data.config) hydrateConfigFields(data.config);
      setPanelNotice(
        `Uploaded "${file.name}" (${Number(data.extractedLength || 0).toLocaleString()} characters indexed into ShaftAI).`
      );
      await fetchOverview(adminToken);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingCreds(true);
    setPanelError(null);
    setPanelNotice(null);
    try {
      const res = await fetch('/api/control/credentials', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update credentials.');
      setAdminToken(data.token);
      setOwnerMeta({ username: data.username });
      setNewPassword('');
      setPanelNotice('Owner Username and Password updated.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Could not update credentials.');
    } finally {
      setSavingCreds(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    const list = overview?.users || [];
    if (!normalizedQuery) return list;
    return list.filter(
      (u) =>
        u.displayName.toLowerCase().includes(normalizedQuery) ||
        u.email.toLowerCase().includes(normalizedQuery) ||
        u.id.toLowerCase().includes(normalizedQuery) ||
        u.homeAddress.toLowerCase().includes(normalizedQuery)
    );
  }, [overview, normalizedQuery]);

  const filteredChats = useMemo(() => {
    let list = overview?.chats || [];
    if (selectedUserId) {
      list = list.filter((c) => c.userId === selectedUserId);
    }
    if (!normalizedQuery) return list;
    return list.filter(
      (c) =>
        c.userName.toLowerCase().includes(normalizedQuery) ||
        c.userEmail.toLowerCase().includes(normalizedQuery) ||
        c.userPrompt.toLowerCase().includes(normalizedQuery) ||
        c.assistantResponse.toLowerCase().includes(normalizedQuery) ||
        c.mode.toLowerCase().includes(normalizedQuery)
    );
  }, [overview, selectedUserId, normalizedQuery]);

  const filteredEvents = useMemo(() => {
    let list = overview?.events || [];
    if (selectedUserId) {
      list = list.filter((ev) => ev.userId === selectedUserId);
    }
    if (!normalizedQuery) return list;
    return list.filter(
      (ev) =>
        ev.userName.toLowerCase().includes(normalizedQuery) ||
        ev.userEmail.toLowerCase().includes(normalizedQuery) ||
        ev.eventType.toLowerCase().includes(normalizedQuery) ||
        ev.detail.toLowerCase().includes(normalizedQuery)
    );
  }, [overview, selectedUserId, normalizedQuery]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-6xl h-[92dvh] bg-[#f8fafc] border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900">
        {/* Header Bar */}
        <header className="px-4 sm:px-6 h-14 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 truncate">
                ShaftAI Owner Control Panel
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {adminToken && ownerMeta
                  ? `Authenticated as ${ownerMeta.username}`
                  : 'Private administrative route (/c)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {adminToken && (
              <>
                <button
                  type="button"
                  onClick={() => fetchOverview(adminToken)}
                  disabled={loadingOverview}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg border border-slate-200 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminToken(null);
                    setOverview(null);
                    setOwnerMeta(null);
                    setSelectedUserId(null);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-red-50 text-slate-700 hover:text-red-700 text-xs font-medium rounded-lg border border-slate-200 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Lock</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close control panel"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body: Auth Gate OR Full Control Workspace */}
        {!adminToken ? (
          <div className="flex-1 overflow-y-auto flex items-center justify-center p-4 sm:p-8">
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 shadow-xs space-y-5">
              {statusLoading ? (
                <div className="py-10 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                  <span>Verifying control gate...</span>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700">
                      <Lock className="w-3.5 h-3.5" />
                      <span>{requiresSetup ? 'Initial Owner Claim' : 'Owner Verification'}</span>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900">
                      {requiresSetup
                        ? 'Create Admin ID & Password'
                        : 'Admin Sign In — C Panel'}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {requiresSetup
                        ? 'Set your private Admin ID and Password once to lock the C Panel exclusively to you. You can also configure ADMIN_USERNAME and ADMIN_PASSWORD in Secrets.'
                        : 'Enter the Admin ID and Password to inspect signed-in accounts, view chat history, and manage ShaftAI.'}
                    </p>
                  </div>

                  <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Admin ID
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Enter Admin ID"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Password
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete={requiresSetup ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={requiresSetup ? 'Minimum 6 characters' : 'Enter password'}
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    {requiresSetup && (
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-slate-700">
                          Confirm Password
                        </label>
                        <input
                          type="password"
                          required
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full min-h-[42px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    )}

                    {authError && (
                      <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                        {authError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={authSubmitting}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {authSubmitting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <KeyRound className="w-4 h-4" />
                      )}
                      <span>
                        {authSubmitting
                          ? 'Verifying...'
                          : requiresSetup
                          ? 'Claim Owner Access & Open Panel'
                          : 'Unlock Control Panel'}
                      </span>
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Top KPI Strip */}
            <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
              <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="text-[11px] font-medium text-slate-500">Registered Accounts</div>
                <div className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {overview?.stats.totalUsers ?? 0}
                </div>
              </div>
              <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="text-[11px] font-medium text-slate-500">Total Chats Logged</div>
                <div className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {overview?.stats.totalChats ?? 0}
                </div>
              </div>
              <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="text-[11px] font-medium text-slate-500">Activity Events</div>
                <div className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {overview?.stats.totalEvents ?? 0}
                </div>
              </div>
              <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="text-[11px] font-medium text-slate-500">Saved Notes &amp; Places</div>
                <div className="text-xl font-semibold text-slate-900 tabular-nums mt-0.5">
                  {(overview?.stats.totalNotes ?? 0) + (overview?.stats.totalPlaces ?? 0)}
                </div>
              </div>
            </div>

            {/* Navigation Tabs + Search */}
            <div className="px-4 sm:px-6 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'users', label: 'Accounts & Users', icon: Users },
                    { id: 'chats', label: 'All Person Chats', icon: MessageSquare },
                    { id: 'activity', label: 'Live Activity', icon: Activity },
                    { id: 'config', label: 'App Config & Upload', icon: Settings },
                    { id: 'security', label: 'Credentials', icon: KeyRound },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {(activeTab === 'users' || activeTab === 'chats' || activeTab === 'activity') && (
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {selectedUserId && (
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(null)}
                      className="text-xs px-2.5 py-1.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-100 whitespace-nowrap cursor-pointer"
                    >
                      Clear User Filter ×
                    </button>
                  )}
                  <div className="relative flex-1 sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter name, email, text..."
                      className="w-full min-h-[36px] pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Notices / Errors */}
            {(panelError || panelNotice) && (
              <div className="px-4 sm:px-6 pt-3 shrink-0 space-y-2">
                {panelError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                    {panelError}
                  </div>
                )}
                {panelNotice && (
                  <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
                    {panelNotice}
                  </div>
                )}
              </div>
            )}

            {/* Main Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6">
              {loadingOverview && !overview ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>Loading platform records...</span>
                </div>
              ) : (
                <>
                  {/* TAB 1: ACCOUNTS & USERS */}
                  {activeTab === 'users' && (
                    <div className="space-y-4">
                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-slate-900">
                            User Accounts ({filteredUsers.length})
                          </h3>
                          <span className="text-xs text-slate-500">
                            Click any user to inspect their chats &amp; actions
                          </span>
                        </div>
                        {filteredUsers.length === 0 ? (
                          <div className="p-8 text-center text-xs text-slate-500">
                            No registered accounts match your filter yet. Users appear here automatically when they sign in with Google.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                                  <th className="py-2.5 px-4 font-semibold">Person</th>
                                  <th className="py-2.5 px-4 font-semibold">Email</th>
                                  <th className="py-2.5 px-4 font-semibold">Home / City</th>
                                  <th className="py-2.5 px-4 font-semibold">Voice</th>
                                  <th className="py-2.5 px-4 font-semibold">Last Active</th>
                                  <th className="py-2.5 px-4 font-semibold">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {filteredUsers.map((u) => (
                                  <tr key={u.id} className="hover:bg-slate-50">
                                    <td className="py-2.5 px-4">
                                      <div className="font-medium text-slate-900">
                                        {u.displayName || 'ShaftAI User'}
                                      </div>
                                      <div className="text-[11px] text-slate-400 font-mono truncate max-w-[160px]">
                                        {u.id}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-4 text-slate-700">
                                      {u.email || '—'}
                                    </td>
                                    <td className="py-2.5 px-4 text-slate-600 max-w-[200px] truncate">
                                      {u.homeAddress || '—'}
                                    </td>
                                    <td className="py-2.5 px-4 text-slate-600">
                                      {u.preferredVoice || 'Zephyr'}
                                    </td>
                                    <td className="py-2.5 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                                      {formatTimestamp(u.lastSeenAt)}
                                    </td>
                                    <td className="py-2.5 px-4">
                                      <div className="flex items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedUserId(u.id);
                                            setActiveTab('chats');
                                          }}
                                          className="text-blue-600 hover:underline font-medium cursor-pointer whitespace-nowrap"
                                        >
                                          Chats
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setSelectedUserId(u.id);
                                            setActiveTab('activity');
                                          }}
                                          className="text-slate-700 hover:underline font-medium cursor-pointer whitespace-nowrap"
                                        >
                                          Activity
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Saved Notes & Places Summary */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                          <h4 className="text-xs font-semibold text-slate-900">
                            Recent Saved Notes ({overview?.notes.length ?? 0})
                          </h4>
                          <div className="space-y-2 max-h-56 overflow-y-auto">
                            {(overview?.notes || []).length === 0 ? (
                              <p className="text-xs text-slate-500">No notes saved yet.</p>
                            ) : (
                              overview?.notes.map((n) => (
                                <div
                                  key={n.id}
                                  className="text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900 truncate">{n.title}</div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                      {n.category} · UID: {n.userId.slice(0, 12)}
                                    </div>
                                  </div>
                                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                    {formatTimestamp(n.createdAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                          <h4 className="text-xs font-semibold text-slate-900">
                            Recent Saved Map Places ({overview?.places.length ?? 0})
                          </h4>
                          <div className="space-y-2 max-h-56 overflow-y-auto">
                            {(overview?.places || []).length === 0 ? (
                              <p className="text-xs text-slate-500">No places saved yet.</p>
                            ) : (
                              overview?.places.map((p) => (
                                <div
                                  key={p.id}
                                  className="text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium text-slate-900 truncate">{p.name}</div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                      {p.address || `UID: ${p.userId.slice(0, 12)}`}
                                    </div>
                                  </div>
                                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                    {formatTimestamp(p.createdAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: ALL PERSON CHATS */}
                  {activeTab === 'chats' && (
                    <div className="space-y-3">
                      {filteredChats.length === 0 ? (
                        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
                          No chat records found yet. Every prompt sent through ShaftAI appears here automatically.
                        </div>
                      ) : (
                        filteredChats.map((c) => {
                          const expanded = Boolean(expandedChatIds[c.id]);
                          return (
                            <div
                              key={c.id}
                              className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-semibold text-slate-900">
                                    {c.userName || 'Guest'}
                                  </span>
                                  {c.userEmail ? (
                                    <span className="text-slate-500 truncate">({c.userEmail})</span>
                                  ) : (
                                    <span className="text-slate-400 font-mono">
                                      {c.guestSessionId || 'guest'}
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-[11px] text-slate-700 font-medium">
                                    {c.mode}
                                  </span>
                                </div>
                                <span className="text-[11px] text-slate-400 tabular-nums">
                                  {formatTimestamp(c.createdAt)}
                                </span>
                              </div>

                              <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
                                <div className="text-[11px] font-semibold text-slate-500 mb-1">
                                  User Prompt
                                </div>
                                <div className="text-slate-900 whitespace-pre-wrap break-words">
                                  {c.userPrompt}
                                </div>
                              </div>

                              <div className="text-xs">
                                <div className="flex items-center justify-between mb-1">
                                  <span className="text-[11px] font-semibold text-slate-500">
                                    ShaftAI Response
                                  </span>
                                  {c.assistantResponse.length > 260 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedChatIds((prev) => ({
                                          ...prev,
                                          [c.id]: !prev[c.id],
                                        }))
                                      }
                                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline cursor-pointer"
                                    >
                                      <span>{expanded ? 'Show less' : 'Expand full reply'}</span>
                                      {expanded ? (
                                        <ChevronUp className="w-3 h-3" />
                                      ) : (
                                        <ChevronDown className="w-3 h-3" />
                                      )}
                                    </button>
                                  )}
                                </div>
                                <div className="text-slate-700 whitespace-pre-wrap break-words leading-relaxed bg-white border border-slate-200 rounded-lg p-3">
                                  {expanded || c.assistantResponse.length <= 260
                                    ? c.assistantResponse
                                    : `${c.assistantResponse.slice(0, 260)}...`}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* TAB 3: LIVE ACTIVITY FEED */}
                  {activeTab === 'activity' && (
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-900">
                          What People Are Doing ({filteredEvents.length})
                        </h3>
                        <span className="text-xs text-slate-500">
                          Sign-ins, prompts, Maps, Translator, Voice Live, 3D &amp; Game tools
                        </span>
                      </div>
                      {filteredEvents.length === 0 ? (
                        <div className="p-8 text-center text-xs text-slate-500">
                          No activity recorded yet.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200">
                          {filteredEvents.map((ev) => (
                            <div
                              key={ev.id}
                              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded font-mono text-[11px] text-slate-800 shrink-0">
                                  {ev.eventType}
                                </span>
                                <span className="font-medium text-slate-900 shrink-0">
                                  {ev.userName || 'Guest'}
                                </span>
                                {ev.userEmail && (
                                  <span className="text-slate-500 truncate max-w-[180px]">
                                    ({ev.userEmail})
                                  </span>
                                )}
                                {ev.detail && (
                                  <span className="text-slate-600 truncate max-w-[380px]">
                                    — {ev.detail}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                                {formatTimestamp(ev.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: LIVE APP CONFIG & UPLOAD FILES */}
                  {activeTab === 'config' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                      <form
                        onSubmit={handleSaveConfig}
                        className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                      >
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-slate-900">
                            Live App Behavior &amp; Branding
                          </h3>
                          <button
                            type="submit"
                            disabled={savingConfig}
                            className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {savingConfig ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Save className="w-3.5 h-3.5" />
                            )}
                            <span>Save All Changes</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="space-y-1">
                            <label className="block text-xs font-medium text-slate-700">
                              App Name
                            </label>
                            <input
                              type="text"
                              value={cfgAppName}
                              onChange={(e) => setCfgAppName(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-xs font-medium text-slate-700">
                              Developer Attribution
                            </label>
                            <input
                              type="text"
                              value={cfgDevName}
                              onChange={(e) => setCfgDevName(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-slate-700">
                            Top Announcement Banner (leave blank to hide)
                          </label>
                          <input
                            type="text"
                            value={cfgBanner}
                            onChange={(e) => setCfgBanner(e.target.value)}
                            placeholder="e.g., ShaftAI v2.0 is live with 190+ languages!"
                            className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-slate-700">
                            Welcome Gate Headline
                          </label>
                          <input
                            type="text"
                            value={cfgHeadline}
                            onChange={(e) => setCfgHeadline(e.target.value)}
                            className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-slate-700">
                            Welcome Gate Subtitle
                          </label>
                          <textarea
                            rows={2}
                            value={cfgSubtitle}
                            onChange={(e) => setCfgSubtitle(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-xs font-medium text-slate-700">
                            Custom AI System Instructions (applied to every chat &amp; Voice Live)
                          </label>
                          <textarea
                            rows={5}
                            value={cfgPrompt}
                            onChange={(e) => setCfgPrompt(e.target.value)}
                            placeholder="Add custom rules, tone, product details, or behavior overrides for ShaftAI..."
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600 font-mono"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <label className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
                            <div>
                              <div className="text-xs font-medium text-slate-900">
                                Allow Guest Access
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Let visitors continue without Google sign-in
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={cfgAllowGuest}
                              onChange={(e) => setCfgAllowGuest(e.target.checked)}
                              className="w-4 h-4 accent-blue-600"
                            />
                          </label>

                          <label className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
                            <div>
                              <div className="text-xs font-medium text-slate-900">
                                Maintenance Mode
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Temporarily pause public access (/c stays open)
                              </div>
                            </div>
                            <input
                              type="checkbox"
                              checked={cfgMaintenance}
                              onChange={(e) => setCfgMaintenance(e.target.checked)}
                              className="w-4 h-4 accent-red-600"
                            />
                          </label>
                        </div>
                      </form>

                      {/* Right Column: File Upload to Update App Knowledge */}
                      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit">
                        <div className="space-y-1">
                          <h3 className="text-sm font-semibold text-slate-900">
                            Upload Knowledge &amp; Data File
                          </h3>
                          <p className="text-xs text-slate-500 leading-relaxed">
                            Upload `.txt`, `.md`, `.csv`, `.json`, `.docx`, `.xlsx`, or `.pptx` to update what ShaftAI knows and teaches across all conversations.
                          </p>
                        </div>

                        <input
                          ref={uploadRef}
                          type="file"
                          accept=".txt,.md,.csv,.json,.xml,.docx,.xlsx,.pptx,.log,.py,.js,.ts"
                          className="hidden"
                          onChange={(e) => {
                            handleFileUpload(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />

                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={appendUpload}
                            onChange={(e) => setAppendUpload(e.target.checked)}
                            className="w-4 h-4 accent-blue-600"
                          />
                          <span>Append to existing uploaded data (instead of replacing)</span>
                        </label>

                        <button
                          type="button"
                          disabled={uploadingFile}
                          onClick={() => uploadRef.current?.click()}
                          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {uploadingFile ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <FileUp className="w-4 h-4" />
                          )}
                          <span>{uploadingFile ? 'Uploading & Parsing...' : 'Choose File to Upload'}</span>
                        </button>

                        <div className="space-y-1.5 pt-2 border-t border-slate-200">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700">
                              Active File: {cfgFileName || 'None'}
                            </span>
                            {cfgKnowledge && (
                              <button
                                type="button"
                                onClick={() => {
                                  setCfgFileName('');
                                  setCfgKnowledge('');
                                }}
                                className="inline-flex items-center gap-1 text-red-600 hover:underline cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Clear</span>
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={8}
                            value={cfgKnowledge}
                            onChange={(e) => setCfgKnowledge(e.target.value)}
                            placeholder="Extracted file text will appear here (editable before clicking Save All Changes)..."
                            className="w-full px-3 py-2 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 5: SECURITY CREDENTIALS */}
                  {activeTab === 'security' && (
                    <div className="max-w-lg bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                      <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-slate-900">
                          Owner Access Credentials
                        </h3>
                        <p className="text-xs text-slate-500">
                          {envLocked
                            ? 'Admin ID and Password are currently locked via environment Secrets (ADMIN_USERNAME, ADMIN_PASSWORD).'
                            : 'Update your Admin ID and Password stored securely in Cloud SQL.'}
                        </p>
                      </div>

                      {!envLocked && (
                        <form onSubmit={handleUpdateCredentials} className="space-y-3">
                          <div className="space-y-1">
                            <label className="block text-xs font-medium text-slate-700">
                              New Admin ID
                            </label>
                            <input
                              type="text"
                              required
                              value={newUsername}
                              onChange={(e) => setNewUsername(e.target.value)}
                              className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-xs font-medium text-slate-700">
                              New Password (min 6 characters)
                            </label>
                            <input
                              type="password"
                              required
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              placeholder="Enter new password"
                              className="w-full min-h-[40px] px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={savingCreds}
                            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {savingCreds ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <KeyRound className="w-3.5 h-3.5" />
                            )}
                            <span>Update Owner Credentials</span>
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
