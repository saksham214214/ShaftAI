import React, { useState } from 'react';
import {
  Check,
  LogIn,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession, SessionAccessMode, UserProfile } from '../types';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  accessMode: SessionAccessMode;
  userProfile: UserProfile | null;
  chats: ChatSession[];
  activeChatId: string | null;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (chatId: string, title: string) => void;
  onDeleteChat: (chatId: string) => void;
  onOpenAccount: () => void;
  onSignInClick: () => void;
  developerName?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  accessMode,
  userProfile,
  chats,
  activeChatId,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onOpenAccount,
  onSignInClick,
  developerName = 'Saksham Creations',
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const filteredChats = chats.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const startRename = (chat: ChatSession, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(chat.id);
    setEditingTitle(chat.title);
  };

  const commitRename = (chatId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameChat(chatId, trimmed);
    }
    setEditingId(null);
  };

  const content = (
    <aside className="w-[272px] h-full bg-white border-r border-slate-200 flex flex-col shrink-0 select-none">
      <div className="p-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onNewChat}
          className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Chat</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sidebar"
          className="lg:hidden p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {accessMode === 'authenticated' ? (
        <>
          <div className="px-3 pt-3 pb-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved chats..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-1 space-y-1">
            {filteredChats.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-slate-500">
                {chats.length === 0
                  ? 'Your saved conversations will appear here.'
                  : 'No matching chats.'}
              </div>
            ) : (
              filteredChats.map((chat) => {
                const isActive = chat.id === activeChatId;
                const isEditing = editingId === chat.id;
                return (
                  <div
                    key={chat.id}
                    onClick={() => {
                      if (!isEditing) {
                        onSelectChat(chat.id);
                        onClose();
                      }
                    }}
                    className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-blue-50 text-blue-900 border border-blue-200'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            autoFocus
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(chat.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="w-full bg-white border border-blue-500 rounded px-1.5 py-0.5 text-xs text-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(chat.id)}
                            className="p-1 text-blue-600 hover:text-blue-700"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="text-xs font-medium truncate">{chat.title}</div>
                          <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                            <span className="capitalize">{chat.mode}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{chat.messageCount} msgs</span>
                          </div>
                        </>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(e) => startRename(chat, e)}
                          aria-label="Rename chat"
                          className="p-1 text-slate-400 hover:text-slate-900 rounded"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteChat(chat.id);
                          }}
                          aria-label="Delete chat"
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 p-4 flex flex-col justify-center">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-slate-900">Guest Session</div>
            <p className="text-xs text-slate-600 leading-relaxed">
              You continued without an account. Conversations are temporary and will not be saved to history.
            </p>
            <button
              type="button"
              onClick={onSignInClick}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign in to Save History</span>
            </button>
          </div>
        </div>
      )}

      <div className="p-3 border-t border-slate-200">
        {accessMode === 'authenticated' && userProfile ? (
          <button
            type="button"
            onClick={onOpenAccount}
            className="w-full flex items-center gap-2.5 p-2 rounded-lg hover:bg-slate-100 transition-colors text-left cursor-pointer"
          >
            {userProfile.photoURL ? (
              <img
                src={userProfile.photoURL}
                alt={userProfile.displayName}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center text-xs font-semibold shrink-0">
                {userProfile.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-slate-900 truncate">
                {userProfile.displayName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {userProfile.email || 'Google Account'}
              </div>
            </div>
            <Settings className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        ) : (
          <div className="flex items-center justify-between px-2 py-1 text-xs text-slate-500">
            <span>Guest Mode</span>
            <button
              type="button"
              onClick={onSignInClick}
              className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
            >
              Sign in
            </button>
          </div>
        )}
        <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-400 text-center">
          Developed and created by {developerName}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full">{content}</div>

      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={onClose} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
};
