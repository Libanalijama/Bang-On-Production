import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { buildApp } from '../app.js';

const execFileAsync = promisify(execFile);
import { closeDb, queryAll, queryOne, runSql } from '../db/connection.js';
import { seedDatabase } from '../db/seed.js';
import { config } from '../config.js';

const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bangon-e2e-'));
const testDb = path.join(testDir, 'bangon-test.db');
const testNas = path.join(testDir, 'nas');
const testProxies = path.join(testDir, 'proxies');
const testRenders = path.join(testDir, 'renders');
fs.mkdirSync(testNas, { recursive: true });
fs.mkdirSync(testProxies, { recursive: true });
fs.mkdirSync(testRenders, { recursive: true });

// Point runtime paths to isolated test sandbox
config.sqlitePath = testDb;
config.nasRootPath = testNas;
config.proxyCacheDir = testProxies;
config.renderOutputDir = testRenders;

function synthesizeRealMp4(outPath: string, durationSec: number, label: string, toneHz: number) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1280x720:rate=25:duration=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${toneHz}:sample_rate=44100:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '96k',
      '-metadata',
      `title=${label}`,
      outPath,
    ],
    { timeout: 30000 }
  );
  assert.ok(fs.existsSync(outPath) && fs.statSync(outPath).size > 5000, `Expected synthesized MP4 at ${outPath}`);
}

async function runWorkerOnce(apiBaseUrl: string) {
  const venvPy = path.join(os.homedir(), '.bangon-postprod-runtime', 'venv', 'bin', 'python3');
  const pyBin = fs.existsSync(venvPy) ? venvPy : 'python3';
  await execFileAsync(pyBin, [path.resolve(config.repoRoot, 'services/media-worker/worker.py'), '--once'], {
    env: {
      ...process.env,
      API_BASE_URL: apiBaseUrl,
      WORKER_TOKEN: config.workerToken,
      NAS_ROOT_PATH: testNas,
      PROXY_CACHE_DIR: testProxies,
      RENDER_OUTPUT_DIR: testRenders,
      AI_PROVIDER: 'offline_heuristic',
    },
    encoding: 'utf8',
    timeout: 120000,
  });
}

