import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  allocateId,
  DB_FILE,
  getDb,
  reloadDbFromDisk,
  saveDb,
  type DatabaseState,
  type StoredBackupRecord,
} from './store.ts';
import { ensureUploadsDir, UPLOADS_DIR } from './security.ts';

// Strictly private backup directory outside public/ and dist/ (NEVER served statically)
export const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');

export function ensureBackupsDir(): void {
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
  }
}

export function resolveConfinedBackupPath(storageKey: string): string {
  if (
    !storageKey ||
    storageKey.includes('/') ||
    storageKey.includes('\\') ||
    storageKey.includes('..') ||
    !/^[a-zA-Z0-9_-]+$/.test(storageKey)
  ) {
    throw new Error('Invalid backup storage identifier.');
  }
  const resolved = path.resolve(BACKUPS_DIR, storageKey);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('Backup path traversal blocked.');
  }
  return resolved;
}

function getDirectoryStats(dirPath: string): { fileCount: number; totalBytes: number } {
  if (!fs.existsSync(dirPath)) return { fileCount: 0, totalBytes: 0 };
  let fileCount = 0;
  let totalBytes = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      fileCount += 1;
      totalBytes += fs.statSync(full).size;
    } else if (entry.isDirectory()) {
      const sub = getDirectoryStats(full);
      fileCount += sub.fileCount;
      totalBytes += sub.totalBytes;
    }
  }
  return { fileCount, totalBytes };
}

export function getStorageSummary(): {
  database_size_bytes: number;
  uploads_file_count: number;
  uploads_size_bytes: number;
  backups_count: number;
  backups_total_bytes: number;
} {
  ensureUploadsDir();
  ensureBackupsDir();
  const dbSize = fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).size : 0;
  const uploadStats = getDirectoryStats(UPLOADS_DIR);
  const backupStats = getDirectoryStats(BACKUPS_DIR);
  const db = getDb();
  return {
    database_size_bytes: dbSize,
    uploads_file_count: uploadStats.fileCount,
    uploads_size_bytes: uploadStats.totalBytes,
    backups_count: db.backup_records.filter((b) => b.status !== 'FAILED').length,
    backups_total_bytes: backupStats.totalBytes,
  };
}

export function createFullBackup(params: {
  collegeId: number;
  actorId: number | null;
  actorName: string;
  label?: string;
  includeUploads?: boolean;
}): StoredBackupRecord {
  const db = getDb();
  ensureUploadsDir();
  ensureBackupsDir();

  const includeUploads = params.includeUploads !== false;
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const rand = crypto.randomBytes(4).toString('hex');
  const storageKey = `sgc_backup_${stamp}_${rand}`;
  const cleanLabel = (params.label ?? '').trim().slice(0, 80);
  const backupName = cleanLabel || `Campus Backup (${stamp.replace('_', ' ')})`;

  const recordId = allocateId('backup_records');
  const record: StoredBackupRecord = {
    id: recordId,
    college_id: params.collegeId,
    backup_name: backupName,
    created_by: params.actorId,
    created_by_name: params.actorName,
    status: 'FAILED',
    includes_database: true,
    includes_uploads: includeUploads,
    file_count: 0,
    total_size_bytes: 0,
    storage_key: storageKey,
    error_message: null,
    created_at: now.toISOString(),
    restored_at: null,
    restored_by: null,
    restored_by_name: null,
  };

  try {
    // Ensure latest in-memory DB state is flushed before snapshotting
    saveDb();

    const targetDir = resolveConfinedBackupPath(storageKey);
    fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });

    const dbDest = path.join(targetDir, 'database.json');
    fs.copyFileSync(DB_FILE, dbDest);
    let totalBytes = fs.statSync(dbDest).size;
    let fileCount = 1;

    if (includeUploads) {
      const uploadsDest = path.join(targetDir, 'uploads');
      fs.mkdirSync(uploadsDest, { recursive: true, mode: 0o700 });
      const uploadEntries = fs.readdirSync(UPLOADS_DIR, { withFileTypes: true });
      for (const entry of uploadEntries) {
        if (!entry.isFile()) continue;
        const src = path.join(UPLOADS_DIR, entry.name);
        const dest = path.join(uploadsDest, entry.name);
        fs.copyFileSync(src, dest);
        totalBytes += fs.statSync(dest).size;
        fileCount += 1;
      }
    }

    const manifest = {
      backup_id: recordId,
      backup_name: backupName,
      college_id: params.collegeId,
      created_at: record.created_at,
      created_by: params.actorName,
      includes_database: true,
      includes_uploads: includeUploads,
      file_count: fileCount,
      total_size_bytes: totalBytes,
    };
    const manifestPath = path.join(targetDir, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    totalBytes += fs.statSync(manifestPath).size;

    record.status = 'COMPLETED';
    record.file_count = fileCount;
    record.total_size_bytes = totalBytes;
    record.error_message = null;
  } catch (err) {
    record.status = 'FAILED';
    record.error_message =
      err instanceof Error ? err.message : 'Failed to write backup archive to private storage.';
  }

  db.backup_records.push(record);
  saveDb();
  return record;
}

