import Dexie, { type DexieOptions, type Table } from 'dexie';
import type { AuditJob, AuditKind, AuditStatus } from '../messaging/audit-messages';

/**
 * DataForSEO audit jobs in their own IndexedDB database. A job in progress
 * survives the side panel closing and the service worker restarting; a
 * finished job is the saved result (local history of audits).
 */

export const AUDITS_DB_NAME = 'gbp-audits';
/** Ended audits kept per kind; older ones are dropped. */
export const MAX_AUDIT_JOBS_PER_KIND = 20;

const RETENTION_INDEX = '[createdAt+status+params.kind]';

class AuditsDb extends Dexie {
  jobs!: Table<AuditJob, string>;

  constructor(options?: DexieOptions) {
    super(AUDITS_DB_NAME, options);
    this.version(1).stores({ jobs: 'id, status, createdAt' });
    // Adds indexes only; rows are untouched.
    this.version(2).stores({ jobs: `id, status, createdAt, params.kind, ${RETENTION_INDEX}` });
  }
}

export interface AuditStore {
  put(job: AuditJob): Promise<void>;
  get(id: string): Promise<AuditJob | undefined>;
  /** Newest first. */
  list(statuses?: readonly AuditStatus[], kind?: AuditKind): Promise<AuditJob[]>;
  delete(id: string): Promise<void>;
  /** Keeps the `keep` newest ended audits of each kind and drops the older ones. Waiting ones stay. */
  prune(keep: number): Promise<void>;
}

const newestFirst = (a: AuditJob, b: AuditJob) => b.createdAt - a.createdAt;

/** Ids beyond the `keep` newest ended jobs of each kind. */
function extraIds(
  jobs: ReadonlyArray<{ id: string; createdAt: number; status: AuditStatus; kind: AuditKind }>,
  keep: number,
): string[] {
  const kept = new Map<AuditKind, number>();
  const extra: string[] = [];
  const ended = jobs.filter((j) => j.status !== 'waiting');
  for (const job of ended.sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id))) {
    const count = kept.get(job.kind) ?? 0;
    if (count >= Math.max(0, keep)) extra.push(job.id);
    else kept.set(job.kind, count + 1);
  }
  return extra;
}

export function createAuditStore(options?: DexieOptions): AuditStore {
  const db = new AuditsDb(options);
  return {
    async put(job) {
      await db.jobs.put(job);
    },
    async get(id) {
      return db.jobs.get(id);
    },
    async list(statuses, kind) {
      let rows: AuditJob[];
      if (kind) {
        const ofKind = db.jobs.where('params.kind').equals(kind);
        rows = await (statuses ? ofKind.and((j) => statuses.includes(j.status)) : ofKind).toArray();
      } else if (statuses) {
        rows = await db.jobs
          .where('status')
          .anyOf([...statuses])
          .toArray();
      } else {
        rows = await db.jobs.toArray();
      }
      return rows.sort(newestFirst);
    },
    async delete(id) {
      await db.jobs.delete(id);
    },
    async prune(keep) {
      await db.transaction('rw', db.jobs, async () => {
        const jobs: Parameters<typeof extraIds>[0][number][] = [];
        // Keys only: no job (with its reviews or posts) is read.
        await db.jobs.orderBy(RETENTION_INDEX).eachKey((key, cursor) => {
          const [createdAt, status, kind] = key as unknown as [number, AuditStatus, AuditKind];
          jobs.push({ id: cursor.primaryKey as string, createdAt, status, kind });
        });
        const extra = extraIds(jobs, keep);
        if (extra.length > 0) await db.jobs.bulkDelete(extra);
      });
    },
  };
}

/** Same contract in memory (tests with fake timers). */
export function createMemoryAuditStore(): AuditStore & { jobs: Map<string, AuditJob> } {
  const jobs = new Map<string, AuditJob>();
  return {
    jobs,
    async put(job) {
      jobs.set(job.id, structuredClone(job));
    },
    async get(id) {
      const j = jobs.get(id);
      return j && structuredClone(j);
    },
    async list(statuses, kind) {
      return [...jobs.values()]
        .filter((j) => !statuses || statuses.includes(j.status))
        .filter((j) => !kind || j.params.kind === kind)
        .sort(newestFirst)
        .map((j) => structuredClone(j));
    },
    async delete(id) {
      jobs.delete(id);
    },
    async prune(keep) {
      const all = [...jobs.values()].map((j) => ({
        id: j.id,
        createdAt: j.createdAt,
        status: j.status,
        kind: j.params.kind,
      }));
      for (const id of extraIds(all, keep)) jobs.delete(id);
    },
  };
}