test('Bang On Post-Production — Full End-to-End Verification Suite (Tests 1–7)', async (t) => {
  seedDatabase(testDb);
  // Point primary storage location in test DB to testNas
  runSql(`UPDATE storage_locations SET root_path = ? WHERE id = 'stor-nas-primary'`, testNas);

  const app = await buildApp({ dbPath: testDb, logger: false });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });

  t.after(async () => {
    app.server.closeAllConnections();
    await app.close();
    closeDb();
    fs.rmSync(testDir, { recursive: true, force: true });
  });

  async function req(
    method: string,
    urlPath: string,
    opts?: { token?: string; body?: unknown; headers?: Record<string, string> }
  ) {
    const headers: Record<string, string> = { ...(opts?.headers || {}) };
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${address}${urlPath}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }
    return { status: res.status, json, headers: res.headers };
  }

  // Authenticate all roles for real RBAC verification
  async function login(email: string) {
    const r = await req('POST', '/api/auth/login', { body: { email, password: 'BangOn2026!' } });
    assert.equal(r.status, 200, `Login failed for ${email}`);
    return r.json.token as string;
  }

  const producerToken = await login('liban@bangon.tv');
  const cameraToken = await login('camera@bangon.tv');
  const editorToken = await login('maya@bangon.tv');
  const unassignedEditorToken = await login('devon@bangon.tv');
  const reviewerToken = await login('jordan@bangon.tv');
  const publisherToken = await login('priya@bangon.tv');
  const externalToken = await login('guest@partner.example');

  // Shared state across tests
  let tgiqEpisodeId = '';
  let tgiqLongFormDelId = '';
  let tgiqRawAssetId = '';
  let tgiqV1Id = '';
  let tgiqV2Id = '';
  let panelEpisodeId = '';

  // =========================================================================
  // TEST 1 & TEST 4: Complete Episode Workflow + NAS Media & Proxy Management
  // =========================================================================
  await t.test('Test 1 & 4 — Create Episode, NAS Folders, Real FFprobe/SHA-256 Handover, Proxy & HTTP 206 Streaming', async () => {
    // 1. Producer creates a new TGIQ episode
    const epRes = await req('POST', '/api/episodes', {
      token: producerToken,
      body: {
        show_id: 'show-tgiq',
        episode_number: 2,
        title: 'Two-Presenter Tactical Breakdown: Premier League Ownership',
        assigned_editor_id: 'usr-editor1',
        editing_instructions: 'Two-presenter football discussion. Keep tactical cards sharp.',
      },
    });
    assert.equal(epRes.status, 201);
    tgiqEpisodeId = epRes.json.id as string;
    const epNasRel = epRes.json.nas_folder_path as string;

    // 2. Camera crew auto-creates configurable NAS folder tree
    const folderRes = await req('POST', `/api/episodes/${tgiqEpisodeId}/nas-folders`, { token: cameraToken });
    assert.equal(folderRes.status, 200);
    assert.ok((folderRes.json.folders as string[]).length === 9);
    assert.ok(fs.existsSync(path.join(testNas, epNasRel, '01 Raw Footage')));

    // 3. Handover MUST fail confirmation if no media assets exist yet!
    const badHandover = await req('POST', `/api/episodes/${tgiqEpisodeId}/handover`, {
      token: cameraToken,
      body: { camera_count: 2, audio_track_count: 2, confirm_handover: true },
    });
    assert.equal(badHandover.status, 400, 'Handover must NOT confirm with zero indexed media');

    // 4. Synthesize REAL 12-second MP4 (two-presenter show) into NAS 01 Raw Footage
    const rawRelPath = path.join(epNasRel, '01 Raw Footage', 'TGIQ_S01E02_MasterCam.mp4');
    synthesizeRealMp4(path.join(testNas, rawRelPath), 12, 'TGIQ Two Presenter Master', 440);

    // 5. Camera crew registers & indexes file (real ffprobe + SHA-256 + queues proxy job)
    const regRes = await req('POST', '/api/media/register', {
      token: cameraToken,
      body: {
        episode_id: tgiqEpisodeId,
        relative_path: rawRelPath,
        asset_role: 'raw_camera',
        camera_source: 'CAM-A',
        queue_proxy: true,
      },
    });
    assert.equal(regRes.status, 201);
    const asset = regRes.json.asset as Record<string, unknown>;
    tgiqRawAssetId = asset.id as string;
    assert.equal(asset.width, 1280);
    assert.equal(asset.height, 720);
    assert.equal(String(asset.sha256_checksum).length, 64);

    // 6. Run real Python + FFmpeg worker to transcode H.264 review proxy
    await runWorkerOnce(address);

    const updatedAsset = queryOne<{ proxy_asset_id: string | null }>(`SELECT proxy_asset_id FROM media_assets WHERE id = ?`, tgiqRawAssetId);
    assert.ok(updatedAsset?.proxy_asset_id, 'Expected real FFmpeg worker to attach proxy_asset_id');

    // 7. Confirm & SHA-256 Verify Handover
    const hoConfirm = await req('POST', `/api/episodes/${tgiqEpisodeId}/handover`, {
      token: cameraToken,
      body: { camera_count: 2, audio_track_count: 2, production_notes: 'Dual lav synced', confirm_handover: true },
    });
    assert.equal(hoConfirm.status, 200);
    assert.equal(hoConfirm.json.status, 'completed');

    const hoVerify = await req('POST', `/api/episodes/${tgiqEpisodeId}/handover/verify`, { token: producerToken });
    assert.equal(hoVerify.status, 200);
    assert.equal(hoVerify.json.status, 'verified');

    // 8. Verify HTTP 206 Byte-Range streaming works for authorised user & rejects unauthenticated access!
    const unauthStream = await fetch(`${address}/api/media/${tgiqRawAssetId}/stream`);
    assert.equal(unauthStream.status, 401, 'Unauthenticated media stream MUST return 401');

    const rangeStream = await fetch(`${address}/api/media/${tgiqRawAssetId}/stream?preferProxy=true`, {
      headers: { Authorization: `Bearer ${editorToken}`, Range: 'bytes=0-1023' },
    });
    assert.equal(rangeStream.status, 206, 'Authenticated byte-range stream MUST return 206');
    assert.equal((await rangeStream.arrayBuffer()).byteLength, 1024);

    // Locate long_form deliverable
    const ws = await req('GET', `/api/episodes/${tgiqEpisodeId}`, { token: producerToken });
    const dels = ws.json.deliverables as Array<{ id: string; deliverable_type: string }>;
    tgiqLongFormDelId = dels.find((d) => d.deliverable_type === 'long_form')!.id;

    // 9. Assigned editor MUST automatically receive an edit task with live footage status!
    const edTasks = await req('GET', '/api/tasks?mine=true', { token: editorToken });
    assert.equal(edTasks.status, 200);
    const autoTask = (edTasks.json.tasks as Array<Record<string, unknown>>).find((tk) => tk.episode_id === tgiqEpisodeId);
    assert.ok(autoTask, 'Assigned editor must automatically see an edit task after assignment & raw footage upload');
    assert.ok(Number(autoTask.raw_footage_count) >= 1, 'Editor task must report live raw footage count');

    // 10. Authenticated media download returns Content-Disposition attachment header for assigned editor
    const dlRes = await fetch(`${address}/api/media/${tgiqRawAssetId}/stream?download=1`, {
      headers: { Authorization: `Bearer ${editorToken}` },
    });
    assert.equal(dlRes.status, 200);
    assert.ok(String(dlRes.headers.get('content-disposition') || '').includes('attachment'), 'Download endpoint must set Content-Disposition attachment');
  });

  // =========================================================================
  // TEST 3: Frame.io Review System, Annotations, Immutability & Version Approval
  // =========================================================================
  await t.test('Test 3 — Version Stacks, Timestamp/Range Comments, Canvas Annotations, Revisions & Approval Gate', async () => {
    // 1. Assigned editor uploads V1
    const v1Res = await req('POST', `/api/deliverables/${tgiqLongFormDelId}/versions`, {
      token: editorToken,
      body: { media_asset_id: tgiqRawAssetId, change_notes: 'First assembly cut' },
    });
    assert.equal(v1Res.status, 201);
    tgiqV1Id = (v1Res.json.version as Record<string, unknown>).id as string;

    // 2. Producer leaves timestamp comment WITH Canvas drawing annotation + a range comment
    const c1 = await req('POST', `/api/versions/${tgiqV1Id}/comments`, {
      token: producerToken,
      body: {
        comment_type: 'timestamp',
        timestamp_seconds: 3.2,
        body: 'Add player comparison graphic here',
        category: 'graphics',
        priority: 'high',
        shapes: [{ tool: 'arrow', color: '#F43F5E', points: [{ x: 0.2, y: 0.3 }, { x: 0.6, y: 0.5 }] }],
      },
    });
    assert.equal(c1.status, 201);
    const commentId = c1.json.id as string;

    // 3. Reviewer replies to comment
    const rep = await req('POST', `/api/comments/${commentId}/replies`, {
      token: reviewerToken,
      body: { body: 'Agreed, align it to the right third.' },
    });
    assert.equal(rep.status, 201);

    // 4. Editor marks addressed; Reviewer CANNOT resolve (403); Producer resolves
    const addr = await req('PATCH', `/api/comments/${commentId}`, { token: editorToken, body: { status: 'addressed' } });
    assert.equal(addr.status, 200);
    const badResolve = await req('PATCH', `/api/comments/${commentId}`, { token: editorToken, body: { status: 'resolved' } });
    assert.equal(badResolve.status, 403, 'Editors must NOT resolve comments');
    const goodResolve = await req('PATCH', `/api/comments/${commentId}`, { token: producerToken, body: { status: 'resolved' } });
    assert.equal(goodResolve.status, 200);

    // 5. Premiere Pro UXP Markers endpoint returns valid marker list
    const markers = await req('GET', `/api/versions/${tgiqV1Id}/premiere-markers`, { token: editorToken });
    assert.equal(markers.status, 200);
    assert.equal((markers.json.markers as unknown[]).length, 1);

    // 6. Editor uploads V2 — V1 stays preserved and V1 comments do NOT leak into V2!
    const v2Res = await req('POST', `/api/deliverables/${tgiqLongFormDelId}/versions`, {
      token: editorToken,
      body: { media_asset_id: tgiqRawAssetId, change_notes: 'Added comparison graphic' },
    });
    assert.equal(v2Res.status, 201);
    tgiqV2Id = (v2Res.json.version as Record<string, unknown>).id as string;

    const v2Comments = await req('GET', `/api/versions/${tgiqV2Id}/comments`, { token: producerToken });
    assert.equal((v2Comments.json.comments as unknown[]).length, 0, 'V1 comments MUST NOT transfer onto V2');

    // 7. Scheduling BEFORE approval MUST fail!
    const earlySchedule = await req('POST', '/api/publishing/schedule', {
      token: publisherToken,
      body: {
        deliverable_id: tgiqLongFormDelId,
        video_version_id: tgiqV2Id,
        publishing_account_id: 'pub-yt-sports',
        platform: 'youtube',
        scheduled_for: new Date(Date.now() + 3600_000).toISOString(),
        title: 'Unapproved attempt',
      },
    });
    assert.equal(earlySchedule.status, 400, 'Unapproved versions MUST be blocked from scheduling');

    // 8. Producer approves V2
    const appRes = await req('POST', `/api/versions/${tgiqV2Id}/decision`, {
      token: producerToken,
      body: { decision: 'approved', notes: 'Broadcast ready!' },
    });
    assert.equal(appRes.status, 200);

    // 9. Expiring external share link allows guest view & stream of that version ONLY
    const shrRes = await req('POST', `/api/versions/${tgiqV2Id}/share-link`, {
      token: producerToken,
      body: { expires_in_hours: 24, allow_comments: true },
    });
    assert.equal(shrRes.status, 201);
    const shareToken = shrRes.json.shareToken as string;
    const guestView = await req('GET', `/api/share/${shareToken}`);
    assert.equal(guestView.status, 200);
    const guestStream = await fetch(`${address}/api/media/${tgiqRawAssetId}/stream?shareToken=${shareToken}`);
    assert.equal(guestStream.status, 200);

    // 10. Packaging + Schedule + Manual Publish Confirmation + Analytics Snapshot
    const pkgRes = await req('PATCH', `/api/deliverables/${tgiqLongFormDelId}/packaging`, {
      token: producerToken,
      body: {
        primary_title: 'Premier League Ownership Explained | The Game In Question',
        description: 'Full 90-minute tactical investigation.',
        hashtags: ['#BangOn', '#TGIQ'],
        approve_packaging: true,
      },
    });
    assert.equal(pkgRes.status, 200);

    // Approved packaging cannot be silently overwritten!
    const overwriteBlocked = await req('PATCH', `/api/deliverables/${tgiqLongFormDelId}/packaging`, {
      token: editorToken,
      body: { primary_title: 'Accidental Overwrite' },
    });
    assert.equal(overwriteBlocked.status, 409);

    const schedRes = await req('POST', '/api/publishing/schedule', {
      token: publisherToken,
      body: {
        deliverable_id: tgiqLongFormDelId,
        video_version_id: tgiqV2Id,
        publishing_account_id: 'pub-yt-sports',
        platform: 'youtube',
        publish_mode: 'manual',
        scheduled_for: new Date(Date.now() + 3600_000).toISOString(),
        title: 'Premier League Ownership Explained | TGIQ',
      },
    });
    assert.equal(schedRes.status, 201);
    const pubId = schedRes.json.id as string;

    // Duplicate scheduling attempt blocked (idempotency guard!)
    const dupSched = await req('POST', '/api/publishing/schedule', {
      token: publisherToken,
      body: {
        deliverable_id: tgiqLongFormDelId,
        video_version_id: tgiqV2Id,
        publishing_account_id: 'pub-yt-sports',
        platform: 'youtube',
        publish_mode: 'manual',
        scheduled_for: new Date(Date.now() + 7200_000).toISOString(),
        title: 'Duplicate attempt',
      },
    });
    assert.equal(dupSched.status, 409, 'Duplicate publishing schedule MUST be blocked');

    // Confirm genuine manual publish with real URL
    const pubConfirm = await req('POST', `/api/publishing/${pubId}/confirm-manual`, {
      token: publisherToken,
      body: { published_url: 'https://www.youtube.com/watch?v=bangonTGIQ02' },
    });
    assert.equal(pubConfirm.status, 201);
    const postId = pubConfirm.json.publishedPostId as string;

    // Record real analytics snapshot (leaving unavailable fields NULL)
    const snapRes = await req('POST', '/api/analytics/snapshots', {
      token: publisherToken,
      body: { published_post_id: postId, window_label: '24h', views: 42500, ctr_pct: 8.4, likes: 3100 },
    });
    assert.equal(snapRes.status, 201);

    const ana = await req('GET', '/api/analytics?window=24h', { token: producerToken });
    assert.equal(ana.status, 200);
    assert.equal((ana.json.summary as Record<string, unknown>).totalViews, 42500);
    assert.equal((ana.json.summary as Record<string, unknown>).avgRetentionPct, null, 'Unavailable metrics MUST remain null');
  });

  // =========================================================================
  // TEST 2: Automatic Clipping (Clip Factory) — Both 2-Presenter & 7-Person Panel!
  // =========================================================================
  await t.test('Test 2 — Automatic Short-Form Clip Factory (2-Presenter Split & 7-Person Panel Safe)', async () => {
    // A. Trigger Clip Factory on 2-Presenter TGIQ Episode (split_2up 9:16!)
    const gen1 = await req('POST', `/api/episodes/${tgiqEpisodeId}/generate-clips`, {
      token: producerToken,
      body: { target_count: 2, framing_mode: 'split_2up', aspect_ratio: '9:16', auto_render: true },
    });
    assert.equal(gen1.status, 202);

    // B. Create a 7-Person Panel Episode (CMIIW Internet) with its own real MP4 and run Clip Factory with panel_safe!
    const ep2 = await req('POST', '/api/episodes', {
      token: producerToken,
      body: {
        show_id: 'show-cmiiw-internet',
        episode_number: 2,
        title: '7-Person Panel Test: Internet Culture Showdown',
        assigned_editor_id: 'usr-editor1',
      },
    });
    assert.equal(ep2.status, 201);
    panelEpisodeId = ep2.json.id as string;
    const panelRel = path.join(ep2.json.nas_folder_path as string, '01 Raw Footage', 'CMIIW_Panel_Wide.mp4');
    synthesizeRealMp4(path.join(testNas, panelRel), 10, 'CMIIW 7 Person Panel', 520);

    const reg2 = await req('POST', '/api/media/register', {
      token: cameraToken,
      body: { episode_id: panelEpisodeId, relative_path: panelRel, asset_role: 'raw_camera', camera_source: 'WIDE-PANEL' },
    });
    assert.equal(reg2.status, 201);

    const gen2 = await req('POST', `/api/episodes/${panelEpisodeId}/generate-clips`, {
      token: producerToken,
      body: { target_count: 2, framing_mode: 'panel_safe', aspect_ratio: '9:16', auto_render: true },
    });
    assert.equal(gen2.status, 202);

    // Run real Python + FFmpeg Clip Factory worker to drain transcribe -> detect_highlights -> render_clip!
    await runWorkerOnce(address);

    // Verify real rendered 9:16 (1080x1920) MP4 files exist on disk for BOTH shows!
    const tgiqClips = await req('GET', `/api/clips?episodeId=${tgiqEpisodeId}`, { token: producerToken });
    const panelClips = await req('GET', `/api/clips?episodeId=${panelEpisodeId}`, { token: producerToken });

    const list1 = tgiqClips.json.clips as Array<Record<string, unknown>>;
    const list2 = panelClips.json.clips as Array<Record<string, unknown>>;
    assert.ok(list1.length >= 1, 'Expected >=1 generated TGIQ 2-presenter clip');
    assert.ok(list2.length >= 1, 'Expected >=1 generated CMIIW 7-person panel clip');

    for (const c of [list1[0], list2[0]]) {
      assert.ok(c.rendered_version_id, `Clip ${c.id} must have a real rendered_version_id`);
      assert.equal(c.status, 'awaiting_review', 'Auto clips must await Producer approval, never auto-approved');
      const ver = queryOne<{ width: number; height: number; media_asset_id: string }>(
        `SELECT width, height, media_asset_id FROM video_versions WHERE id = ?`,
        c.rendered_version_id as string
      );
      assert.equal(ver?.width, 1080, 'Rendered 9:16 clip width must be 1080');
      assert.equal(ver?.height, 1920, 'Rendered 9:16 clip height must be 1920');
      const m = queryOne<{ relative_path: string; file_size_bytes: number }>(
        `SELECT relative_path, file_size_bytes FROM media_assets WHERE id = ?`,
        ver!.media_asset_id
      );
      assert.ok(m && fs.existsSync(m.relative_path) && m.file_size_bytes > 10000, 'Real rendered MP4 must exist on disk');
    }

    // Approve first clip and verify achievement unlocks
    const clipApprove = await req('POST', `/api/clips/${list1[0].id}/decision`, {
      token: producerToken,
      body: { decision: 'approved', notes: 'Great 2-up split framing and captions' },
    });
    assert.equal(clipApprove.status, 200);
  });

  // =========================================================================
  // TEST 5: Failure Handling (Missing File, Crashed Worker Lease Recovery, Direct API Fail)
  // =========================================================================
  await t.test('Test 5 — Failure Handling: Missing Files, Worker Lease Crash Recovery & Honest Direct API Fail', async () => {
    // 1. Registering a non-existent file MUST return 404
    const missing = await req('POST', '/api/media/register', {
      token: cameraToken,
      body: { episode_id: tgiqEpisodeId, relative_path: 'does/not/exist.mp4', asset_role: 'raw_camera' },
    });
    assert.equal(missing.status, 404);

    // 2. Simulate an orphaned/crashed worker job with expired lease -> worker claim MUST recover it!
    const crashJobId = 'job-crash-recovery-test';
    const pastIso = new Date(Date.now() - 600_000).toISOString();
    runSql(
      `INSERT INTO processing_jobs (id, episode_id, job_type, status, priority, payload_json, worker_id, lease_expires_at, attempt_count, max_attempts)
       VALUES (?, ?, 'proxy_transcode', 'running', 1, ?, 'dead-worker', ?, 1, 3)`,
      crashJobId,
      tgiqEpisodeId,
      JSON.stringify({ mediaAssetId: tgiqRawAssetId, sourceAbsPath: '/nonexistent/corrupted.mp4' }),
      pastIso
    );

    // Worker claims it (lease recovered -> requeued -> claimed -> fails honestly with FileNotFoundError -> non-retryable -> failed!)
    await runWorkerOnce(address);
    const failedJob = queryOne<{ status: string; error_message: string | null }>(
      `SELECT status, error_message FROM processing_jobs WHERE id = ?`,
      crashJobId
    );
    assert.equal(failedJob?.status, 'failed');
    assert.ok(failedJob?.error_message?.includes('missing') || failedJob?.error_message?.includes('Source'));

    // 3. Direct API publish without OAuth credentials MUST fail honestly (NEVER simulate publish!)
    const panelClips = await req('GET', `/api/clips?episodeId=${panelEpisodeId}`, { token: producerToken });
    const c = (panelClips.json.clips as Array<Record<string, unknown>>)[0];
    await req('POST', `/api/clips/${c.id}/decision`, { token: producerToken, body: { decision: 'approved' } });
    const schedApi = await req('POST', '/api/publishing/schedule', {
      token: publisherToken,
      body: {
        deliverable_id: c.deliverable_id,
        video_version_id: c.rendered_version_id,
        publishing_account_id: 'pub-tiktok',
        platform: 'tiktok',
        publish_mode: 'direct_api',
        scheduled_for: new Date(Date.now() + 3600_000).toISOString(),
        title: 'TikTok Direct API Honest Failure Test',
      },
    });
    assert.equal(schedApi.status, 201);
    const apiAttempt = await req('POST', `/api/publishing/${schedApi.json.id}/execute-api`, { token: publisherToken });
    assert.equal(apiAttempt.status, 422, 'Direct API without OAuth MUST fail honestly, never simulate');
    const pubRow = queryOne<{ status: string }>(`SELECT status FROM scheduled_publications WHERE id = ?`, schedApi.json.id as string);
    assert.equal(pubRow?.status, 'failed');
  });

  // =========================================================================
  // TEST 6: Backend RBAC & Permissions Enforcement
  // =========================================================================
  await t.test('Test 6 — Strict Backend RBAC Enforcement Across All Roles', async () => {
    // Camera crew cannot approve video versions
    const camApprove = await req('POST', `/api/versions/${tgiqV2Id}/decision`, {
      token: cameraToken,
      body: { decision: 'approved' },
    });
    assert.equal(camApprove.status, 403);

    // Editor cannot approve, publish, or manually change episode status back to footage_pending!
    const edApprove = await req('POST', `/api/versions/${tgiqV2Id}/decision`, {
      token: editorToken,
      body: { decision: 'approved' },
    });
    assert.equal(edApprove.status, 403);

    const edStatusOverride = await req('PATCH', `/api/episodes/${tgiqEpisodeId}`, {
      token: editorToken,
      body: { status: 'footage_pending' },
    });
    assert.equal(edStatusOverride.status, 403, 'Editors must NOT manually override episode pipeline status');

    const edPublish = await req('POST', '/api/publishing/schedule', {
      token: editorToken,
      body: {
        deliverable_id: tgiqLongFormDelId,
        video_version_id: tgiqV2Id,
        publishing_account_id: 'pub-yt-main',
        platform: 'youtube',
        scheduled_for: new Date().toISOString(),
        title: 'Editor unauthorized publish',
      },
    });
    assert.equal(edPublish.status, 403);

    // Unassigned editor (Devon) CANNOT access Maya's private episode or media!
    const devonEp = await req('GET', `/api/episodes/${tgiqEpisodeId}`, { token: unassignedEditorToken });
    assert.equal(devonEp.status, 403, 'Unassigned editor MUST NOT access unassigned episode');
    const devonMedia = await fetch(`${address}/api/media/${tgiqRawAssetId}/stream`, {
      headers: { Authorization: `Bearer ${unassignedEditorToken}` },
    });
    assert.equal(devonMedia.status, 403, 'Unassigned editor MUST NOT stream unassigned episode media');

    // External collaborator CANNOT access internal episodes or media without shareToken!
    const extEp = await req('GET', `/api/episodes/${tgiqEpisodeId}`, { token: externalToken });
    assert.equal(extEp.status, 403);
    const extSettings = await req('PATCH', '/api/settings', { token: externalToken, body: { nasFolderTemplate: ['Hacked'] } });
    assert.equal(extSettings.status, 403);

    // Reviewer cannot create users
    const revCreateUser = await req('POST', '/api/team/users', {
      token: reviewerToken,
      body: { email: 'x@bangon.tv', name: 'X', password: 'Password123!', roles: ['admin'] },
    });
    assert.equal(revCreateUser.status, 403);
  });

  // =========================================================================
  // TEST 7: Gamification Real-Data Integrity
  // =========================================================================
  await t.test('Test 7 — Gamification Progress, Streaks, Objectives & Achievements Reflect Real DB State', async () => {
    const dash = await req('GET', '/api/dashboard', { token: producerToken });
    assert.equal(dash.status, 200);
    const g = dash.json.gamification as {
      objectives: Array<{ metric_key: string; current_value: number }>;
      streaks: { currentWeeklyStreak: number; totalPublishedPosts: number };
      achievements: Array<{ code: string }>;
    };
    assert.equal(g.streaks.totalPublishedPosts, 1);
    assert.equal(g.streaks.currentWeeklyStreak, 1);
    const unlockedCodes = new Set(g.achievements.map((a) => a.code));
    assert.ok(unlockedCodes.has('VAULT_LOCKED_FIRST'), 'Expected VAULT_LOCKED_FIRST achievement');
    assert.ok(unlockedCodes.has('FIRST_APPROVED_CUT'), 'Expected FIRST_APPROVED_CUT achievement');
    assert.ok(unlockedCodes.has('CLEAN_CUT_QUALITY'), 'Expected CLEAN_CUT_QUALITY achievement');
    assert.ok(unlockedCodes.has('CLIP_FACTORY_LIVE'), 'Expected CLIP_FACTORY_LIVE achievement');
    assert.ok(unlockedCodes.has('FIRST_BROADCAST'), 'Expected FIRST_BROADCAST achievement');

    const epObj = g.objectives.find((o) => o.metric_key === 'episodes_approved');
    assert.ok(epObj && epObj.current_value >= 1, 'Monthly approved episodes objective must reflect real DB count');
  });

  // =========================================================================
  // TEST 8: Video-Only AI SEO Generator, Delete/Undo Controls & Social OAuth Config
  // =========================================================================
  await t.test('Test 8 — Video-Only AI SEO Generator, Undo/Delete Publishing & Comments, and Social Integrations', async () => {
    // 1. Video-Only AI SEO MUST refuse (422) to generate from episode title when no spoken transcript exists!
    const seoNoSpeech = await req('POST', `/api/deliverables/${tgiqLongFormDelId}/packaging/ai-generate`, { token: producerToken });
    assert.equal(seoNoSpeech.status, 422, 'AI SEO must NEVER fall back to generating from episode title without spoken video speech');

    // 2. Undo / Delete published or scheduled post cleanly reverts status back to approved
    const calBefore = await req('GET', '/api/publishing/calendar', { token: producerToken });
    const itemsBefore = calBefore.json.items as Array<{ id: string; deliverable_id: string }>;
    assert.ok(itemsBefore.length >= 1);
    const delPub = await req('DELETE', `/api/publishing/${itemsBefore[0].id}`, { token: producerToken });
    assert.equal(delPub.status, 200);
    assert.equal(delPub.json.revertedTo, 'approved');

    // 3. Delete comment works for author / producer
    const tempComment = await req('POST', `/api/versions/${tgiqV2Id}/comments`, {
      token: producerToken,
      body: { comment_type: 'timestamp', timestamp_seconds: 1.5, body: 'Temporary note to delete' },
    });
    assert.equal(tempComment.status, 201);
    const delCmt = await req('DELETE', `/api/comments/${tempComment.json.id}`, { token: producerToken });
    assert.equal(delCmt.status, 200);

    // 4. Social OAuth config saves & YouTube OAuth start builds valid Google consent URL
    const saveSoc = await req('PUT', '/api/integrations/social', {
      token: producerToken,
      body: { youtube: { clientId: 'test-client-id.apps.googleusercontent.com', clientSecret: 'test-secret' } },
    });
    assert.equal(saveSoc.status, 200);
    const ytStart = await req('GET', '/api/oauth/youtube/start', { token: producerToken });
    assert.equal(ytStart.status, 200);
    assert.ok(String(ytStart.json.authUrl).startsWith('https://accounts.google.com/o/oauth2/v2/auth'));

    // 5. Safe media unlink removes DB row while preserving the physical NAS file on disk!
    const extraPath = path.join(testNas, 'extra_unlink_test.mp4');
    synthesizeRealMp4(extraPath, 3, 'Unlink Safety Test', 330);
    const extraReg = await req('POST', '/api/media/register', {
      token: cameraToken,
      body: { episode_id: tgiqEpisodeId, relative_path: 'extra_unlink_test.mp4', asset_role: 'graphics' },
    });
    assert.equal(extraReg.status, 201);
    const extraId = (extraReg.json.asset as Record<string, unknown>).id as string;
    const delMedia = await req('DELETE', `/api/media/${extraId}`, { token: producerToken });
    assert.equal(delMedia.status, 200);
    assert.equal(delMedia.json.filePreservedOnDisk, true);
    assert.ok(fs.existsSync(extraPath), 'Physical NAS file MUST NEVER be deleted when unlinking media asset');

    // 6. Show customization (edit name, short code, description, brand color)
    const patchShow = await req('PATCH', '/api/shows/show-auction', {
      token: producerToken,
      body: { title: 'The Auction — VIP', short_name: 'AUCTV', brand_color: '#F97316', description: 'Updated strategy format' },
    });
    assert.equal(patchShow.status, 200);
    const showsRes = await req('GET', '/api/shows', { token: producerToken });
    const updatedAuction = (showsRes.json.shows as Array<Record<string, unknown>>).find((s) => s.id === 'show-auction');
    assert.equal(updatedAuction?.title, 'The Auction — VIP');
    assert.equal(updatedAuction?.short_name, 'AUCTV');

    // 7. v0.5.0: Real-data Role Leveling & XP returned on Dashboard for every role
    for (const [roleName, tok] of [
      ['producer', producerToken],
      ['editor', editorToken],
      ['camera_crew', cameraToken],
      ['publisher', publisherToken],
      ['reviewer', reviewerToken],
    ] as const) {
      const roleDash = await req('GET', '/api/dashboard', { token: tok });
      assert.equal(roleDash.status, 200, `Dashboard failed for ${roleName}`);
      const lv = (roleDash.json.gamification as { leveling?: { personal?: { level: number; totalXp: number; rankTitle: string; breakdown: unknown[] }; studio?: { level: number; totalXp: number } } }).leveling;
      assert.ok(lv?.personal && lv.personal.level >= 1 && lv.personal.totalXp >= 0, `Expected valid personal leveling for ${roleName}`);
      assert.ok(lv.personal.rankTitle.length > 0 && Array.isArray(lv.personal.breakdown));
      assert.ok(lv?.studio && lv.studio.level >= 1 && lv.studio.totalXp >= 0);
    }

    // 8. v0.5.0: Bulk delete clips (skips scheduled/published clips cleanly, deletes unscheduled clips)
    const epClipsBefore = await req('GET', `/api/clips?episodeId=${tgiqEpisodeId}`, { token: producerToken });
    const tgiqClipList = (epClipsBefore.json.clips as Array<{ id: string }>) || [];
    if (tgiqClipList.length > 0) {
      const bulkDel = await req('POST', '/api/clips/batch-action', {
        token: producerToken,
        body: { clip_ids: [tgiqClipList[0].id], action: 'delete', explicit_confirm: true },
      });
      assert.equal(bulkDel.status, 200);
      assert.equal(bulkDel.json.succeeded, 1);
      const afterDel = await req('GET', `/api/clips?episodeId=${tgiqEpisodeId}`, { token: producerToken });
      assert.ok(!(afterDel.json.clips as Array<{ id: string }>).some((c) => c.id === tgiqClipList[0].id));
    }

    // 9. v0.6.0: Transcript-Grounded AI SEO extracts real spoken topics, takeaways & video-length chapters!
    const trId = 'tr-seo-grounding-test';
    runSql(
      `INSERT INTO transcripts (id, episode_id, media_asset_id, engine, language, full_text)
       VALUES (?, ?, ?, 'whisper_metal_test', 'en', ?)`,
      trId,
      tgiqEpisodeId,
      tgiqRawAssetId,
      'Why does Kampala street food taste so incredible when exploring Uganda? Today we visited Nakasero Market and tried Rolex chapati with fresh mangoes. The real surprise in Kampala was seeing the rooftop football pitches at sunset.'
    );
    const sampleSegs: Array<[number, number, string]> = [
      [0.0, 22.0, 'Why does Kampala street food taste so incredible when exploring Uganda?'],
      [25.0, 68.0, 'Today we visited Nakasero Market and tried Rolex chapati with fresh mangoes and grilled tilapia.'],
      [75.0, 145.0, 'The real surprise in Kampala was seeing the rooftop football pitches at sunset with local players.'],
    ];
    sampleSegs.forEach(([s0, s1, txt], idx) => {
      runSql(
        `INSERT INTO transcript_segments (id, transcript_id, segment_index, start_seconds, end_seconds, text, words_json)
         VALUES (?, ?, ?, ?, ?, ?, '[]')`,
        `ts-seo-${idx}`,
        trId,
        idx,
        s0,
        s1,
        txt
      );
    });
    const groundedSeo = await req('POST', `/api/deliverables/${tgiqLongFormDelId}/packaging/ai-generate`, { token: producerToken });
    assert.equal(groundedSeo.status, 200);
    const gs = groundedSeo.json.suggestion as {
      primary_title: string;
      description: string;
      keywords: string[];
      hashtags: string[];
      groundedIn: { source: string; segmentCount: number; wordCount: number; detectedTopics: string[] };
    };
    assert.equal(gs.groundedIn.source, 'video_transcript');
    assert.equal(gs.groundedIn.segmentCount, 3);
    assert.ok(gs.groundedIn.wordCount >= 25);
    assert.ok(
      gs.description.toLowerCase().includes('kampala') || gs.keywords.some((k) => k.toLowerCase().includes('kampala')),
      'SEO must reflect actual spoken words from the transcript (Kampala/Uganda/Nakasero)'
    );
    assert.ok(!gs.primary_title.toLowerCase().includes('ownership'), 'Unrelated episode placeholder title must NOT bleed into video-grounded SEO title');
    assert.ok(!gs.description.includes('35:00'), 'Chapters must never fabricate timestamps beyond real video length');
  });
});
