import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);

export interface TranscriptSegment {
  start_seconds: number;
  end_seconds: number;
  text: string;
}

export interface YouTubeBenchmark {
  title: string;
  views: number;
  channel: string;
}

export interface MultimodalSeoResult {
  primary_title: string;
  alt_titles: string[];
  description: string;
  hashtags: string[];
  keywords: string[];
  provider: string;
  groundedIn: {
    source: 'video_multimodal' | 'video_transcript';
    segmentCount: number;
    wordCount: number;
    framesAnalyzed: number;
    visualSummary: string | null;
    youtubeBenchmarks: YouTubeBenchmark[];
    videoFileName: string | null;
    durationSeconds: number;
    transcribedOnDemand: boolean;
    detectedTopics: string[];
  };
}

const STOPWORDS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'has', 'had', 'were', 'was', 'are', 'is', 'be', 'been', 'being',
  'for', 'not', 'but', 'what', 'when', 'where', 'who', 'why', 'how', 'which', 'their', 'them', 'they', 'there', 'here',
  'you', 'your', 'yours', 'yourself', 'we', 'our', 'ours', 'us', 'me', 'my', 'mine', 'his', 'her', 'hers', 'its',
  'about', 'into', 'over', 'under', 'after', 'before', 'between', 'through', 'during', 'above', 'below', 'then', 'than',
  'just', 'like', 'really', 'very', 'actually', 'basically', 'literally', 'probably', 'maybe', 'kind', 'sort', 'stuff',
  'thing', 'things', 'something', 'anything', 'everything', 'nothing', 'someone', 'everyone', 'people', 'person', 'guys',
  'going', 'gonna', 'wanna', 'gotta', 'want', 'need', 'know', 'think', 'thought', 'feel', 'make', 'made', 'take', 'took',
  'come', 'came', 'look', 'looking', 'give', 'gave', 'getting', 'gets', 'got', 'get', 'say', 'said', 'saying', 'tell',
  'told', 'talk', 'talking', 'mean', 'means', 'yeah', 'yes', 'okay', 'well', 'right', 'now', 'still', 'also', 'even',
  'more', 'most', 'some', 'many', 'much', 'only', 'other', 'another', 'such', 'same', 'good', 'great', 'best', 'nice',
  'first', 'last', 'next', 'back', 'down', 'out', 'off', 'away', 'around', 'because', 'since', 'while', 'though', 'would',
  'could', 'should', 'will', 'one', 'two', 'three', 'four', 'five', 'time', 'times', 'day', 'days', 'way', 'ways', 'lot',
  'lots', 'bit', 'little', 'big', 'new', 'old', 'own', 'every', 'all', 'any', 'can', 'did', 'does', 'doing', 'done', 'let',
  'lets', 'see', 'seen', 'saw', 'put', 'set', 'use', 'used', 'using', 'once', 'each', 'both', 'else', 'long', 'term',
  'video', 'today', 'point', 'part', 'area', 'sense', 'state', 'number', 'place', 'instead', 'without', 'within', 'across',
  'im', 'ive', 'ill', 'id', 'youre', 'youve', 'youll', 'youd', 'were', 'weve', 'well', 'theyre', 'theyve', 'hes', 'shes',
  'thats', 'theres', 'heres', 'whats', 'whos', 'cant', 'dont', 'doesnt', 'didnt', 'wont', 'isnt', 'arent', 'wasnt', 'werent',
  'couldnt', 'wouldnt', 'shouldnt', 'havent', 'hasnt', 'hadnt', 'thank', 'thanks', 'hello', 'hey', 'bro', 'man', 'meet',
  'wait', 'hold', 'honestly', 'pretty', 'super', 'crazy', 'insane', 'wow', 'whoa', 'ooh', 'cool', 'amazing', 'awesome', 'welcome',
]);

export function fmtChapterTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function fmtViews(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M views`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}K views`;
  return `${v} views`;
}

