import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppSettings, Course, ScanDocument, ScanPage } from '../types/models.ts';
import { uid } from '../lib/memoryQueue.ts';

interface ScholarScanDB extends DBSchema {
  courses: {
    key: string;
    value: Course;
  };
  documents: {
    key: string;
    value: ScanDocument;
    indexes: { 'by-course': string; 'by-updated': number };
  };
  pages: {
    key: string;
    value: ScanPage;
    indexes: { 'by-document': string };
  };
  settings: {
    key: string;
    value: { key: string; value: AppSettings };
  };
}

const DB_NAME = 'scholarscan_db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'app_settings';

export const DEFAULT_COURSE_ID = 'course_general';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  autoEdgeDetect: true,
  defaultFilter: 'bw',
  autoCapture: false,
  autoSplitSpread: false,
  autoFlatten: true,
  autoFingerRemoval: true,
  defaultCourseId: DEFAULT_COURSE_ID,
};

export const COURSE_PALETTE = [
  '#1e3a5f',
  '#0f766e',
  '#b45309',
  '#7c3aed',
  '#be123c',
  '#0369a1',
  '#15803d',
  '#475569',
];

let dbPromise: Promise<IDBPDatabase<ScholarScanDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<ScholarScanDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ScholarScanDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('courses')) {
          db.createObjectStore('courses', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('documents')) {
          const docStore = db.createObjectStore('documents', { keyPath: 'id' });
          docStore.createIndex('by-course', 'courseId');
          docStore.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('pages')) {
          const pageStore = db.createObjectStore('pages', { keyPath: 'id' });
          pageStore.createIndex('by-document', 'documentId');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function ensureDefaultCourse(): Promise<Course[]> {
  const db = await getDB();
  let courses = await db.getAll('courses');
  if (courses.length === 0 || !courses.some((c) => c.id === DEFAULT_COURSE_ID)) {
    const general: Course = {
      id: DEFAULT_COURSE_ID,
      name: 'Genel',
      color: COURSE_PALETTE[0],
      createdAt: Date.now(),
    };
    await db.put('courses', general);
    courses = await db.getAll('courses');
  }
  return courses.sort((a, b) => a.createdAt - b.createdAt);
}

export async function listCourses(): Promise<Course[]> {
  return ensureDefaultCourse();
}

export async function saveCourse(course: Course): Promise<void> {
  const db = await getDB();
  await db.put('courses', course);
}

export async function createCourse(name: string, color?: string): Promise<Course> {
  const existing = await ensureDefaultCourse();
  const pickedColor = color ?? COURSE_PALETTE[existing.length % COURSE_PALETTE.length];
  const course: Course = {
    id: uid('course'),
    name: name.trim(),
    color: pickedColor,
    createdAt: Date.now(),
  };
  await saveCourse(course);
  return course;
}

export async function deleteCourse(courseId: string): Promise<void> {
  if (courseId === DEFAULT_COURSE_ID) return;
  const db = await getDB();
  const docs = await db.getAllFromIndex('documents', 'by-course', courseId);
  const tx = db.transaction(['courses', 'documents'], 'readwrite');
  for (const doc of docs) {
    await tx.objectStore('documents').put({ ...doc, courseId: DEFAULT_COURSE_ID, updatedAt: Date.now() });
  }
  await tx.objectStore('courses').delete(courseId);
  await tx.done;
}

export async function listDocuments(): Promise<ScanDocument[]> {
  const db = await getDB();
  const docs = await db.getAll('documents');
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getDocument(docId: string): Promise<ScanDocument | undefined> {
  const db = await getDB();
  return db.get('documents', docId);
}

export async function saveDocument(doc: ScanDocument): Promise<void> {
  const db = await getDB();
  await db.put('documents', doc);
}

export async function deleteDocument(docId: string): Promise<void> {
  const db = await getDB();
  const pages = await db.getAllFromIndex('pages', 'by-document', docId);
  const tx = db.transaction(['documents', 'pages'], 'readwrite');
  for (const p of pages) {
    await tx.objectStore('pages').delete(p.id);
  }
  await tx.objectStore('documents').delete(docId);
  await tx.done;
}

export async function getPage(pageId: string): Promise<ScanPage | undefined> {
  const db = await getDB();
  return db.get('pages', pageId);
}

export async function savePage(page: ScanPage): Promise<void> {
  const db = await getDB();
  await db.put('pages', page);
}

export async function getPagesForDocument(doc: ScanDocument): Promise<ScanPage[]> {
  const db = await getDB();
  const ordered: ScanPage[] = [];
  for (const pid of doc.pageIds) {
    const p = await db.get('pages', pid);
    if (p) ordered.push(p);
  }
  return ordered;
}

/** Loads only the thumbnail Blob of the first page of each document for fast Library rendering. */
export async function getDocumentCoverThumbnails(docs: ScanDocument[]): Promise<Record<string, Blob>> {
  const db = await getDB();
  const covers: Record<string, Blob> = {};
  for (const doc of docs) {
    const firstId = doc.pageIds[0];
    if (!firstId) continue;
    const p = await db.get('pages', firstId);
    if (p?.thumbnailBlob) {
      covers[doc.id] = p.thumbnailBlob;
    }
  }
  return covers;
}

export async function deletePageFromDocument(docId: string, pageId: string): Promise<ScanDocument | undefined> {
  const db = await getDB();
  const doc = await db.get('documents', docId);
  if (!doc) return undefined;
  const updated: ScanDocument = {
    ...doc,
    pageIds: doc.pageIds.filter((id) => id !== pageId),
    updatedAt: Date.now(),
    isDraft: true,
  };
  const tx = db.transaction(['documents', 'pages'], 'readwrite');
  await tx.objectStore('documents').put(updated);
  await tx.objectStore('pages').delete(pageId);
  await tx.done;
  return updated;
}

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDB();
  const record = await db.get('settings', SETTINGS_KEY);
  return record ? { ...DEFAULT_SETTINGS, ...record.value } : DEFAULT_SETTINGS;
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('settings', { key: SETTINGS_KEY, value: settings });
}

export async function requestPersistentStorage(): Promise<{ persisted: boolean; usage?: number; quota?: number }> {
  let persisted = false;
  try {
    if (navigator.storage?.persisted) {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && navigator.storage?.persist) {
      persisted = await navigator.storage.persist();
    }
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return { persisted, usage: est.usage, quota: est.quota };
    }
  } catch {
    // Safari private mode may reject estimate/persist
  }
  return { persisted };
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  try {
    const persisted = (await navigator.storage?.persisted?.()) ?? false;
    const est = await navigator.storage?.estimate?.();
    return {
      usage: est?.usage ?? 0,
      quota: est?.quota ?? 0,
      persisted,
    };
  } catch {
    return { usage: 0, quota: 0, persisted: false };
  }
}
