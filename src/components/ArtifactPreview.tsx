import React, { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  Minimize2,
  RotateCcw,
  Type,
  Volume2,
  X,
} from 'lucide-react';
import type { ArtifactType } from '../types';

export interface ActiveArtifact {
  type: ArtifactType;
  title: string;
  code: string;
}

interface ArtifactPreviewProps {
  artifact: ActiveArtifact;
  onClose: () => void;
  onGenerateVoiceover?: (text: string) => void;
}

interface SvgLayerItem {
  idx: number;
  id: string;
  visible: boolean;
  fillHint: string;
  textNodes: string[];
}

export const ArtifactPreview: React.FC<ArtifactPreviewProps> = ({
  artifact,
  onClose,
  onGenerateVoiceover,
}) => {
  const [tab, setTab] = useState<'preview' | 'layers' | 'code'>(
    artifact.type === 'arduino_sketch' ? 'code' : 'preview'
  );
  const [editableSvg, setEditableSvg] = useState(artifact.code);
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setEditableSvg(artifact.code);
    setTab(artifact.type === 'arduino_sketch' ? 'code' : 'preview');
  }, [artifact]);

  const sanitizedSvg = useMemo(() => {
    if (artifact.type !== 'svg_art') return '';
    return DOMPurify.sanitize(editableSvg, { USE_PROFILES: { svg: true } });
  }, [artifact.type, editableSvg]);

  const svgLayers: SvgLayerItem[] = useMemo(() => {
    if (artifact.type !== 'svg_art' || typeof DOMParser === 'undefined') return [];
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(sanitizedSvg, 'image/svg+xml');
      const svgEl = doc.querySelector('svg');
      if (!svgEl) return [];
      const directGroups = Array.from(svgEl.children).filter(
        (el) => el.tagName.toLowerCase() === 'g'
      );
      return directGroups.map((g, idx) => {
        const displayStyle = g.getAttribute('style') || '';
        const hidden =
          g.getAttribute('visibility') === 'hidden' ||
          g.getAttribute('display') === 'none' ||
          displayStyle.includes('display:none') ||
          displayStyle.includes('display: none');
        const fillHint =
          g.getAttribute('fill') ||
          g.querySelector('[fill]')?.getAttribute('fill') ||
          '#2563eb';
        const textNodes = Array.from(g.querySelectorAll('text')).map(
          (t) => t.textContent || ''
        );
        return {
          idx,
          id: g.getAttribute('id') || `Layer ${idx + 1}`,
          visible: !hidden,
          fillHint: /^#[0-9a-fA-F]{3,6}$/.test(fillHint) ? fillHint : '#2563eb',
          textNodes,
        };
      });
    } catch {
      return [];
    }
  }, [artifact.type, sanitizedSvg]);

  const mutateSvgDom = (mutator: (svgEl: SVGSVGElement, groups: Element[]) => void) => {
    const parser = new DOMParser();
    const doc = parser.parseFromString(sanitizedSvg, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return;
    const groups = Array.from(svgEl.children).filter(
      (el) => el.tagName.toLowerCase() === 'g'
    );
    mutator(svgEl, groups);
    const serialized = new XMLSerializer().serializeToString(svgEl);
    setEditableSvg(DOMPurify.sanitize(serialized, { USE_PROFILES: { svg: true } }));
  };

  const toggleLayerVisibility = (idx: number) => {
    mutateSvgDom((_svg, groups) => {
      const g = groups[idx];
      if (!g) return;
      const isHidden = g.getAttribute('display') === 'none' || g.getAttribute('visibility') === 'hidden';
      if (isHidden) {
        g.removeAttribute('display');
        g.removeAttribute('visibility');
      } else {
        g.setAttribute('display', 'none');
      }
    });
  };

  const moveLayer = (idx: number, direction: -1 | 1) => {
    mutateSvgDom((svg, groups) => {
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= groups.length) return;
      const moving = groups[idx];
      const anchor = groups[targetIdx];
      if (direction === -1) {
        svg.insertBefore(moving, anchor);
      } else {
        svg.insertBefore(moving, anchor.nextSibling);
      }
    });
  };

  const recolorLayer = (idx: number, hexColor: string) => {
    mutateSvgDom((_svg, groups) => {
      const g = groups[idx];
      if (!g) return;
      if (g.hasAttribute('fill')) g.setAttribute('fill', hexColor);
      const firstFill = g.querySelector('[fill]:not([fill="none"])');
      if (firstFill) firstFill.setAttribute('fill', hexColor);
    });
  };

  const updateLayerText = (idx: number, textIdx: number, nextValue: string) => {
    mutateSvgDom((_svg, groups) => {
      const g = groups[idx];
      if (!g) return;
      const texts = g.querySelectorAll('text');
      if (texts[textIdx]) {
        texts[textIdx].textContent = nextValue;
      }
    });
  };

  const activeSource = artifact.type === 'svg_art' ? sanitizedSvg : artifact.code;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(activeSource);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    let ext = 'txt';
    let mime = 'text/plain';
    if (artifact.type === 'code_preview' || artifact.type === 'motion_scene') {
      ext = 'html';
      mime = 'text/html';
    } else if (artifact.type === 'svg_art') {
      ext = 'svg';
      mime = 'image/svg+xml';
    } else if (artifact.type === 'arduino_sketch') {
      ext = 'ino';
      mime = 'text/plain';
    }
    const blob = new Blob([activeSource], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'deep_ai_artifact'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    if (artifact.type !== 'svg_art') return;
    const svgBlob = new Blob([sanitizedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 900;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${artifact.title.toLowerCase().replace(/[^a-z0-9]+/g, '_') || 'artwork'}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <div
      className={`${
        expanded
          ? 'fixed inset-0 z-50 bg-white'
          : 'w-full lg:w-[50%] xl:w-[48%] h-full bg-white border-l border-slate-200 fixed lg:static inset-0 z-40'
      } flex flex-col`}
    >
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          <span className="font-display text-sm font-semibold text-slate-900 truncate">
            {artifact.title}
          </span>
          {artifact.type !== 'arduino_sketch' && (
            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>
              {artifact.type === 'svg_art' && (
                <button
                  type="button"
                  onClick={() => setTab('layers')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === 'layers'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Layers ({svgLayers.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('code')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  tab === 'code'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Code</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {tab === 'preview' && (artifact.type === 'code_preview' || artifact.type === 'motion_scene') && (
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              title="Restart preview"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          {artifact.type === 'motion_scene' && onGenerateVoiceover && (
            <button
              type="button"
              onClick={() => onGenerateVoiceover(artifact.title)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Voiceover</span>
            </button>
          )}
          {artifact.type === 'svg_art' && (
            <button
              type="button"
              onClick={handleExportPng}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            title="Copy source"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            title={expanded ? 'Exit fullscreen' : 'Fullscreen'}
            className="hidden sm:block p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-auto relative bg-slate-50">
        {tab === 'preview' && (artifact.type === 'code_preview' || artifact.type === 'motion_scene') ? (
          <iframe
            key={reloadKey}
            title={artifact.title}
            srcDoc={artifact.code}
            sandbox="allow-scripts allow-forms allow-modals allow-pointer-lock"
            className="w-full h-full border-0 bg-white"
          />
        ) : tab === 'preview' && artifact.type === 'svg_art' ? (
          <div className="w-full h-full flex items-center justify-center p-6">
            <div
              className="max-w-full max-h-full rounded-xl overflow-hidden border border-slate-200 bg-white p-4 shadow-md"
              dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
            />
          </div>
        ) : tab === 'layers' && artifact.type === 'svg_art' ? (
          <div className="p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                Toggle visibility, reorder stack position, tint primary layer fill, or edit vector text directly.
              </p>
              <button
                type="button"
                onClick={() => setEditableSvg(artifact.code)}
                className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset Layers
              </button>
            </div>

            {/* Live mini SVG canvas */}
            <div
              className="w-full max-h-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 flex items-center justify-center shadow-xs"
              dangerouslySetInnerHTML={{ __html: sanitizedSvg }}
            />

            {svgLayers.length === 0 ? (
              <div className="p-4 bg-white border border-slate-200 rounded-xl text-xs text-slate-600">
                This SVG uses flat paths without top-level &lt;g&gt; layer groups. Switch to Code view or ask ShaftAI to draw a multi-layer diagram.
              </div>
            ) : (
              <div className="space-y-2">
                {svgLayers.map((layer) => (
                  <div
                    key={`${layer.id}_${layer.idx}`}
                    className="p-3 bg-white border border-slate-200 rounded-xl space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleLayerVisibility(layer.idx)}
                          title={layer.visible ? 'Hide layer' : 'Show layer'}
                          className="p-1 text-slate-600 hover:text-slate-900 rounded hover:bg-slate-100 cursor-pointer"
                        >
                          {layer.visible ? <Eye className="w-4 h-4 text-blue-600" /> : <EyeOff className="w-4 h-4 text-slate-400" />}
                        </button>
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {layer.id}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="color"
                          value={layer.fillHint}
                          onChange={(e) => recolorLayer(layer.idx, e.target.value)}
                          title="Tint layer fill"
                          className="w-6 h-6 rounded border border-slate-200 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => moveLayer(layer.idx, -1)}
                          disabled={layer.idx === 0}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLayer(layer.idx, 1)}
                          disabled={layer.idx === svgLayers.length - 1}
                          className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {layer.textNodes.length > 0 && (
                      <div className="space-y-1.5 pt-1 border-t border-slate-100">
                        {layer.textNodes.map((txt, tIdx) => (
                          <div key={tIdx} className="flex items-center gap-2">
                            <Type className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <input
                              type="text"
                              value={txt}
                              onChange={(e) => updateLayerText(layer.idx, tIdx, e.target.value)}
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <pre className="p-4 text-xs font-mono-code bg-slate-900 text-slate-100 min-h-full leading-relaxed whitespace-pre-wrap break-words">
            <code>{activeSource}</code>
          </pre>
        )}
      </div>
    </div>
  );
};