function normalizeWord(raw: string): string {
  return raw.toLowerCase().replace(/['’]/g, '');
}

function titleCasePhrase(s: string): string {
  const minor = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'to', 'for', 'at', 'by', 'with', 'as', 'vs']);
  return s
    .trim()
    .split(/\s+/)
    .map((w, idx) => {
      const clean = w.toLowerCase();
      if (idx > 0 && minor.has(clean)) return clean;
      if (w.length <= 4 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

function cleanSpokenText(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Locate the local llama-mtmd-cli binary and vision-language GGUF + mmproj weights.
 */
export function findLocalVisionModel(): { bin: string; model: string; mmproj: string } | null {
  const binCandidates = ['/opt/homebrew/bin/llama-mtmd-cli', '/usr/local/bin/llama-mtmd-cli', 'llama-mtmd-cli'];
  let bin = '';
  for (const c of binCandidates) {
    if (c === 'llama-mtmd-cli' || fs.existsSync(c)) {
      bin = c;
      break;
    }
  }
  if (!bin) return null;

  const modelDir = path.join(os.homedir(), '.bangon-postprod-runtime', 'models');
  const pairs = [
    {
      model: path.join(modelDir, 'Qwen2.5-VL-7B-Instruct-Q4_K_M.gguf'),
      mmproj: path.join(modelDir, 'mmproj-Qwen2.5-VL-7B-Instruct-Q8_0.gguf'),
    },
    {
      model: path.join(modelDir, 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf'),
      mmproj: path.join(modelDir, 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf'),
    },
  ];
  for (const p of pairs) {
    if (fs.existsSync(p.model) && fs.existsSync(p.mmproj) && fs.statSync(p.model).size > 500_000_000) {
      return { bin, model: p.model, mmproj: p.mmproj };
    }
  }
  return null;
}

/**
 * Extract 8 evenly distributed visual keyframes spanning the video's entire story arc
 * so the multimodal vision model literally watches the video (scenes, locations, faces, text on screen).
 */
export async function extractVideoKeyframes(
  absPath: string,
  durationSeconds: number,
  tmpDir: string,
  frameCount = 8
): Promise<Array<{ path: string; timeSec: number; timeLabel: string }>> {
  if (!absPath || !fs.existsSync(absPath)) return [];
  const dur = Math.max(4, durationSeconds || 30);
  const ratios =
    frameCount === 8
      ? [0.02, 0.09, 0.21, 0.35, 0.50, 0.66, 0.81, 0.93]
      : Array.from({ length: frameCount }, (_, i) => (i + 0.5) / frameCount);

  const frames: Array<{ path: string; timeSec: number; timeLabel: string }> = [];
  for (let i = 0; i < ratios.length; i++) {
    const t = Number(Math.max(0.5, Math.min(dur - 0.5, dur * ratios[i])).toFixed(2));
    const outPath = path.join(tmpDir, `frame_${String(i + 1).padStart(2, '0')}.jpg`);
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(t), '-i', absPath, '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4', outPath],
        { timeout: 15000 }
      );
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1500) {
        frames.push({ path: outPath, timeSec: t, timeLabel: fmtChapterTime(t) });
      }
    } catch {
      // Skip individual frame seek failure gracefully
    }
  }
  return frames;
}

/**
 * Extract high-signal clean topic terms (strictly filtering out contractions like "I'm", "it's", "don't")
 * used to run live YouTube competitor research and as grounding tags.
 */
export function extractCleanTopicsFromTranscript(segments: TranscriptSegment[]): {
  wordCount: number;
  topics: string[];
  searchQueries: string[];
  openingText: string;
} {
  const cleaned = segments.map((s) => ({ ...s, clean: cleanSpokenText(s.text) })).filter((s) => s.clean.length >= 3);
  const fullText = cleaned.map((s) => s.clean).join(' ');
  const tokens = fullText.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || [];

  const openingText = cleaned
    .filter((s) => s.start_seconds <= 120)
    .map((s) => s.clean)
    .join(' ')
    .slice(0, 1800);

  const wordFreq = new Map<string, { score: number; count: number; display: string; proper: boolean }>();
  const phraseFreq = new Map<string, { score: number; count: number; display: string }>();

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i].replace(/^['’-]+|['’-]+$/g, '');
    // Reject contractions (I'm, don't, you're, etc.) from topic terms!
    if (/['’]/.test(raw)) continue;
    const norm = normalizeWord(raw);
    if (norm.length < 3 || STOPWORDS.has(norm)) continue;

    const isProper = /^[A-Z][a-z]{2,}/.test(raw) || (/^[A-Z]{2,5}$/.test(raw) && raw !== 'THE');
    const inOpening = openingText.toLowerCase().includes(norm);
    const prev = wordFreq.get(norm) || { score: 0, count: 0, display: isProper ? raw : norm, proper: isProper };
    prev.count += 1;
    prev.score += (isProper ? 2.4 : 1.0) + (inOpening ? 1.5 : 0);
    if (isProper) {
      prev.proper = true;
      prev.display = raw;
    }
    wordFreq.set(norm, prev);

    if (i + 1 < tokens.length) {
      const raw2 = tokens[i + 1].replace(/^['’-]+|['’-]+$/g, '');
      if (/['’]/.test(raw2)) continue;
      const norm2 = normalizeWord(raw2);
      if (norm2.length >= 3 && norm2 !== norm && !STOPWORDS.has(norm2)) {
        const key = `${norm} ${norm2}`;
        const pPrev = phraseFreq.get(key) || { score: 0, count: 0, display: `${raw} ${raw2}` };
        pPrev.count += 1;
        const bothProper = /^[A-Z]/.test(raw) && /^[A-Z]/.test(raw2);
        pPrev.score += bothProper ? 3.8 : 2.2;
        phraseFreq.set(key, pPrev);
      }
    }
  }

  const properNouns = [...wordFreq.values()]
    .filter((w) => w.proper && w.count >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((w) => titleCasePhrase(w.display));

  const topPhrases = [...phraseFreq.values()]
    .filter((p) => p.count >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((p) => titleCasePhrase(p.display));

  const topSingle = [...wordFreq.values()]
    .filter((w) => w.count >= 2 || tokens.length < 80)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((w) => titleCasePhrase(w.display));

  const topics = Array.from(new Set([...properNouns, ...topPhrases, ...topSingle])).slice(0, 8);

  // Build 2 targeted YouTube search queries from the highest-signal entities/topics
  const searchQueries: string[] = [];
  if (properNouns.length >= 2) {
    searchQueries.push(`${properNouns[0]} ${properNouns[1]}`);
  }
  if (topics.length >= 2) {
    const q2 = `${topics[0]} ${topics[1]}`;
    if (!searchQueries.includes(q2)) searchQueries.push(q2);
  }
  if (searchQueries.length === 0 && topics[0]) {
    searchQueries.push(topics[0]);
  }

  return { wordCount: tokens.length, topics, searchQueries: searchQueries.slice(0, 2), openingText };
}

/**
 * Live YouTube packaging research via yt-dlp (ZERO API key required!):
 * Fetches real top-performing competitor titles & view counts in this video's niche
 * so the multimodal LLM learns what genuinely earns millions of clicks on YouTube.
 */
export async function researchYouTubeBenchmarks(queries: string[], uploadedFileName?: string | null): Promise<YouTubeBenchmark[]> {
  if (process.env.NODE_TEST_CONTEXT || queries.length === 0) return [];

  const ytDlpCandidates = ['/opt/homebrew/bin/yt-dlp', '/usr/local/bin/yt-dlp', 'yt-dlp'];
  const ytBin = ytDlpCandidates.find((c) => c === 'yt-dlp' || fs.existsSync(c));
  if (!ytBin) return [];

  const fileSlug = (uploadedFileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase();

  const seen = new Set<string>();
  const results: YouTubeBenchmark[] = [];

  for (const q of queries.slice(0, 2)) {
    try {
      const { stdout } = await execFileAsync(
        ytBin,
        ['--flat-playlist', '--dump-json', '--no-warnings', `ytsearch8:${q}`],
        { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }
      );
      for (const line of stdout.split('\n')) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line) as { title?: string; view_count?: number; channel?: string; uploader?: string };
          const title = String(item.title || '').trim();
          const views = Number(item.view_count || 0);
          if (!title || title.length < 12 || views < 5000) continue;
          // Exclude exact title match to the uploaded filename so the AI creates genuine original packaging, not a raw copy!
          const titleNorm = title.replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
          if (fileSlug.length >= 12 && (titleNorm.includes(fileSlug) || fileSlug.includes(titleNorm))) {
            continue;
          }
          if (seen.has(titleNorm)) continue;
          seen.add(titleNorm);
          results.push({
            title,
            views,
            channel: String(item.channel || item.uploader || '').trim(),
          });
        } catch {
          // skip malformed line
        }
      }
    } catch {
      // Network/yt-dlp timeout is non-fatal
    }
  }

  return results.sort((a, b) => b.views - a.views).slice(0, 8);
}

/**
 * Build a balanced narrative digest of the full spoken transcript:
 * full opening hook + 7 evenly spaced story checkpoints + closing payoff.
 */
function buildTranscriptDigest(segments: TranscriptSegment[], durationSeconds: number): string {
  const cleaned = segments.map((s) => ({ ...s, clean: cleanSpokenText(s.text) })).filter((s) => s.clean.length >= 3);
  if (cleaned.length === 0) return '';
  const effDur = Math.max(durationSeconds || 0, cleaned[cleaned.length - 1].end_seconds || 1);

  const lines: string[] = [];

  // 1. Opening hook (first 95 seconds — usually contains the creator's exact premise & hook!)
  const opening = cleaned.filter((s) => s.start_seconds <= 95);
  lines.push('--- OPENING HOOK (00:00 – 01:35) ---');
  lines.push(
    opening
      .map((s) => `[${fmtChapterTime(s.start_seconds)}] ${s.clean}`)
      .join(' ')
      .slice(0, 1700)
  );

  // 2. Evenly spaced story beats across the rest of the video
  if (effDur > 110) {
    lines.push('\n--- KEY STORY BEATS ACROSS FULL VIDEO ---');
    const checkpoints = 7;
    const step = (effDur - 95) / checkpoints;
    for (let i = 0; i < checkpoints; i++) {
      const tStart = 95 + i * step;
      const tEnd = Math.min(effDur, tStart + Math.min(45, step * 0.75));
      const slice = cleaned.filter((s) => s.start_seconds >= tStart && s.start_seconds <= tEnd);
      if (slice.length === 0) continue;
      const snippet = slice
        .map((s) => s.clean)
        .join(' ')
        .slice(0, 380);
      lines.push(`[${fmtChapterTime(slice[0].start_seconds)}] ${snippet}`);
    }
  }

  return lines.join('\n').slice(0, 6200);
}

const SEO_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'visual_summary',
    'primary_title',
    'alt_titles',
    'description_intro',
    'key_takeaways',
    'chapters',
    'hashtags',
    'keywords',
  ],
  properties: {
    visual_summary: { type: 'string' },
    primary_title: { type: 'string' },
    alt_titles: {
      type: 'array',
      items: { type: 'string' },
      minItems: 3,
      maxItems: 3,
    },
    description_intro: { type: 'string' },
    key_takeaways: {
      type: 'array',
      items: { type: 'string' },
      minItems: 3,
      maxItems: 4,
    },
    chapters: {
      type: 'array',
      minItems: 4,
      maxItems: 7,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['time', 'title'],
        properties: {
          time: { type: 'string' },
          title: { type: 'string' },
        },
      },
    },
    hashtags: {
      type: 'array',
      items: { type: 'string' },
      minItems: 5,
      maxItems: 8,
    },
    keywords: {
      type: 'array',
      items: { type: 'string' },
      minItems: 8,
      maxItems: 12,
    },
  },
};

interface LlmSeoJson {
  visual_summary: string;
  primary_title: string;
  alt_titles: string[];
  description_intro: string;
  key_takeaways: string[];
  chapters: Array<{ time: string; title: string }>;
  hashtags: string[];
  keywords: string[];
}

function parseLlmJsonOutput(rawOutput: string): LlmSeoJson | null {
  const trimmed = rawOutput.trim();
  const tryParse = (candidate: string): Partial<LlmSeoJson> | null => {
    try {
      return JSON.parse(candidate) as Partial<LlmSeoJson>;
    } catch {
      return null;
    }
  };

  let parsed: Partial<LlmSeoJson> | null = null;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start !== -1 && end > start) {
    parsed = tryParse(trimmed.slice(start, end + 1));
  }
  if (!parsed && start !== -1) {
    // Fallback: locate the first balanced JSON object inside stdout
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < trimmed.length; i++) {
      const ch = trimmed[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') {
        inStr = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          parsed = tryParse(trimmed.slice(start, i + 1));
          if (parsed) break;
        }
      }
    }
  }
  if (!parsed || !parsed.primary_title || !parsed.description_intro) return null;
  const chapters = Array.isArray(parsed.chapters)
    ? parsed.chapters
        .map((c) => ({ time: String(c?.time || '').trim(), title: String(c?.title || '').trim() }))
        .filter((c) => /^\d{1,2}:\d{2}(:\d{2})?$/.test(c.time) && c.title.length >= 3)
        .slice(0, 7)
    : [];
  // YouTube requires the first chapter to start at 00:00 for timeline chapters to activate
  if (chapters.length > 0 && chapters[0].time !== '00:00' && chapters[0].time !== '0:00') {
    chapters[0].time = '00:00';
  }
  return {
    visual_summary: String(parsed.visual_summary || '').trim(),
    primary_title: String(parsed.primary_title).replace(/^\d+[.)]\s*/, '').replace(/^["']|["']$/g, '').trim(),
    alt_titles: Array.isArray(parsed.alt_titles)
      ? parsed.alt_titles
          .map((s) => String(s).replace(/^\d+[.)]\s*/, '').replace(/^["']|["']$/g, '').trim())
          .filter(Boolean)
          .slice(0, 3)
      : [],
    description_intro: String(parsed.description_intro).trim(),
    key_takeaways: Array.isArray(parsed.key_takeaways) ? parsed.key_takeaways.map((s) => String(s).trim()).filter(Boolean).slice(0, 4) : [],
    chapters,
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .map((h) => {
            const clean = String(h).trim().replace(/\s+/g, '');
            return clean.startsWith('#') ? clean : `#${clean}`;
          })
          .filter((h) => h.length >= 3)
          .slice(0, 8)
      : [],
    keywords: Array.isArray(parsed.keywords)
      ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 12)
      : [],
  };
}

function assembleYouTubeDescription(parsed: LlmSeoJson, showTitle: string, showMatchesVideo: boolean): string {
  const takeaways = parsed.key_takeaways.length
    ? ['In this video:', ...parsed.key_takeaways.map((t) => `• ${t}`)]
    : [];

  const chapters = parsed.chapters.length
    ? ['Chapters:', ...parsed.chapters.map((c) => `${c.time} ${c.title}`)]
    : [];

  return [
    parsed.description_intro,
    '',
    ...takeaways,
    ...(takeaways.length ? [''] : []),
    ...chapters,
    ...(chapters.length ? [''] : []),
    showMatchesVideo
      ? `Subscribe to Bang On Entertainment for more episodes of ${showTitle}.`
      : `Subscribe to Bang On Entertainment for more videos.`,
    parsed.hashtags.join(' '),
  ].join('\n');
}

/**
 * Full Multimodal Video-Watching + Live YouTube Research SEO Pipeline:
 *  1. Extracts 8 visual keyframes across the video with FFmpeg.
 *  2. Researches top million-view YouTube titles in this exact niche via yt-dlp.
 *  3. Feeds BOTH the video frames AND the full transcript digest AND the YouTube benchmarks
 *     into local Qwen2.5-VL-7B-Instruct (llama-mtmd-cli on Apple M4 Metal GPU) with JSON-schema enforcement.
 */
export async function generateMultimodalVideoSeo(ctx: {
  absVideoPath: string | null;
  videoFileName: string | null;
  videoDurationSeconds: number;
  segments: TranscriptSegment[];
  transcribedOnDemand: boolean;
  showTitle: string;
  showShort: string;
  deliverableType: string;
}): Promise<MultimodalSeoResult | null> {
  const topicInfo = extractCleanTopicsFromTranscript(ctx.segments);
  const effectiveDur = Math.max(
    ctx.videoDurationSeconds || 0,
    ctx.segments.length > 0 ? ctx.segments[ctx.segments.length - 1].end_seconds : 0
  );

  // Strict rule: require real spoken content from the video itself (never fall back to episode title!)
  if (topicInfo.wordCount < 10 || ctx.segments.length === 0) {
    return null;
  }

  const transcriptDigest = buildTranscriptDigest(ctx.segments, effectiveDur);
  const fullLower = ctx.segments.map((s) => s.text).join(' ').toLowerCase();
  const showKeywords = (ctx.showTitle.toLowerCase().match(/[a-z]{4,}/g) || []).filter(
    (w) => !STOPWORDS.has(w) && !['correct', 'wrong', 'game', 'question', 'show', 'louder'].includes(w)
  );
  const showMatchesVideo = showKeywords.some((w) => fullLower.includes(w));

  // Step 1: Extract real video frames & run live YouTube research in parallel!
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bangon-vlm-seo-'));
  try {
    const visionModel = process.env.NODE_TEST_CONTEXT ? null : findLocalVisionModel();
    const [frames, youtubeBenchmarks] = await Promise.all([
      visionModel && ctx.absVideoPath ? extractVideoKeyframes(ctx.absVideoPath, effectiveDur, tmpDir, 8) : Promise.resolve([]),
      researchYouTubeBenchmarks(topicInfo.searchQueries, ctx.videoFileName),
    ]);

    const benchmarkSection =
      youtubeBenchmarks.length > 0
        ? [
            '--- LIVE TOP-PERFORMING YOUTUBE TITLES IN THIS NICHE (Study their hook psychology & punchiness — DO NOT copy verbatim) ---',
            ...youtubeBenchmarks.map((b) => `• "${b.title}" (${fmtViews(b.views)}${b.channel ? ` · ${b.channel}` : ''})`),
          ].join('\n')
        : '';

    const frameLegend =
      frames.length > 0
        ? `Attached are ${frames.length} real visual frames captured from this video at timestamps: ${frames.map((f) => f.timeLabel).join(', ')}. Look closely at what is happening visually (locations, people, landscapes, actions, emotions, text on screen).`
        : '';

    const systemPrompt = [
      'You are a top YouTube Packaging Strategist who writes million-view titles for creators like Yes Theory, Drew Binsky, Indigo Traveller, Beta Squad, and Paddy Galloway.',
      'Watch the attached video frames, read the spoken transcript, study the million-view YouTube benchmarks provided, and craft genuinely clickable, human, conversational YouTube SEO packaging.',
      'STRICT RULES:',
      '1. Ground EVERYTHING strictly in what is visually shown in the video frames and spoken in the transcript. NEVER invent facts.',
      '2. PRIMARY TITLE (MOST IMPORTANT): Write like a REAL human YouTuber, NOT a travel brochure or AI essay! Must be 36–62 characters, punchy, conversational, with clear human stakes or an unexpected contrast (e.g. "I Spent 48 Hours Inside...", "What They Don\'t Show You About...", "Why Everyone Was Wrong About...").',
      '   BANNED AI CLICHES IN TITLES & DESCRIPTION: NEVER use "Hidden Beauty", "Hidden Gems", "A Journey Through", "Cultural Riches", "Stark Reality", "Join us on", "Delve", "Tapestry", "Testament", "Vibrant Culture", "Full Breakdown", or numbered prefixes like "1.".',
      '3. ALT TITLES: Exactly 3 plain title strings (NO numbering like "1." or "2.") with 3 genuinely distinct viral YouTube angles: first-person story/challenge, shocking reality vs expectation, and punchy documentary hook — all under 64 characters.',
      '4. DESCRIPTION INTRO: 2 punchy, natural human sentences that hook the viewer immediately into the tension/story of this video.',
      '5. KEY TAKEAWAYS: 3–4 specific, concrete moments or scenes viewers will see (e.g. locations, turning points, interviews, surprises).',
      `6. CHAPTERS: 5–7 clean, scannable YouTube chapters starting at "00:00" and strictly under ${fmtChapterTime(effectiveDur)}. Every chapter title MUST be a tight 2–5 word label (e.g. "Arriving on Scene", "Inside the Market", "The Turning Point") — NEVER raw spoken dialogue.`,
      '7. HASHTAGS: 5–7 clean topic hashtags strictly about this video.',
      '8. KEYWORDS: 8–12 real multi-word YouTube search phrases viewers actually type for THIS exact topic — NOT generic single words like "Daily" or "Cultural".',
      '9. VISUAL SUMMARY: 1–2 concise sentences describing what you literally saw across the video frames.',
    ].join('\n');

    const userPrompt = [
      frameLegend,
      `Video duration: ${fmtChapterTime(effectiveDur)} (${Math.round(effectiveDur)} seconds).`,
      benchmarkSection,
      transcriptDigest,
      '\nReturn ONLY compact valid JSON matching the required schema (no markdown, no extra whitespace).',
    ]
      .filter(Boolean)
      .join('\n\n');

    // Step 2: Run Local Apple M4 Metal Vision-Language Model (Qwen2.5-VL-7B via ggml-org/llama.cpp llama-mtmd-cli!)
    if (visionModel) {
      const schemaPath = path.join(tmpDir, 'schema.json');
      const promptPath = path.join(tmpDir, 'prompt.txt');
      fs.writeFileSync(schemaPath, JSON.stringify(SEO_JSON_SCHEMA), 'utf8');
      fs.writeFileSync(promptPath, userPrompt, 'utf8');

      const args = [
        '-m', visionModel.model,
        '--mmproj', visionModel.mmproj,
        '-ngl', '99',
        '-c', '8192',
        '-n', '1800',
        '--temp', '0.45',
        '--top-p', '0.9',
        '--repeat-penalty', '1.12',
        '--image-max-tokens', '256',
        '-sys', systemPrompt,
        '-jf', schemaPath,
        '-f', promptPath,
      ];
      if (frames.length > 0) {
        args.push('--image', frames.map((f) => f.path).join(','));
      }

      try {
        const { stdout } = await execFileAsync(visionModel.bin, args, {
          timeout: 240_000,
          maxBuffer: 8 * 1024 * 1024,
        });
        const parsed = parseLlmJsonOutput(stdout);
        if (!parsed) {
          console.error(
            `[videoSeo] Failed to parse Qwen2.5-VL JSON output (len=${stdout.length}): head=${JSON.stringify(stdout.slice(0, 350))} tail=${JSON.stringify(stdout.slice(-350))}`
          );
        }
        if (parsed) {
          return {
            primary_title: parsed.primary_title,
            alt_titles: parsed.alt_titles,
            description: assembleYouTubeDescription(parsed, ctx.showTitle, showMatchesVideo),
            hashtags: parsed.hashtags,
            keywords: parsed.keywords,
            provider: `llama_mtmd:${path.basename(visionModel.model, '.gguf')}`,
            groundedIn: {
              source: frames.length > 0 ? 'video_multimodal' : 'video_transcript',
              segmentCount: ctx.segments.length,
              wordCount: topicInfo.wordCount,
              framesAnalyzed: frames.length,
              visualSummary: parsed.visual_summary || null,
              youtubeBenchmarks,
              videoFileName: ctx.videoFileName,
              durationSeconds: Math.round(effectiveDur),
              transcribedOnDemand: ctx.transcribedOnDemand,
              detectedTopics: topicInfo.topics.slice(0, 6),
            },
          };
        }
      } catch (err) {
        console.error('[videoSeo] Local Qwen2.5-VL generation failed:', err instanceof Error ? err.message : err);
      }
    }

    // Step 3: Optional configured OpenAI / OpenRouter / local_llama HTTP API
    try {
      if (config.aiProvider === 'local_llama') {
        const r = await fetch(`${config.llamaServerUrl}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.aiModel || 'local',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            response_format: { type: 'json_object' },
          }),
          signal: AbortSignal.timeout(45000),
        });
        if (r.ok) {
          const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const parsed = parseLlmJsonOutput(d.choices?.[0]?.message?.content || '');
          if (parsed) {
            return {
              primary_title: parsed.primary_title,
              alt_titles: parsed.alt_titles,
              description: assembleYouTubeDescription(parsed, ctx.showTitle, showMatchesVideo),
              hashtags: parsed.hashtags,
              keywords: parsed.keywords,
              provider: 'local_llama',
              groundedIn: {
                source: 'video_transcript',
                segmentCount: ctx.segments.length,
                wordCount: topicInfo.wordCount,
                framesAnalyzed: 0,
                visualSummary: parsed.visual_summary || null,
                youtubeBenchmarks,
                videoFileName: ctx.videoFileName,
                durationSeconds: Math.round(effectiveDur),
                transcribedOnDemand: ctx.transcribedOnDemand,
                detectedTopics: topicInfo.topics.slice(0, 6),
              },
            };
          }
        }
      } else if (config.aiApiKey && (config.aiProvider === 'openai' || config.aiProvider === 'openrouter')) {
        const url =
          config.aiProvider === 'openrouter'
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : 'https://api.openai.com/v1/chat/completions';
        const contentParts: Array<Record<string, unknown>> = [{ type: 'text', text: userPrompt }];
        for (const f of frames.slice(0, 6)) {
          const b64 = fs.readFileSync(f.path).toString('base64');
          contentParts.push({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } });
        }
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.aiApiKey}` },
          body: JSON.stringify({
            model: config.aiModel || (config.aiProvider === 'openrouter' ? 'openai/gpt-4o-mini' : 'gpt-4o-mini'),
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: frames.length > 0 ? contentParts : userPrompt },
            ],
            response_format: { type: 'json_object' },
          }),
          signal: AbortSignal.timeout(45000),
        });
        if (r.ok) {
          const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const parsed = parseLlmJsonOutput(d.choices?.[0]?.message?.content || '');
          if (parsed) {
            return {
              primary_title: parsed.primary_title,
              alt_titles: parsed.alt_titles,
              description: assembleYouTubeDescription(parsed, ctx.showTitle, showMatchesVideo),
              hashtags: parsed.hashtags,
              keywords: parsed.keywords,
              provider: config.aiProvider,
              groundedIn: {
                source: frames.length > 0 ? 'video_multimodal' : 'video_transcript',
                segmentCount: ctx.segments.length,
                wordCount: topicInfo.wordCount,
                framesAnalyzed: frames.length,
                visualSummary: parsed.visual_summary || null,
                youtubeBenchmarks,
                videoFileName: ctx.videoFileName,
                durationSeconds: Math.round(effectiveDur),
                transcribedOnDemand: ctx.transcribedOnDemand,
                detectedTopics: topicInfo.topics.slice(0, 6),
              },
            };
          }
        }
      }
    } catch {
      // fall through to clean deterministic fallback
    }

    // Step 4: Clean transcript-only fallback (used in offline automated tests or when no VLM is downloaded yet)
    const t1 = topicInfo.topics[0] || 'Inside the Story';
    const t2 = topicInfo.topics[1] || '';
    const t3 = topicInfo.topics[2] || '';
    const firstSentence = cleanSpokenText(ctx.segments[0]?.text || '');

    const primary_title = t2 ? `Inside ${t1}: What Nobody Shows About ${t2}` : `Inside ${t1}: The Real Story`;
    const alt_titles = [
      t2 ? `What Really Happens in ${t1} (${t2})` : `The Untold Side of ${t1}`,
      t2 && t3 ? `Exploring ${t1}, ${t2} & ${t3}` : `Why ${t1} Surprised Everyone`,
      `The Reality of ${t1} Up Close`,
    ];

    const hashtags = Array.from(
      new Set([
        ...topicInfo.topics.slice(0, 6).map((t) => `#${t.replace(/[^A-Za-z0-9]/g, '')}`).filter((h) => h.length >= 4),
        '#BangOn',
      ])
    ).slice(0, 8);

    const keywords = Array.from(
      new Set([
        ...topicInfo.topics.map((t) => t.toLowerCase()),
        ...(t2 ? [`${t1.toLowerCase()} ${t2.toLowerCase()}`] : []),
        'Bang On Entertainment',
      ])
    ).slice(0, 12);

    const chapters = [
      { time: '00:00', title: `Arriving at ${t1}` },
      ...(effectiveDur >= 60 ? [{ time: fmtChapterTime(effectiveDur * 0.35), title: t2 || 'Key Moments' }] : []),
      ...(effectiveDur >= 120 ? [{ time: fmtChapterTime(effectiveDur * 0.72), title: t3 || 'Final Reflections' }] : []),
    ];

    const parsedFallback: LlmSeoJson = {
      visual_summary: '',
      primary_title,
      alt_titles,
      description_intro: firstSentence || `An unfiltered look at ${t1}${t2 ? ` and ${t2}` : ''}.`,
      key_takeaways: ctx.segments
        .slice(0, 3)
        .map((s) => cleanSpokenText(s.text))
        .filter((s) => s.length >= 12),
      chapters,
      hashtags,
      keywords,
    };

    return {
      primary_title,
      alt_titles,
      description: assembleYouTubeDescription(parsedFallback, ctx.showTitle, showMatchesVideo),
      hashtags,
      keywords,
      provider: 'bangon_transcript_fallback',
      groundedIn: {
        source: 'video_transcript',
        segmentCount: ctx.segments.length,
        wordCount: topicInfo.wordCount,
        framesAnalyzed: 0,
        visualSummary: null,
        youtubeBenchmarks,
        videoFileName: ctx.videoFileName,
        durationSeconds: Math.round(effectiveDur),
        transcribedOnDemand: ctx.transcribedOnDemand,
        detectedTopics: topicInfo.topics.slice(0, 6),
      },
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
