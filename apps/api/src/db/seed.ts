import crypto from 'node:crypto';
import { applyMigrations, queryOne, runSql, withTransaction } from './connection.js';
import { config } from '../config.js';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function seedDatabase(overridePath?: string) {
  applyMigrations(overridePath);

  withTransaction(() => {
    const orgId = 'org-bangon';
    runSql(
      `INSERT OR IGNORE INTO organisations (id, name, slug, settings_json) VALUES (?, ?, ?, ?)`,
      orgId,
      'Bang On Entertainment',
      'bang-on-entertainment',
      JSON.stringify({
        aiProvider: config.aiProvider,
        aiModel: config.aiModel,
        whisperEngine: config.whisperEngine,
        nasFolderTemplate: [
          '01 Raw Footage',
          '02 Audio',
          '03 Graphics',
          '04 Editing Projects',
          '05 Review Versions',
          '06 Final Exports',
          '07 Short Form',
          '08 Thumbnails',
          '09 Transcripts',
        ],
      })
    );

    // Roles
    const roles: Array<[string, string, string, string]> = [
      ['role-admin', 'admin', 'Administrator', 'Manage users, settings, integrations, permissions and all projects.'],
      ['role-producer', 'producer', 'Producer', 'Manage episodes, assign editors, review content, approve deliverables and oversee publishing.'],
      ['role-camera', 'camera_crew', 'Camera Crew', 'Submit footage, upload recorded media and update handover status.'],
      ['role-editor', 'editor', 'Editor', 'Access assigned media, update editing tasks, submit versions and address review feedback.'],
      ['role-reviewer', 'reviewer', 'Reviewer', 'Watch assigned content and leave frame-accurate feedback and annotations.'],
      ['role-publisher', 'publisher', 'Publisher', 'Access approved content, manage scheduling and publish to authorised accounts.'],
      ['role-external', 'external_collaborator', 'External Collaborator', 'Limited access to explicitly shared projects or expiring review links.'],
    ];
    for (const [id, code, name, desc] of roles) {
      runSql(`INSERT OR IGNORE INTO roles (id, code, name, description) VALUES (?, ?, ?, ?)`, id, code, name, desc);
    }

    // Core Bang On Team (multi-role support; dev password = BangOn2026!)
    const defaultPw = hashPassword('BangOn2026!');
    const users: Array<{
      id: string;
      email: string;
      name: string;
      title: string;
      color: string;
      roles: string[];
    }> = [
      {
        id: 'usr-liban',
        email: 'liban@bangon.tv',
        name: 'Liban',
        title: 'Director & Executive Producer',
        color: '#10B981',
        roles: ['role-admin', 'role-producer', 'role-reviewer', 'role-publisher'],
      },
      {
        id: 'usr-kieran',
        email: 'kieran@bangon.tv',
        name: 'Kieran',
        title: 'Co-Founder & Systems Lead',
        color: '#38BDF8',
        roles: ['role-admin', 'role-producer'],
      },
      {
        id: 'usr-altay',
        email: 'altay@bangon.tv',
        name: 'Altay',
        title: 'Technical Operator',
        color: '#F59E0B',
        roles: ['role-producer', 'role-camera', 'role-editor'],
      },
      {
        id: 'usr-camera',
        email: 'camera@bangon.tv',
        name: 'Sam (Camera Crew)',
        title: 'Lead Camera Operator',
        color: '#6366F1',
        roles: ['role-camera'],
      },
      {
        id: 'usr-editor1',
        email: 'maya@bangon.tv',
        name: 'Maya (Editor)',
        title: 'Senior Long-Form & Short-Form Editor',
        color: '#EC4899',
        roles: ['role-editor'],
      },
      {
        id: 'usr-editor2',
        email: 'devon@bangon.tv',
        name: 'Devon (Editor)',
        title: 'Short-Form Specialist',
        color: '#8B5CF6',
        roles: ['role-editor'],
      },
      {
        id: 'usr-reviewer',
        email: 'jordan@bangon.tv',
        name: 'Jordan (Reviewer)',
        title: 'Creative Reviewer',
        color: '#14B8A6',
        roles: ['role-reviewer'],
      },
      {
        id: 'usr-publisher',
        email: 'priya@bangon.tv',
        name: 'Priya (Content Team)',
        title: 'Channel & Distribution Manager',
        color: '#F97316',
        roles: ['role-publisher', 'role-reviewer'],
      },
      {
        id: 'usr-external',
        email: 'guest@partner.example',
        name: 'External Reviewer',
        title: 'External Collaborator',
        color: '#64748B',
        roles: ['role-external'],
      },
    ];

    for (const u of users) {
      const existing = queryOne('SELECT id FROM users WHERE id = ?', u.id);
      if (!existing) {
        runSql(
          `INSERT INTO users (id, organisation_id, email, name, password_hash, avatar_color, title) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          u.id,
          orgId,
          u.email,
          u.name,
          defaultPw,
          u.color,
          u.title
        );
      }
      for (const r of u.roles) {
        runSql(`INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)`, u.id, r);
      }
    }

    // Storage location (6-Bay NAS / Local Sandbox)
    runSql(
      `INSERT OR IGNORE INTO storage_locations (id, organisation_id, name, kind, root_path, is_online, total_bytes, free_bytes, last_seen_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`,
      'stor-nas-primary',
      orgId,
      'Bang On 6-Bay NAS (Primary Vault)',
      'nas_smb',
      config.nasRootPath,
      48 * 1024 * 1024 * 1024 * 1024,
      36 * 1024 * 1024 * 1024 * 1024
    );

    // Shows & Editions (100% aligned with Bang On Back Office)
    const shows = [
      {
        id: 'show-cmiiw',
        parentId: null,
        type: 'parent_brand',
        title: "Correct Me If I'm Wrong",
        shortName: 'CMIIW',
        slug: 'correct-me-if-im-wrong',
        format: 'Competitive 3v3 panel game show with host (7 people)',
        desc: 'Parent brand with Sports, Internet and Music editions. Two teams of three compete across multiple rounds.',
        logo: '/brand/bang-on-logo-dark.png',
        color: '#3B82F6',
        runtime: 55,
        template: { long_form: 1, trailer: 1, short_clip: 10, thumbnail: 3, promo: 1 },
        clipping: {
          defaultFraming: 'panel_safe',
          targetCount: 10,
          minDurationSec: 18,
          maxDurationSec: 58,
          speakerCount: 7,
          priorities: ['funny_answers', 'competitive_tension', 'unexpected_mistakes', 'group_reactions'],
          promptHint: 'Prioritise hilarious wrong answers, sudden plot twists, team banter, buzzer tension, and full-panel laughter.',
        },
      },
      {
        id: 'show-cmiiw-sports',
        parentId: 'show-cmiiw',
        type: 'edition',
        title: "Correct Me If I'm Wrong – Sports",
        shortName: 'CMIIW-S',
        slug: 'cmiiw-sports',
        format: '3v3 Sports Panel Game Show',
        desc: 'Sporting knowledge, athletes, teams, sporting history and debates.',
        logo: '/brand/cmiiw-sports.png',
        color: '#3B82F6',
        runtime: 55,
        template: { long_form: 1, trailer: 1, short_clip: 10, thumbnail: 3, promo: 1 },
        clipping: {
          defaultFraming: 'panel_safe',
          targetCount: 10,
          minDurationSec: 18,
          maxDurationSec: 58,
          speakerCount: 7,
          priorities: ['sports_hot_takes', 'funny_mistakes', 'competitive_tension', 'reactions'],
          promptHint: 'Highlight bold sports claims, wild guesses, panel roasts, and nail-biting final round moments.',
        },
      },
      {
        id: 'show-cmiiw-internet',
        parentId: 'show-cmiiw',
        type: 'edition',
        title: "Correct Me If I'm Wrong – Internet",
        shortName: 'CMIIW-I',
        slug: 'cmiiw-internet',
        format: '3v3 Internet Culture Panel Game Show',
        desc: 'Internet culture, viral moments, content creators, social media and online entertainment.',
        logo: '/brand/cmiiw-internet.png',
        color: '#EC4899',
        runtime: 55,
        template: { long_form: 1, trailer: 1, short_clip: 10, thumbnail: 3, promo: 1 },
        clipping: {
          defaultFraming: 'panel_safe',
          targetCount: 10,
          minDurationSec: 15,
          maxDurationSec: 55,
          speakerCount: 7,
          priorities: ['viral_banter', 'unexpected_answers', 'reactions', 'comedy'],
          promptHint: 'Capture punchy viral internet references, shocked panel reactions, and quick comedic exchanges.',
        },
      },
      {
        id: 'show-cmiiw-music',
        parentId: 'show-cmiiw',
        type: 'edition',
        title: "Correct Me If I'm Wrong – Music",
        shortName: 'CMIIW-M',
        slug: 'cmiiw-music',
        format: '3v3 Music Panel Game Show (Planned)',
        desc: 'Music, artists, songs, albums and music culture.',
        logo: '/brand/cmiiw-music.png',
        color: '#A855F7',
        runtime: 55,
        template: { long_form: 1, trailer: 1, short_clip: 10, thumbnail: 3, promo: 1 },
        clipping: {
          defaultFraming: 'panel_safe',
          targetCount: 10,
          minDurationSec: 18,
          maxDurationSec: 58,
          speakerCount: 7,
          priorities: ['music_debates', 'funny_answers', 'reactions'],
          promptHint: 'Highlight controversial music rankings, album debates, and hilarious misses.',
        },
      },
      {
        id: 'show-tgiq',
        parentId: null,
        type: 'show',
        title: 'The Game In Question',
        shortName: 'TGIQ',
        slug: 'the-game-in-question',
        format: 'Two-presenter investigative football discussion (~90 mins)',
        desc: 'A research-led football programme investigating the decisions, finances, strategies and controversies shaping modern football.',
        logo: '/brand/bang-on-logo-dark.png',
        color: '#10B981',
        runtime: 90,
        template: { long_form: 1, trailer: 1, short_clip: 6, thumbnail: 2, promo: 0 },
        clipping: {
          defaultFraming: 'split_2up',
          targetCount: 6,
          minDurationSec: 25,
          maxDurationSec: 60,
          speakerCount: 2,
          priorities: ['strong_football_opinions', 'investigative_insights', 'debates', 'strong_hooks'],
          promptHint: 'Select sharp football arguments, compelling financial/tactical breakdowns, and clear opening hooks with complete payoffs.',
        },
      },
      {
        id: 'show-auction',
        parentId: null,
        type: 'show',
        title: 'The Auction',
        shortName: 'AUCT',
        slug: 'the-auction',
        format: 'Competitive strategy auction game show (auctioneer + bidders)',
        desc: 'Contestants bid with a fictional budget to assemble the ultimate collection and defend their strategy.',
        logo: '/brand/bang-on-logo-dark.png',
        color: '#F59E0B',
        runtime: 50,
        template: { long_form: 1, trailer: 0, short_clip: 8, thumbnail: 2, promo: 0 },
        clipping: {
          defaultFraming: 'active_speaker',
          targetCount: 8,
          minDurationSec: 20,
          maxDurationSec: 55,
          speakerCount: 5,
          priorities: ['bidding_wars', 'strategic_bluffs', 'unexpected_outcomes', 'reactions'],
          promptHint: 'Prioritise dramatic bidding wars, overpriced bluffs, last-second steals, and shocked reactions.',
        },
      },
      {
        id: 'show-lic',
        parentId: null,
        type: 'show',
        title: 'Louder in Court',
        shortName: 'LIC',
        slug: 'louder-in-court',
        format: 'Courtroom entertainment debate (judge + 2 opposing debaters)',
        desc: 'Two opposing debaters battle with evidence and counterarguments before an entertainment judge.',
        logo: '/brand/bang-on-logo-dark.png',
        color: '#EF4444',
        runtime: 45,
        template: { long_form: 1, trailer: 0, short_clip: 8, thumbnail: 2, promo: 0 },
        clipping: {
          defaultFraming: 'split_2up',
          targetCount: 8,
          minDurationSec: 20,
          maxDurationSec: 60,
          speakerCount: 3,
          priorities: ['heated_arguments', 'sharp_rebuttals', 'judge_interjections', 'entertaining_verdicts'],
          promptHint: 'Focus on devastating rebuttals, courtroom objections, tense cross-examination, and dramatic judge verdicts.',
        },
      },
    ];

    for (const s of shows) {
      runSql(
        `INSERT OR IGNORE INTO shows (id, organisation_id, parent_show_id, show_type, title, short_name, slug, format, description, logo_path, brand_color, target_runtime_mins, deliverable_template_json, clipping_strategy_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        s.id,
        orgId,
        s.parentId,
        s.type,
        s.title,
        s.shortName,
        s.slug,
        s.format,
        s.desc,
        s.logo,
        s.color,
        s.runtime,
        JSON.stringify(s.template),
        JSON.stringify(s.clipping)
      );

      // Season 1 for all episode-bearing shows/editions
      if (s.type !== 'parent_brand') {
        const seasonId = `sea-${s.slug}-s1`;
        runSql(
          `INSERT OR IGNORE INTO seasons (id, show_id, season_number, title, target_episode_count) VALUES (?, ?, 1, 'Season 01', ?)`,
          seasonId,
          s.id,
          s.slug === 'the-game-in-question' ? 4 : 4
        );

        // Show-specific Branding & Caption Presets
        runSql(
          `INSERT OR IGNORE INTO branding_presets (id, organisation_id, show_id, name, logo_asset_path, logo_position, primary_color, accent_color)
           VALUES (?, ?, ?, ?, ?, 'top_right', ?, ?)`,
          `brand-${s.slug}`,
          orgId,
          s.id,
          `${s.shortName} Broadcast Brand`,
          'apps/web/public/brand/bang-on-transparent.png',
          s.color,
          '#FFFFFF'
        );

        runSql(
          `INSERT OR IGNORE INTO caption_presets (id, organisation_id, show_id, name, font_family, font_size, primary_color, highlight_color, animation_style)
           VALUES (?, ?, ?, ?, 'Arial Black', 62, '#FFFFFF', ?, 'karaoke_highlight')`,
          `cap-${s.slug}`,
          orgId,
          s.id,
          `${s.shortName} Bold Karaoke`,
          s.color === '#3B82F6' ? '#FACC15' : s.color
        );
      }
    }

    // Publishing Accounts (Honest manual mode by default until OAuth connected)
    const accounts: Array<[string, string, string, string]> = [
      ['pub-yt-main', 'youtube', 'Bang On Entertainment (Main YouTube)', 'UC_BANGON_MAIN'],
      ['pub-yt-sports', 'youtube', 'Bang On Sports (TGIQ YouTube)', 'UC_BANGON_SPORTS'],
      ['pub-yt-shorts', 'youtube_shorts', 'Bang On Shorts', 'UC_BANGON_MAIN'],
      ['pub-tiktok', 'tiktok', '@bangonentertainment (TikTok)', 'tiktok_bangon'],
      ['pub-ig-reels', 'instagram_reels', '@bangonentertainment (Instagram Reels)', 'ig_bangon'],
      ['pub-fb-reels', 'facebook_reels', 'Bang On Entertainment (Facebook)', 'fb_bangon'],
    ];
    for (const [id, platform, name, channelId] of accounts) {
      runSql(
        `INSERT OR IGNORE INTO publishing_accounts (id, organisation_id, platform, account_name, channel_id, auth_mode)
         VALUES (?, ?, ?, ?, ?, 'manual')`,
        id,
        orgId,
        platform,
        name,
        channelId
      );
    }

    // Monthly & Daily Production Objectives (Real-data calculated!)
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const dayEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59)).toISOString();

    const objectives: Array<[string, string, string, string, number, string, string]> = [
      ['obj-month-ep', 'monthly', 'Approve 16 Full-Length Episodes (Launch Slate)', 'episodes_approved', 16, monthStart, monthEnd],
      ['obj-month-clips', 'monthly', 'Approve 96 Short-Form Clips in Clip Factory', 'clips_approved', 96, monthStart, monthEnd],
      ['obj-month-handover', 'monthly', 'Verify 16 Camera Footage Handovers (SHA-256)', 'handovers_verified', 16, monthStart, monthEnd],
      ['obj-month-pub', 'monthly', 'Publish 24 Deliverables Across Channels', 'posts_published', 24, monthStart, monthEnd],
      ['obj-daily-tasks', 'daily', 'Complete 5 Post-Production Tasks Today', 'tasks_completed', 5, dayStart, dayEnd],
    ];
    for (const [id, scope, title, metricKey, target, start, end] of objectives) {
      runSql(
        `INSERT OR IGNORE INTO production_objectives (id, organisation_id, scope, title, metric_key, target_value, period_start, period_end)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        orgId,
        scope,
        title,
        metricKey,
        target,
        start,
        end
      );
    }

    // Starter Slate Episodes (clean footage_pending state — zero fabricated analytics or fake progress!)
    const starterEpisodes = [
      {
        id: 'ep-tgiq-01',
        showId: 'show-tgiq',
        seasonId: 'sea-the-game-in-question-s1',
        num: 1,
        code: 'TGIQ-S01E01',
        title: 'Did Financial Fair Play Actually Fix Football?',
        editor: 'usr-editor1',
        deadlineDays: 5,
        instructions: '90-min two-presenter deep dive. Sync A-Cam, B-Cam, wide master, and dual lav mics. Insert tactical stat cards from 03 Graphics.',
      },
      {
        id: 'ep-cmiiw-i-01',
        showId: 'show-cmiiw-internet',
        seasonId: 'sea-cmiiw-internet-s1',
        num: 1,
        code: 'CMIIW-I-S01E01',
        title: 'Internet Edition — Pilot: Viral Hoaxes & Creator Chaos',
        editor: 'usr-editor1',
        deadlineDays: 7,
        instructions: '7-person studio panel (host + 3v3). Fast reaction cuts, keep score graphics legible, flag top 10 funniest moments for Clip Factory.',
      },
      {
        id: 'ep-cmiiw-s-01',
        showId: 'show-cmiiw-sports',
        seasonId: 'sea-cmiiw-sports-s1',
        num: 1,
        code: 'CMIIW-S-S01E01',
        title: 'Sports Edition — Premier League Legends & Wild Misses',
        editor: 'usr-editor2',
        deadlineDays: 9,
        instructions: '7-person sports panel. Emphasize buzzer tension and team celebrations.',
      },
      {
        id: 'ep-auction-01',
        showId: 'show-auction',
        seasonId: 'sea-the-auction-s1',
        num: 1,
        code: 'AUCT-S01E01',
        title: 'The £100M Ultimate Five-a-Side Auction',
        editor: null,
        deadlineDays: 12,
        instructions: 'Keep budget overlay synced with auctioneer bids. Highlight major bidding wars.',
      },
      {
        id: 'ep-lic-01',
        showId: 'show-lic',
        seasonId: 'sea-louder-in-court-s1',
        num: 1,
        code: 'LIC-S01E01',
        title: 'Case 01: Streaming Ruined Music Albums Forever',
        editor: 'usr-editor2',
        deadlineDays: 10,
        instructions: 'Judge + 2 debaters. Cut tightly on objections and final verdict reveal.',
      },
    ];

    for (const ep of starterEpisodes) {
      const exists = queryOne('SELECT id FROM episodes WHERE id = ?', ep.id);
      if (exists) continue;
      const deadline = new Date(Date.now() + ep.deadlineDays * 86400_000).toISOString();
      const showRow = queryOne<{ title: string; deliverable_template_json: string }>(
        'SELECT title, deliverable_template_json FROM shows WHERE id = ?',
        ep.showId
      )!;
      const nasPath = `Bang On/Shows/${showRow.title}/Season 01/Episode ${String(ep.num).padStart(2, '0')}`;
      runSql(
        `INSERT INTO episodes (id, show_id, season_id, episode_number, title, code, status, assigned_producer_id, assigned_editor_id, edit_deadline, editing_instructions, nas_folder_path)
         VALUES (?, ?, ?, ?, ?, ?, 'footage_pending', 'usr-liban', ?, ?, ?, ?)`,
        ep.id,
        ep.showId,
        ep.seasonId,
        ep.num,
        ep.title,
        ep.code,
        ep.editor,
        deadline,
        ep.instructions,
        nasPath
      );

      // Create required Long-Form & Thumbnail deliverables from show template
      const tpl = JSON.parse(showRow.deliverable_template_json) as Record<string, number>;
      if ((tpl.long_form || 0) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'long_form', ?, 'not_started', 1, ?, ?, '16:9', '["youtube"]')`,
          `del-${ep.id}-main`,
          ep.id,
          `${ep.code} — Full Episode`,
          ep.editor,
          deadline
        );
      }
      if ((tpl.trailer || 0) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'trailer', ?, 'not_started', 1, ?, ?, '16:9', '["youtube","instagram_reels","tiktok"]')`,
          `del-${ep.id}-trailer`,
          ep.id,
          `${ep.code} — Official Trailer`,
          ep.editor,
          deadline
        );
      }
      if ((tpl.thumbnail || 0) >= 1) {
        runSql(
          `INSERT INTO deliverables (id, episode_id, deliverable_type, title, status, is_required, assigned_editor_id, deadline, aspect_ratio, target_platforms_json)
           VALUES (?, ?, 'thumbnail', ?, 'not_started', 1, 'usr-publisher', ?, '16:9', '["youtube"]')`,
          `del-${ep.id}-thumb`,
          ep.id,
          `${ep.code} — Main Thumbnail Pack`,
          deadline
        );
      }

      // Create initial handover task for camera crew
      runSql(
        `INSERT INTO tasks (id, episode_id, title, description, task_type, status, priority, assigned_to_id, assigned_by_id, due_at)
         VALUES (?, ?, ?, ?, 'ingest', 'todo', 'high', 'usr-camera', 'usr-liban', ?)`,
        `tsk-${ep.id}-ingest`,
        ep.id,
        `Footage Handover — ${ep.code}`,
        'Upload/link raw camera cards, audio stems and graphics to NAS vault and verify SHA-256 checksums.',
        new Date(Date.now() + 2 * 86400_000).toISOString()
      );
    }
  });
}

// Execute when run directly via `tsx apps/api/src/db/seed.ts`
if (process.argv[1]?.endsWith('seed.ts')) {
  seedDatabase();
  console.log(`[db:seed] Bang On Entertainment database seeded at ${config.sqlitePath}`);
}