export function restoreFromBackup(params: {
  backupId: number;
  collegeId: number;
  actorId: number;
  actorName: string;
}): { restoredRecord: StoredBackupRecord; safetyBackup: StoredBackupRecord } {
  const db = getDb();
  const target = db.backup_records.find(
    (b) => b.id === params.backupId && b.college_id === params.collegeId
  );
  if (!target) {
    throw new Error('Backup record not found.');
  }
  if (target.status === 'FAILED') {
    throw new Error('Cannot restore from a failed backup.');
  }

  const backupDir = resolveConfinedBackupPath(target.storage_key);
  const dbSource = path.join(backupDir, 'database.json');
  if (!fs.existsSync(dbSource)) {
    throw new Error('Backup database snapshot is missing from private storage.');
  }

  // Validate JSON integrity and core tables before touching live state
  let parsedSnapshot: DatabaseState;
  try {
    const raw = fs.readFileSync(dbSource, 'utf8');
    parsedSnapshot = JSON.parse(raw) as DatabaseState;
    if (
      !parsedSnapshot ||
      !Array.isArray(parsedSnapshot.colleges) ||
      !Array.isArray(parsedSnapshot.users) ||
      !Array.isArray(parsedSnapshot.departments) ||
      !Array.isArray(parsedSnapshot.resources)
    ) {
      throw new Error('Backup snapshot schema is invalid or incomplete.');
    }
  } catch (err) {
    throw new Error(
      err instanceof Error ? `Backup integrity check failed: ${err.message}` : 'Backup integrity check failed.'
    );
  }

  // Capture a pre-restore safety snapshot before modifying live DB/uploads
  const safetyBackup = createFullBackup({
    collegeId: params.collegeId,
    actorId: params.actorId,
    actorName: params.actorName,
    label: `Pre-Restore Safety Snapshot (before #${target.id})`,
    includeUploads: true,
  });

  // Preserve current backup_records list so restore history & safety backup remain visible after restore
  const preservedBackupRecords = db.backup_records.map((b) => ({ ...b }));
  const now = new Date().toISOString();

  // Restore uploads directory if included in backup
  const uploadsBackupDir = path.join(backupDir, 'uploads');
  if (target.includes_uploads && fs.existsSync(uploadsBackupDir)) {
    ensureUploadsDir();
    for (const entry of fs.readdirSync(uploadsBackupDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      fs.copyFileSync(path.join(uploadsBackupDir, entry.name), path.join(UPLOADS_DIR, entry.name));
    }
  }

  // Atomically replace database.json
  const tmpFile = `${DB_FILE}.restore.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(parsedSnapshot, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);

  // Reload DB state from disk and merge preserved backup_records + mark target RESTORED
  const reloaded = reloadDbFromDisk();
  const seenBackupIds = new Set<number>();
  const mergedBackups: StoredBackupRecord[] = [];
  for (const rec of [...preservedBackupRecords, ...(reloaded.backup_records ?? [])]) {
    if (seenBackupIds.has(rec.id)) continue;
    seenBackupIds.add(rec.id);
    if (rec.id === target.id) {
      mergedBackups.push({
        ...rec,
        status: 'RESTORED',
        restored_at: now,
        restored_by: params.actorId,
        restored_by_name: params.actorName,
      });
    } else {
      mergedBackups.push(rec);
    }
  }
  reloaded.backup_records = mergedBackups;
  const maxBackupId = mergedBackups.reduce((max, b) => Math.max(max, b.id), 0);
  reloaded.counters.backup_records = Math.max(reloaded.counters.backup_records ?? 0, maxBackupId);
  saveDb();

  const restoredRecord = reloaded.backup_records.find((b) => b.id === target.id)!;
  return { restoredRecord, safetyBackup };
}

export function getBackupDatabaseFilePath(backupId: number, collegeId: number): {
  filePath: string;
  downloadName: string;
} {
  const db = getDb();
  const target = db.backup_records.find((b) => b.id === backupId && b.college_id === collegeId);
  if (!target || target.status === 'FAILED') {
    throw new Error('Backup archive is not available.');
  }
  const backupDir = resolveConfinedBackupPath(target.storage_key);
  const dbFile = path.join(backupDir, 'database.json');
  if (!fs.existsSync(dbFile)) {
    throw new Error('Backup snapshot file not found on server.');
  }
  return {
    filePath: dbFile,
    downloadName: `${target.storage_key}.json`,
  };
}
