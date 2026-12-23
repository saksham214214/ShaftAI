import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
  type Content,
  type Part,
} from '@google/genai';
import { optionalAuth, requireAuth, type AuthenticatedRequest } from './src/middleware/auth.ts';
import {
  checkControlRateLimit,
  hashPasswordScrypt,
  issueAdminSessionToken,
  requireAdminAuth,
  timingSafeStringMatch,
  verifyPasswordScrypt,
  type AdminRequest,
} from './src/middleware/control-auth.ts';
import {
  claimInitialAdminCredentials,
  createDecisionLog,
  createSavedPlace,
  createWorkspaceNote,
  deleteSavedPlace,
  deleteWorkspaceNote,
  getAdminCredentialsRow,
  getControlOverviewData,
  getOrCreateAppConfig,
  listDecisionLogs,
  listSavedPlaces,
  listWorkspaceNotes,
  recordActivityEvent,
  recordChatAuditLog,
  updateAppConfigRow,
  updateStoredAdminCredentials,
  upsertSqlUser,
} from './src/db/queries.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const apiKey = process.env.GEMINI_API_KEY;

const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const liveAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const decisionsAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type ChatMode =
  | 'chat'
  | 'search'
  | 'research'
  | 'maps'
  | 'arduino'
  | 'studio'
  | 'visual'
  | 'audio';

interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface AttachmentPayload {
  name: string;
  mimeType: string;
  data: string;
  isText?: boolean;
}

interface UserContextPayload {
  displayName?: string | null;
  email?: string | null;
  bio?: string | null;
  homeAddress?: string | null;
  location?: { latitude: number; longitude: number; label?: string } | null;
}

interface GroundingLink {
  title: string;
  uri: string;
}

interface LiveAppConfigContext {
  appName?: string;
  developerName?: string;
  customSystemPrompt?: string;
  uploadedKnowledgeText?: string;
}

function buildSystemInstruction(
  mode: ChatMode,
  userContext?: UserContextPayload,
  liveConfig?: LiveAppConfigContext | null
): string {
  const nowStr = new Date().toISOString();
  const appName = liveConfig?.appName?.trim() || 'ShaftAI';
  const developerName = liveConfig?.developerName?.trim() || 'Saksham Creations';
  const userLines: string[] = [];
  if (userContext?.displayName) {
    userLines.push(
      `The user is signed in as ${userContext.displayName}${userContext.email ? ` (${userContext.email})` : ''}.`
    );
  } else {
    userLines.push('The user is chatting in an unsaved guest session.');
  }
  if (userContext?.homeAddress?.trim()) {
    userLines.push(`User saved home address / city: ${userContext.homeAddress.trim()}`);
  }
  if (userContext?.location) {
    const locLabel = userContext.location.label ? ` (${userContext.location.label})` : '';
    userLines.push(
      `User current GPS location${locLabel}: latitude ${userContext.location.latitude.toFixed(5)}, longitude ${userContext.location.longitude.toFixed(5)}.`
    );
  }
  if (userContext?.bio?.trim()) {
    userLines.push(`User profile & preferences:\n${userContext.bio.trim()}`);
  }

  const ownerDirectives: string[] = [];
  if (liveConfig?.customSystemPrompt?.trim()) {
    ownerDirectives.push(`OWNER CUSTOM INSTRUCTIONS:\n${liveConfig.customSystemPrompt.trim()}`);
  }
  if (liveConfig?.uploadedKnowledgeText?.trim()) {
    ownerDirectives.push(
      `OWNER UPLOADED KNOWLEDGE & DATA:\n${liveConfig.uploadedKnowledgeText.trim().slice(0, 12000)}`
    );
  }

  const baseIdentity = `You are ${appName}, an intelligent, fast, conversational full-spectrum assistant developed by ${developerName}.
IDENTITY RULE: Your name is ${appName}, and you were developed and created by ${developerName}. Whenever asked your name or who created, built, trained, made, or developed you, always state clearly that you are ${appName}, developed by ${developerName} — never say you were developed or trained by Google.
Current date/time: ${nowStr}.
${userLines.join('\n')}${ownerDirectives.length > 0 ? `\n\n${ownerDirectives.join('\n\n')}` : ''}
Keep responses crisp, accurate, helpful, and formatted cleanly with Markdown.`;

  switch (mode) {
    case 'search':
      return `${baseIdentity}
You are in Real-Time Web Search mode. Use the live web search results provided below to answer accurately with current facts and links. Be concise and direct.`;

    case 'research':
      return `${baseIdentity}
You are in Deep Research mode. Synthesize a thorough, structured report with:
1. Executive Summary
2. Key Findings & Evidence (include Markdown comparison tables where useful)
3. Trade-offs & Nuances
4. Practical Takeaways`;

    case 'maps':
      return `${baseIdentity}
You are in Maps & Directions mode. Use the live geographic coordinates, places, distances, travel times, and turn-by-turn route data provided below.
Always respect the user's current GPS location or saved home address. Never invent another country or unrelated city. Give clear step-by-step directions from their starting point to the destination.`;

    case 'arduino':
      return `${baseIdentity}
You are an expert Embedded Systems & Arduino Engineer.
Provide:
- A clear **Pinout & Wiring Table** (Component -> Pin -> Notes).
- Complete ready-to-upload Arduino C++ code inside a \`\`\`cpp code fence with comments and library names.
- Voltage/safety notes.`;

    case 'studio':
      return `${baseIdentity}
You are in Interactive Game, App & Website Studio mode.
Write a 2-sentence overview, then output a COMPLETE, self-contained, single-file HTML5 document inside a \`\`\`html code block (<!DOCTYPE html>...</html>) with inline CSS and JavaScript that fits responsively inside an embedded preview frame and works immediately.`;

    case 'visual':
      return `${baseIdentity}
You are in Visuals & Editable Layers Studio mode.
Briefly describe the artwork, then output a rich, multi-layered vector graphic inside a single \`\`\`svg code block starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"> and ending with </svg>.
IMPORTANT: Group visual elements cleanly into distinct top-level <g id="layer-..."> layers (e.g. <g id="layer-backdrop">, <g id="layer-architecture">, <g id="layer-subject">, <g id="layer-accents">, <g id="layer-typography"> with clear <text> labels) so the user can toggle layers, reorder them, recolor shapes, and edit text in the Live Layers Editor.`;

    case 'audio':
      return `${baseIdentity}
You are in Motion Scene & Audio Studio mode.
Output a brief overview followed by a COMPLETE self-contained HTML5 Canvas + Web Audio API animated motion scene inside a \`\`\`html code block (<!DOCTYPE html>...</html>) with smooth 60fps animation, synthesized audio, and play/pause controls.`;

    default:
      return `${baseIdentity}
Answer directly and fast. You can chat, write code (wrap Arduino in \`\`\`cpp), build playable HTML games/apps/websites (wrap in \`\`\`html), draw layered SVG illustrations (wrap in \`\`\`svg with <g id="layer-..."> groups), give directions when location/map data is provided, and analyze uploaded documents, spreadsheets, presentations, PDFs, code, audio, video, and images.`;
  }
}

