import type { HistoryStore } from '@/lib/history/db';
import { keywordKey, placeKey, type ScanRecord } from '@/lib/history/schema';
import type { GeogridJob } from '@/lib/messaging/geogrid-messages';

/** In-memory HistoryStore (no IndexedDB), for tests that use fake timers. */
export function createMemoryHistoryStore(): HistoryStore & {
  scans: Map<string, ScanRecord>;
  jobs: Map<string, GeogridJob>;
} {
  const scans = new Map<string, ScanRecord>();
  const jobs = new Map<string, GeogridJob>();
  return {
    scans,
    jobs,
    async putScans(list) {
      for (const s of list) scans.set(s.id, structuredClone(s));
    },
    async getScan(id) {
      const s = scans.get(id);
      return s && structuredClone(s);
    },
    async listScans(filter = {}) {
      return [...scans.values()]
        .filter((s) => !filter.placeKey || placeKey(s.place) === filter.placeKey)
        .filter((s) => !filter.keywordKey || keywordKey(s.keyword) === filter.keywordKey)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((s) => structuredClone(s));
    },
    async deleteScan(id) {
      scans.delete(id);
    },
    async clearScans() {
      scans.clear();
    },
    async putJob(job) {
      jobs.set(job.id, structuredClone(job));
    },
    async getJob(id) {
      const j = jobs.get(id);
      return j && structuredClone(j);
    },
    async listJobs(statuses) {
      return [...jobs.values()]
        .filter((j) => !statuses || statuses.includes(j.status))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((j) => structuredClone(j));
    },
    async deleteJob(id) {
      jobs.delete(id);
    },
  };
}
