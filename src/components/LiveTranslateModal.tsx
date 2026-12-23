import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Languages,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { LanguagePicker } from './LanguagePicker';
import { TRANSLATE_LANGUAGES, findLanguageByCode } from '../data/languages';

interface LiveTranslateModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TranslatorTab = 'text' | 'voice';
type ToneMode = 'natural' | 'formal' | 'casual';

interface TranslationHistoryItem {
  id: string;
  sourceLangName: string;
  targetLangName: string;
  sourceText: string;
  translatedText: string;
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
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;
  return float32;
}

export const LiveTranslateModal: React.FC<LiveTranslateModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<TranslatorTab>('text');

  // Text + Voice Input Translator State (All 190+ languages)
  const [sourceLang, setSourceLang] = useState('auto');
  const [targetLang, setTargetLang] = useState('hi');
  const [tone, setTone] = useState<ToneMode>('natural');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [detectedLanguage, setDetectedLanguage] = useState('');
  const [transliteration, setTransliteration] = useState('');
  const [alternatives, setAlternatives] = useState<string[]>([]);
  const [isTranslating, setIsTranslating] = useState(false);
  const [textError, setTextError] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSpeakingAudio, setIsSpeakingAudio] = useState(false);
  const [history, setHistory] = useState<TranslationHistoryItem[]>([]);

  // Voice Dictation for Text Translator
  const [isDictating, setIsDictating] = useState(false);
  const speechRecRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // Live Speech-to-Speech Interpreter State
  const [voiceStatus, setVoiceStatus] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [voiceErrorMsg, setVoiceErrorMsg] = useState('');
  const [muted, setMuted] = useState(false);
  const [heardSpeech, setHeardSpeech] = useState('');
  const [spokenTranslation, setSpokenTranslation] = useState('');

  const mutedRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopAudioOutput = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }
    setIsSpeakingAudio(false);
  };

  const stopDictation = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setIsDictating(false);
  };

  // Cleanup when modal closes
  useEffect(() => {
    if (!isOpen) {
      stopDictation();
      stopAudioOutput();
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    }
  }, [isOpen]);

  // Live Speech-to-Speech WebSocket Session (only when Voice Interpreter tab is active)
  useEffect(() => {
    if (!isOpen || activeTab !== 'voice') return;
    let cancelled = false;
    setVoiceStatus('connecting');
    setVoiceErrorMsg('');
    setHeardSpeech('');
    setSpokenTranslation('');

    async function connectTranslate() {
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
        const ws = new WebSocket(
          `${proto}//${window.location.host}/live-translate?target=${encodeURIComponent(targetLang)}`
        );
        wsRef.current = ws;

        ws.onmessage = (event) => {
          if (cancelled) return;
          const msg = JSON.parse(event.data);
          if (msg.ready) setVoiceStatus('connected');
          if (msg.error) {
            setVoiceStatus('error');
            setVoiceErrorMsg(
              `${msg.error} You can also switch to the Text & Voice Input tab to translate across all ${TRANSLATE_LANGUAGES.length} languages.`
            );
          }
          if (msg.inputTranscript) {
            setHeardSpeech((prev) => `${prev} ${msg.inputTranscript}`.trim().slice(-500));
          }
          if (msg.outputTranscript) {
            setSpokenTranslation((prev) => `${prev} ${msg.outputTranscript}`.trim().slice(-500));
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
          }
        };

        ws.onerror = () => {
          if (!cancelled) {
            setVoiceStatus('error');
            setVoiceErrorMsg('Live speech translation channel could not connect.');
          }
        };

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        source.connect(processor);
        processor.connect(inputCtx.destination);
        processor.onaudioprocess = (e) => {
          if (cancelled || mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const samples = e.inputBuffer.getChannelData(0);
          ws.send(JSON.stringify({ audio: pcmFloatToBase64(samples) }));
        };
      } catch (err) {
        if (!cancelled) {
          setVoiceStatus('error');
          setVoiceErrorMsg(err instanceof Error ? err.message : 'Microphone access is required.');
        }
      }
    }

    connectTranslate();

    return () => {
      cancelled = true;
      try {
        wsRef.current?.close();
      } catch {
        /* ignore */
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        inputCtxRef.current?.close();
      } catch {
        /* ignore */
      }
      try {
        outputCtxRef.current?.close();
      } catch {
        /* ignore */
      }
    };
  }, [isOpen, activeTab, targetLang]);

  const runTranslation = async (textOverride?: string, saveToHistory = true) => {
    const textToUse = (textOverride !== undefined ? textOverride : inputText).trim();
    if (!textToUse) {
      setOutputText('');
      setTransliteration('');
      setDetectedLanguage('');
      setAlternatives([]);
      return;
    }

    setIsTranslating(true);
    setTextError('');
    try {
      const srcObj = findLanguageByCode(sourceLang);
      const tgtObj = findLanguageByCode(targetLang);
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToUse,
          sourceLang,
          sourceLangName: srcObj?.name || 'Detect Language',
          targetLang,
          targetLangName: tgtObj?.name || targetLang,
          tone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Translation failed.');

      const resultText = data.translatedText || '';
      setOutputText(resultText);
      setDetectedLanguage(data.detectedLanguage || '');
      setTransliteration(data.transliteration || '');
      setAlternatives(Array.isArray(data.alternatives) ? data.alternatives : []);

      if (saveToHistory && resultText) {
        setHistory((prev) => [
          {
            id: `${Date.now()}`,
            sourceLangName:
              sourceLang === 'auto'
                ? data.detectedLanguage || 'Detected'
                : srcObj?.name || sourceLang,
            targetLangName: tgtObj?.name || targetLang,
            sourceText: textToUse.slice(0, 120),
            translatedText: resultText.slice(0, 120),
          },
          ...prev.filter((item) => item.sourceText !== textToUse.slice(0, 120)).slice(0, 5),
        ]);
      }
    } catch (err) {
      setTextError(err instanceof Error ? err.message : 'Could not translate text.');
    } finally {
      setIsTranslating(false);
    }
  };

  // Auto-translate gently after stopping typing
  useEffect(() => {
    if (!isOpen || activeTab !== 'text') return;
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    const trimmed = inputText.trim();
    if (!trimmed) {
      setOutputText('');
      setTransliteration('');
      setAlternatives([]);
      setDetectedLanguage('');
      return;
    }
    debounceTimerRef.current = window.setTimeout(() => {
      runTranslation(trimmed, false);
    }, 650);
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    };
  }, [inputText, sourceLang, targetLang, tone, isOpen, activeTab]);

  const handleSwapLanguages = () => {
    if (sourceLang === 'auto') {
      setSourceLang(targetLang);
      setTargetLang('en');
    } else {
      const prevSrc = sourceLang;
      setSourceLang(targetLang);
      setTargetLang(prevSrc);
    }
    if (outputText) {
      setInputText(outputText);
      setOutputText(inputText);
    }
  };

  const handleDictateInput = async () => {
    if (isDictating) {
      stopDictation();
      return;
    }
    setTextError('');
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.continuous = true;
        rec.interimResults = true;
        if (sourceLang !== 'auto') {
          rec.lang = sourceLang;
        }
        const base = inputText.trim();
        rec.onresult = (event: any) => {
          let finalPart = '';
          let interimPart = '';
          for (let i = 0; i < event.results.length; i++) {
            const r = event.results[i];
            if (r.isFinal) finalPart += r[0].transcript + ' ';
            else interimPart += r[0].transcript;
          }
          setInputText([base, finalPart.trim(), interimPart.trim()].filter(Boolean).join(' '));
        };
        rec.onerror = () => {
          stopDictation();
        };
        rec.onend = () => {
          speechRecRef.current = null;
          setIsDictating(false);
        };
        speechRecRef.current = rec;
        rec.start();
        setIsDictating(true);
        return;
      } catch {
        // fallback below
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = (recorder.mimeType || 'audio/webm').split(';')[0].trim();
        const blob = new Blob(chunks, { type: mime });
        const reader = new FileReader();
        reader.onload = async () => {
          const b64 = String(reader.result || '').split(',')[1];
          if (!b64) return;
          const res = await fetch('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: b64, mimeType: mime }),
          });
          const data = await res.json();
          if (res.ok && data.text) {
            setInputText((prev) => (prev ? `${prev} ${data.text.trim()}` : data.text.trim()));
          }
        };
        reader.readAsDataURL(blob);
      };
      recorder.start();
      setIsDictating(true);
    } catch {
      setTextError('Microphone permission denied. Please allow microphone access.');
    }
  };

  const handleListenOutput = async () => {
    if (!outputText.trim()) return;
    if (isSpeakingAudio) {
      stopAudioOutput();
      return;
    }
    setIsSpeakingAudio(true);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: outputText.trim(), voiceName: 'Kore' }),
      });
      const data = await res.json();
      if (!res.ok || !data.audioBase64) {
        throw new Error(data.error || 'Voice playback unavailable.');
      }
      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioPlayerRef.current = audio;
      audio.onended = () => setIsSpeakingAudio(false);
      audio.onerror = () => setIsSpeakingAudio(false);
      await audio.play();
    } catch {
      setIsSpeakingAudio(false);
    }
  };

  const handleCopyOutput = async () => {
    if (!outputText) return;
    await navigator.clipboard.writeText(outputText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!isOpen) return null;

  const targetLangObj = findLanguageByCode(targetLang);

  return (
    <div className="fixed inset-0 z-50 bg-[#f8fafc] flex flex-col overflow-hidden">
      {/* Header */}
      <header className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Languages className="w-5 h-5 text-blue-600 shrink-0" />
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 truncate">
              Translator
            </h2>
            <p className="text-[11px] text-slate-500 hidden sm:block">
              {TRANSLATE_LANGUAGES.length} languages · Text, Voice Input, Audio Playback & Live Interpreter
            </p>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('text')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'text'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Text &amp; Speak
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('voice')}
            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'voice'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Live Voice
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close translator"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      {activeTab === 'text' ? (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-6">
          <div className="max-w-5xl mx-auto space-y-4">
            {/* Language Controls Bar */}
            <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 min-w-[260px] items-center gap-2">
                <div className="flex-1 min-w-0">
                  <LanguagePicker
                    value={sourceLang}
                    onChange={setSourceLang}
                    allowAuto
                    label="Source Language"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleSwapLanguages}
                  aria-label="Swap languages"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 shrink-0 cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>

                <div className="flex-1 min-w-0">
                  <LanguagePicker
                    value={targetLang}
                    onChange={setTargetLang}
                    label="Target Language"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
                {(['natural', 'formal', 'casual'] as ToneMode[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTone(t)}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                      tone === t
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {textError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs">
                {textError}
              </div>
            )}

            {/* Dual Translation Panes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
              {/* Source Input Card */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[240px]">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-500">
                    {sourceLang === 'auto' && detectedLanguage
                      ? `Detected: ${detectedLanguage}`
                      : findLanguageByCode(sourceLang)?.name || 'Source'}
                  </span>
                  {inputText && (
                    <button
                      type="button"
                      onClick={() => setInputText('')}
                      className="text-xs text-slate-400 hover:text-slate-800 px-2 py-1 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Type, paste, or tap the mic to speak in any language..."
                  rows={6}
                  className="flex-1 w-full py-3 bg-transparent text-base text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed"
                />

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDictateInput}
                      className={`inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        isDictating
                          ? 'bg-red-50 border-red-300 text-red-700'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      {isDictating ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4 text-blue-600" />
                      )}
                      <span>{isDictating ? 'Stop Mic' : 'Speak'}</span>
                    </button>

                    <span className="text-xs text-slate-400 tabular-nums">
                      {inputText.length} / 12000
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={!inputText.trim() || isTranslating}
                    onClick={() => runTranslation(undefined, true)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-medium rounded-xl transition-colors cursor-pointer"
                  >
                    {isTranslating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>Translate</span>
                  </button>
                </div>
              </div>

              {/* Target Output Card */}
              <div className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between min-h-[240px]">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-blue-200/70">
                  <span className="text-xs font-semibold text-blue-800">
                    {targetLangObj?.name}
                    {targetLangObj && targetLangObj.nativeName !== targetLangObj.name
                      ? ` · ${targetLangObj.nativeName}`
                      : ''}
                  </span>
                  {isTranslating && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-blue-700">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Translating...</span>
                    </span>
                  )}
                </div>

                <div className="flex-1 py-3 space-y-2.5">
                  {outputText ? (
                    <>
                      <p className="text-base sm:text-lg text-slate-900 font-medium leading-relaxed whitespace-pre-wrap select-text">
                        {outputText}
                      </p>
                      {transliteration && (
                        <p className="text-xs sm:text-sm text-slate-600 italic leading-relaxed">
                          Pronunciation: {transliteration}
                        </p>
                      )}
                      {alternatives.length > 0 && (
                        <div className="pt-2 border-t border-blue-200/60 space-y-1">
                          <div className="text-[11px] font-medium text-blue-700">
                            Also can be phrased as:
                          </div>
                          {alternatives.map((alt, i) => (
                            <div key={i} className="text-xs text-slate-700">
                              · {alt}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-slate-400">
                      Translation will appear here across any of {TRANSLATE_LANGUAGES.length} supported languages.
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-blue-200/70 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={!outputText}
                    onClick={handleListenOutput}
                    className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer disabled:opacity-40 ${
                      isSpeakingAudio
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white hover:bg-blue-100/60 border-blue-200 text-slate-800'
                    }`}
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>{isSpeakingAudio ? 'Stop' : 'Listen'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!outputText}
                    onClick={handleCopyOutput}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium bg-white hover:bg-blue-100/60 border border-blue-200 text-slate-800 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    {copied ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Recent Translations */}
            {history.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700">
                  Recent Translations
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setInputText(item.sourceText);
                        setOutputText(item.translatedText);
                      }}
                      className="p-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-left transition-colors cursor-pointer"
                    >
                      <div className="text-[11px] text-slate-500 mb-1">
                        {item.sourceLangName} → {item.targetLangName}
                      </div>
                      <div className="text-xs text-slate-800 truncate font-medium">
                        {item.sourceText}
                      </div>
                      <div className="text-xs text-blue-700 truncate">
                        {item.translatedText}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Live Speech-to-Speech Interpreter Tab */
        <div className="flex-1 flex flex-col justify-between p-5 sm:p-8 overflow-y-auto">
          <div className="max-w-3xl w-full mx-auto flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-3.5">
            <div className="text-xs font-medium text-slate-600">
              Real-time speech-to-speech output language:
            </div>
            <LanguagePicker
              value={targetLang}
              onChange={setTargetLang}
              label="Target Voice Language"
            />
          </div>

          <div className="flex-1 flex flex-col items-center justify-center max-w-3xl w-full mx-auto gap-5 py-6">
            <div className="text-xs font-medium text-slate-500">
              {voiceStatus === 'connecting' && 'Connecting real-time voice interpreter...'}
              {voiceStatus === 'connected' &&
                (muted
                  ? 'Microphone muted'
                  : `Speak naturally — translating live to ${targetLangObj?.name}`)}
              {voiceStatus === 'error' && 'Live interpreter unavailable for this mode/language'}
            </div>

            {voiceErrorMsg ? (
              <div className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-sm text-center space-y-3">
                <p>{voiceErrorMsg}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('text')}
                  className="px-4 py-2 bg-blue-600 text-white text-xs font-medium rounded-lg cursor-pointer"
                >
                  Use Text &amp; Speak Translator ({TRANSLATE_LANGUAGES.length} languages)
                </button>
              </div>
            ) : (
              <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-5 bg-white border border-slate-200 rounded-2xl space-y-2 min-h-[170px]">
                  <div className="text-xs font-semibold text-slate-400">
                    Heard Speech
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">
                    {heardSpeech || 'Listening for speech...'}
                  </p>
                </div>
                <div className="p-5 bg-blue-50 border border-blue-200 rounded-2xl space-y-2 min-h-[170px]">
                  <div className="text-xs font-semibold text-blue-700">
                    Translated Output ({targetLangObj?.name})
                  </div>
                  <p className="text-sm text-slate-900 font-medium leading-relaxed">
                    {spokenTranslation || 'Translated speech will stream here...'}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 pb-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className={`inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full text-sm font-medium border cursor-pointer ${
                muted
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full text-sm font-medium bg-red-600 hover:bg-red-700 text-white cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End Interpreter</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