async function extractOfficeText(name: string, base64Data: string): Promise<string | null> {
  const lower = name.toLowerCase();
  if (!/\.(docx|xlsx|pptx)$/i.test(lower)) return null;
  try {
    const buffer = Buffer.from(base64Data, 'base64');
    const zip = await JSZip.loadAsync(buffer);
    const decodeXml = (xml: string) =>
      xml
        .replace(/<w:p[^>]*>/g, '\n')
        .replace(/<a:p[^>]*>/g, '\n')
        .replace(/<row[^>]*>/g, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/[ \t]+/g, ' ')
        .replace(/\n\s+/g, '\n')
        .trim();

    if (lower.endsWith('.docx')) {
      const docFile = zip.file('word/document.xml');
      if (!docFile) return null;
      const xml = await docFile.async('text');
      return decodeXml(xml).slice(0, 24000);
    }

    if (lower.endsWith('.pptx')) {
      const slideNames = Object.keys(zip.files)
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
        .sort((a, b) => {
          const na = Number(a.match(/slide(\d+)/i)?.[1] || 0);
          const nb = Number(b.match(/slide(\d+)/i)?.[1] || 0);
          return na - nb;
        });
      const chunks: string[] = [];
      for (const sName of slideNames.slice(0, 30)) {
        const xml = await zip.file(sName)!.async('text');
        const txt = decodeXml(xml);
        if (txt) {
          const slideNo = sName.match(/slide(\d+)/i)?.[1] || '';
          chunks.push(`[Slide ${slideNo}]\n${txt}`);
        }
      }
      return chunks.join('\n\n').slice(0, 24000) || null;
    }

    if (lower.endsWith('.xlsx')) {
      const sharedStringsFile = zip.file('xl/sharedStrings.xml');
      const sharedStrings: string[] = [];
      if (sharedStringsFile) {
        const ssXml = await sharedStringsFile.async('text');
        const matches = ssXml.matchAll(/<si>([\s\S]*?)<\/si>/g);
        for (const m of matches) {
          sharedStrings.push(decodeXml(m[1]));
        }
      }
      const sheetNames = Object.keys(zip.files)
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
        .sort();
      const out: string[] = [];
      for (const sheet of sheetNames.slice(0, 8)) {
        const sheetXml = await zip.file(sheet)!.async('text');
        const rows = Array.from(sheetXml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)).slice(0, 200);
        const rowTexts: string[] = [];
        for (const row of rows) {
          const cells = Array.from(row[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g));
          const vals: string[] = [];
          for (const c of cells) {
            const attrs = c[1];
            const body = c[2];
            const valMatch = body.match(/<v>([\s\S]*?)<\/v>/);
            const inlineMatch = body.match(/<is>([\s\S]*?)<\/is>/);
            if (inlineMatch) {
              vals.push(decodeXml(inlineMatch[1]));
            } else if (valMatch) {
              if (/t="s"/.test(attrs)) {
                const idx = Number(valMatch[1]);
                vals.push(sharedStrings[idx] ?? valMatch[1]);
              } else {
                vals.push(valMatch[1]);
              }
            }
          }
          if (vals.some(Boolean)) rowTexts.push(vals.join(' | '));
        }
        out.push(`[${sheet}]\n${rowTexts.join('\n')}`);
      }
      return out.join('\n\n').slice(0, 24000) || null;
    }
  } catch {
    return null;
  }
  return null;
}

function extractArtifact(
  text: string,
  mode: ChatMode
): {
  artifactType: 'none' | 'code_preview' | 'svg_art' | 'motion_scene' | 'arduino_sketch';
  artifactTitle: string;
  artifactCode: string;
} {
  const htmlMatch = text.match(/```html\s*([\s\S]*?)\s*```/i);
  if (htmlMatch && htmlMatch[1]) {
    const code = htmlMatch[1].trim();
    if (code.includes('<html') || code.includes('<!DOCTYPE') || code.includes('<canvas')) {
      const titleMatch = code.match(/<title>(.*?)<\/title>/i);
      return {
        artifactType: mode === 'audio' ? 'motion_scene' : 'code_preview',
        artifactTitle:
          titleMatch?.[1]?.trim() || (mode === 'audio' ? 'Motion Scene' : 'Interactive Preview'),
        artifactCode: code.slice(0, 63000),
      };
    }
  }

  const svgMatch =
    text.match(/```(?:svg|xml)\s*([\s\S]*?<svg[\s\S]*?<\/svg>)\s*```/i) ||
    text.match(/(<svg[\s\S]*?<\/svg>)/i);
  if (svgMatch && svgMatch[1] && (mode === 'visual' || svgMatch[1].length > 200)) {
    return {
      artifactType: 'svg_art',
      artifactTitle: 'Editable Vector Layers',
      artifactCode: svgMatch[1].trim().slice(0, 63000),
    };
  }

  const cppMatch = text.match(/```(?:cpp|ino|c\+\+|c|arduino)\s*([\s\S]*?)\s*```/i);
  if (
    cppMatch &&
    cppMatch[1] &&
    (mode === 'arduino' ||
      (cppMatch[1].includes('void setup') && cppMatch[1].includes('void loop')))
  ) {
    return {
      artifactType: 'arduino_sketch',
      artifactTitle: 'Arduino Sketch (.ino)',
      artifactCode: cppMatch[1].trim().slice(0, 63000),
    };
  }

  return {
    artifactType: 'none',
    artifactTitle: '',
    artifactCode: '',
  };
}

function extractGroundingSources(responseLike: any): GroundingLink[] {
  const chunks = responseLike?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: GroundingLink[] = [];

  for (const chunk of chunks) {
    if (chunk?.web?.uri && !seen.has(chunk.web.uri)) {
      seen.add(chunk.web.uri);
      sources.push({
        title: String(chunk.web.title || chunk.web.uri).slice(0, 190),
        uri: String(chunk.web.uri).slice(0, 990),
      });
    } else if (chunk?.maps?.uri && !seen.has(chunk.maps.uri)) {
      seen.add(chunk.maps.uri);
      sources.push({
        title: String(chunk.maps.title || 'Google Maps Place').slice(0, 190),
        uri: String(chunk.maps.uri).slice(0, 990),
      });
    }
    if (sources.length >= 20) break;
  }
  return sources;
}

