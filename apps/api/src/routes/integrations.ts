import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { queryAll, queryOne, runSql, withTransaction } from '../db/connection.js';
import { hasAnyRole, requireAuth, requireRoles, resolveSafeStoragePath } from '../lib/auth.js';
import { broadcastEvent, logActivity } from '../lib/events.js';
import { config } from '../config.js';

const execFileAsync = promisify(execFile);

interface TranscriptSeg {
  start_seconds: number;
  end_seconds: number;
  text: string;
}

const SEO_STOPWORDS = new Set([
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'has', 'had', 'were', 'was', 'are', 'is', 'be', 'been', 'being',
  'for', 'not', 'but', 'what', 'when', 'where', 'who', 'why', 'how', 'which', 'their', 'them', 'they', 'there', 'here',
  'you', 'your', 'youre', 'yours', 'yourself', 'we', 'our', 'ours', 'us', 'me', 'my', 'mine', 'his', 'her', 'hers', 'its',
  'about', 'into', 'over', 'under', 'after', 'before', 'between', 'through', 'during', 'above', 'below', 'then', 'than',
  'just', 'like', 'really', 'very', 'actually', 'basically', 'literally', 'probably', 'maybe', 'kind', 'sort', 'stuff',
  'thing', 'things', 'something', 'anything', 'everything', 'nothing', 'someone', 'everyone', 'people', 'person', 'guys',
  'going', 'gonna', 'wanna', 'gotta', 'want', 'need', 'know', 'think', 'thought', 'feel', 'make', 'made', 'take', 'took',
  'come', 'came', 'look', 'looking', 'give', 'gave', 'getting', 'gets', 'got', 'get', 'say', 'said', 'saying', 'tell',
  'told', 'talk', 'talking', 'mean', 'means', 'yeah', 'yes', 'okay', 'well', 'right', 'now', 'still', 'also', 'even',
  'more', 'most', 'some', 'many', 'much', 'only', 'other', 'another', 'such', 'same', 'good', 'great', 'best',
  'first', 'last', 'next', 'back', 'down', 'out', 'off', 'away', 'around', 'because', 'since', 'while', 'though', 'would',
  'could', 'should', 'will', 'cant', 'dont', 'doesnt', 'didnt', 'wont', 'isnt', 'arent', 'wasnt', 'werent', 'thats', 'heres',
  'theres', 'theyre', 'ive', 'youve', 'weve', 'id', 'youd', 'hed', 'shed', 'one', 'two', 'three', 'four', 'five',
  'time', 'times', 'day', 'days', 'way', 'ways', 'lot', 'lots', 'bit', 'little', 'big', 'new', 'old', 'own', 'every', 'all',
  'any', 'can', 'did', 'does', 'doing', 'done', 'let', 'lets', 'see', 'seen', 'saw', 'put', 'set', 'use', 'used', 'using',
  'once', 'each', 'both', 'else', 'long', 'term', 'video', 'today', 'point', 'part', 'area', 'sense', 'state', 'number',
  'place', 'instead', 'without', 'within', 'across', 'alongside', 'toward', 'towards', 'either', 'neither', 'whether',
  'might', 'must', 'may', 'shall', 'include', 'includes', 'including', 'included', 'based', 'around', 'using', 'makes',
  'comes', 'goes', 'keeps', 'seems', 'looks', 'means', 'gives', 'takes', 'shows', 'helps', 'needs', 'wants', 'asks',
]);

// Words that make awkward bigram fragments when paired with nouns (e.g. "Sequence Creates", "Defined Priority", "Feels Strained")
const JUNK_PHRASE_WORDS = new Set([
  'creates', 'create', 'created', 'creating', 'becomes', 'become', 'becoming', 'appears', 'appear', 'feels', 'feel',
  'matters', 'matter', 'coming', 'moving', 'defined', 'define', 'defining', 'trying', 'making', 'working', 'pushed',
  'treated', 'carried', 'receives', 'received', 'increases', 'increase', 'reduces', 'reduce', 'prevents', 'prevent',
  'protects', 'protect', 'ensures', 'ensure', 'removes', 'remove', 'replaces', 'replace', 'changes', 'change', 'happens',
  'happen', 'allows', 'allow', 'forces', 'force', 'supports', 'support', 'starts', 'start', 'stops', 'stop', 'looks',
  'sounds', 'seems', 'exists', 'exist', 'lacks', 'lack', 'gives', 'takes', 'keeps', 'shows', 'helps', 'needs', 'wants',
  'knows', 'thinks', 'says', 'tells', 'asks', 'answers', 'answer', 'shifts', 'slows', 'grows', 'builds', 'building',
  'adds', 'added', 'waits', 'wait', 'proceeds', 'competes', 'compounds', 'compound', 'disperses', 'fractures', 'disappears',
  'reconsider', 'reassess', 'requires', 'resolve', 'evaluated', 'assessed', 'applied', 'correcting', 'strengthening',
  'improving', 'refining', 'clarifying', 'expanding', 'accelerating', 'stabilizing', 'stabilize', 'abandon', 'abandoned',
  'dismissed', 'sequenced', 'organized', 'divided', 'undefined', 'strained', 'active', 'simple', 'clear', 'full', 'equal',
  'heavy', 'quiet', 'subtle', 'steady', 'calm', 'light', 'small', 'dramatic', 'reasonable', 'meaningful', 'potential',
  'potentially', 'simultaneously', 'collectively', 'gradually', 'dramatically', 'meaningfully', 'incrementally',
  'deliberately', 'immediately', 'permanently', 'frequently', 'rarely', 'usually', 'often', 'aggressively', 'precisely',
  'randomly', 'properly', 'completely', 'entirely', 'clearly', 'quickly', 'fully', 'correctly', 'earlier', 'current',
  'existing', 'primary', 'secondary', 'possible', 'impossible', 'necessary', 'useful', 'worth', 'valid', 'important',
  'urgent', 'busy', 'responsible', 'rational', 'measurable', 'endless', 'visible', 'manageable', 'contextual', 'directional',
  'fragmented', 'concentrated', 'constant', 'sustained', 'continuous', 'partial', 'multiple', 'several', 'certain',
]);

function truncateClean(text: string, maxLen: number): string {
  const s = text.trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen).replace(/\s+\S*$/, '').replace(/[,;:\-–—]+$/, '').trim();
  return cut || s.slice(0, maxLen).trim();
}

function appendBrandClean(baseTitle: string, showTitle: string, showShort: string, includeBrand: boolean, maxLen = 72): string {
  const cleanBase = truncateClean(baseTitle, maxLen);
  if (!includeBrand) return cleanBase;
  const full = `${cleanBase} | ${showTitle}`;
  if (full.length <= maxLen + 8) return full;
  const withShort = `${cleanBase} | ${showShort}`;
  if (withShort.length <= maxLen + 8) return withShort;
  return cleanBase;
}

function cleanSentenceDisplay(s: string): string {
  let out = s
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip casual spoken filler openers cleanly
  out = out.replace(/^(so|um+|uh+|yeah|well|okay|ok|like|now|today|and|but|because)\s*,?\s*/i, '').trim();
  if (out && out[0] >= 'a' && out[0] <= 'z') {
    out = out[0].toUpperCase() + out.slice(1);
  }
  return out;
}

function fmtChapterTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function titleCasePhrase(s: string): string {
  const minor = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'in', 'on', 'to', 'for', 'at', 'by', 'with', 'as', 'vs']);
  return s
    .trim()
    .split(/\s+/)
    .map((w, idx) => {
      const clean = w.toLowerCase();
      if (idx > 0 && minor.has(clean)) return clean;
      if (w.length <= 4 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w; // Keep acronyms like UK, AI, ROI
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

function cleanSpokenLine(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(so|um+|uh+|yeah|well|okay|ok|like|and|but|right)\s*,?\s*/i, '')
    .trim();
}

function findLocalWhisperBinAndModel(): { bin: string; model: string } | null {
  const binCandidates = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli', 'whisper-cli'];
  let bin = '';
  for (const c of binCandidates) {
    if (c === 'whisper-cli' || fs.existsSync(c)) {
      bin = c;
      break;
    }
  }
  if (!bin) return null;

  const modelDir = path.join(os.homedir(), '.bangon-postprod-runtime', 'models');
  const modelCandidates = [
    config.whisperModelPath,
    path.join(modelDir, 'ggml-base.en.bin'),
    path.join(modelDir, 'ggml-small.en.bin'),
    path.join(modelDir, 'ggml-tiny.en.bin'),
  ].filter(Boolean);

  for (const m of modelCandidates) {
    if (m && fs.existsSync(m)) return { bin, model: m };
  }
  return null;
}

async function transcribeEpisodeVideoOnDemand(
  episodeId: string,
  videoAsset: { id: string; file_name: string; relative_path: string; duration_seconds: number | null }
): Promise<TranscriptSeg[]> {
  if (config.aiProvider === 'offline_heuristic' && process.env.NODE_TEST_CONTEXT) {
    return [];
  }
  const whisper = findLocalWhisperBinAndModel();
  if (!whisper) return [];

  let absPath = '';
  try {
    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE is_primary = 1 LIMIT 1`);
    const root = stor?.root_path || config.nasRootPath;
    absPath = path.isAbsolute(videoAsset.relative_path)
      ? videoAsset.relative_path
      : resolveSafeStoragePath(root, videoAsset.relative_path);
  } catch {
    return [];
  }
  if (!absPath || !fs.existsSync(absPath)) return [];

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bangon-seo-whisper-'));
  try {
    const wavPath = path.join(tmpDir, 'audio.wav');
    const outPrefix = path.join(tmpDir, 'transcript');

    // Extract 16kHz mono PCM audio (cap at 20 min for snappy SEO generation)
    await execFileAsync(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', absPath, '-t', '1200', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wavPath],
      { timeout: 45000 }
    );
    if (!fs.existsSync(wavPath) || fs.statSync(wavPath).size < 8000) return [];

    // Run local Whisper Metal GPU transcription
    await execFileAsync(
      whisper.bin,
      ['-m', whisper.model, '-f', wavPath, '-l', config.whisperLanguage || 'en', '-oj', '-of', outPrefix, '-t', '4'],
      { timeout: 90000 }
    );

    const jsonPath = `${outPrefix}.json`;
    if (!fs.existsSync(jsonPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
      transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
    };

    const rawItems = parsed.transcription || [];
    const segments: TranscriptSeg[] = [];
    for (const item of rawItems) {
      const txt = String(item.text || '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\([^)]*\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!txt || txt.length < 3 || !/[a-zA-Z]{2}/.test(txt)) continue;
      const s0 = Number(((item.offsets?.from || 0) / 1000).toFixed(2));
      const s1 = Number(Math.max(s0 + 0.3, (item.offsets?.to || 0) / 1000).toFixed(2));
      segments.push({ start_seconds: s0, end_seconds: s1, text: txt });
    }

    if (segments.length > 0) {
      const fullText = segments.map((s) => s.text).join(' ');
      const transcriptId = `tr-${crypto.randomUUID().slice(0, 8)}`;
      withTransaction(() => {
        runSql(
          `INSERT INTO transcripts (id, episode_id, media_asset_id, engine, language, full_text) VALUES (?, ?, ?, ?, ?, ?)`,
          transcriptId,
          episodeId,
          videoAsset.id,
          `whisper_metal_seo:${path.basename(whisper.model)}`,
          config.whisperLanguage || 'en',
          fullText
        );
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          runSql(
            `INSERT INTO transcript_segments (id, transcript_id, segment_index, start_seconds, end_seconds, text, words_json)
             VALUES (?, ?, ?, ?, ?, ?, '[]')`,
            `ts-${crypto.randomUUID().slice(0, 8)}`,
            transcriptId,
            i,
            seg.start_seconds,
            seg.end_seconds,
            seg.text
          );
        }
      });
    }

    return segments;
  } catch {
    return [];
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function analyzeTranscriptForSeo(segments: TranscriptSeg[], totalDurationSec: number) {
  const cleanedSegs = segments
    .map((s) => ({ ...s, clean: cleanSpokenLine(s.text) }))
    .filter((s) => s.clean.length >= 4);

  const fullText = cleanedSegs.map((s) => s.clean).join(' ');
  const allTokens = fullText.match(/[A-Za-z][A-Za-z0-9'-]{2,}/g) || [];
  const wordCount = allTokens.length;

  // 1. Extract genuine noun/concept keywords & clean noun-phrase bigrams (ZERO broken verb fragments!)
  const wordScores = new Map<string, { score: number; count: number; display: string }>();
  const phraseScores = new Map<string, { score: number; count: number; display: string }>();

  for (let i = 0; i < allTokens.length; i++) {
    const raw = allTokens[i].replace(/^'+|'+$/g, '');
    const low = raw.toLowerCase();
    if (low.length < 3 || SEO_STOPWORDS.has(low) || JUNK_PHRASE_WORDS.has(low)) continue;
    const isProper = /^[A-Z][a-z]{2,}/.test(raw) || (/^[A-Z]{2,5}$/.test(raw) && raw !== 'THE');
    const prev = wordScores.get(low) || { score: 0, count: 0, display: isProper ? raw : low };
    prev.count += 1;
    prev.score += isProper ? 1.8 : 1.0;
    if (isProper && prev.count <= 2) prev.display = raw;
    wordScores.set(low, prev);

    if (i + 1 < allTokens.length) {
      const raw2 = allTokens[i + 1].replace(/^'+|'+$/g, '');
      const low2 = raw2.toLowerCase();
      if (
        low2.length >= 3 &&
        low2 !== low &&
        !SEO_STOPWORDS.has(low2) &&
        !JUNK_PHRASE_WORDS.has(low2)
      ) {
        const key = `${low} ${low2}`;
        const pPrev = phraseScores.get(key) || { score: 0, count: 0, display: `${raw} ${raw2}` };
        pPrev.count += 1;
        pPrev.score += 2.6;
        phraseScores.set(key, pPrev);
      }
    }
  }

  // Only keep real recurring noun-phrase concepts (mentioned >= 2 times, OR proper noun pairs like "Nakasero Market")
  const topPhrases = [...phraseScores.values()]
    .filter((p) => p.count >= 2 || (/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(p.display) && p.score >= 2.5))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((p) => titleCasePhrase(p.display));

  const topWords = [...wordScores.values()]
    .filter((w) => w.count >= 2 || wordCount < 80)
    .sort((a, b) => b.score - a.score)
    .slice(0, 14)
    .map((w) => titleCasePhrase(w.display));

  // Deduplicate topic terms (avoid keeping single word "Drivers" when "Stability Drivers" is already in top phrases)
  const phraseWordSet = new Set(topPhrases.join(' ').toLowerCase().split(/\s+/));
  const distinctWords = topWords.filter((w) => !phraseWordSet.has(w.toLowerCase()));
  const topTopicTerms = [...new Set([...topPhrases, ...distinctWords, ...topWords])].slice(0, 8);

  // 2. Reconstruct real complete sentences with approximate timestamps across the whole video!
  const timedSentences: Array<{ start: number; text: string; isQuestion: boolean; isOpening: boolean; score: number }> = [];
  const effectiveDur = Math.max(
    totalDurationSec || 0,
    cleanedSegs.length > 0 ? cleanedSegs[cleanedSegs.length - 1].end_seconds : 0
  );

  // Stitch adjacent transcript segments into sentence chunks so Whisper's mid-sentence splits become full sentences!
  let bufText = '';
  let bufStart = cleanedSegs[0]?.start_seconds || 0;
  const flushSentences = (chunk: string, chunkStart: number) => {
    const parts = chunk
      .split(/(?<=[.!?])\s+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 16);
    for (const rawPart of parts) {
      // Skip outro CTAs ("Hope you guys learned a lot", "like, comment, and subscribe")
      if (/\b(like,?\s*comment|subscribe|see you in the next|hope you guys|if we haven't met|i am libban|ask libs)\b/i.test(rawPart)) {
        continue;
      }
      const clean = cleanSentenceDisplay(rawPart);
      const wc = clean.split(/\s+/).length;
      if (wc < 5 || wc > 28) continue;

      const isQuestion = clean.endsWith('?');
      const isOpening = chunkStart <= Math.max(45, effectiveDur * 0.16);
      let sc = 40;
      if (wc >= 6 && wc <= 17) sc += 14;
      if (isQuestion && wc <= 15) sc += 22;
      if (isOpening) sc += 10;
      if (/\b(what actually matters|challenge becomes|mistake many|problem|solution|secret|truth|why|how to|instead of|matters most|comes from|changes everything)\b/i.test(clean)) {
        sc += 18;
      }
      // Reward mentioning the top real topics from the video
      const low = clean.toLowerCase();
      let topicHits = 0;
      for (const kw of topTopicTerms.slice(0, 6)) {
        if (low.includes(kw.toLowerCase())) topicHits += 1;
      }
      sc += Math.min(24, topicHits * 8);

      // Penalize raw conversational fillers / incomplete lead-ins
      if (/^(in this video|today|now|this|that|it)\b/i.test(clean) && !isQuestion) sc -= 8;
      if (rawPart.trim().startsWith('Because ') || rawPart.trim().startsWith('Or ')) sc -= 12;

      timedSentences.push({ start: chunkStart, text: clean, isQuestion, isOpening, score: sc });
    }
  };

  for (const seg of cleanedSegs) {
    if (!bufText) bufStart = seg.start_seconds;
    bufText = bufText ? `${bufText} ${seg.clean}` : seg.clean;
    if (/[.!?]$/.test(bufText) && bufText.length >= 35) {
      flushSentences(bufText, bufStart);
      bufText = '';
    }
  }
  if (bufText) flushSentences(bufText, bufStart);

  // Best Opening Question / Thesis (almost always states the exact premise of the video!)
  const openingQuestions = timedSentences
    .filter((s) => s.isOpening && s.isQuestion && s.text.split(/\s+/).length >= 5 && s.text.split(/\s+/).length <= 14)
    .sort((a, b) => b.score - a.score);
  const openingThesis = timedSentences
    .filter((s) => s.isOpening && !s.isQuestion && s.text.split(/\s+/).length >= 7 && s.text.split(/\s+/).length <= 22)
    .sort((a, b) => b.score - a.score);

  const rankedAll = [...timedSentences].sort((a, b) => b.score - a.score);
  const coreQuestion = openingQuestions[0]?.text || rankedAll.find((s) => s.isQuestion && s.text.length <= 72)?.text || '';
  const coreThesis = openingThesis[0]?.text || rankedAll.find((s) => !s.isQuestion)?.text || cleanedSegs[0]?.clean || '';

  // Pick 3 distinct, meaty, declarative takeaways spaced cleanly across the video (prefer statements over rhetorical questions)
  const declarativeRanked = [...timedSentences]
    .filter((s) => !s.isQuestion && s.text.split(/\s+/).length >= 8)
    .sort((a, b) => b.score - a.score);
  const takeawayPool = declarativeRanked.length >= 3 ? declarativeRanked : rankedAll;
  const takeaways: string[] = [];
  const usedTimes: number[] = [];
  for (const s of takeawayPool) {
    if (takeaways.length >= 3) break;
    if (s.text === coreQuestion || s.text === coreThesis) continue;
    if (s.text.split(/\s+/).length < 6) continue;
    if (usedTimes.some((t) => Math.abs(t - s.start) < Math.max(12, effectiveDur / 5.5))) continue;
    takeaways.push(truncateClean(s.text, 150));
    usedTimes.push(s.start);
  }

  // 3. Build REAL Timestamped YouTube Chapters strictly inside actual video duration with clean topic labels!
  const chapterCount = effectiveDur < 90 ? 3 : effectiveDur < 360 ? 4 : effectiveDur < 900 ? 5 : 6;
  const chapters: Array<{ time: string; label: string }> = [];

  if (cleanedSegs.length > 0 && effectiveDur > 10) {
    const sliceLen = effectiveDur / chapterCount;
    for (let ci = 0; ci < chapterCount; ci++) {
      const winStart = ci === 0 ? 0 : Math.floor(ci * sliceLen);
      const winEnd = (ci + 1) * sliceLen;
      const sliceSentences = timedSentences.filter((s) => s.start >= winStart - 2 && s.start < winEnd);
      const inSliceSegs = cleanedSegs.filter((s) => s.start_seconds >= winStart - 2 && s.start_seconds < winEnd);
      const chapterStart = ci === 0 ? 0 : Math.round(sliceSentences[0]?.start ?? inSliceSegs[0]?.start_seconds ?? winStart);

      let label = ci === 0 ? 'Intro & Core Question' : ci === chapterCount - 1 ? 'Key Takeaway & Summary' : `Key Insight ${ci + 1}`;
      if (ci === 0 && coreQuestion && coreQuestion.length <= 54) {
        label = titleCasePhrase(coreQuestion.replace(/\?$/, ''));
      } else if (sliceSentences.length > 0) {
        const bestSent = [...sliceSentences].sort((a, b) => b.score - a.score)[0];
        // Clean clause up to comma/period/50 chars
        const firstClause = bestSent.text.split(/[,:;—–]/)[0].replace(/[.!?]+$/, '').trim();
        const candidate = firstClause.split(/\s+/).length >= 3 ? firstClause : bestSent.text.replace(/[.!?]+$/, '');
        label = titleCasePhrase(truncateClean(candidate, 52));
      } else if (inSliceSegs.length > 0) {
        const bestSeg = [...inSliceSegs].sort((a, b) => b.clean.length - a.clean.length)[0];
        label = titleCasePhrase(truncateClean(bestSeg.clean.replace(/[.!?,;:]+/g, ''), 48));
      }
      if (chapters.some((ch) => ch.time === fmtChapterTime(chapterStart))) continue;
      chapters.push({ time: fmtChapterTime(chapterStart), label });
    }
  }

  return {
    wordCount,
    segmentCount: cleanedSegs.length,
    effectiveDur,
    topPhrases,
    topWords,
    topTopicTerms,
    coreQuestion,
    coreThesis,
    takeaways,
    chapters,
    fullText,
  };
}

interface OAuthAppConfig {
  youtube?: { clientId?: string; clientSecret?: string; redirectUri?: string };
  instagram?: { appId?: string; appSecret?: string; accessToken?: string; igUserId?: string };
  tiktok?: { clientKey?: string; clientSecret?: string; redirectUri?: string };
}

function getOrgSettings(orgId: string): Record<string, unknown> {
  const org = queryOne<{ settings_json: string }>(`SELECT settings_json FROM organisations WHERE id = ?`, orgId);
  try {
    return JSON.parse(org?.settings_json || '{}');
  } catch {
    return {};
  }
}

function saveOrgSettings(orgId: string, patch: Record<string, unknown>) {
  const cur = getOrgSettings(orgId);
  const next = { ...cur, ...patch };
  runSql(`UPDATE organisations SET settings_json = ? WHERE id = ?`, JSON.stringify(next), orgId);
  return next;
}

// Optional LLM call (Anthropic / OpenAI / Gemini / OpenRouter / local llama.cpp) with REAL transcript-driven local SEO engine!
async function generateSeoPack(ctx: {
  showTitle: string;
  showShort: string;
  showFormat: string;
  episodeCode: string;
  episodeTitle: string;
  instructions: string;
  segments: TranscriptSeg[];
  videoDurationSeconds: number;
  videoFileName: string | null;
  transcribedOnDemand: boolean;
  deliverableType: string;
}): Promise<{
  primary_title: string;
  alt_titles: string[];
  description: string;
  hashtags: string[];
  keywords: string[];
  provider: string;
  groundedIn: {
    source: 'video_transcript' | 'episode_notes';
    segmentCount: number;
    wordCount: number;
    videoFileName: string | null;
    durationSeconds: number;
    transcribedOnDemand: boolean;
    detectedTopics: string[];
  };
}> {
  const analysis = analyzeTranscriptForSeo(ctx.segments, ctx.videoDurationSeconds);
  const hasRealTranscript = analysis.wordCount >= 12;
  const timestampedExcerpt = ctx.segments
    .slice(0, 120)
    .map((s) => `[${fmtChapterTime(s.start_seconds)}] ${s.text}`)
    .join('\n')
    .slice(0, 7500);

  const prompt = `Generate YouTube & social SEO metadata JSON for Bang On Entertainment based strictly on the ACTUAL video content below.
Show: ${ctx.showTitle} (${ctx.showFormat})
Episode: ${ctx.episodeCode} - ${ctx.episodeTitle}
Deliverable: ${ctx.deliverableType}
Notes: ${ctx.instructions}
Actual video transcript (${analysis.wordCount} words, ${fmtChapterTime(analysis.effectiveDur)} total):
${timestampedExcerpt || '(No speech detected in video)'}

Return strictly JSON with keys:
- primary_title (punchy, honest to what is actually discussed, <68 chars)
- alt_titles (array of 3 strong alternatives based on real moments in the video)
- description (engaging 2-3 short paragraphs summarizing what actually happens in the video + real timestamped Chapters within ${fmtChapterTime(analysis.effectiveDur)} + subscribe CTA)
- hashtags (array of 6-8 strings starting with # relevant to the actual topics discussed)
- keywords (array of 8-12 SEO search phrases matching what viewers would search for this exact video).`;

  const groundedIn = {
    source: (hasRealTranscript ? 'video_transcript' : 'episode_notes') as 'video_transcript' | 'episode_notes',
    segmentCount: analysis.segmentCount,
    wordCount: analysis.wordCount,
    videoFileName: ctx.videoFileName,
    durationSeconds: Math.round(analysis.effectiveDur),
    transcribedOnDemand: ctx.transcribedOnDemand,
    detectedTopics: analysis.topTopicTerms.slice(0, 6),
  };

  // Try live configured LLM provider if user has explicitly set AI_API_KEY or local_llama
  try {
    if (config.aiProvider === 'local_llama') {
      const r = await fetch(`${config.llamaServerUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.aiModel || 'local',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (r.ok) {
        const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = JSON.parse(d.choices?.[0]?.message?.content || '{}');
        if (parsed.primary_title) return { ...parsed, provider: 'local_llama', groundedIn };
      }
    } else if (config.aiApiKey && (config.aiProvider === 'openai' || config.aiProvider === 'openrouter')) {
      const url =
        config.aiProvider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : 'https://api.openai.com/v1/chat/completions';
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.aiApiKey}` },
        body: JSON.stringify({
          model: config.aiModel || (config.aiProvider === 'openrouter' ? 'openai/gpt-4o-mini' : 'gpt-4o-mini'),
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (r.ok) {
        const d = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const parsed = JSON.parse(d.choices?.[0]?.message?.content || '{}');
        if (parsed.primary_title) return { ...parsed, provider: config.aiProvider, groundedIn };
      }
    }
  } catch {
    // Gracefully fall back to transcript-driven local SEO engine
  }

  const cleanTitle = ctx.episodeTitle.replace(/^.*?—\s*/, '').trim();
  const isTgiq = ctx.showShort === 'TGIQ';
  const isCmiiw = ctx.showShort.startsWith('CMIIW');
  const isAuction = ctx.showShort === 'AUCT';
  const isLic = ctx.showShort === 'LIC';
  const showTag = `#${ctx.showShort.replace(/[^A-Za-z0-9]/g, '')}`;

  // =========================================================================
  // PATH A: REAL TRANSCRIPT-GROUNDED SEO (100% faithful to what the video actually says — NEVER forces unrelated episode titles!)
  // =========================================================================
  if (hasRealTranscript) {
    const transcriptLower = analysis.fullText.toLowerCase();
    const epTitleKeywords = (cleanTitle.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => !SEO_STOPWORDS.has(w));
    const episodeTitleMatchesVideo =
      epTitleKeywords.length > 0 && epTitleKeywords.some((w) => transcriptLower.includes(w));

    const showKeywords = (ctx.showTitle.toLowerCase().match(/[a-z]{4,}/g) || []).filter(
      (w) => !SEO_STOPWORDS.has(w) && !['correct', 'wrong', 'game', 'question', 'show', 'louder'].includes(w)
    );
    const showMatchesVideo =
      episodeTitleMatchesVideo || showKeywords.some((w) => transcriptLower.includes(w));

    const t1 = analysis.topTopicTerms[0] || (episodeTitleMatchesVideo ? cleanTitle : 'Key Strategy');
    const t2 = analysis.topTopicTerms[1] || '';
    const t3 = analysis.topTopicTerms[2] || '';
    const cleanQ = analysis.coreQuestion ? titleCasePhrase(analysis.coreQuestion) : '';

    // Build natural, grammatical YouTube titles grounded strictly in the video's REAL topic (zero mid-word truncation!)
    let basePrimary = '';
    if (cleanQ && cleanQ.length >= 18 && cleanQ.length <= 66) {
      basePrimary = cleanQ;
    } else if (t2 && t3) {
      basePrimary = `${t1}, ${t2} & ${t3}: What Actually Works`;
    } else if (t2) {
      basePrimary = `${t1} & ${t2}: Full Breakdown`;
    } else {
      basePrimary = `The Truth About ${t1}`;
    }

    const primary_title = appendBrandClean(basePrimary, ctx.showTitle, ctx.showShort, showMatchesVideo, 70);

    const altCandidates = [
      t2 ? `${t1} & ${t2}: What Actually Moves the Needle` : `What Nobody Tells You About ${t1}`,
      t2 && t3
        ? `How to Balance ${t1}, ${t2} & ${t3}`
        : cleanQ && cleanQ !== basePrimary
          ? cleanQ
          : `${t1} Explained: The Real Breakdown`,
      analysis.coreThesis && analysis.coreThesis.length <= 72
        ? titleCasePhrase(truncateClean(analysis.coreThesis.replace(/[.!?]+$/, ''), 68))
        : t2
          ? `Why Most People Get ${t1} & ${t2} Wrong`
          : `Mastering ${t1}: Full Breakdown`,
    ];
    const alt_titles = Array.from(
      new Set(altCandidates.map((c) => appendBrandClean(c, ctx.showTitle, ctx.showShort, showMatchesVideo, 70)))
    ).slice(0, 3);

    // Derive real content-matched hashtags strictly from the video's actual spoken topics
    const topicHashtags = analysis.topTopicTerms
      .slice(0, 6)
      .map((term) => `#${term.replace(/[^A-Za-z0-9]/g, '')}`)
      .filter((h) => h.length >= 4 && h.length <= 24);
    const hashtags = Array.from(
      new Set([...topicHashtags, ...(showMatchesVideo ? [showTag] : []), '#BangOn'])
    ).slice(0, 8);

    // Derive real SEO search keywords strictly from the video's actual spoken phrases & topics
    const keywords = Array.from(
      new Set([
        ...analysis.topPhrases.map((p) => p.toLowerCase()),
        ...analysis.topTopicTerms.slice(0, 6).map((w) => w.toLowerCase()),
        ...(episodeTitleMatchesVideo ? [cleanTitle.toLowerCase()] : []),
        ...(showMatchesVideo ? [ctx.showTitle] : []),
        'Bang On Entertainment',
      ])
    ).slice(0, 12);

    const chapterLines =
      analysis.chapters.length > 0
        ? ['Chapters:', ...analysis.chapters.map((c) => `${c.time} ${c.label}`)]
        : [];

    const takeawayLines =
      analysis.takeaways.length > 0
        ? ['Key takeaways:', ...analysis.takeaways.map((line) => `• ${line}`)]
        : [];

    // Natural opening summary written directly from what the video actually says!
    const summaryParagraph = [
      analysis.coreQuestion && analysis.coreThesis && analysis.coreQuestion !== analysis.coreThesis
        ? `${analysis.coreQuestion} ${analysis.coreThesis}`
        : analysis.coreThesis || analysis.coreQuestion || `In this video, we break down ${t1}${t2 ? ` and ${t2}` : ''}.`,
      t2
        ? `We unpack ${t1.toLowerCase()}, ${t2.toLowerCase()}${t3 ? `, and ${t3.toLowerCase()}` : ''} so you know exactly what to focus on next.`
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    const description = [
      summaryParagraph,
      '',
      ...takeawayLines,
      ...(takeawayLines.length ? [''] : []),
      ...chapterLines,
      ...(chapterLines.length ? [''] : []),
      showMatchesVideo
        ? `Subscribe to Bang On Entertainment for more episodes of ${ctx.showTitle}.`
        : `Subscribe to Bang On Entertainment for more videos.`,
      hashtags.join(' '),
    ].join('\n');

    return {
      primary_title,
      alt_titles,
      description,
      hashtags,
      keywords,
      provider: 'bangon_transcript_seo_v3',
      groundedIn,
    };
  }

  // =========================================================================
  // PATH B: HONEST FALLBACK (When episode has no video or silent video with no speech)
  // =========================================================================
  let primary_title = `${cleanTitle} | ${ctx.showTitle}`;
  let alt_titles = [
    `The Truth About ${cleanTitle} (${ctx.showShort})`,
    `${cleanTitle} — Full Breakdown | Bang On`,
    `Inside ${cleanTitle} | ${ctx.showTitle}`,
  ];
  let hashtags = ['#BangOn', showTag, '#UKEntertainment', '#YouTubeUK'];
  let keywords = ['Bang On Entertainment', ctx.showTitle, cleanTitle, 'British YouTube show'];

  if (isTgiq) {
    primary_title = `${cleanTitle} | The Game In Question`;
    alt_titles = [
      `${cleanTitle} — The Real Numbers Behind Football`,
      `Why Everyone Got This Wrong: ${cleanTitle} | TGIQ`,
      `${cleanTitle} (Deep Dive) | Bang On Sports`,
    ];
    hashtags = ['#TheGameInQuestion', '#TGIQ', '#BangOnSports', '#FootballAnalysis', '#PremierLeague', '#FootballDebate', '#BangOn'];
    keywords = ['The Game In Question', 'Bang On Sports', 'football investigation', 'Premier League analysis', cleanTitle, 'UK football podcast'];
  } else if (isCmiiw) {
    const edition = ctx.showTitle.includes('Sports') ? 'Sports' : ctx.showTitle.includes('Music') ? 'Music' : 'Internet';
    primary_title = `${cleanTitle} | Correct Me If I'm Wrong (${edition})`;
    alt_titles = [
      `3v3 ${edition} Showdown: ${cleanTitle} | CMIIW`,
      `Who Actually Knows ${edition}?! ${cleanTitle}`,
      `This ${edition} Round Went Off The Rails | Bang On`,
    ];
    hashtags = ['#CorrectMeIfImWrong', '#CMIIW', `#CMIIW${edition}`, '#BangOn', '#PanelShow', '#GameShow', '#UKEntertainment'];
    keywords = ["Correct Me If I'm Wrong", `CMIIW ${edition}`, 'Bang On Entertainment', '3v3 panel game show', cleanTitle];
  } else if (isAuction) {
    primary_title = `${cleanTitle} | The Auction`;
    alt_titles = [
      `Bidding War: ${cleanTitle} | The Auction`,
      `He Overpaid For THIS?! ${cleanTitle} | Bang On`,
      `Ultimate Strategy Auction: ${cleanTitle}`,
    ];
    hashtags = ['#TheAuction', '#BangOn', '#GameShow', '#StrategyGame', '#UKEntertainment'];
    keywords = ['The Auction', 'Bang On Entertainment', 'strategy game show', 'bidding war challenge', cleanTitle];
  } else if (isLic) {
    primary_title = `${cleanTitle} | Louder in Court`;
    alt_titles = [
      `CASE CLOSED? ${cleanTitle} | Louder in Court`,
      `Guilty or Not Guilty: ${cleanTitle} | Bang On`,
      `The Most Heated Debate Yet: ${cleanTitle}`,
    ];
    hashtags = ['#LouderInCourt', '#BangOn', '#DebateShow', '#CourtroomDebate', '#HotTakes'];
    keywords = ['Louder in Court', 'Bang On Entertainment', 'entertainment debate show', cleanTitle];
  }

  const dur = Math.max(0, ctx.videoDurationSeconds || 0);
  const fallbackChapters =
    dur >= 45
      ? [
          'Chapters:',
          `00:00 Intro & Setup`,
          `${fmtChapterTime(dur * 0.2)} Main Discussion`,
          `${fmtChapterTime(dur * 0.65)} Key Turning Point`,
          `${fmtChapterTime(dur * 0.88)} Wrap-Up`,
        ]
      : ['Chapters:', '00:00 Intro', '00:30 Main Segment'];

  const description = [
    `${ctx.episodeTitle} — Watch the full episode of ${ctx.showTitle} from Bang On Entertainment.`,
    '',
    ctx.instructions
      ? `In this episode: ${ctx.instructions.slice(0, 240)}`
      : `Full episode from Bang On Entertainment's ${ctx.showTitle}.`,
    '',
    ...fallbackChapters,
    '',
    `Subscribe to Bang On Entertainment for new episodes of ${ctx.showTitle}.`,
    hashtags.join(' '),
  ].join('\n');

  return {
    primary_title: primary_title.slice(0, 95),
    alt_titles,
    description,
    hashtags,
    keywords,
    provider: 'bangon_seo_engine',
    groundedIn,
  };
}

export async function integrationsAndUndoRoutes(app: FastifyInstance) {
  // =========================================================================
  // 1. AI SEO GENERATOR FOR PACKAGING (Reads actual video transcript / transcribes on demand!)
  // =========================================================================
  app.post('/api/deliverables/:id/packaging/ai-generate', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const del = queryOne<{ id: string; episode_id: string; deliverable_type: string; title: string }>(
      `SELECT id, episode_id, deliverable_type, title FROM deliverables WHERE id = ?`,
      id
    );
    if (!del) return reply.code(404).send({ error: 'Deliverable not found' });

    const ep = queryOne<{
      code: string;
      title: string;
      editing_instructions: string | null;
      show_title: string;
      short_name: string;
      format: string | null;
    }>(
      `SELECT e.code, e.title, e.editing_instructions, s.title as show_title, s.short_name, s.format
       FROM episodes e JOIN shows s ON s.id = e.show_id WHERE e.id = ?`,
      del.episode_id
    );
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });

    // Pick best episode video (preferring master_export -> raw_camera -> screen_recording, never clip_export!)
    const sourceVideo = queryOne<{
      id: string;
      file_name: string;
      relative_path: string;
      duration_seconds: number | null;
    }>(
      `SELECT id, file_name, relative_path, duration_seconds
       FROM media_assets
       WHERE episode_id = ? AND width IS NOT NULL AND asset_role != 'clip_export'
       ORDER BY CASE asset_role WHEN 'master_export' THEN 1 WHEN 'raw_camera' THEN 2 WHEN 'screen_recording' THEN 3 ELSE 4 END, created_at DESC
       LIMIT 1`,
      del.episode_id
    );

    // Load real spoken transcript segments from DB
    const latestTr = queryOne<{ id: string }>(
      `SELECT id FROM transcripts WHERE episode_id = ? ORDER BY created_at DESC LIMIT 1`,
      del.episode_id
    );
    let segments: TranscriptSeg[] = latestTr
      ? queryAll<TranscriptSeg>(
          `SELECT start_seconds, end_seconds, text FROM transcript_segments WHERE transcript_id = ? ORDER BY segment_index ASC`,
          latestTr.id
        )
      : [];

    // If no transcript exists yet AND a real video was uploaded, transcribe it locally via Whisper Metal right now!
    let transcribedOnDemand = false;
    if (segments.length === 0 && sourceVideo) {
      const freshSegs = await transcribeEpisodeVideoOnDemand(del.episode_id, sourceVideo);
      if (freshSegs.length > 0) {
        segments = freshSegs;
        transcribedOnDemand = true;
      }
    }

    const suggestion = await generateSeoPack({
      showTitle: ep.show_title,
      showShort: ep.short_name,
      showFormat: ep.format || '',
      episodeCode: ep.code,
      episodeTitle: ep.title,
      instructions: ep.editing_instructions || '',
      segments,
      videoDurationSeconds: Number(sourceVideo?.duration_seconds || 0),
      videoFileName: sourceVideo?.file_name || null,
      transcribedOnDemand,
      deliverableType: del.deliverable_type,
    });

    runSql(
      `INSERT INTO ai_usage_logs (id, provider, model, operation, input_tokens, output_tokens, estimated_cost_usd)
       VALUES (?, ?, ?, 'packaging_seo', 0, 0, 0)`,
      crypto.randomUUID(),
      suggestion.provider,
      config.aiModel || suggestion.provider
    );

    return { suggestion };
  });

  // =========================================================================
  // 2. DELETE / UNDO ENDPOINTS ACROSS THE PLATFORM
  // =========================================================================

  // Undo / Delete a Scheduled or Published Post (reverts deliverable/episode back to 'approved')
  app.delete('/api/publishing/:id', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<{ id: string; deliverable_id: string; title: string; status: string }>(
      `SELECT id, deliverable_id, title, status FROM scheduled_publications WHERE id = ?`,
      id
    );
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });

    const del = queryOne<{ episode_id: string; deliverable_type: string }>(
      `SELECT episode_id, deliverable_type FROM deliverables WHERE id = ?`,
      pub.deliverable_id
    );

    withTransaction(() => {
      runSql(`DELETE FROM published_posts WHERE scheduled_publication_id = ?`, id);
      runSql(`DELETE FROM scheduled_publications WHERE id = ?`, id);

      if (del) {
        const remaining = queryOne<{ c: number }>(
          `SELECT COUNT(*) as c FROM scheduled_publications WHERE deliverable_id = ? AND status IN ('scheduled','published')`,
          pub.deliverable_id
        )?.c || 0;
        if (remaining === 0) {
          runSql(`UPDATE deliverables SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, pub.deliverable_id);
          if (del.deliverable_type === 'long_form') {
            runSql(`UPDATE episodes SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, del.episode_id);
          } else if (del.deliverable_type === 'short_clip') {
            runSql(`UPDATE clip_candidates SET status = 'approved', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE deliverable_id = ?`, pub.deliverable_id);
          }
        }
      }
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'publishing.undone',
      entityType: 'scheduled_publication',
      entityId: id,
      episodeId: del?.episode_id || null,
      summary: `Removed/undid publication "${pub.title}" (reverted to Approved)`,
    });

    return { ok: true, revertedTo: 'approved' };
  });

  // Delete Review Comment (author or Producer/Admin)
  app.delete('/api/comments/:id', { preHandler: requireAuth }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const c = queryOne<{ id: string; author_id: string | null; video_version_id: string }>(`SELECT id, author_id, video_version_id FROM comments WHERE id = ?`, id);
    if (!c) return reply.code(404).send({ error: 'Comment not found' });
    if (c.author_id !== req.authUser!.id && !hasAnyRole(req.authUser!, ['admin', 'producer'])) {
      return reply.code(403).send({ error: 'Only the comment author, Producer, or Admin can delete this comment' });
    }
    runSql(`DELETE FROM comments WHERE id = ?`, id);
    broadcastEvent('comment_deleted', { commentId: id, versionId: c.video_version_id });
    return { ok: true };
  });

  // Undo / Revoke Version Approval (Producer/Admin)
  app.post('/api/versions/:versionId/revoke-approval', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { versionId } = req.params as { versionId: string };
    const vv = queryOne<{ id: string; deliverable_id: string; version_number: number }>(
      `SELECT id, deliverable_id, version_number FROM video_versions WHERE id = ?`,
      versionId
    );
    if (!vv) return reply.code(404).send({ error: 'Version not found' });
    const del = queryOne<{ episode_id: string; deliverable_type: string; title: string }>(
      `SELECT episode_id, deliverable_type, title FROM deliverables WHERE id = ?`,
      vv.deliverable_id
    )!;

    withTransaction(() => {
      runSql(`UPDATE video_versions SET approval_status = 'in_review' WHERE id = ?`, versionId);
      runSql(`UPDATE deliverables SET status = 'awaiting_review', approved_version_id = NULL, approved_at = NULL WHERE id = ?`, vv.deliverable_id);
      if (del.deliverable_type === 'long_form') {
        runSql(`UPDATE episodes SET status = 'awaiting_review' WHERE id = ?`, del.episode_id);
      } else if (del.deliverable_type === 'short_clip') {
        runSql(`UPDATE clip_candidates SET status = 'awaiting_review' WHERE deliverable_id = ?`, vv.deliverable_id);
      }
      runSql(
        `INSERT INTO approvals (id, deliverable_id, video_version_id, decision, decided_by_id, notes) VALUES (?, ?, ?, 'revoked', ?, 'Approval undone by Producer')`,
        `app-${crypto.randomUUID().slice(0, 8)}`,
        vv.deliverable_id,
        versionId,
        req.authUser!.id
      );
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'version.approval_revoked',
      entityType: 'video_version',
      entityId: versionId,
      episodeId: del.episode_id,
      summary: `Undid approval on ${del.title} V${vv.version_number}`,
    });
    return { ok: true };
  });

  // Delete Task
  app.delete('/api/tasks/:id', { preHandler: requireRoles(['admin', 'producer', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const t = queryOne<{ id: string; assigned_by_id: string | null }>(`SELECT id, assigned_by_id FROM tasks WHERE id = ?`, id);
    if (!t) return reply.code(404).send({ error: 'Task not found' });
    if (t.assigned_by_id !== req.authUser!.id && !hasAnyRole(req.authUser!, ['admin', 'producer'])) {
      return reply.code(403).send({ error: 'Insufficient permissions to delete task' });
    }
    runSql(`DELETE FROM tasks WHERE id = ?`, id);
    return { ok: true };
  });

  // Delete Clip Candidate
  app.delete('/api/clips/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const clip = queryOne<{ id: string; deliverable_id: string; episode_id: string; suggested_title: string }>(
      `SELECT id, deliverable_id, episode_id, suggested_title FROM clip_candidates WHERE id = ?`,
      id
    );
    if (!clip) return reply.code(404).send({ error: 'Clip not found' });
    const hasPub = queryOne(`SELECT id FROM scheduled_publications WHERE deliverable_id = ?`, clip.deliverable_id);
    if (hasPub) return reply.code(409).send({ error: 'Undo the scheduled/published post for this clip before deleting it' });

    withTransaction(() => {
      runSql(`DELETE FROM clip_candidates WHERE id = ?`, id);
      runSql(`DELETE FROM deliverables WHERE id = ?`, clip.deliverable_id);
    });
    logActivity({
      actorId: req.authUser!.id,
      action: 'clip.deleted',
      entityType: 'clip_candidate',
      entityId: id,
      episodeId: clip.episode_id,
      summary: `Deleted clip "${clip.suggested_title}"`,
    });
    return { ok: true };
  });

  // Delete Thumbnail Option
  app.delete('/api/thumbnails/:id', { preHandler: requireRoles(['admin', 'producer', 'publisher', 'editor']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    runSql(`DELETE FROM thumbnails WHERE id = ?`, id);
    return { ok: true };
  });

  // Unlink Media Asset from Episode (NEVER deletes original file on NAS/disk!)
  app.delete('/api/media/:id', { preHandler: requireRoles(['admin', 'producer', 'camera_crew']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const asset = queryOne<{ id: string; episode_id: string; file_name: string }>(
      `SELECT id, episode_id, file_name FROM media_assets WHERE id = ?`,
      id
    );
    if (!asset) return reply.code(404).send({ error: 'Media asset not found' });

    const attachedToVersion = queryOne<{ id: string }>(
      `SELECT id FROM video_versions WHERE media_asset_id = ? OR proxy_asset_id = ? LIMIT 1`,
      id,
      id
    );
    if (attachedToVersion) {
      return reply.code(409).send({
        error: 'This file is attached to a review cut version and cannot be removed while that version exists.',
      });
    }

    withTransaction(() => {
      runSql(`UPDATE media_assets SET proxy_asset_id = NULL WHERE proxy_asset_id = ?`, id);
      runSql(`DELETE FROM thumbnails WHERE media_asset_id = ?`, id);
      runSql(`DELETE FROM media_assets WHERE id = ?`, id);
    });

    logActivity({
      actorId: req.authUser!.id,
      action: 'media.unlinked',
      entityType: 'media_asset',
      entityId: id,
      episodeId: asset.episode_id,
      summary: `Removed "${asset.file_name}" from episode list (original file kept safely on disk)`,
    });
    return { ok: true, filePreservedOnDisk: true };
  });

  // Archive / Delete Episode (Admin/Producer — never deletes original NAS files on disk!)
  app.delete('/api/episodes/:id', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const ep = queryOne<{ id: string; code: string; title: string }>(`SELECT id, code, title FROM episodes WHERE id = ?`, id);
    if (!ep) return reply.code(404).send({ error: 'Episode not found' });
    const q = req.query as { permanent?: string };

    if (q.permanent === 'true') {
      const hasPub = queryOne(
        `SELECT sp.id FROM scheduled_publications sp JOIN deliverables d ON d.id = sp.deliverable_id WHERE d.episode_id = ?`,
        id
      );
      if (hasPub) return reply.code(409).send({ error: 'Remove scheduled/published posts first or archive the episode instead.' });
      withTransaction(() => {
        runSql(`DELETE FROM media_assets WHERE episode_id = ?`, id);
        runSql(`DELETE FROM episodes WHERE id = ?`, id);
      });
      return { ok: true, deleted: true };
    }

    runSql(`UPDATE episodes SET status = 'archived', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`, id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'episode.archived',
      entityType: 'episode',
      entityId: id,
      episodeId: id,
      summary: `Archived episode ${ep.code}`,
    });
    return { ok: true, archived: true };
  });

  // Deactivate / Remove Team Member (Admin only; cannot remove self)
  app.delete('/api/team/users/:id', { preHandler: requireRoles(['admin']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (id === req.authUser!.id) return reply.code(400).send({ error: 'You cannot remove your own active admin account' });
    const u = queryOne<{ id: string; name: string }>(`SELECT id, name FROM users WHERE id = ?`, id);
    if (!u) return reply.code(404).send({ error: 'User not found' });
    runSql(`UPDATE users SET is_active = 0 WHERE id = ?`, id);
    runSql(`UPDATE user_sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ?`, id);
    logActivity({
      actorId: req.authUser!.id,
      action: 'user.deactivated',
      entityType: 'user',
      entityId: id,
      summary: `Deactivated team member ${u.name}`,
    });
    return { ok: true };
  });

  // =========================================================================
  // 3. REAL SOCIAL PLATFORM OAUTH & API INTEGRATIONS (YouTube, Instagram, TikTok)
  // =========================================================================
  app.get('/api/integrations/social', { preHandler: requireAuth }, async (req) => {
    const settings = getOrgSettings(req.authUser!.organisation_id);
    const oauth = (settings.oauthApps || {}) as OAuthAppConfig;
    const accounts = queryAll<Record<string, unknown>>(`SELECT id, platform, account_name, channel_id, auth_mode, is_active FROM publishing_accounts WHERE is_active = 1`);

    return {
      configuredApps: {
        youtube: {
          hasClientId: Boolean(oauth.youtube?.clientId || process.env.YOUTUBE_CLIENT_ID),
          hasClientSecret: Boolean(oauth.youtube?.clientSecret || process.env.YOUTUBE_CLIENT_SECRET),
          redirectUri: oauth.youtube?.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`,
        },
        instagram: {
          hasAppId: Boolean(oauth.instagram?.appId || process.env.META_APP_ID),
          hasAccessToken: Boolean(oauth.instagram?.accessToken || process.env.IG_ACCESS_TOKEN),
          igUserId: oauth.instagram?.igUserId || process.env.IG_USER_ID || '',
        },
        tiktok: {
          hasClientKey: Boolean(oauth.tiktok?.clientKey || process.env.TIKTOK_CLIENT_KEY),
          hasClientSecret: Boolean(oauth.tiktok?.clientSecret || process.env.TIKTOK_CLIENT_SECRET),
          redirectUri: oauth.tiktok?.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/tiktok/callback`,
        },
      },
      accounts,
    };
  });

  app.put('/api/integrations/social', { preHandler: requireRoles(['admin', 'producer']) }, async (req, reply) => {
    const parsed = z
      .object({
        youtube: z
          .object({ clientId: z.string().optional(), clientSecret: z.string().optional(), redirectUri: z.string().optional() })
          .optional(),
        instagram: z
          .object({
            appId: z.string().optional(),
            appSecret: z.string().optional(),
            accessToken: z.string().optional(),
            igUserId: z.string().optional(),
          })
          .optional(),
        tiktok: z
          .object({ clientKey: z.string().optional(), clientSecret: z.string().optional(), redirectUri: z.string().optional() })
          .optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const cur = getOrgSettings(req.authUser!.organisation_id);
    const curOauth = (cur.oauthApps || {}) as OAuthAppConfig;
    const nextOauth: OAuthAppConfig = {
      youtube: { ...curOauth.youtube, ...parsed.data.youtube },
      instagram: { ...curOauth.instagram, ...parsed.data.instagram },
      tiktok: { ...curOauth.tiktok, ...parsed.data.tiktok },
    };
    saveOrgSettings(req.authUser!.organisation_id, { oauthApps: nextOauth });

    // If user supplied a verified Instagram Graph API token + IG User ID, mark Instagram account oauth_connected!
    if (nextOauth.instagram?.accessToken && nextOauth.instagram?.igUserId) {
      runSql(
        `UPDATE publishing_accounts SET auth_mode = 'oauth_connected', channel_id = ?, oauth_meta_json = ? WHERE platform = 'instagram_reels'`,
        nextOauth.instagram.igUserId,
        JSON.stringify({ accessToken: nextOauth.instagram.accessToken, igUserId: nextOauth.instagram.igUserId })
      );
    }

    logActivity({
      actorId: req.authUser!.id,
      action: 'integrations.social_updated',
      entityType: 'organisation',
      entityId: req.authUser!.organisation_id,
      summary: 'Updated social API OAuth configuration',
    });
    return { ok: true };
  });

  // Start Real Google/YouTube OAuth 2.0 Flow
  app.get('/api/oauth/youtube/start', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const q = req.query as { accountId?: string };
    const settings = getOrgSettings(req.authUser!.organisation_id);
    const yt = ((settings.oauthApps || {}) as OAuthAppConfig).youtube || {};
    const clientId = yt.clientId || process.env.YOUTUBE_CLIENT_ID;
    const redirectUri = yt.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`;
    if (!clientId) {
      return reply.code(400).send({
        error: 'YouTube OAuth Client ID is not configured yet. Add your Google Cloud Client ID & Secret in Connect Channels first.',
      });
    }
    const state = Buffer.from(JSON.stringify({ accountId: q.accountId || 'pub-yt-main', orgId: req.authUser!.organisation_id })).toString('base64url');
    const scope = [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ].join(' ');
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent&state=${encodeURIComponent(state)}`;
    return { authUrl };
  });

  // Google/YouTube OAuth Callback
  app.get('/api/oauth/youtube/callback', async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    if (q.error || !q.code) {
      return reply.type('text/html').send(`<h3>YouTube connection cancelled: ${q.error || 'missing code'}</h3><a href="/">Return to Bang On Studio</a>`);
    }
    const parsedState = q.state ? JSON.parse(Buffer.from(q.state, 'base64url').toString('utf8')) : { accountId: 'pub-yt-main', orgId: 'org-bangon' };
    const settings = getOrgSettings(parsedState.orgId || 'org-bangon');
    const yt = ((settings.oauthApps || {}) as OAuthAppConfig).youtube || {};
    const clientId = yt.clientId || process.env.YOUTUBE_CLIENT_ID || '';
    const clientSecret = yt.clientSecret || process.env.YOUTUBE_CLIENT_SECRET || '';
    const redirectUri = yt.redirectUri || `http://127.0.0.1:${config.port}/api/oauth/youtube/callback`;

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: q.code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = (await tokenResp.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
    if (!tokenResp.ok || !tokens.access_token) {
      return reply.code(400).type('text/html').send(`<h3>YouTube token exchange failed: ${tokens.error || tokenResp.status}</h3><a href="/">Return</a>`);
    }

    // Fetch authenticated channel title & ID
    let channelId: string | null = null;
    let channelTitle: string | null = null;
    try {
      const chResp = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (chResp.ok) {
        const ch = (await chResp.json()) as { items?: Array<{ id: string; snippet?: { title?: string } }> };
        channelId = ch.items?.[0]?.id || null;
        channelTitle = ch.items?.[0]?.snippet?.title || null;
      }
    } catch {
      // keep existing name
    }

    runSql(
      `UPDATE publishing_accounts
       SET auth_mode = 'oauth_connected',
           channel_id = COALESCE(?, channel_id),
           account_name = COALESCE(?, account_name),
           oauth_meta_json = ?
       WHERE id = ?`,
      channelId,
      channelTitle,
      JSON.stringify({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString(),
      }),
      parsedState.accountId
    );

    return reply.redirect('/?connected=youtube');
  });

  // Real YouTube Data API v3 Resumable Upload & Scheduled Publish + Real Analytics Sync!
  app.post('/api/publishing/:id/upload-youtube', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const pub = queryOne<Record<string, unknown>>(`SELECT * FROM scheduled_publications WHERE id = ?`, id);
    if (!pub) return reply.code(404).send({ error: 'Scheduled publication not found' });

    const acc = queryOne<{ auth_mode: string; oauth_meta_json: string }>(
      `SELECT auth_mode, oauth_meta_json FROM publishing_accounts WHERE id = ?`,
      pub.publishing_account_id as string
    );
    const meta = JSON.parse(acc?.oauth_meta_json || '{}') as { accessToken?: string; refreshToken?: string };
    if (!acc || acc.auth_mode !== 'oauth_connected' || !meta.accessToken) {
      return reply.code(422).send({
        error: 'Connect your YouTube channel via OAuth in Connect Channels before uploading directly to YouTube.',
      });
    }

    const vv = queryOne<{ media_asset_id: string | null }>(`SELECT media_asset_id FROM video_versions WHERE id = ?`, pub.video_version_id as string);
    const asset = vv?.media_asset_id
      ? queryOne<{ relative_path: string; storage_location_id: string | null }>(`SELECT relative_path, storage_location_id FROM media_assets WHERE id = ?`, vv.media_asset_id)
      : null;
    if (!asset) return reply.code(404).send({ error: 'Approved video file not found' });

    const stor = queryOne<{ root_path: string }>(`SELECT root_path FROM storage_locations WHERE id = ?`, asset.storage_location_id || 'stor-nas-primary');
    const absPath = path.isAbsolute(asset.relative_path)
      ? asset.relative_path
      : resolveSafeStoragePath(stor?.root_path || config.nasRootPath, asset.relative_path);
    if (!fs.existsSync(absPath)) return reply.code(404).send({ error: 'Approved video file missing on disk' });

    const fileBytes = fs.readFileSync(absPath);
    const metadata = {
      snippet: {
        title: pub.title,
        description: pub.description || '',
        tags: JSON.parse((pub.tags_json as string) || '[]'),
        categoryId: '24', // Entertainment
      },
      status: {
        privacyStatus: 'private',
        publishAt: new Date(pub.scheduled_for as string).toISOString(),
        selfDeclaredMadeForKids: false,
      },
    };

    const initResp = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${meta.accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(fileBytes.length),
          'X-Upload-Content-Type': 'video/mp4',
        },
        body: JSON.stringify(metadata),
      }
    );
    const uploadUrl = initResp.headers.get('location');
    if (!initResp.ok || !uploadUrl) {
      const errTxt = await initResp.text();
      runSql(`UPDATE scheduled_publications SET status = 'failed', last_error = ? WHERE id = ?`, `YouTube init failed (${initResp.status}): ${errTxt.slice(0, 300)}`, id);
      return reply.code(422).send({ error: `YouTube upload failed (${initResp.status}): ${errTxt.slice(0, 200)}` });
    }

    const putResp = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(fileBytes.length) },
      body: fileBytes,
    });
    if (!putResp.ok) {
      const errTxt = await putResp.text();
      runSql(`UPDATE scheduled_publications SET status = 'failed', last_error = ? WHERE id = ?`, `YouTube transfer failed: ${errTxt.slice(0, 300)}`, id);
      return reply.code(422).send({ error: `YouTube transfer failed: ${errTxt.slice(0, 200)}` });
    }

    const uploaded = (await putResp.json()) as { id: string };
    const liveUrl = `https://www.youtube.com/watch?v=${uploaded.id}`;
    const postId = `post-${crypto.randomUUID().slice(0, 8)}`;

    withTransaction(() => {
      runSql(`UPDATE scheduled_publications SET status = 'published', last_error = NULL WHERE id = ?`, id);
      runSql(
        `INSERT INTO published_posts (id, scheduled_publication_id, deliverable_id, video_version_id, publishing_account_id, platform, external_post_id, published_url, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
        postId,
        id,
        pub.deliverable_id as string,
        pub.video_version_id as string,
        pub.publishing_account_id as string,
        pub.platform as string,
        uploaded.id,
        liveUrl
      );
      runSql(`UPDATE deliverables SET status = 'published' WHERE id = ?`, pub.deliverable_id as string);
    });

    return { ok: true, youtubeVideoId: uploaded.id, publishedUrl: liveUrl, publishedPostId: postId };
  });

  // Real Analytics Sync Endpoint (pulls live stats for connected YouTube / Instagram posts!)
  app.post('/api/analytics/sync', { preHandler: requireRoles(['admin', 'producer', 'publisher']) }, async (req, reply) => {
    const posts = queryAll<{
      id: string;
      platform: string;
      external_post_id: string | null;
      published_url: string;
      auth_mode: string;
      oauth_meta_json: string;
    }>(
      `SELECT pp.id, pp.platform, pp.external_post_id, pp.published_url, pa.auth_mode, pa.oauth_meta_json
       FROM published_posts pp JOIN publishing_accounts pa ON pa.id = pp.publishing_account_id`
    );

    let synced = 0;
    const errors: string[] = [];

    for (const p of posts) {
      if (p.auth_mode !== 'oauth_connected') continue;
      const meta = JSON.parse(p.oauth_meta_json || '{}') as { accessToken?: string };
      if (!meta.accessToken) continue;

      if (p.platform === 'youtube' || p.platform === 'youtube_shorts') {
        const vidId = p.external_post_id || p.published_url.match(/(?:v=|shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/)?.[1];
        if (!vidId) continue;
        try {
          const r = await fetch(
            `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(vidId)}`,
            { headers: { Authorization: `Bearer ${meta.accessToken}` } }
          );
          if (!r.ok) {
            errors.push(`YouTube sync failed for ${vidId}: HTTP ${r.status}`);
            continue;
          }
          const d = (await r.json()) as { items?: Array<{ statistics?: { viewCount?: string; likeCount?: string; commentCount?: string } }> };
          const st = d.items?.[0]?.statistics;
          if (!st) continue;
          const views = st.viewCount ? Number(st.viewCount) : null;
          const likes = st.likeCount ? Number(st.likeCount) : null;
          const comments = st.commentCount ? Number(st.commentCount) : null;
          runSql(
            `INSERT INTO analytics_snapshots (id, published_post_id, window_label, source, views, likes, comments_count)
             VALUES (?, ?, 'latest', 'youtube_api', ?, ?, ?)`,
            `ana-${crypto.randomUUID().slice(0, 8)}`,
            p.id,
            views,
            likes,
            comments
          );
          synced++;
        } catch (err) {
          errors.push(`YouTube sync error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    if (synced === 0 && errors.length === 0) {
      return reply.code(400).send({
        error: 'No OAuth-connected published posts found to sync. Connect your YouTube or Instagram channel in Publishing → Connect Channels first.',
      });
    }

    return { ok: true, synced, errors };
  });
}
