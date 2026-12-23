import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Music,
  Play,
  Plus,
  Scale,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { auth } from '../firebase';

interface DecisionMatcherModalProps {
  isOpen: boolean;
  initialTab?: 'decide' | 'match' | 'motion';
  onClose: () => void;
  isAuthenticated: boolean;
}

interface WorkspaceNoteRow {
  id: number;
  title: string;
  content: string;
  category: string;
}

interface MatchItem {
  id: string;
  title: string;
  content: string;
  similarity: number;
}

export const DecisionMatcherModal: React.FC<DecisionMatcherModalProps> = ({
  isOpen,
  initialTab = 'decide',
  onClose,
  isAuthenticated,
}) => {
  const [tab, setTab] = useState<'decide' | 'match' | 'motion'>(initialTab);

  // Decisions API state
  const [decisionMode, setDecisionMode] = useState<'noul' | 'choice' | 'score'>('choice');
  const [decisionInput, setDecisionInput] = useState(
    'Order arrived 4 days late with a cracked screen protector. Customer is a first-time buyer asking politely for help.'
  );
  const [decisionInstructions, setDecisionInstructions] = useState(
    'Which resolution path is most appropriate?'
  );
  const [choiceOptions, setChoiceOptions] = useState([
    { id: 'instant_replacement', description: 'Send a free replacement right away' },
    { id: 'partial_refund', description: 'Issue a 50% courtesy refund' },
    { id: 'support_review', description: 'Escalate to manual review' },
  ]);
  const [rubricLevels, setRubricLevels] = useState([
    'Low urgency: cosmetic or minor question',
    'Moderate urgency: workaround exists',
    'High urgency: broken item or blocking issue',
  ]);
  const [deciding, setDeciding] = useState(false);
  const [decisionResult, setDecisionResult] = useState<any>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  // Smart Search & Match (Embeddings + Cloud SQL)
  const [savedNotes, setSavedNotes] = useState<WorkspaceNoteRow[]>([]);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [matching, setMatching] = useState(false);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);

  // Motion & Music Composer Studio (16:9 / 9:16 + Image-to-Motion + Web Audio Synth + .webm Export)
  const [aspect, setAspect] = useState<'16:9' | '9:16'>('16:9');
  const [motionTitle, setMotionTitle] = useState('Aurora Horizon');
  const [musicMood, setMusicMood] = useState<'ambient' | 'upbeat' | 'cinematic'>('ambient');
  const [isPlayingMotion, setIsPlayingMotion] = useState(false);
  const [isRecordingWebm, setIsRecordingWebm] = useState(false);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);
  const [motionImageEl, setMotionImageEl] = useState<HTMLImageElement | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const synthTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const loadSqlNotes = useCallback(async () => {
    if (!isAuthenticated || !auth.currentUser) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/workspace-notes', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSavedNotes(data.notes || []);
      }
    } catch {
      // ignore
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isOpen && tab === 'match') {
      loadSqlNotes();
    }
  }, [isOpen, tab, loadSqlNotes]);

  const handleRunDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeciding(true);
    setDecisionError(null);
    setDecisionResult(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
      }
      const res = await fetch('/api/decide', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mode: decisionMode,
          inputText: decisionInput,
          instructions: decisionInstructions,
          options: choiceOptions,
          rubricLevels,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Decision evaluation failed.');
      setDecisionResult(data);
    } catch (err) {
      setDecisionError(err instanceof Error ? err.message : 'Decision request failed.');
    } finally {
      setDeciding(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim() || !newNoteContent.trim() || !auth.currentUser) return;
    setSavingNote(true);
    setMatchError(null);
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/workspace-notes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: newNoteTitle.trim(),
          content: newNoteContent.trim(),
          category: 'knowledge',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save note.');
      setNewNoteTitle('');
      setNewNoteContent('');
      await loadSqlNotes();
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleRunMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setMatching(true);
    setMatchError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (auth.currentUser) {
        headers.Authorization = `Bearer ${await auth.currentUser.getIdToken()}`;
      }
      const fallbackItems =
        savedNotes.length > 0
          ? []
          : [
              {
                id: 'demo1',
                title: 'Arduino HC-SR04 Wiring',
                content: 'Connect Trig to D9, Echo to D10, VCC to 5V, GND to GND for ultrasonic distance.',
              },
              {
                id: 'demo2',
                title: 'Aligarh Travel Plan',
                content: 'Visit Aligarh Fort, AMU Jama Masjid, and stop for coffee on Ramghat Road.',
              },
              {
                id: 'demo3',
                title: 'React Performance Tips',
                content: 'Use primitive dependencies in useEffect hooks and memoize expensive renders.',
              },
            ];

      const res = await fetch('/api/embed-match', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query: searchQuery.trim(),
          items: fallbackItems,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Semantic search failed.');
      setMatches(data.matches || []);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Match failed.');
    } finally {
      setMatching(false);
    }
  };

  // Motion & Music Canvas Renderer
  useEffect(() => {
    if (!isOpen || tab !== 'motion') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let t = 0;

    const renderFrame = () => {
      rafId = requestAnimationFrame(renderFrame);
      if (isPlayingMotion) t += 0.016;
      const W = canvas.width;
      const H = canvas.height;

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, W, H);

      if (motionImageEl) {
        // Ken Burns Image-to-Motion Pan & Zoom
        const scale = 1.06 + Math.sin(t * 0.6) * 0.05;
        const imgAspect = motionImageEl.width / Math.max(1, motionImageEl.height);
        const boxAspect = W / H;
        let dw = W * scale;
        let dh = H * scale;
        if (imgAspect > boxAspect) dh = dw / imgAspect;
        else dw = dh * imgAspect;
        const dx = (W - dw) / 2 + Math.sin(t * 0.45) * 18;
        const dy = (H - dh) / 2 + Math.cos(t * 0.35) * 12;
        ctx.drawImage(motionImageEl, dx, dy, dw, dh);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
        ctx.fillRect(0, 0, W, H);
      } else {
        // Procedural Gradient Waves
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, musicMood === 'upbeat' ? '#2563eb' : musicMood === 'cinematic' ? '#1e1b4b' : '#0284c7');
        grad.addColorStop(1, musicMood === 'upbeat' ? '#7c3aed' : musicMood === 'cinematic' ? '#0f172a' : '#38bdf8');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < 4; i++) {
          ctx.strokeStyle = `rgba(255,255,255,${0.18 + i * 0.08})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          for (let x = 0; x <= W; x += 12) {
            const y = H * 0.52 + Math.sin(x * 0.012 + t * (1.2 + i * 0.3) + i) * (28 + i * 12);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }

      // Title overlay
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.font = `700 ${aspect === '9:16' ? 28 : 34}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(motionTitle || 'ShaftAI Motion', W / 2, H - 46);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, tab, isPlayingMotion, motionImageEl, motionTitle, musicMood, aspect]);

  // Web Audio Synth Loop when Motion is playing
  useEffect(() => {
    if (!isPlayingMotion || tab !== 'motion' || !isOpen) {
      if (synthTimerRef.current) {
        clearInterval(synthTimerRef.current);
        synthTimerRef.current = null;
      }
      return;
    }

    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext();
    const ctx = audioCtxRef.current;
    const scale =
      musicMood === 'upbeat'
        ? [261.6, 329.6, 392.0, 523.3, 659.3]
        : musicMood === 'cinematic'
        ? [196.0, 233.1, 293.7, 349.2, 466.2]
        : [220.0, 261.6, 329.6, 392.0, 440.0];

    let step = 0;
    const intervalMs = musicMood === 'upbeat' ? 320 : 620;
    synthTimerRef.current = window.setInterval(() => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = musicMood === 'upbeat' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(scale[step % scale.length], ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + intervalMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + intervalMs / 1000);
      step++;
    }, intervalMs);

    return () => {
      if (synthTimerRef.current) {
        clearInterval(synthTimerRef.current);
        synthTimerRef.current = null;
      }
    };
  }, [isPlayingMotion, tab, isOpen, musicMood]);

  const handleRecordWebm = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (isRecordingWebm && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingWebm(false);
      return;
    }

    setIsPlayingMotion(true);
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(motionTitle || 'motion').toLowerCase().replace(/[^a-z0-9]+/g, '_')}.webm`;
      a.click();
      URL.revokeObjectURL(url);
    };
    mediaRecorderRef.current = recorder;
    recorder.start();
    setIsRecordingWebm(true);
    setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
        setIsRecordingWebm(false);
      }
    }, 5000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-4xl max-h-[92dvh] bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setTab('decide')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === 'decide'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Sort, Score &amp; Decide</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('match')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === 'match'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>Smart Search &amp; Match</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('motion')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                tab === 'motion'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Music className="w-3.5 h-3.5" />
              <span>Music &amp; Motion Export</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tools"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'decide' && (
            <form onSubmit={handleRunDecision} className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'choice', label: 'Single-Select Routing' },
                    { id: 'noul', label: 'Yes / No Gate' },
                    { id: 'score', label: 'Rubric Scoring' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDecisionMode(m.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      decisionMode === m.id
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Input Evidence / Text</label>
                <textarea
                  rows={3}
                  value={decisionInput}
                  onChange={(e) => setDecisionInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Evaluation Question</label>
                <input
                  type="text"
                  value={decisionInstructions}
                  onChange={(e) => setDecisionInstructions(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              {decisionMode === 'choice' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-700">Category Options</span>
                    <button
                      type="button"
                      onClick={() =>
                        setChoiceOptions((p) => [...p, { id: `option_${p.length + 1}`, description: '' }])
                      }
                      className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Option
                    </button>
                  </div>
                  {choiceOptions.map((opt, idx) => (
                    <div key={idx} className="flex gap-2">
                      <input
                        type="text"
                        value={opt.id}
                        onChange={(e) =>
                          setChoiceOptions((p) =>
                            p.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x))
                          )
                        }
                        placeholder="key"
                        className="w-40 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900"
                      />
                      <input
                        type="text"
                        value={opt.description}
                        onChange={(e) =>
                          setChoiceOptions((p) =>
                            p.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                          )
                        }
                        placeholder="Criteria description"
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                  ))}
                </div>
              )}

              {decisionMode === 'score' && (
                <div className="space-y-2">
                  <span className="block text-xs font-medium text-slate-700">
                    Ordered Rubric Levels (Lowest to Highest)
                  </span>
                  {rubricLevels.map((lvl, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={lvl}
                      onChange={(e) =>
                        setRubricLevels((p) => p.map((x, i) => (i === idx ? e.target.value : x)))
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900"
                    />
                  ))}
                </div>
              )}

              <button
                type="submit"
                disabled={deciding}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {deciding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{deciding ? 'Evaluating...' : 'Evaluate with Decisions API'}</span>
              </button>

              {decisionError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs">
                  {decisionError}
                </div>
              )}

              {decisionResult && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-emerald-950">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Verdict: {decisionResult.verdictSummary}</span>
                    {decisionResult.confidenceStr && (
                      <span className="text-xs font-normal text-emerald-800">
                        (Confidence: {decisionResult.confidenceStr})
                      </span>
                    )}
                  </div>
                  {decisionResult.answer?.probabilities && (
                    <div className="space-y-1 pt-1">
                      {Object.entries(decisionResult.answer.probabilities).map(([k, v]) => (
                        <div key={k} className="flex items-center gap-2 text-xs">
                          <span className="w-36 truncate text-slate-700 font-medium">
                            {decisionResult.answer.legend?.[k] || k}
                          </span>
                          <div className="flex-1 h-2 bg-emerald-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600"
                              style={{ width: `${Math.round(Number(v) * 100)}%` }}
                            />
                          </div>
                          <span className="w-10 text-right tabular-nums text-slate-700">
                            {Math.round(Number(v) * 100)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          {tab === 'match' && (
            <div className="space-y-5">
              <form onSubmit={handleRunMatch} className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Semantic search across saved notes (e.g. ultrasonic distance sensor, Aligarh cafe)..."
                  className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={matching || !searchQuery.trim()}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold rounded-xl cursor-pointer whitespace-nowrap"
                >
                  {matching ? 'Matching...' : 'Semantic Match'}
                </button>
              </form>

              {matchError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs">
                  {matchError}
                </div>
              )}

              {matches.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Ranked Matches</div>
                  {matches.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900">{m.title}</div>
                        <div className="text-xs text-slate-600 mt-0.5">{m.content}</div>
                      </div>
                      <span className="text-xs font-semibold text-blue-700 tabular-nums shrink-0">
                        {Math.round(m.similarity * 100)}% match
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {isAuthenticated && (
                <div className="border-t border-slate-200 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-800">
                    Save Knowledge Note (Indexed for Smart Search)
                  </div>
                  <form onSubmit={handleSaveNote} className="space-y-2">
                    <input
                      type="text"
                      value={newNoteTitle}
                      onChange={(e) => setNewNoteTitle(e.target.value)}
                      placeholder="Note title"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900"
                    />
                    <textarea
                      rows={2}
                      value={newNoteContent}
                      onChange={(e) => setNewNoteContent(e.target.value)}
                      placeholder="Note content, specs, or reference snippets..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-900"
                    />
                    <button
                      type="submit"
                      disabled={savingNote || !newNoteTitle.trim() || !newNoteContent.trim()}
                      className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-medium rounded-lg cursor-pointer"
                    >
                      {savingNote ? 'Indexing...' : 'Save Note'}
                    </button>
                  </form>

                  {savedNotes.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {savedNotes.map((n) => (
                        <div
                          key={n.id}
                          className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">{n.title}</div>
                            <div className="text-slate-600 truncate">{n.content}</div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!auth.currentUser) return;
                              const token = await auth.currentUser.getIdToken();
                              await fetch(`/api/workspace-notes/${n.id}`, {
                                method: 'DELETE',
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              setSavedNotes((p) => p.filter((x) => x.id !== n.id));
                            }}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'motion' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 border border-slate-200 rounded-lg text-xs">
                  {(['16:9', '9:16'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspect(ratio)}
                      className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                        aspect === ratio ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 text-xs">
                  {(['ambient', 'upbeat', 'cinematic'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMusicMood(m)}
                      className={`px-2.5 py-1 rounded-lg capitalize border cursor-pointer ${
                        musicMood === m
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {m} Synth
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadedPhotoUrl ? 'Change Photo' : 'Image-to-Motion'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const url = URL.createObjectURL(f);
                      setUploadedPhotoUrl(url);
                      const img = new Image();
                      img.onload = () => setMotionImageEl(img);
                      img.src = url;
                    }}
                  />
                </label>
              </div>

              <input
                type="text"
                value={motionTitle}
                onChange={(e) => setMotionTitle(e.target.value)}
                placeholder="Motion scene title..."
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-blue-600"
              />

              <div className="flex justify-center bg-slate-100 border border-slate-200 rounded-xl p-4">
                <canvas
                  ref={canvasRef}
                  width={aspect === '16:9' ? 640 : 320}
                  height={aspect === '16:9' ? 360 : 520}
                  className="max-h-[380px] rounded-xl shadow-md bg-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPlayingMotion((p) => !p)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    {isPlayingMotion ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlayingMotion ? 'Stop Preview & Synth' : 'Play Motion & Synth'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleRecordWebm}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
                  >
                    {isRecordingWebm ? <Film className="w-3.5 h-3.5 animate-pulse" /> : <Download className="w-3.5 h-3.5" />}
                    <span>{isRecordingWebm ? 'Recording 5s...' : 'Export 5s Video (.webm)'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
