import { join, resolve } from 'node:path';
import { getHomeDir } from '../home-dir.ts';
import { withReadonlySqlite } from './adapter-utils.ts';
import {
  createStructuredSessionAdapter,
  type StructuredPlanCandidate,
} from './structured-session.ts';

interface OpenCodeRow {
  session_id: string;
  session_title: string;
  directory: string;
  session_created: number;
  session_updated: number;
  message_id: string;
  message_created: number;
  part_text: string;
}

function dataDir(): string {
  const xdgData = process.env.XDG_DATA_HOME?.trim();
  return xdgData ? join(xdgData, 'opencode') : join(getHomeDir(), '.local', 'share', 'opencode');
}

function databasePath(): string {
  return join(dataDir(), 'opencode.db');
}

function toDate(value: number): Date | undefined {
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return new Date(value);
}

/** `json_extract(<column>, <path>)`, or NULL when the column is not valid JSON. */
function jsonField(column: string, path: string): string {
  return `CASE WHEN json_valid(${column}) THEN json_extract(${column}, '${path}') END`;
}

/** `json_type(<column>, <path>)`, or NULL when the column is not valid JSON. */
function jsonType(column: string, path: string): string {
  return `CASE WHEN json_valid(${column}) THEN json_type(${column}, '${path}') END`;
}

/**
 * Only Plan-agent assistant text parts. Filtering in SQLite (rather than
 * loading every session x message x part row, tool outputs included, into JS
 * and parsing each JSON blob) keeps a re-parse on every WAL change cheap.
 * CASE guards keep a malformed row from failing the whole query.
 */
const PLAN_TEXT_QUERY = `SELECT
          s.id AS session_id,
          s.title AS session_title,
          s.directory AS directory,
          s.time_created AS session_created,
          s.time_updated AS session_updated,
          m.id AS message_id,
          m.time_created AS message_created,
          ${jsonField('p.data', '$.text')} AS part_text
        FROM message m
        JOIN session s ON s.id = m.session_id
        JOIN part p ON p.message_id = m.id
        WHERE ${jsonField('m.data', '$.role')} = 'assistant'
          AND (${jsonField('m.data', '$.agent')} = 'plan' OR ${jsonField('m.data', '$.mode')} = 'plan')
          AND ${jsonField('p.data', '$.type')} = 'text'
          AND ${jsonType('p.data', '$.text')} = 'text'
          AND coalesce(${jsonType('p.data', '$.synthetic')}, '') <> 'true'
          AND coalesce(${jsonType('p.data', '$.ignored')}, '') <> 'true'
        ORDER BY s.time_updated ASC, m.time_created ASC, m.id ASC, p.id ASC`;

async function decodeOpenCodeDatabase(filePath: string): Promise<StructuredPlanCandidate[]> {
  const rows = await withReadonlySqlite(filePath, (run) => run<OpenCodeRow>(PLAN_TEXT_QUERY));

  {
    const sessions = new Map<
      string,
      {
        title: string;
        directory: string;
        createdAt?: Date;
        updatedAt?: Date;
        messages: Map<string, { created: number; texts: string[] }>;
      }
    >();

    for (const row of rows) {
      let session = sessions.get(row.session_id);
      if (!session) {
        session = {
          title: row.session_title || 'OpenCode Plan',
          directory: row.directory,
          createdAt: toDate(row.session_created),
          updatedAt: toDate(row.session_updated),
          messages: new Map(),
        };
        sessions.set(row.session_id, session);
      }
      const messageEntry = session.messages.get(row.message_id) ?? {
        created: row.message_created,
        texts: [],
      };
      messageEntry.texts.push(row.part_text);
      session.messages.set(row.message_id, messageEntry);
    }

    const candidates: StructuredPlanCandidate[] = [];
    for (const [sessionId, session] of sessions) {
      const messages = [...session.messages.values()].sort((a, b) => a.created - b.created);
      const latest = messages.at(-1);
      if (!latest) continue;
      candidates.push({
        key: sessionId,
        title: session.title,
        content: latest.texts.join('\n\n'),
        workspace: session.directory || undefined,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        metadata: {
          sessionId,
          planMessageCount: messages.length,
          planEvidence: 'assistant-agent-plan',
        },
      });
    }
    return candidates;
  }
}

export const openCodeAdapter = createStructuredSessionAdapter({
  agent: 'opencode',
  format: 'sqlite',
  getSearchPaths: () => [dataDir()],
  matches: (filePath) => {
    const db = resolve(databasePath());
    const resolved = resolve(filePath);
    return resolved === db || resolved === `${db}-wal` || resolved === `${db}-shm`;
  },
  resolveSourcePath: databasePath,
  decode: decodeOpenCodeDatabase,
});
