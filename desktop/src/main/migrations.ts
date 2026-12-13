import type { DatabaseSync } from 'node:sqlite';

/**
 * 数据库结构版本。
 *
 * 之前只有 `CREATE TABLE IF NOT EXISTS`，老库不会补列，也没有版本号。
 * 现在用 `PRAGMA user_version` 记录版本，迁移只能顺序向前，每一步都必须幂等，
 * 这样「给 videos 加 kind/source」这类改动才有地方落。
 */
export const LATEST_SCHEMA_VERSION = 15;

interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'baseline',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          version INTEGER PRIMARY KEY,
          name TEXT NOT NULL DEFAULT '',
          applied_at INTEGER NOT NULL
        );
      `);
      db.prepare(
        'INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(1, 'baseline', Date.now());
    }
  },
  {
    version: 2,
    name: 'trash',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS trash (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          video_id INTEGER NOT NULL,
          uid TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          owner TEXT NOT NULL DEFAULT '',
          track_count INTEGER NOT NULL DEFAULT 0,
          line_count INTEGER NOT NULL DEFAULT 0,
          has_summary INTEGER NOT NULL DEFAULT 0,
          has_note INTEGER NOT NULL DEFAULT 0,
          payload TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_trash_created ON trash(created_at DESC);
      `);
    }
  },
  {
    version: 3,
    name: 'browser',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          favicon TEXT,
          visited_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_history_visited ON history(visited_at DESC);
        CREATE INDEX IF NOT EXISTS idx_history_url ON history(url);

        CREATE TABLE IF NOT EXISTS bookmarks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT '',
          favicon TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS downloads (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT NOT NULL,
          filename TEXT NOT NULL DEFAULT '',
          path TEXT NOT NULL DEFAULT '',
          state TEXT NOT NULL DEFAULT 'progressing',
          total INTEGER NOT NULL DEFAULT 0,
          received INTEGER NOT NULL DEFAULT 0,
          started_at INTEGER NOT NULL,
          finished_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_downloads_started ON downloads(started_at DESC);
      `);
    }
  },
  {
    version: 4,
    name: 'item-kind',
    up: (db) => {
      db.exec(`
        ALTER TABLE videos ADD COLUMN kind TEXT NOT NULL DEFAULT '';
        ALTER TABLE videos ADD COLUMN source TEXT NOT NULL DEFAULT '';
      `);
      db.exec(`
        UPDATE videos SET kind = CASE
          WHEN url LIKE '%bilibili.com%' OR url LIKE '%b23.tv%' THEN 'video'
          WHEN url LIKE '%youtube.com%' OR url LIKE '%youtu.be%' THEN 'youtube'
          WHEN url LIKE 'file://%' THEN 'local'
          ELSE 'page'
        END
        WHERE kind = '';
      `);
      db.exec(`
        UPDATE videos SET source = CASE
          WHEN url LIKE '%bilibili.com%' OR url LIKE '%b23.tv%' THEN 'bilibili'
          WHEN url LIKE '%youtube.com%' OR url LIKE '%youtu.be%' THEN 'youtube'
          WHEN url LIKE 'file://%' THEN 'local'
          ELSE 'web'
        END
        WHERE source = '';
      `);
    }
  },
  {
    version: 5,
    name: 'summary-verification',
    up: (db) => {
      // 联网核对结果随总结一起保存，重开视频时仍能看到证据与判定。
      const table = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='summaries'")
        .get();
      if (!table) return;
      const columns = db.prepare('PRAGMA table_info(summaries)').all() as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'verification_json')) {
        db.exec('ALTER TABLE summaries ADD COLUMN verification_json TEXT');
      }
    }
  },
  {
    version: 6,
    name: 'knowledge-base',
    up: (db) => {
      // 跨视频知识库：字幕/总结/笔记切块 + 向量；向量按模型区分。
      db.exec(`
        CREATE TABLE IF NOT EXISTS kb_chunks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          video_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          start_ms INTEGER NOT NULL DEFAULT 0,
          end_ms INTEGER NOT NULL DEFAULT 0,
          text TEXT NOT NULL,
          hash TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kb_chunks_video ON kb_chunks(video_id);
        CREATE INDEX IF NOT EXISTS kb_chunks_hash ON kb_chunks(hash);
        CREATE TABLE IF NOT EXISTS kb_vectors (
          chunk_id INTEGER PRIMARY KEY,
          model TEXT NOT NULL,
          dim INTEGER NOT NULL,
          vector BLOB NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kb_vectors_model ON kb_vectors(model);
      `);
    }
  },
  {
    version: 7,
    name: 'knowledge-state',
    up: (db) => {
      // 知识库学习状态：未学 / 学习中 / 待复习 / 已掌握；每篇视频一行。
      db.exec(`
        CREATE TABLE IF NOT EXISTS kb_states (
          video_id INTEGER PRIMARY KEY,
          status TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kb_states_status ON kb_states(status);
      `);
    }
  },
  {
    version: 8,
    name: 'knowledge-memory',
    up: (db) => {
      // 问答历史（含引用视频，用于双向链接）与复习卡片。
      db.exec(`
        CREATE TABLE IF NOT EXISTS kb_qa (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          question TEXT NOT NULL,
          answer TEXT NOT NULL DEFAULT '',
          mode TEXT NOT NULL DEFAULT 'ask',
          scope_label TEXT NOT NULL DEFAULT '全部文档',
          hits_json TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS kb_mentions (
          qa_id INTEGER NOT NULL,
          video_id INTEGER NOT NULL,
          PRIMARY KEY (qa_id, video_id)
        );
        CREATE INDEX IF NOT EXISTS kb_mentions_video ON kb_mentions(video_id);
        CREATE TABLE IF NOT EXISTS kb_cards (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          video_id INTEGER,
          front TEXT NOT NULL,
          back TEXT NOT NULL,
          due_at INTEGER NOT NULL,
          interval_days INTEGER NOT NULL DEFAULT 0,
          streak INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS kb_cards_due ON kb_cards(due_at);
      `);
    }
  },
  {
    version: 9,
    name: 'bookmark-folders',
    up: (db) => {
      // 书签从「一条平铺列表」升级为「书签栏 + 文件夹」；folder = '' 表示书签栏。
      const columns = db.prepare('PRAGMA table_info(bookmarks)').all() as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'folder')) {
        db.exec("ALTER TABLE bookmarks ADD COLUMN folder TEXT NOT NULL DEFAULT ''");
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS bookmark_folders (
          name TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_bookmarks_folder ON bookmarks(folder);
      `);
    }
  },
  {
    version: 10,
    name: 'reading-list',
    up: (db) => {
      // 稍后阅读：保存网址和标题，read_at 为空表示未读。
      db.exec(`
        CREATE TABLE IF NOT EXISTS reading_list (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT '',
          favicon TEXT,
          added_at INTEGER NOT NULL,
          read_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_reading_added ON reading_list(added_at DESC);
      `);
    }
  },
  {
    version: 11,
    name: 'agenda',
    up: (db) => {
      // 随身窗口的任务 / 倒计时：任务用 start_at + end_at，倒计时只用 end_at。
      // *_notified 由主进程的提醒扫描写入，重启后不会重复提醒。
      db.exec(`
        CREATE TABLE IF NOT EXISTS agenda_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          kind TEXT NOT NULL DEFAULT 'task',
          title TEXT NOT NULL,
          start_at INTEGER,
          end_at INTEGER NOT NULL,
          done INTEGER NOT NULL DEFAULT 0,
          start_notified INTEGER NOT NULL DEFAULT 0,
          end_notified INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agenda_end ON agenda_items(end_at);
      `);
    }
  },
  {
    version: 12,
    name: 'agenda-repeat-remind',
    up: (db) => {
      // 任务重复与提前提醒：老库补列，默认不重复、不提前。
      const columns = db.prepare('PRAGMA table_info(agenda_items)').all() as Array<{ name: string }>;
      if (!columns.some((column) => column.name === 'lead_minutes')) {
        db.exec('ALTER TABLE agenda_items ADD COLUMN lead_minutes INTEGER NOT NULL DEFAULT 0');
      }
      if (!columns.some((column) => column.name === 'repeat_kind')) {
        db.exec("ALTER TABLE agenda_items ADD COLUMN repeat_kind TEXT NOT NULL DEFAULT ''");
      }
    }
  },
  {
    version: 13,
    name: 'agenda-groups-subtasks-focus',
    up: (db) => {
      const columns = db.prepare('PRAGMA table_info(agenda_items)').all() as Array<{ name: string }>;
      const add = (name: string, sql: string) => {
        if (!columns.some((column) => column.name === name)) db.exec(sql);
      };
      add('group_name', "ALTER TABLE agenda_items ADD COLUMN group_name TEXT NOT NULL DEFAULT ''");
      add('tags', "ALTER TABLE agenda_items ADD COLUMN tags TEXT NOT NULL DEFAULT ''");
      add('completed_at', 'ALTER TABLE agenda_items ADD COLUMN completed_at INTEGER');
      add(
        'repeat_mode',
        "ALTER TABLE agenda_items ADD COLUMN repeat_mode TEXT NOT NULL DEFAULT 'complete'"
      );
      db.exec(`
        CREATE TABLE IF NOT EXISTS agenda_subtasks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          task_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          done INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agenda_subtasks_task ON agenda_subtasks(task_id);

        CREATE TABLE IF NOT EXISTS focus_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          mode TEXT NOT NULL DEFAULT 'timer',
          timer_minutes INTEGER NOT NULL DEFAULT 25,
          running INTEGER NOT NULL DEFAULT 0,
          phase TEXT NOT NULL DEFAULT 'work',
          rounds INTEGER NOT NULL DEFAULT 0,
          remaining_ms INTEGER NOT NULL DEFAULT 1500000,
          started_at INTEGER,
          updated_at INTEGER NOT NULL
        );
        INSERT OR IGNORE INTO focus_state (id, updated_at) VALUES (1, 0);

        CREATE TABLE IF NOT EXISTS focus_sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          mode TEXT NOT NULL,
          phase TEXT NOT NULL,
          started_at INTEGER NOT NULL,
          ended_at INTEGER NOT NULL,
          seconds INTEGER NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_focus_sessions_ended ON focus_sessions(ended_at DESC);
      `);
    }
  },
  {
    version: 14,
    name: 'agenda-repeat-custom-focus-nested-subtasks',
    up: (db) => {
      const agenda = db.prepare('PRAGMA table_info(agenda_items)').all() as Array<{ name: string }>;
      const addAgenda = (name: string, sql: string) => {
        if (!agenda.some((column) => column.name === name)) db.exec(sql);
      };
      addAgenda('repeat_interval', 'ALTER TABLE agenda_items ADD COLUMN repeat_interval INTEGER NOT NULL DEFAULT 1');
      addAgenda('repeat_unit', "ALTER TABLE agenda_items ADD COLUMN repeat_unit TEXT NOT NULL DEFAULT 'day'");
      const subtasks = db.prepare('PRAGMA table_info(agenda_subtasks)').all() as Array<{ name: string }>;
      if (!subtasks.some((column) => column.name === 'parent_id')) {
        db.exec('ALTER TABLE agenda_subtasks ADD COLUMN parent_id INTEGER');
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_agenda_subtasks_parent ON agenda_subtasks(parent_id);');
      const focus = db.prepare('PRAGMA table_info(focus_state)').all() as Array<{ name: string }>;
      const addFocus = (name: string, sql: string) => {
        if (!focus.some((column) => column.name === name)) db.exec(sql);
      };
      addFocus('work_minutes', 'ALTER TABLE focus_state ADD COLUMN work_minutes INTEGER NOT NULL DEFAULT 25');
      addFocus('short_minutes', 'ALTER TABLE focus_state ADD COLUMN short_minutes INTEGER NOT NULL DEFAULT 5');
      addFocus('long_minutes', 'ALTER TABLE focus_state ADD COLUMN long_minutes INTEGER NOT NULL DEFAULT 15');
    }
  },
  {
    version: 15,
    name: 'memos',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS memos (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL DEFAULT '',
          content TEXT NOT NULL DEFAULT '',
          color TEXT NOT NULL DEFAULT 'yellow',
          pinned INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_memos_updated ON memos(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_memos_pinned ON memos(pinned DESC, updated_at DESC);
      `);
    }
  }
];

export function schemaVersion(db: DatabaseSync): number {
  try {
    const row = db.prepare('PRAGMA user_version').get() as Record<string, unknown> | undefined;
    const value = Number(row?.user_version);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function migrateSchema(db: DatabaseSync): { from: number; to: number; applied: string[] } {
  const from = schemaVersion(db);
  const applied: string[] = [];
  if (from >= LATEST_SCHEMA_VERSION) return { from, to: from, applied };

  db.exec('BEGIN');
  try {
    for (const migration of MIGRATIONS) {
      if (migration.version <= from) continue;
      migration.up(db);
      applied.push(`${migration.version}:${migration.name}`);
    }
    // 版本号只能到这里由代码写入，不能从外部拼进来。
    db.exec(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION};`);
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw error;
  }
  return { from, to: LATEST_SCHEMA_VERSION, applied };
}
