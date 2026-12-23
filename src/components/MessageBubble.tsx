import React, { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Film,
  Layers,
  Loader2,
  MapPin,
  Play,
  Volume2,
} from 'lucide-react';
import type { ChatMessage } from '../types';
import type { ActiveArtifact } from './ArtifactPreview';

interface MessageBubbleProps {
  message: ChatMessage;
  userPhoto?: string;
  userName?: string;
  preferredVoice?: string;
  onOpenArtifact: (artifact: ActiveArtifact) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  userPhoto,
  userName,
  preferredVoice = 'Zephyr',
  onOpenArtifact,
}) => {
  const [copied, setCopied] = useState(false);
  const [showThoughts, setShowThoughts] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(message.audioUrl || null);
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const isUser = message.role === 'user';

  const sanitizedInlineSvg = useMemo(() => {
    if (message.artifactType !== 'svg_art' || !message.artifactCode) return '';
    return DOMPurify.sanitize(message.artifactCode, { USE_PROFILES: { svg: true } });
  }, [message.artifactType, message.artifactCode]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleListen = async () => {
    if (audioUrl) return;
    setAudioError(null);
    setGeneratingAudio(true);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: message.content,
          voiceName: preferredVoice,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate audio.');
      }
      setAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Audio generation failed.');
    } finally {
      setGeneratingAudio(false);
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-3">
        <div className="max-w-[85%] sm:max-w-[75%] space-y-2">
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap justify-end gap-2">
              {message.attachments.map((att, i) => (
                <div
                  key={`${att.name}_${i}`}
                  className="bg-white border border-slate-200 rounded-lg overflow-hidden text-xs text-slate-700 shadow-xs"
                >
                  {att.previewUrl && att.mimeType.startsWith('image/') ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="max-h-40 max-w-[200px] object-cover"
                    />
                  ) : (
                    <div className="px-3 py-1.5">{att.name}</div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="bg-blue-600 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words shadow-xs">
            {message.content}
          </div>
        </div>
        {userPhoto ? (
          <img
            src={userPhoto}
            alt={userName || 'You'}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0 mt-0.5"
          />
        ) : (
          <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5">
            {(userName || 'Y').slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
    );
  }

  const hasArtifact =
    message.artifactType &&
    message.artifactType !== 'none' &&
    Boolean(message.artifactCode);

  const artifactButtonMeta = () => {
    switch (message.artifactType) {
      case 'code_preview':
        return { icon: Play, label: 'Open Live App / Game' };
      case 'motion_scene':
        return { icon: Film, label: 'Open Motion Scene' };
      case 'svg_art':
        return { icon: Layers, label: 'Edit Vector Layers' };
      case 'arduino_sketch':
        return { icon: Code2, label: 'Open Arduino Sketch (.ino)' };
      default:
        return { icon: Play, label: 'Open Preview' };
    }
  };

  const meta = artifactButtonMeta();
  const ArtifactIcon = meta.icon;

  return (
    <div className="flex items-start gap-3.5 group">
      <div className="w-8 h-8 rounded-full overflow-hidden border border-slate-200 bg-white shrink-0 mt-0.5 shadow-xs">
        <img
          src="/src/assets/images/nova_orb_mark_1796893968621.jpg"
          alt="ShaftAI"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>

      <div className="min-w-0 flex-1 space-y-3">
        {message.thoughts && (
          <div className="border border-slate-200 bg-white rounded-xl overflow-hidden shadow-2xs">
            <button
              type="button"
              onClick={() => setShowThoughts((s) => !s)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              <span>Reasoning &amp; Research Process</span>
              {showThoughts ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            {showThoughts && (
              <div className="px-3.5 pb-3 pt-2 text-xs text-slate-600 whitespace-pre-wrap border-t border-slate-200 leading-relaxed max-h-60 overflow-y-auto bg-slate-50">
                {message.thoughts}
              </div>
            )}
          </div>
        )}

        <div className="prisma-prose break-words">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>
            {message.content || ' '}
          </ReactMarkdown>
        </div>

        {message.artifactType === 'svg_art' && sanitizedInlineSvg && (
          <div className="max-w-lg rounded-xl overflow-hidden border border-slate-200 bg-white p-3 shadow-xs">
            <div
              className="w-full overflow-hidden rounded-lg"
              dangerouslySetInnerHTML={{ __html: sanitizedInlineSvg }}
            />
          </div>
        )}

        {hasArtifact && message.artifactCode && (
          <div>
            <button
              type="button"
              onClick={() =>
                onOpenArtifact({
                  type: message.artifactType!,
                  title: message.artifactTitle || 'Interactive Preview',
                  code: message.artifactCode!,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-medium rounded-xl transition-colors cursor-pointer"
            >
              <ArtifactIcon className="w-4 h-4" />
              <span>{meta.label}</span>
              <span className="text-slate-500">· {message.artifactTitle}</span>
            </button>
          </div>
        )}

        {message.sources && message.sources.length > 0 && (
          <div className="pt-1 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500">Sources &amp; Places</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
              {message.sources.map((src, idx) => {
                const isMap = src.uri.includes('maps.google') || src.uri.includes('google.com/maps');
                return (
                  <a
                    key={`${src.uri}_${idx}`}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 hover:underline max-w-[260px]"
                  >
                    {isMap ? (
                      <MapPin className="w-3 h-3 shrink-0" />
                    ) : (
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    )}
                    <span className="truncate">{src.title || src.uri}</span>
                  </a>
                );
              })}
            </div>
          </div>
        )}

        {audioUrl && (
          <div className="pt-1">
            <audio controls autoPlay src={audioUrl} className="h-9 max-w-sm w-full" />
          </div>
        )}
        {audioError && <div className="text-xs text-red-600">{audioError}</div>}

        {message.content && (
          <div className="flex items-center gap-3 pt-0.5 text-xs text-slate-500">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              disabled={generatingAudio}
              onClick={handleListen}
              className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-50"
            >
              {generatingAudio ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              <span>{generatingAudio ? 'Generating audio...' : audioUrl ? 'Audio ready' : 'Listen'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