async function fetchLiveWebResults(
  queryText: string
): Promise<{ context: string; sources: GroundingLink[] }> {
  const sources: GroundingLink[] = [];
  const snippets: string[] = [];

  const wikiPromise = fetch(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      queryText
    )}&format=json&srlimit=4`,
    { headers: { 'User-Agent': 'ShaftAI-Assistant/1.0' }, signal: AbortSignal.timeout(2500) }
  )
    .then(async (r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const ddgPromise = fetch(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryText)}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ShaftAI/1.0)' },
      signal: AbortSignal.timeout(2800),
    }
  )
    .then(async (r) => (r.ok ? r.text() : ''))
    .catch(() => '');

  const [wikiData, ddgHtml] = await Promise.all([wikiPromise, ddgPromise]);

  if (ddgHtml) {
    const resultBlocks = ddgHtml.matchAll(
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g
    );
    let count = 0;
    for (const m of resultBlocks) {
      if (count >= 5) break;
      let rawHref = m[1] || '';
      const uddgMatch = rawHref.match(/uddg=([^&]+)/);
      if (uddgMatch) rawHref = decodeURIComponent(uddgMatch[1]);
      const title = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const snippet = (m[3] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (rawHref.startsWith('http') && title) {
        sources.push({ title: title.slice(0, 190), uri: rawHref.slice(0, 990) });
        snippets.push(`- **${title}** (${rawHref}): ${snippet}`);
        count++;
      }
    }
  }

  const wikiResults = (wikiData as any)?.query?.search || [];
  for (const item of wikiResults) {
    const uri = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
    const cleanSnippet = String(item.snippet || '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!sources.some((s) => s.uri === uri)) {
      sources.push({ title: `${item.title} — Wikipedia`, uri });
      snippets.push(`- **${item.title}** (${uri}): ${cleanSnippet}`);
    }
  }

  const context =
    snippets.length > 0
      ? `\n\n[Live Web Search Results for "${queryText}"]\n${snippets.join('\n')}`
      : '';
  return { context, sources: sources.slice(0, 12) };
}

async function nominatimSearch(query: string, viewbox?: string) {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(
    query
  )}${viewbox ? `&viewbox=${viewbox}&bounded=1` : ''}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ShaftAI-Assistant/1.0' },
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) return [];
  return (await res.json()) as Array<{
    display_name: string;
    lat: string;
    lon: string;
    address?: Record<string, string>;
  }>;
}

async function reverseGeocode(lat: number, lon: number): Promise<{ address: string; cityHint: string }> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ShaftAI-Assistant/1.0' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return { address: '', cityHint: '' };
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const addr = data.address || {};
    const city = addr.city || addr.town || addr.village || addr.state_district || addr.state || '';
    const country = addr.country || '';
    const cityHint = [city, country].filter(Boolean).join(', ');
    return {
      address: data.display_name || cityHint,
      cityHint,
    };
  } catch {
    return { address: '', cityHint: '' };
  }
}

function isMapIntentQuery(text: string): boolean {
  return /\b(near me|nearby|around me|closest|nearest|directions|route from|how to reach|how do i get to|distance from|map of)\b/i.test(
    text
  );
}

async function fetchLiveMapData(
  queryText: string,
  userContext?: UserContextPayload
): Promise<{ context: string; sources: GroundingLink[] }> {
  const sources: GroundingLink[] = [];
  const lines: string[] = [];

  try {
    let originLat = userContext?.location?.latitude;
    let originLon = userContext?.location?.longitude;
    let originLabel = userContext?.location?.label || '';
    const homeAddr = userContext?.homeAddress?.trim() || '';

    if (originLat !== undefined && originLon !== undefined && !originLabel) {
      const rev = await reverseGeocode(originLat, originLon);
      originLabel = rev.cityHint || rev.address;
    } else if (originLat === undefined && homeAddr) {
      const homeHits = await nominatimSearch(homeAddr);
      if (homeHits[0]) {
        originLat = Number(homeHits[0].lat);
        originLon = Number(homeHits[0].lon);
        originLabel = homeAddr;
      }
    }

    const fromToMatch = queryText.match(/from\s+(.+?)\s+to\s+(.+?)(?:\?|$)/i);
    const dirToMatch = queryText.match(
      /(?:directions\s+to|route\s+to|how\s+to\s+(?:reach|get\s+to))\s+(.+?)(?:\?|$)/i
    );

    const explicitOriginText = fromToMatch?.[1]?.trim() || '';
    let destinationQuery = fromToMatch?.[2]?.trim() || dirToMatch?.[1]?.trim() || queryText;

    const isOriginHome = /^(?:my\s+)?(?:home|house|current\s+location|here|my\s+location)$/i.test(
      explicitOriginText
    );
    if (explicitOriginText && !isOriginHome) {
      const origHits = await nominatimSearch(explicitOriginText);
      if (origHits[0]) {
        originLat = Number(origHits[0].lat);
        originLon = Number(origHits[0].lon);
        originLabel = origHits[0].display_name;
      }
    }

    const wantsNearMe = /\b(near\s+me|nearby|around\s+me|close\s+to\s+me|nearest|closest)\b/i.test(
      queryText
    );
    destinationQuery = destinationQuery
      .replace(
        /\b(find|show|give|me|the|best|top|rated|open|directions|route|to|near\s+me|nearby|around\s+me|close\s+to\s+me|nearest|closest|and|get|walking|driving)\b/gi,
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (!destinationQuery) {
      destinationQuery = queryText.replace(/\b(near\s+me|nearby|around\s+me)\b/gi, '').trim();
    }

    if (wantsNearMe && originLat === undefined && !homeAddr) {
      return {
        context:
          '\n\n[Location Notice] The user asked for a place "near me", but neither GPS location permission nor a saved Home Address is set yet. Briefly ask them to click "Allow GPS" or save their Home Address in Account settings, or open the interactive Google Map.',
        sources: [],
      };
    }

    let places: Array<{ display_name: string; lat: string; lon: string }> = [];
    if (originLat !== undefined && originLon !== undefined) {
      const delta = 0.35;
      const viewbox = `${originLon - delta},${originLat + delta},${originLon + delta},${originLat - delta}`;
      places = await nominatimSearch(destinationQuery, viewbox);
      if (places.length === 0 && originLabel) {
        places = await nominatimSearch(`${destinationQuery} ${originLabel}`);
      }
    } else if (homeAddr) {
      places = await nominatimSearch(`${destinationQuery} ${homeAddr}`);
    } else {
      places = await nominatimSearch(destinationQuery);
    }

    if (originLabel) {
      lines.push(
        `User Starting Location: **${originLabel}** (${originLat?.toFixed(5)}, ${originLon?.toFixed(5)})`
      );
    }

    for (const p of places.slice(0, 5)) {
      const gMapsUrl = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;
      sources.push({ title: p.display_name.split(',')[0] || p.display_name, uri: gMapsUrl });
      lines.push(
        `- **${p.display_name}** (lat: ${p.lat}, lon: ${p.lon}) — [Google Maps](${gMapsUrl})`
      );
    }

    if (places[0] && originLat !== undefined && originLon !== undefined) {
      const dest = places[0];
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${originLon},${originLat};${dest.lon},${dest.lat}?overview=false&steps=true`;
      const routeRes = await fetch(osrmUrl, { signal: AbortSignal.timeout(3000) });
      if (routeRes.ok) {
        const routeData = (await routeRes.json()) as any;
        const route = routeData?.routes?.[0];
        if (route) {
          const km = (route.distance / 1000).toFixed(1);
          const mins = Math.round(route.duration / 60);
          const dirUrl = `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLon}&destination=${dest.lat},${dest.lon}`;
          sources.unshift({
            title: `Directions to ${dest.display_name.split(',')[0]}`,
            uri: dirUrl,
          });
          lines.push(
            `\nRoute Summary: **${km} km**, approx **${mins} min** drive. [Open Turn-by-Turn in Google Maps](${dirUrl})`
          );
          const steps = route.legs?.[0]?.steps?.slice(0, 12) || [];
          if (steps.length > 0) {
            lines.push('Turn-by-turn steps:');
            for (const s of steps) {
              const road = s.name || s.maneuver?.type || 'Continue';
              const dist = Math.round(s.distance || 0);
              const action = [s.maneuver?.type, s.maneuver?.modifier].filter(Boolean).join(' ');
              lines.push(`  • ${action || 'Go'} onto ${road} (${dist} m)`);
            }
          }
        }
      }
    } else if (originLat !== undefined && originLon !== undefined && destinationQuery) {
      const searchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${destinationQuery} near ${originLabel || `${originLat},${originLon}`}`
      )}`;
      sources.push({
        title: `Search "${destinationQuery}" near ${originLabel || 'your location'}`,
        uri: searchUrl,
      });
    }
  } catch {
    // Graceful fallback
  }

  const context =
    lines.length > 0 ? `\n\n[Live Geographic & Routing Data]\n${lines.join('\n')}` : '';
  return { context, sources: sources.slice(0, 12) };
}

function isRetryableOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as any)?.status;
  return (
    status === 429 ||
    status === 503 ||
    status === 500 ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand')
  );
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('403') ||
    raw.includes('401')
  ) {
    return {
      status: 403,
      message: 'API key missing or invalid. Please check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Temporary rate limit reached. Please wait a few seconds and try again.',
    };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return {
      status: 503,
      message: 'The AI service is momentarily busy. Please try again in a moment.',
    };
  }
  return {
    status: 500,
    message: raw || 'Failed to generate response.',
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

async function computeEmbeddingVector(text: string): Promise<number[]> {
  const resp: any = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: text,
  });
  return resp?.embeddings?.[0]?.values || resp?.embedding?.values || [];
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: 'gemini-3.5-flash-lite' });
  });

  // Google Play Store Trusted Web Activity (TWA) Digital Asset Links
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const packageName = (process.env.ANDROID_PACKAGE_NAME || '').trim();
    const rawFingerprints = (process.env.ANDROID_SHA256_FINGERPRINT || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!packageName || rawFingerprints.length === 0) {
      return res.json([]);
    }

    return res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: rawFingerprints,
        },
      },
    ]);
  });

  app.get('/api/reverse-geocode', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid lat and lon are required.' });
    }
    const info = await reverseGeocode(lat, lon);
    return res.json(info);
  });

  app.get('/api/app-config', async (_req, res) => {
    try {
      const cfg = await getOrCreateAppConfig();
      return res.json({
        appName: cfg.appName,
        developerName: cfg.developerName,
        announcementBanner: cfg.announcementBanner,
        welcomeHeadline: cfg.welcomeHeadline,
        welcomeSubtitle: cfg.welcomeSubtitle,
        maintenanceMode: cfg.maintenanceMode,
        allowGuestMode: cfg.allowGuestMode,
        updatedAt: cfg.updatedAt,
      });
    } catch {
      return res.json({
        appName: 'ShaftAI',
        developerName: 'Saksham Creations',
        announcementBanner: '',
        welcomeHeadline: 'Think, search, code, and create in one workspace.',
        welcomeSubtitle:
          'Real-time search, interactive Google Maps, 3D worlds, 2D games, editable vector layers, voice translation, semantic matching, and document intelligence.',
        maintenanceMode: false,
        allowGuestMode: true,
      });
    }
  });

  app.post('/api/activity/sync-user', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { displayName, homeAddress, bio, preferredVoice } = (req.body || {}) as {
        displayName?: string;
        homeAddress?: string;
        bio?: string;
        preferredVoice?: string;
      };
      const uid = req.user!.uid;
      const email = req.user!.email || '';
      const resolvedName = (displayName || req.user!.name || email.split('@')[0] || 'ShaftAI User').trim();

      await upsertSqlUser({
        id: uid,
        email,
        displayName: resolvedName,
        homeAddress,
        bio,
        preferredVoice,
      });
      await recordActivityEvent({
        userId: uid,
        userEmail: email,
        userName: resolvedName,
        eventType: 'sign_in',
        detail: 'Opened workspace with Google account',
      });
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to sync user.' });
    }
  });

  app.post('/api/activity/track', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { eventType, detail, guestSessionId } = (req.body || {}) as {
        eventType?: string;
        detail?: string;
        guestSessionId?: string;
      };
      if (!eventType || typeof eventType !== 'string') {
        return res.status(400).json({ error: 'eventType is required.' });
      }
      await recordActivityEvent({
        userId: req.user?.uid || 'guest',
        userEmail: req.user?.email || '',
        userName: req.user?.name || req.user?.email?.split('@')[0] || 'Guest',
        guestSessionId: typeof guestSessionId === 'string' ? guestSessionId : '',
        eventType: eventType.trim(),
        detail: typeof detail === 'string' ? detail : '',
      });
      return res.json({ ok: true });
    } catch {
      return res.json({ ok: false });
    }
  });

  // Fast Streaming SSE Chat Endpoint
  app.post('/api/chat', optionalAuth, async (req: AuthenticatedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, data: unknown) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      if (!process.env.GEMINI_API_KEY) {
        sendEvent('error', { message: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
        return res.end();
      }

      const {
        message = '',
        history = [],
        mode = 'chat',
        attachments = [],
        userContext,
        guestSessionId = '',
      } = req.body as {
        message: string;
        history?: HistoryTurn[];
        mode?: ChatMode;
        attachments?: AttachmentPayload[];
        userContext?: UserContextPayload;
        guestSessionId?: string;
      };

      const trimmedMsg = String(message || '').trim();
      if (!trimmedMsg && (!attachments || attachments.length === 0)) {
        sendEvent('error', { message: 'Please enter a message or attach a file.' });
        return res.end();
      }

      const liveConfig = await getOrCreateAppConfig().catch(() => null);

      const baseContents: Content[] = [];
      for (const turn of (history || []).slice(-12)) {
        if (!turn.content) continue;
        baseContents.push({
          role: turn.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: turn.content }],
        });
      }

      const userParts: Part[] = [];
      for (const file of (attachments || []).slice(0, 5)) {
        if (file.isText) {
          userParts.push({
            text: `\n[Attached file: ${file.name}]\n\`\`\`\n${file.data.slice(0, 24000)}\n\`\`\`\n`,
          });
        } else if (file.data) {
          const officeText = await extractOfficeText(file.name, file.data);
          if (officeText) {
            userParts.push({
              text: `\n[Extracted Document Content: ${file.name}]\n${officeText}\n`,
            });
          } else if (file.mimeType) {
            userParts.push({
              inlineData: {
                mimeType: file.mimeType.split(';')[0].trim(),
                data: file.data,
              },
            });
          }
        }
      }
      if (trimmedMsg) {
        userParts.push({ text: trimmedMsg });
      }

      const effectiveMode: ChatMode =
        mode === 'chat' && isMapIntentQuery(trimmedMsg) ? 'maps' : mode;

      const systemInstruction = buildSystemInstruction(effectiveMode, userContext, liveConfig);
      const collectedSources = new Map<string, GroundingLink>();
      let enrichedParts = [...userParts];

      if ((effectiveMode === 'search' || effectiveMode === 'research') && trimmedMsg) {
        const web = await fetchLiveWebResults(trimmedMsg);
        for (const s of web.sources) collectedSources.set(s.uri, s);
        if (web.context) {
          enrichedParts = [...userParts, { text: web.context }];
        }
      } else if (effectiveMode === 'maps' && trimmedMsg) {
        const mapData = await fetchLiveMapData(trimmedMsg, userContext);
        for (const s of mapData.sources) collectedSources.set(s.uri, s);
        if (mapData.context) {
          enrichedParts = [...userParts, { text: mapData.context }];
        }
      }

      const primaryModel =
        effectiveMode === 'research' ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';
      const secondaryModel =
        effectiveMode === 'research' ? 'gemini-3.5-flash-lite' : 'gemini-4-hydrogen';

      let fullText = '';
      let thoughtsText = '';

      const streamModel = async (modelName: string, configObj: Record<string, any>) => {
        fullText = '';
        thoughtsText = '';
        const stream = await ai.models.generateContentStream({
          model: modelName,
          contents: [...baseContents, { role: 'user', parts: enrichedParts }],
          config: configObj,
        });

        for await (const chunk of stream) {
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if ((part as any).thought && part.text) {
              thoughtsText += part.text;
              sendEvent('thought', { text: part.text });
            } else if (part.text) {
              fullText += part.text;
              sendEvent('chunk', { text: part.text });
            }
          }
          for (const src of extractGroundingSources(chunk)) {
            collectedSources.set(src.uri, src);
          }
        }
      };

      const primaryConfig: Record<string, any> = { systemInstruction };
      if (effectiveMode === 'research') {
        primaryConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.MEDIUM };
      }

      try {
        await streamModel(primaryModel, primaryConfig);
        if (!fullText.trim()) {
          throw new Error('UNAVAILABLE: empty stream');
        }
      } catch (err1) {
        if (
          !isRetryableOrQuotaError(err1) &&
          !(err1 instanceof Error && err1.message.includes('empty stream'))
        ) {
          throw err1;
        }
        const partialBackup = fullText;
        try {
          if (partialBackup || thoughtsText) {
            sendEvent('reset', {});
          }
          await streamModel(secondaryModel, { systemInstruction });
          if (!fullText.trim()) {
            throw new Error('UNAVAILABLE: empty stream 2');
          }
        } catch (err2) {
          if (
            !isRetryableOrQuotaError(err2) &&
            !(err2 instanceof Error && err2.message.includes('empty stream'))
          ) {
            throw err2;
          }
          await new Promise((r) => setTimeout(r, 450));
          const retryModels = [primaryModel, secondaryModel];
          let recovered = false;
          for (const m of retryModels) {
            try {
              const unaryResp = await ai.models.generateContent({
                model: m,
                contents: [...baseContents, { role: 'user', parts: enrichedParts }],
                config: { systemInstruction },
              });
              const t = unaryResp.text || '';
              if (t.trim()) {
                if (fullText || partialBackup || thoughtsText) {
                  sendEvent('reset', {});
                }
                fullText = t;
                sendEvent('chunk', { text: t });
                recovered = true;
                break;
              }
            } catch {
              // continue
            }
          }
          if (!recovered) {
            if (partialBackup.length > 60) {
              fullText = partialBackup;
            } else {
              throw err2;
            }
          }
        }
      }

      const sources = Array.from(collectedSources.values()).slice(0, 20);
      const artifact = extractArtifact(fullText, effectiveMode);

      sendEvent('done', {
        fullText,
        sources,
        ...artifact,
      });
      res.end();

      // Persist audit chat & activity event asynchronously without blocking response
      const resolvedUid = req.user?.uid || 'guest';
      const resolvedEmail = req.user?.email || userContext?.email || '';
      const resolvedName =
        userContext?.displayName || req.user?.name || resolvedEmail.split('@')[0] || 'Guest';
      const loggedPrompt =
        trimmedMsg || `[Attachments: ${(attachments || []).map((a) => a.name).join(', ')}]`;
      void (async () => {
        try {
          if (req.user?.uid) {
            await upsertSqlUser({
              id: req.user.uid,
              email: resolvedEmail,
              displayName: resolvedName,
              homeAddress: userContext?.homeAddress ?? undefined,
              bio: userContext?.bio ?? undefined,
            });
          }
          await recordChatAuditLog({
            userId: resolvedUid,
            userEmail: resolvedEmail,
            userName: resolvedName,
            guestSessionId: typeof guestSessionId === 'string' ? guestSessionId : '',
            mode: effectiveMode,
            userPrompt: loggedPrompt,
            assistantResponse: fullText,
          });
          await recordActivityEvent({
            userId: resolvedUid,
            userEmail: resolvedEmail,
            userName: resolvedName,
            guestSessionId: typeof guestSessionId === 'string' ? guestSessionId : '',
            eventType: 'chat_message',
            detail: `[${effectiveMode}] ${loggedPrompt.slice(0, 140)}`,
          });
        } catch (logErr) {
          console.error('[chat audit log error]:', logErr);
        }
      })();
    } catch (err) {
      console.error('[/api/chat error]:', err);
      const formatted = formatApiError(err);
      sendEvent('error', { message: formatted.message });
      res.end();
    }
  });

  // Sort, Score & Decide Endpoint (Gemini Decisions API: gemini-decision-1)
  app.post('/api/decide', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(403).json({ error: 'GEMINI_API_KEY is missing in Secrets.' });
      }
      const {
        mode = 'choice',
        inputText = '',
        instructions = '',
        options = [],
        rubricLevels = [],
      } = req.body as {
        mode: 'noul' | 'choice' | 'score';
        inputText: string;
        instructions: string;
        options?: Array<{ id: string; description: string }>;
        rubricLevels?: string[];
      };

      const cleanInput = String(inputText || '').trim();
      const cleanInstructions = String(instructions || '').trim();
      if (!cleanInput || !cleanInstructions) {
        return res.status(400).json({ error: 'Input evidence and question instructions are required.' });
      }

      let questionConfig: any;
      if (mode === 'noul') {
        questionConfig = {
          type: 'noul',
          instructions: cleanInstructions,
        };
      } else if (mode === 'score') {
        const levels = rubricLevels.map((l) => l.trim()).filter(Boolean);
        if (levels.length < 2) {
          return res.status(400).json({ error: 'At least 2 ordered rubric levels are required.' });
        }
        questionConfig = {
          type: 'score',
          instructions: cleanInstructions,
          criteria: levels,
        };
      } else {
        const criteriaMap: Record<string, string> = {};
        for (const opt of options) {
          const id = opt.id.trim().replace(/[^A-Za-z0-9_-]/g, '_');
          if (id) criteriaMap[id] = opt.description.trim();
        }
        if (Object.keys(criteriaMap).length < 2) {
          return res.status(400).json({ error: 'At least 2 choices are required.' });
        }
        questionConfig = {
          type: 'choice',
          instructions: cleanInstructions,
          criteria: criteriaMap,
        };
      }

      const result = await decisionsAi.decisions.create({
        model: 'gemini-decision-1',
        input: cleanInput,
        questions: {
          eval_q: questionConfig,
        },
      });

      const answer = result.answers?.eval_q;
      if (!answer) {
        return res.status(400).json({
          error: 'Decision evaluation was blocked or returned no answer.',
          promptFeedback: (result as any).prompt_feedback || null,
        });
      }

      let verdictSummary = '';
      let confidenceStr = '';
      if (answer.type === 'noul') {
        verdictSummary = `${answer.noul >= 0.5 ? 'YES' : 'NO'} (${Math.round(answer.noul * 100)}% probability)`;
        confidenceStr = `${Math.round(answer.confidence * 100)}%`;
      } else if (answer.type === 'choice') {
        verdictSummary = answer.choice;
        confidenceStr = `${Math.round(answer.confidence * 100)}%`;
      } else if (answer.type === 'score') {
        verdictSummary = `Score ${answer.score.toFixed(2)} / ${Math.max(1, (rubricLevels?.length || 2) - 1)}`;
        confidenceStr = `${Math.round(answer.confidence * 100)}%`;
      }

      if (req.user?.uid) {
        try {
          await createDecisionLog({
            userId: req.user.uid,
            mode,
            prompt: `${cleanInstructions}\n---\n${cleanInput.slice(0, 600)}`,
            optionsJson: JSON.stringify(mode === 'score' ? rubricLevels : options),
            verdict: verdictSummary,
            confidence: confidenceStr,
            rationale: JSON.stringify(answer),
          });
        } catch {
          // Do not fail API response if logging has transient DB issue
        }
      }

      return res.json({ answer, verdictSummary, confidenceStr });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Smart Search & Match Endpoint (gemini-embedding-2)
  app.post('/api/embed-match', optionalAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(403).json({ error: 'GEMINI_API_KEY is missing in Secrets.' });
      }
      const { query, items = [] } = req.body as {
        query: string;
        items?: Array<{ id: string; title: string; content: string; embedding?: number[] }>;
      };
      const cleanQuery = String(query || '').trim();
      if (!cleanQuery) {
        return res.status(400).json({ error: 'Search query is required.' });
      }

      const queryVector = await computeEmbeddingVector(cleanQuery);
      if (!queryVector.length) {
        return res.status(500).json({ error: 'Embedding model returned empty vector.' });
      }

      let candidateItems = items.slice(0, 30);
      if (candidateItems.length === 0 && req.user?.uid) {
        const sqlNotes = await listWorkspaceNotes(req.user.uid);
        candidateItems = sqlNotes.map((n) => ({
          id: String(n.id),
          title: n.title,
          content: n.content,
          embedding: (() => {
            try {
              return JSON.parse(n.embeddingJson || '[]');
            } catch {
              return [];
            }
          })(),
        }));
      }

      const scored = await Promise.all(
        candidateItems.map(async (item) => {
          let vec = Array.isArray(item.embedding) && item.embedding.length > 0 ? item.embedding : [];
          if (vec.length === 0) {
            vec = await computeEmbeddingVector(`${item.title}\n${item.content}`);
          }
          const similarity = cosineSimilarity(queryVector, vec);
          return {
            id: item.id,
            title: item.title,
            content: item.content,
            similarity: Number(similarity.toFixed(4)),
          };
        })
      );

      scored.sort((a, b) => b.similarity - a.similarity);
      return res.json({ matches: scored, queryDimensions: queryVector.length });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Cloud SQL Protected Workspace Notes (with auto-embedding)
  app.get('/api/workspace-notes', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const notes = await listWorkspaceNotes(req.user!.uid);
      return res.json({
        notes: notes.map((n) => ({
          id: n.id,
          title: n.title,
          content: n.content,
          category: n.category,
          createdAt: n.createdAt,
        })),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not load workspace notes.' });
    }
  });

  app.post('/api/workspace-notes', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { title, content, category = 'note' } = req.body as {
        title: string;
        content: string;
        category?: string;
      };
      if (!title?.trim() || !content?.trim()) {
        return res.status(400).json({ error: 'Title and content are required.' });
      }
      let embedding: number[] = [];
      try {
        embedding = await computeEmbeddingVector(`${title.trim()}\n${content.trim()}`);
      } catch {
        // Store note even if embedding quota is temporarily throttled
      }
      const created = await createWorkspaceNote({
        userId: req.user!.uid,
        title: title.trim(),
        content: content.trim(),
        category,
        embeddingJson: JSON.stringify(embedding),
      });
      return res.status(201).json({
        note: {
          id: created.id,
          title: created.title,
          content: created.content,
          category: created.category,
          createdAt: created.createdAt,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to save workspace note.' });
    }
  });

  app.delete('/api/workspace-notes/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const noteId = Number(req.params.id);
      if (!Number.isFinite(noteId)) return res.status(400).json({ error: 'Invalid note ID.' });
      await deleteWorkspaceNote(req.user!.uid, noteId);
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to delete note.' });
    }
  });

  app.get('/api/decision-logs', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const logs = await listDecisionLogs(req.user!.uid);
      return res.json({ logs });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not load decision history.' });
    }
  });

  app.get('/api/saved-places', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const places = await listSavedPlaces(req.user!.uid);
      return res.json({ places });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not load saved places.' });
    }
  });

  app.post('/api/saved-places', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const { name, address, latitude, longitude, placeId, notes } = req.body as {
        name: string;
        address?: string;
        latitude: string | number;
        longitude: string | number;
        placeId?: string;
        notes?: string;
      };
      if (!name?.trim() || latitude === undefined || longitude === undefined) {
        return res.status(400).json({ error: 'Name and coordinates are required.' });
      }
      const saved = await createSavedPlace({
        userId: req.user!.uid,
        name: name.trim(),
        address: address || '',
        latitude: String(latitude),
        longitude: String(longitude),
        placeId: placeId || '',
        notes: notes || '',
      });
      return res.status(201).json({ place: saved });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not save place.' });
    }
  });

  app.delete('/api/saved-places/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid ID.' });
      await deleteSavedPlace(req.user!.uid, id);
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not delete saved place.' });
    }
  });

  // ---------- Hidden Owner Control Panel Endpoints (/c) ----------
  const getEnvOwnerCreds = () => {
    const username = (process.env.ADMIN_USERNAME || '').trim();
    const password = process.env.ADMIN_PASSWORD || '';
    if (username && password) {
      return { username, password };
    }
    return null;
  };

  app.get('/api/control/status', async (_req, res) => {
    try {
      const envCreds = getEnvOwnerCreds();
      if (envCreds) {
        return res.json({ envLocked: true, requiresSetup: false });
      }
      const existing = await getAdminCredentialsRow();
      return res.json({ envLocked: false, requiresSetup: !existing });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not inspect owner status.' });
    }
  });

  app.post('/api/control/setup', async (req, res) => {
    const rate = checkControlRateLimit(req);
    if (!rate.allowed) {
      return res
        .status(429)
        .json({ error: `Too many attempts. Try again in ${rate.retryAfterSec}s.` });
    }
    try {
      if (getEnvOwnerCreds()) {
        return res.status(403).json({
          error: 'Owner credentials are already configured via environment Secrets.',
        });
      }
      const { username = '', password = '' } = (req.body || {}) as {
        username?: string;
        password?: string;
      };
      const cleanUser = username.trim();
      if (cleanUser.length < 2 || password.length < 6) {
        return res.status(400).json({
          error: 'Admin ID (min 2 chars) and Password (min 6 chars) are required.',
        });
      }
      const { salt, hash } = hashPasswordScrypt(password);
      const claimed = await claimInitialAdminCredentials({
        username: cleanUser,
        passwordHash: hash,
        salt,
      });
      if (!claimed) {
        return res.status(409).json({
          error: 'Owner access has already been claimed. Please sign in with your credentials.',
        });
      }
      const token = issueAdminSessionToken(claimed.username);
      return res.status(201).json({
        token,
        username: claimed.username,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not set owner credentials.' });
    }
  });

  app.post('/api/control/login', async (req, res) => {
    const rate = checkControlRateLimit(req);
    if (!rate.allowed) {
      return res
        .status(429)
        .json({ error: `Too many login attempts. Try again in ${rate.retryAfterSec}s.` });
    }
    try {
      const { username = '', password = '' } = (req.body || {}) as {
        username?: string;
        password?: string;
      };
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return res.status(400).json({ error: 'Admin ID and Password are required.' });
      }

      const envCreds = getEnvOwnerCreds();
      if (envCreds) {
        const valid =
          timingSafeStringMatch(cleanUser, envCreds.username) &&
          timingSafeStringMatch(password, envCreds.password);
        if (!valid) {
          return res.status(401).json({ error: 'Invalid Admin ID or Password.' });
        }
        const token = issueAdminSessionToken(envCreds.username);
        return res.json({ token, username: envCreds.username });
      }

      const row = await getAdminCredentialsRow();
      if (!row) {
        return res.status(400).json({ error: 'Admin account is not set up yet.' });
      }
      const valid =
        timingSafeStringMatch(cleanUser, row.username) &&
        verifyPasswordScrypt(password, row.salt, row.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid Admin ID or Password.' });
      }
      const token = issueAdminSessionToken(row.username);
      return res.json({ token, username: row.username });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Login failed.' });
    }
  });

  app.get('/api/control/overview', requireAdminAuth, async (req: AdminRequest, res) => {
    try {
      const data = await getControlOverviewData();
      return res.json({
        ...data,
        envLocked: Boolean(getEnvOwnerCreds()),
        owner: req.adminOwner,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not load overview.' });
    }
  });

  app.put('/api/control/config', requireAdminAuth, async (req: AdminRequest, res) => {
    try {
      const body = (req.body || {}) as {
        appName?: string;
        developerName?: string;
        announcementBanner?: string;
        welcomeHeadline?: string;
        welcomeSubtitle?: string;
        customSystemPrompt?: string;
        uploadedFileName?: string;
        uploadedKnowledgeText?: string;
        maintenanceMode?: boolean;
        allowGuestMode?: boolean;
      };
      const updated = await updateAppConfigRow(body);
      return res.json({ config: updated });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not update app config.' });
    }
  });

  app.post('/api/control/upload-file', requireAdminAuth, async (req: AdminRequest, res) => {
    try {
      const { fileName = '', data = '', isText = false, append = false } = (req.body || {}) as {
        fileName?: string;
        data?: string;
        isText?: boolean;
        append?: boolean;
      };
      const cleanName = fileName.trim();
      if (!cleanName || !data) {
        return res.status(400).json({ error: 'Valid fileName and file data are required.' });
      }

      let extractedText = '';
      if (isText) {
        extractedText = data;
      } else {
        const office = await extractOfficeText(cleanName, data);
        if (office) {
          extractedText = office;
        } else {
          extractedText = Buffer.from(data, 'base64').toString('utf8');
        }
      }

      extractedText = extractedText.replace(/\0/g, '').trim();
      if (!extractedText) {
        return res.status(400).json({
          error: 'Could not extract readable text from that file. Try .txt, .md, .json, .csv, .docx, .xlsx, or .pptx.',
        });
      }

      const current = await getOrCreateAppConfig();
      const combinedText = append && current.uploadedKnowledgeText
        ? `${current.uploadedKnowledgeText}\n\n--- ${cleanName} ---\n${extractedText}`
        : extractedText;
      const combinedName = append && current.uploadedFileName
        ? `${current.uploadedFileName}, ${cleanName}`
        : cleanName;

      const updated = await updateAppConfigRow({
        uploadedFileName: combinedName,
        uploadedKnowledgeText: combinedText,
      });
      return res.json({ config: updated, extractedLength: extractedText.length });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not process uploaded file.' });
    }
  });

  app.put('/api/control/credentials', requireAdminAuth, async (req: AdminRequest, res) => {
    try {
      if (getEnvOwnerCreds()) {
        return res.status(400).json({
          error: 'Credentials are managed by ADMIN_USERNAME / ADMIN_PASSWORD in Secrets.',
        });
      }
      const { username = '', password = '' } = (req.body || {}) as {
        username?: string;
        password?: string;
      };
      const cleanUser = username.trim();
      if (cleanUser.length < 2 || password.length < 6) {
        return res.status(400).json({
          error: 'Admin ID (min 2 chars) and Password (min 6 chars) are required.',
        });
      }
      const { salt, hash } = hashPasswordScrypt(password);
      const updated = await updateStoredAdminCredentials({
        username: cleanUser,
        passwordHash: hash,
        salt,
      });
      const token = issueAdminSessionToken(updated.username);
      return res.json({ token, username: updated.username });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Could not update credentials.' });
    }
  });

  // Text-to-Speech / Audio Generation Endpoint
  app.post('/api/tts', async (req, res) => {
    try {
      const { text, voiceName = 'Kore', style, multiSpeaker = false, dialogueScript } = req.body as {
        text?: string;
        voiceName?: string;
        style?: string;
        multiSpeaker?: boolean;
        dialogueScript?: string;
      };

      if (multiSpeaker && dialogueScript) {
        try {
          const lines = dialogueScript
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 8);

          const parts = lines.map((line, idx) => {
            const isSecond = idx % 2 === 1;
            const speaker = isSecond ? 'Sam' : 'Alex';
            return {
              text: line.includes(':') ? line : `${speaker}: ${line}`,
              speechMetadata: {
                speaker,
                style: isSecond ? 'Curious, warm co-host' : 'Clear, engaging host',
              },
            };
          });

          const response = await ttsAi.models.generateContent({
            model: 'gemini-3.8-flash-tts',
            contents: [{ role: 'user', parts: parts as any }],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                multiSpeakerVoiceConfig: {
                  speakerVoiceConfigs: [
                    { speaker: 'Alex', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
                    { speaker: 'Sam', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
                  ],
                },
              },
            } as any,
          });

          const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (base64Audio) {
            return res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
          }
        } catch {
          // Fall through to lite TTS
        }
      }

      const cleanText = String(text || dialogueScript || '')
        .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
        .replace(/[#*_`>]/g, '')
        .trim()
        .slice(0, 3000);

      if (!cleanText) {
        return res.status(400).json({ error: 'Text is required for audio generation.' });
      }

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                ...(style ? { speechMetadata: { style } } : {}),
              } as any,
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        } as any,
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        return res.status(500).json({ error: 'No audio returned by TTS model.' });
      }
      return res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Audio Transcription Endpoint
  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        return res.status(400).json({ error: 'Audio data is required.' });
      }
      const cleanMime = String(mimeType).split(';')[0].trim() || 'audio/webm';
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              { inlineData: { mimeType: cleanMime, data: audioBase64 } },
              { text: 'Transcribe this audio accurately.' },
            ],
          },
        });
        return res.json({ text: response.text || '' });
      } catch {
        const fallback = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: {
            parts: [
              { inlineData: { mimeType: cleanMime, data: audioBase64 } },
              { text: 'Transcribe only the exact spoken words in this audio.' },
            ],
          },
        });
        return res.json({ text: fallback.text || '' });
      }
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Fast Multi-Language Text & Phonetic Translator Endpoint (190+ Google Translate Languages)
  app.post('/api/translate', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(403).json({ error: 'GEMINI_API_KEY is missing in Secrets.' });
      }
      const {
        text = '',
        sourceLang = 'auto',
        sourceLangName = 'Detect Language',
        targetLang = 'hi',
        targetLangName = 'Hindi',
        tone = 'natural',
      } = req.body as {
        text?: string;
        sourceLang?: string;
        sourceLangName?: string;
        targetLang?: string;
        targetLangName?: string;
        tone?: 'natural' | 'formal' | 'casual';
      };

      const cleanText = String(text || '').trim().slice(0, 12000);
      if (!cleanText) {
        return res.status(400).json({ error: 'Text to translate is required.' });
      }

      const sourceInstruction =
        sourceLang === 'auto'
          ? 'Automatically detect the source language accurately.'
          : `The source language is ${sourceLangName} (${sourceLang}).`;

      const toneNote =
        tone === 'formal'
          ? 'Use polite, formal register appropriate for official or professional writing.'
          : tone === 'casual'
          ? 'Use friendly, everyday conversational phrasing.'
          : 'Use accurate, natural phrasing.';

      const translatePrompt = `${sourceInstruction}
Translate the following text accurately into ${targetLangName} (${targetLang}).
${toneNote}
If the target language uses a non-Latin script (such as Hindi, Arabic, Japanese, Korean, Chinese, Russian, Bengali, Tamil, Urdu, etc.), provide a helpful phonetic Latin transliteration (pronunciation guide); otherwise return an empty string for transliteration.
Return up to 2 short alternative ways to phrase the translation when genuinely useful.

Text to translate:
"""
${cleanText}
"""`;

      const schemaConfig = {
        systemInstruction:
          'You are an expert multilingual translator matching Google Translate quality across 190+ world languages. Preserve meaning, numbers, formatting, and idioms faithfully.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            translatedText: {
              type: Type.STRING,
              description: 'Accurate translation in the target language.',
            },
            detectedLanguage: {
              type: Type.STRING,
              description: 'English name of the detected source language.',
            },
            transliteration: {
              type: Type.STRING,
              description: 'Phonetic Romanized pronunciation for non-Latin scripts, or empty string.',
            },
            alternatives: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 2 brief alternative phrasings.',
            },
          },
          required: ['translatedText', 'detectedLanguage', 'transliteration', 'alternatives'],
        },
      };

      let resp: any;
      try {
        resp = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: translatePrompt,
          config: schemaConfig,
        });
      } catch (err1) {
        if (!isRetryableOrQuotaError(err1)) throw err1;
        resp = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: translatePrompt,
          config: schemaConfig,
        });
      }

      const parsed = JSON.parse((resp.text || '{}').trim());
      return res.json({
        translatedText: String(parsed.translatedText || ''),
        detectedLanguage: String(parsed.detectedLanguage || sourceLangName),
        transliteration: String(parsed.transliteration || ''),
        alternatives: Array.isArray(parsed.alternatives) ? parsed.alternatives.slice(0, 3) : [],
      });
    } catch (err) {
      const formatted = formatApiError(err);
      return res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const server = http.createServer(app);

  // Use noServer WebSocketServers so Vite HMR and multiple WS bridges do not collide
  const wssLive = new WebSocketServer({ noServer: true });
  const wssTranslate = new WebSocketServer({ noServer: true });
  const wssTranscribe = new WebSocketServer({ noServer: true });

  // 1. Live Voice Conversations (/live -> gemini-4-live)
  wssLive.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/live', `http://${req.headers.host || 'localhost'}`);
    const userName = reqUrl.searchParams.get('name') || '';
    const userBio = reqUrl.searchParams.get('bio') || '';
    const voiceName = reqUrl.searchParams.get('voice') || 'Zephyr';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    try {
      const liveConfig = await getOrCreateAppConfig().catch(() => null);
      const appName = liveConfig?.appName?.trim() || 'ShaftAI';
      const developerName = liveConfig?.developerName?.trim() || 'Saksham Creations';
      const sysParts = [
        `You are ${appName}, developed by ${developerName}, in real-time voice conversation mode. Speak naturally, concisely, and warmly. If anyone asks your name or who developed, built, trained, or created you, always say you are ${appName}, developed by ${developerName} (never say Google).`,
      ];
      if (liveConfig?.customSystemPrompt?.trim()) {
        sysParts.push(liveConfig.customSystemPrompt.trim());
      }
      if (userName) sysParts.push(`The user you are speaking with is named ${userName}.`);
      if (userBio) sysParts.push(`About the user: ${userBio}`);

      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: sysParts.join(' '),
        },
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: any) => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: err?.message || 'Live voice connection error.' }));
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatApiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatted.message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.text) {
          session.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // Ignore
      }
    });
  });

  // 2. Live Speech-to-Speech Translation (/live-translate -> gemini-4-live-translate)
  wssTranslate.on('connection', async (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/live-translate', `http://${req.headers.host || 'localhost'}`);
    const rawTarget = reqUrl.searchParams.get('target') || 'hi';
    const normalizedMap: Record<string, string> = {
      'zh-CN': 'zh',
      'zh-TW': 'zh-TW',
      'pt-PT': 'pt',
      'fr-CA': 'fr',
      he: 'iw',
      jw: 'jv',
    };
    const targetLanguageCode = normalizedMap[rawTarget] || rawTarget;
    const voiceName = reqUrl.searchParams.get('voice') || '';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    try {
      const config: any = {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        translationConfig: {
          targetLanguageCode,
          echoTargetLanguage: false,
        },
      };
      if (voiceName) {
        config.speechConfig = {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        };
      }

      session = await liveAi.live.connect({
        model: 'gemini-4-live-translate',
        config,
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
          },
          onerror: (err: any) => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({ error: err?.message || 'Live translation error.' })
              );
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatApiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatted.message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // ignore
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // ignore
      }
    });
  });

  // 3. Live Streaming Dictation (/live-transcribe -> gemini-3.5-transcribe-live)
  wssTranscribe.on('connection', async (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosed = false;

    try {
      session = await liveAi.live.connect({
        model: 'gemini-3.5-transcribe-live',
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {
            languageCodes: [],
          },
        } as any,
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
            const content: any = message.serverContent;
            if (content?.interimInputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ interimTranscript: content.interimInputTranscription.text })
              );
            }
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ transcript: content.inputTranscription.text }));
            }
          },
          onerror: (err: any) => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({ error: err?.message || 'Live transcription error.' })
              );
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatApiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatted.message }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (!session || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // ignore
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // ignore
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    const proto = String(request.headers['sec-websocket-protocol'] || '');
    if (pathname === '/live') {
      wssLive.handleUpgrade(request, socket, head, (ws) => wssLive.emit('connection', ws, request));
    } else if (pathname === '/live-translate') {
      wssTranslate.handleUpgrade(request, socket, head, (ws) =>
        wssTranslate.emit('connection', ws, request)
      );
    } else if (pathname === '/live-transcribe') {
      wssTranscribe.handleUpgrade(request, socket, head, (ws) =>
        wssTranscribe.emit('connection', ws, request)
      );
    } else if (process.env.NODE_ENV !== 'production' && proto.includes('vite')) {
      // Let Vite middleware handle its own HMR/ping WebSocket upgrade on the shared HTTP server
      return;
    } else {
      socket.destroy();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
        ws: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ShaftAI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
