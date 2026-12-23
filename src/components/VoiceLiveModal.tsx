import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Volume2 } from 'lucide-react';

interface VoiceLiveModalProps {
  isOpen: boolean;
  onClose: (transcriptSummary?: string) => void;
  userName?: string;
  userBio?: string;
  preferredVoice?: string;
}

function pcmFloatToBase64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64PcmToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const VoiceLiveModal: React.FC<VoiceLiveModalProps> = ({
  isOpen,
  onClose,
  userName,
  userBio,
  preferredVoice = 'Zephyr',
}) => {
  const [status, setStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [muted, setMuted] = useState(false);
  const [speakingLevel, setSpeakingLevel] = useState(0);
  const [userCaption, setUserCaption] = useState('');
  const [assistantCaption, setAssistantCaption] = useState('');

  const mutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const transcriptLogRef = useRef<string[]>([]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setStatus('connecting');
    setErrorMsg('');
    setUserCaption('');
    setAssistantCaption('');
    transcriptLogRef.current = [];

    async function startLiveSession() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            sampleRate: 16000,
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const inputCtx = new AudioContext({ sampleRate: 16000 });
        const outputCtx = new AudioContext({ sampleRate: 24000 });
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const params = new URLSearchParams();
        if (userName) params.set('name', userName);
        if (userBio) params.set('bio', userBio);
        if (preferredVoice) params.set('voice', preferredVoice);

        const ws = new WebSocket(`${proto}//${window.location.host}/live?${params.toString()}`);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          if (cancelled) return;
          const msg = JSON.parse(event.data);
          if (msg.ready) {
            setStatus('connected');
          }
          if (msg.error) {
            setStatus('error');
            setErrorMsg(msg.error);
          }
          if (msg.inputTranscript) {
            setUserCaption((prev) => `${prev} ${msg.inputTranscript}`.trim());
            transcriptLogRef.current.push(`You: ${msg.inputTranscript}`);
          }
          if (msg.outputTranscript) {
            setAssistantCaption((prev) => `${prev} ${msg.outputTranscript}`.trim());
            transcriptLogRef.current.push(`ShaftAI: ${msg.outputTranscript}`);
          }
          if (msg.turnComplete) {
            setTimeout(() => {
              if (!cancelled) setUserCaption('');
            }, 2500);
          }
          if (msg.interrupted) {
            for (const src of activeSourcesRef.current) {
              try {
                src.stop();
              } catch {
                // ignore
              }
            }
            activeSourcesRef.current = [];
            if (outputCtxRef.current) {
              nextStartTimeRef.current = outputCtxRef.current.currentTime;
            }
          }
          if (msg.audio && outputCtxRef.current) {
            const floatSamples = base64PcmToFloat32(msg.audio);
            const buffer = outputCtxRef.current.createBuffer(1, floatSamples.length, 24000);
            buffer.copyToChannel(new Float32Array(floatSamples), 0);

            const src = outputCtxRef.current.createBufferSource();
            src.buffer = buffer;
            src.connect(outputCtxRef.current.destination);

            const now = outputCtxRef.current.currentTime;
            const startAt = Math.max(now, nextStartTimeRef.current);
            src.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
            activeSourcesRef.current.push(src);
            src.onended = () => {
              activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== src);
            };
            setSpeakingLevel(0.85);
            setTimeout(() => {
              if (!cancelled) setSpeakingLevel(0.2);
            }, Math.min(400, buffer.duration * 1000));
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setStatus('error');
            setErrorMsg('Unable to connect to live voice session.');
          }
        };

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(inputCtx.destination);

        processor.onaudioprocess = (e) => {
          if (cancelled || mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const samples = e.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < samples.length; i++) sum += Math.abs(samples[i]);
          const avg = sum / samples.length;
          if (avg > 0.015) {
            setSpeakingLevel(Math.min(1, avg * 6));
          }
          const b64 = pcmFloatToBase64(samples);
          ws.send(JSON.stringify({ audio: b64 }));
        };
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Microphone access is required for real-time voice conversation.'
          );
        }
      }
    }

    startLiveSession();

    return () => {
      cancelled = true;
      try {
        wsRef.current?.close();
      } catch {
        // ignore
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        inputCtxRef.current?.close();
      } catch {
        // ignore
      }
      try {
        outputCtxRef.current?.close();
      } catch {
        // ignore
      }
      activeSourcesRef.current = [];
    };
  }, [isOpen, userName, userBio, preferredVoice]);

  if (!isOpen) return null;

  const handleClose = () => {
    const summary = transcriptLogRef.current.join('\n').trim();
    onClose(summary || undefined);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-50/96 backdrop-blur-md flex flex-col justify-between p-6 md:p-10">
      <div className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <Volume2 className="w-4 h-4 text-blue-600" />
          <span className="font-display text-sm font-semibold text-slate-900">
            Live Voice Mode
          </span>
          <span className="text-xs text-slate-500">· {preferredVoice}</span>
        </div>
        <span className="text-xs text-slate-500">
          {status === 'connecting' && 'Connecting microphone...'}
          {status === 'connected' && (muted ? 'Microphone muted' : 'Listening')}
          {status === 'error' && 'Connection unavailable'}
        </span>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-8 max-w-2xl w-full mx-auto text-center">
        <div className="relative flex items-center justify-center">
          <div
            className="w-44 h-44 rounded-full transition-transform duration-150 flex items-center justify-center border border-blue-300"
            style={{
              transform: `scale(${1 + speakingLevel * 0.18})`,
              background:
                'radial-gradient(circle, rgba(37,99,235,0.18) 0%, rgba(59,130,246,0.06) 60%, transparent 75%)',
            }}
          >
            <div className="w-28 h-28 rounded-full overflow-hidden border border-slate-200 shadow-lg bg-white">
              <img
                src="/src/assets/images/nova_orb_mark_1796893968621.jpg"
                alt="ShaftAI Voice Orb"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 min-h-[100px] w-full">
          {errorMsg ? (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              {errorMsg}
            </p>
          ) : (
            <>
              {userCaption && (
                <p className="text-sm text-slate-500 italic">&ldquo;{userCaption}&rdquo;</p>
              )}
              <p className="text-base sm:text-lg text-slate-900 font-medium leading-relaxed">
                {assistantCaption ||
                  (status === 'connected'
                    ? `Speak naturally${userName ? `, ${userName.split(' ')[0]}` : ''}. I'm listening.`
                    : 'Initializing real-time voice channel...')}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className={`inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium border transition-colors cursor-pointer ${
            muted
              ? 'bg-amber-50 border-amber-300 text-amber-800'
              : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-800'
          }`}
        >
          {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          <span>{muted ? 'Unmute' : 'Mute'}</span>
        </button>

        <button
          type="button"
          onClick={handleClose}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer"
        >
          <PhoneOff className="w-4 h-4" />
          <span>End Voice</span>
        </button>
      </div>
    </div>
  );
};
