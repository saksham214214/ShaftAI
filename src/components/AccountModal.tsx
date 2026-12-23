import React, { useEffect, useState } from 'react';
import { Loader2, LogOut, MapPin, Save, X } from 'lucide-react';
import type { UserProfile } from '../types';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSave: (updates: {
    displayName: string;
    homeAddress: string;
    bio: string;
    preferredVoice: string;
  }) => Promise<void>;
  onSignOut: () => void;
}

const VOICES = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'];

export const AccountModal: React.FC<AccountModalProps> = ({
  isOpen,
  onClose,
  profile,
  onSave,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName || '');
  const [homeAddress, setHomeAddress] = useState(profile.homeAddress || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [preferredVoice, setPreferredVoice] = useState(profile.preferredVoice || 'Zephyr');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDisplayName(profile.displayName || '');
      setHomeAddress(profile.homeAddress || '');
      setBio(profile.bio || '');
      setPreferredVoice(profile.preferredVoice || 'Zephyr');
      setLocError(null);
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleDetectAddress = () => {
    if (!navigator.geolocation) {
      setLocError('Geolocation is not supported by your browser.');
      return;
    }
    setLocError(null);
    setDetectingLoc(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `/api/reverse-geocode?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`
          );
          const data = await res.json();
          if (data.address) {
            setHomeAddress(data.address);
          } else {
            setHomeAddress(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
          }
        } catch {
          setLocError('Could not look up street address.');
        } finally {
          setDetectingLoc(false);
        }
      },
      (err) => {
        setDetectingLoc(false);
        setLocError(
          err.code === 1
            ? 'Location permission denied. Type your city/address below instead.'
            : 'Could not determine GPS location.'
        );
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ displayName, homeAddress, bio, preferredVoice });
      setSavedNotice(true);
      setTimeout(() => {
        setSavedNotice(false);
        onClose();
      }, 600);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Google Account &amp; Personal Context
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="flex items-center gap-3.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            {profile.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center font-semibold shrink-0">
                {profile.displayName.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-900 truncate">
                {profile.displayName}
              </div>
              <div className="text-xs text-slate-500 truncate">{profile.email}</div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">Your Name</label>
            <input
              type="text"
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs font-medium text-slate-700">
                Home Address / City (used for Maps &amp; &ldquo;near me&rdquo; routes)
              </label>
              <button
                type="button"
                disabled={detectingLoc}
                onClick={handleDetectAddress}
                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium cursor-pointer disabled:opacity-50"
              >
                {detectingLoc ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <MapPin className="w-3 h-3" />
                )}
                <span>{detectingLoc ? 'Detecting...' : 'Use current location'}</span>
              </button>
            </div>
            <input
              type="text"
              maxLength={300}
              value={homeAddress}
              onChange={(e) => setHomeAddress(e.target.value)}
              placeholder="e.g., Civil Lines, Aligarh, Uttar Pradesh, India"
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            {locError && <p className="text-xs text-amber-700">{locError}</p>}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              About You (helps ShaftAI tailor answers, Arduino boards &amp; projects)
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Example: I build Arduino Uno & ESP32 robotics projects, prefer Python and React, and enjoy arcade games."
              className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 resize-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700">
              Assistant Voice (Live &amp; Audio Readout)
            </label>
            <div className="flex flex-wrap gap-2">
              {VOICES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setPreferredVoice(v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    preferredVoice === v
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savedNotice ? 'Saved!' : saving ? 'Saving...' : 'Save Context'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
