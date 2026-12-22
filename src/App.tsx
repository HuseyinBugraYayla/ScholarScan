import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Moon,
  ScanLine,
  ShieldCheck,
  Sun,
  WifiOff,
} from 'lucide-react';
import type {
  AppSettings,
  Course,
  ExportProgress,
  FilterMode,
  ImageExportFormat,
  PdfExportOptions,
  RotationDeg,
  ScanDocument,
  ScanPage,
} from './types/models.ts';
import {
  createCourse,
  DEFAULT_COURSE_ID,
  DEFAULT_SETTINGS,
  deleteCourse,
  deleteDocument,
  deletePageFromDocument,
  getDocumentCoverThumbnails,
  getPagesForDocument,
  getStorageEstimate,
  listCourses,
  listDocuments,
  loadSettings,
  requestPersistentStorage,
  saveDocument,
  savePage,
  saveSettings,
} from './db/storage.ts';
import {
  applyEditsToPage,
  createPagesFromBlob,
  resetPageToOriginal,
  restoreSnapshotOnPage,
  splitPageManually,
} from './services/pageProcessor.ts';
import { exportDocumentToPdf } from './export/pdfExporter.ts';
import { exportPagesAsImages } from './export/imageExporter.ts';
import { shareOrDownloadBlob } from './export/share.ts';
import { buildExportFileName, todayIsoDate } from './lib/format.ts';
import { runSequential, uid } from './lib/memoryQueue.ts';
import { LibraryView } from './components/LibraryView.tsx';
import { CoursesView } from './components/CoursesView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { BottomTabBar, type MainTab } from './components/BottomTabBar.tsx';
import { DocumentBottomBar } from './components/DocumentBottomBar.tsx';
import { CaptureView } from './components/CaptureView.tsx';
import { DocumentView } from './components/DocumentView.tsx';
import { PageEditorModal } from './components/PageEditorModal.tsx';
import { ExportModal } from './components/ExportModal.tsx';

function syncThemeColorMeta(theme: 'light' | 'dark') {
  const color = theme === 'dark' ? '#0b111b' : '#f2f4f8';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', color);
}

export default function App() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [documents, setDocuments] = useState<ScanDocument[]>([]);
  const [covers, setCovers] = useState<Record<string, Blob>>({});
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [selectedCourseId, setSelectedCourseId] = useState<string | 'all'>('all');
  const [activeTab, setActiveTab] = useState<MainTab>('documents');

  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePages, setActivePages] = useState<ScanPage[]>([]);
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [retakeTargetPageId, setRetakeTargetPageId] = useState<string | null>(null);

  const [showCapture, setShowCapture] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showDocFilterMenu, setShowDocFilterMenu] = useState(false);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number; persisted: boolean }>({
    usage: 0,
    quota: 0,
    persisted: false,
  });

  const toastTimer = useRef<number | null>(null);
  const notify = useCallback((msg: string, ms = 3200) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;
  const editingPage = activePages.find((p) => p.id === editingPageId) ?? null;

  const refreshStorage = useCallback(async () => {
    const info = await getStorageEstimate();
    setStorageInfo(info);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const [nextCourses, nextDocs] = await Promise.all([listCourses(), listDocuments()]);
    setCourses(nextCourses);
    setDocuments(nextDocs);
    const nextCovers = await getDocumentCoverThumbnails(nextDocs);
    setCovers(nextCovers);
    void refreshStorage();
  }, [refreshStorage]);

  useEffect(() => {
    let mounted = true;
    async function init() {
      const loadedSettings = await loadSettings();
      if (mounted) {
        setSettings(loadedSettings);
        document.documentElement.setAttribute('data-theme', loadedSettings.theme);
        syncThemeColorMeta(loadedSettings.theme);
      }
      await refreshLibrary();
      await requestPersistentStorage();
      if (mounted) await refreshStorage();
    }
    void init();

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const handleOfflineReady = () => notify('Çevrimdışı kullanım hazır — internet olmadan çalışır.');
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('scholarscan:offline-ready', handleOfflineReady);
    return () => {
      mounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('scholarscan:offline-ready', handleOfflineReady);
    };
  }, [refreshLibrary, refreshStorage, notify]);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      document.documentElement.setAttribute('data-theme', next.theme);
      syncThemeColorMeta(next.theme);
      void saveSettings(next);
      return next;
    });
  }, []);

  const openDocument = useCallback(async (docId: string) => {
    const doc = documents.find((d) => d.id === docId);
    if (!doc) return;
    setActiveDocId(docId);
    setActiveTab('documents');
    const pages = await getPagesForDocument(doc);
    setActivePages(pages);
  }, [documents]);

  const createOrGetActiveDoc = useCallback(async (): Promise<ScanDocument> => {
    if (activeDoc) return activeDoc;
    const targetCourseId =
      selectedCourseId !== 'all'
        ? selectedCourseId
        : courses[0]?.id ?? DEFAULT_COURSE_ID;
    const courseName = courses.find((c) => c.id === targetCourseId)?.name ?? 'Genel';
    const doc: ScanDocument = {
      id: uid('doc'),
      title: `${courseName} Tarama`,
      courseId: targetCourseId,
      date: todayIsoDate(),
      pageIds: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      isDraft: true,
    };
    await saveDocument(doc);
    setDocuments((prev) => [doc, ...prev]);
    setActiveDocId(doc.id);
    setActivePages([]);
    setActiveTab('documents');
    return doc;
  }, [activeDoc, selectedCourseId, courses]);

  const handleStartCapture = async () => {
    await createOrGetActiveDoc();
    setRetakeTargetPageId(null);
    setShowCapture(true);
  };

  const handleIngestBlob = useCallback(
    async (blob: Blob, checkBlur = true) => {
      setIsBusy(true);
      try {
        const doc = await createOrGetActiveDoc();
        const created = await createPagesFromBlob({
          documentId: doc.id,
          originalBlob: blob,
          settings,
          checkBlur,
        });

        for (const p of created) {
          await savePage(p);
        }

        if (retakeTargetPageId) {
          const replacement = created[0];
          const updatedIds = doc.pageIds.map((id) =>
            id === retakeTargetPageId ? replacement.id : id,
          );
          const updatedDoc: ScanDocument = {
            ...doc,
            pageIds: updatedIds,
            updatedAt: Date.now(),
            isDraft: true,
          };
          await saveDocument(updatedDoc);
          const refreshed = await getPagesForDocument(updatedDoc);
          setActivePages(refreshed);
          setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
          setRetakeTargetPageId(null);
          notify('Sayfa güncellendi.');
        } else {
          const updatedDoc: ScanDocument = {
            ...doc,
            pageIds: [...doc.pageIds, ...created.map((c) => c.id)],
            updatedAt: Date.now(),
            isDraft: true,
          };
          await saveDocument(updatedDoc);
          setActivePages((prev) => [...prev, ...created]);
          setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
          if (created.length === 2) {
            notify('Açık defter algılandı: 2 ayrı sayfa olarak kaydedildi.');
          } else if (created[0]?.blurWarning) {
            notify('Sayfa eklendi (bulanık olabilir — kontrol etmeniz önerilir).');
          }
        }
        await refreshLibrary();
      } catch (err) {
        notify(`Görsel işlenemedi: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`);
      } finally {
        setIsBusy(false);
      }
    },
    [createOrGetActiveDoc, settings, retakeTargetPageId, notify, refreshLibrary],
  );

  const handleImportFiles = useCallback(
    async (files: FileList) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      setIsBusy(true);
      try {
        const doc = await createOrGetActiveDoc();
        const addedPages: ScanPage[] = [];

        await runSequential(
          list,
          async (file, idx, total) => {
            setBusyMessage(`Görseller sırayla işleniyor (${idx + 1} / ${total})...`);
            const created = await createPagesFromBlob({
              documentId: doc.id,
              originalBlob: file,
              settings,
              checkBlur: false,
            });
            for (const p of created) {
              await savePage(p);
              addedPages.push(p);
            }
          },
          undefined,
          true,
        );

        const updatedDoc: ScanDocument = {
          ...doc,
          pageIds: [...doc.pageIds, ...addedPages.map((p) => p.id)],
          updatedAt: Date.now(),
          isDraft: true,
        };
        await saveDocument(updatedDoc);
        setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
        setActivePages((prev) => [...prev, ...addedPages]);
        setActiveDocId(updatedDoc.id);
        setActiveTab('documents');
        await refreshLibrary();
        notify(`${addedPages.length} sayfa başarıyla eklendi.`);
      } catch (err) {
        notify(`İçe aktarma hatası: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`);
      } finally {
        setBusyMessage(null);
        setIsBusy(false);
      }
    },
    [createOrGetActiveDoc, settings, notify, refreshLibrary],
  );

  const handleUpdateDocMeta = useCallback(
    (patch: Partial<Pick<ScanDocument, 'title' | 'courseId' | 'date'>>) => {
      if (!activeDoc) return;
      const updated: ScanDocument = {
        ...activeDoc,
        ...patch,
        updatedAt: Date.now(),
      };
      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      void saveDocument(updated);
    },
    [activeDoc],
  );

  const handleMovePage = useCallback(
    async (index: number, dir: -1 | 1) => {
      if (!activeDoc) return;
      const target = index + dir;
      if (target < 0 || target >= activePages.length) return;
      const nextPages = [...activePages];
      const [moved] = nextPages.splice(index, 1);
      nextPages.splice(target, 0, moved);
      const updatedDoc: ScanDocument = {
        ...activeDoc,
        pageIds: nextPages.map((p) => p.id),
        updatedAt: Date.now(),
      };
      setActivePages(nextPages);
      setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
      await saveDocument(updatedDoc);
      await refreshLibrary();
    },
    [activeDoc, activePages, refreshLibrary],
  );

  const handleRotatePage = useCallback(
    async (page: ScanPage) => {
      setIsBusy(true);
      try {
        const nextRot = ((page.rotation + 90) % 360) as RotationDeg;
        const updated = await applyEditsToPage(page, { rotation: nextRot }, true);
        await savePage(updated);
        setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        await refreshLibrary();
      } finally {
        setIsBusy(false);
      }
    },
    [refreshLibrary],
  );

  const handleDeletePage = useCallback(
    async (page: ScanPage) => {
      if (!activeDoc) return;
      const updatedDoc = await deletePageFromDocument(activeDoc.id, page.id);
      if (updatedDoc) {
        setActivePages((prev) => prev.filter((p) => p.id !== page.id));
        setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
        await refreshLibrary();
        notify('Sayfa silindi.');
      }
    },
    [activeDoc, refreshLibrary, notify],
  );

  const handleApplyFilterToAll = useCallback(
    async (filter: FilterMode) => {
      if (activePages.length === 0) return;
      setIsBusy(true);
      try {
        const updatedAll: ScanPage[] = [];
        await runSequential(
          activePages,
          async (page, idx, total) => {
            setBusyMessage(`Filtre uygulanıyor (${idx + 1} / ${total})...`);
            const next = await applyEditsToPage(page, { filter }, true);
            await savePage(next);
            updatedAll.push(next);
          },
          undefined,
          true,
        );
        setActivePages(updatedAll);
        await refreshLibrary();
        notify('Tüm sayfalar güncellendi.');
      } finally {
        setBusyMessage(null);
        setIsBusy(false);
      }
    },
    [activePages, refreshLibrary, notify],
  );

  const handleSaveEditorEdits = useCallback(
    async (patch: Partial<Pick<ScanPage, 'rotation' | 'quad' | 'curve' | 'filter' | 'enhance' | 'splitHalf'>>) => {
      if (!editingPage) return;
      setIsBusy(true);
      try {
        const updated = await applyEditsToPage(editingPage, patch, true);
        await savePage(updated);
        setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        await refreshLibrary();
        notify('Değişiklikler uygulandı.');
      } finally {
        setIsBusy(false);
      }
    },
    [editingPage, refreshLibrary, notify],
  );

  const handleUndoPage = useCallback(async () => {
    if (!editingPage || editingPage.historyIndex <= 0) return;
    setIsBusy(true);
    try {
      const updated = await restoreSnapshotOnPage(editingPage, editingPage.historyIndex - 1);
      await savePage(updated);
      setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notify('Geri alındı.');
    } finally {
      setIsBusy(false);
    }
  }, [editingPage, notify]);

  const handleRedoPage = useCallback(async () => {
    if (!editingPage || editingPage.historyIndex >= editingPage.history.length - 1) return;
    setIsBusy(true);
    try {
      const updated = await restoreSnapshotOnPage(editingPage, editingPage.historyIndex + 1);
      await savePage(updated);
      setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notify('Yinelendi.');
    } finally {
      setIsBusy(false);
    }
  }, [editingPage, notify]);

  const handleResetOriginal = useCallback(async () => {
    if (!editingPage) return;
    setIsBusy(true);
    try {
      const updated = await resetPageToOriginal(editingPage);
      await savePage(updated);
      setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notify('Orijinal görüntü geri yüklendi.');
    } finally {
      setIsBusy(false);
    }
  }, [editingPage, notify]);

  const handleSplitManual = useCallback(async () => {
    if (!editingPage || !activeDoc) return;
    setIsBusy(true);
    try {
      const [left, right] = await splitPageManually(editingPage);
      await savePage(left);
      await savePage(right);
      const nextPages: ScanPage[] = [];
      for (const p of activePages) {
        if (p.id === editingPage.id) {
          nextPages.push(left, right);
        } else {
          nextPages.push(p);
        }
      }
      const updatedDoc: ScanDocument = {
        ...activeDoc,
        pageIds: nextPages.map((p) => p.id),
        updatedAt: Date.now(),
      };
      await saveDocument(updatedDoc);
      setActivePages(nextPages);
      setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
      setEditingPageId(null);
      await refreshLibrary();
      notify('Sayfa sol ve sağ olarak 2 ayrı sayfaya bölündü.');
    } finally {
      setIsBusy(false);
    }
  }, [editingPage, activeDoc, activePages, refreshLibrary, notify]);

  const handleSaveOcr = useCallback(
    async (ocr: NonNullable<ScanPage['ocr']>) => {
      if (!editingPage) return;
      const updated: ScanPage = { ...editingPage, ocr };
      await savePage(updated);
      setActivePages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notify(`OCR tamamlandı: ${ocr.acceptedLines.length} güvenli satır, ${ocr.skippedLines.length} atlanan satır.`);
    },
    [editingPage, notify],
  );

  const activeCourseName =
    courses.find((c) => c.id === activeDoc?.courseId)?.name ?? 'Genel';

  const handleExportPdf = async (
    opts: PdfExportOptions,
    onProgress: (p: ExportProgress) => void,
  ) => {
    if (!activeDoc) throw new Error('Aktif belge yok.');
    const res = await exportDocumentToPdf(
      activePages,
      opts,
      activeDoc.title,
      `${activeCourseName} — ${activeDoc.date}`,
      onProgress,
    );
    const updatedDoc: ScanDocument = {
      ...activeDoc,
      lastExportedAt: Date.now(),
      isDraft: false,
      updatedAt: Date.now(),
    };
    await saveDocument(updatedDoc);
    setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
    return { blob: res.blob, fileName: res.fileName };
  };

  const handleQuickShareByDocId = async (docId: string) => {
    const doc = documents.find((d) => d.id === docId);
    if (!doc || doc.pageIds.length === 0) return;
    setIsBusy(true);
    try {
      const pages =
        activeDocId === docId && activePages.length > 0
          ? activePages
          : await getPagesForDocument(doc);
      const courseName = courses.find((c) => c.id === doc.courseId)?.name ?? 'Genel';
      const fileName = buildExportFileName(courseName, doc.title, doc.date, 'pdf');
      setBusyMessage('PDF hazırlanıyor...');
      const res = await exportDocumentToPdf(
        pages,
        {
          pageSize: 'a4',
          quality: 'balanced',
          includeOcrLayer: pages.some((p) => Boolean(p.ocr)),
          addMargin: true,
          fileName,
        },
        doc.title,
        `${courseName} — ${doc.date}`,
        (p) => setBusyMessage(p.message),
      );
      const updatedDoc: ScanDocument = {
        ...doc,
        lastExportedAt: Date.now(),
        isDraft: false,
        updatedAt: Date.now(),
      };
      await saveDocument(updatedDoc);
      setDocuments((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
      setBusyMessage(null);
      const outcome = await shareOrDownloadBlob(res.blob, res.fileName, true);
      if (outcome === 'shared') notify('Paylaşım menüsü açıldı.');
      else if (outcome === 'downloaded') notify(`İndirildi: ${res.fileName}`);
    } catch (err) {
      notify(`PDF paylaşılamadı: ${err instanceof Error ? err.message : 'Bilinmeyen hata'}`);
    } finally {
      setBusyMessage(null);
      setIsBusy(false);
    }
  };

  const handleExportImages = async (
    format: ImageExportFormat,
    onProgress: (p: ExportProgress) => void,
  ) => {
    if (!activeDoc) throw new Error('Aktif belge yok.');
    const base = `${activeCourseName}_${activeDoc.title}_${activeDoc.date}`;
    const res = await exportPagesAsImages(activePages, base, format, 0.92, onProgress);
    return { blob: res.blob, fileName: res.fileName };
  };

  const handleDeliverFile = async (blob: Blob, fileName: string, preferShare: boolean) => {
    const outcome = await shareOrDownloadBlob(blob, fileName, preferShare);
    if (outcome === 'shared') notify('Paylaşım menüsü açıldı.');
    else if (outcome === 'downloaded') notify(`İndirildi: ${fileName}`);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div
            className="brand"
            onClick={() => {
              setActiveDocId(null);
              setActivePages([]);
              setActiveTab('documents');
            }}
            style={{ cursor: 'pointer' }}
          >
            <div className="brand-mark">
              <ScanLine size={19} />
            </div>
            <div>
              <div className="brand-title">ScholarScan</div>
              <div className="brand-sub">
                <ShieldCheck size={11} /> Cihaz-içi · Ücretsiz
              </div>
            </div>
          </div>
        </div>

        <div className="topbar-right">
          <span className={`status-pill ${isOnline ? '' : 'offline'}`}>
            {isOnline ? (
              'Çevrimdışı Hazır'
            ) : (
              <>
                <WifiOff size={12} /> Çevrimdışı Mod
              </>
            )}
          </span>
          <button
            type="button"
            className="btn-icon"
            onClick={() =>
              void updateSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' })
            }
            title={settings.theme === 'light' ? 'Koyu tema' : 'Açık tema'}
          >
            {settings.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
          </button>
        </div>
      </header>

      <main className="main-content">
        {busyMessage && (
          <div className="info-banner">
            <strong>{busyMessage}</strong>
          </div>
        )}

        {activeDoc ? (
          <DocumentView
            document={activeDoc}
            pages={activePages}
            courses={courses}
            isBusy={isBusy}
            showFilterMenu={showDocFilterMenu}
            onCloseFilterMenu={() => setShowDocFilterMenu(false)}
            onBack={() => {
              setActiveDocId(null);
              setActivePages([]);
              setShowDocFilterMenu(false);
              void refreshLibrary();
            }}
            onUpdateMeta={handleUpdateDocMeta}
            onAddCapture={() => {
              setRetakeTargetPageId(null);
              setShowCapture(true);
            }}
            onOpenEditor={(p) => setEditingPageId(p.id)}
            onRetakePage={(p) => {
              setRetakeTargetPageId(p.id);
              setShowCapture(true);
            }}
            onRotatePage={(p) => void handleRotatePage(p)}
            onMovePage={(i, d) => void handleMovePage(i, d)}
            onDeletePage={(p) => void handleDeletePage(p)}
            onApplyFilterToAll={(f) => void handleApplyFilterToAll(f)}
            onQuickSharePdf={() => void handleQuickShareByDocId(activeDoc.id)}
            onOpenExport={() => setShowExport(true)}
          />
        ) : activeTab === 'courses' ? (
          <CoursesView
            courses={courses}
            documents={documents}
            onOpenCourse={(courseId) => {
              setSelectedCourseId(courseId);
              setActiveTab('documents');
            }}
            onAddCourse={async (name) => {
              const c = await createCourse(name);
              setCourses((prev) => [...prev, c]);
              notify(`"${c.name}" dersi oluşturuldu.`);
            }}
            onDeleteCourse={async (id) => {
              await deleteCourse(id);
              if (selectedCourseId === id) setSelectedCourseId('all');
              await refreshLibrary();
              notify('Ders klasörü silindi.');
            }}
          />
        ) : activeTab === 'settings' ? (
          <SettingsView
            settings={settings}
            storageInfo={storageInfo}
            documentCount={documents.length}
            onUpdate={(patch) => void updateSettings(patch)}
          />
        ) : (
          <LibraryView
            courses={courses}
            documents={documents}
            covers={covers}
            selectedCourseId={selectedCourseId}
            isBusy={isBusy}
            onSelectCourse={setSelectedCourseId}
            onOpenDocument={(id) => void openDocument(id)}
            onQuickShareDocument={handleQuickShareByDocId}
            onDeleteDocument={async (id) => {
              await deleteDocument(id);
              await refreshLibrary();
              notify('Belge silindi.');
            }}
            onStartCapture={() => void handleStartCapture()}
            onImportFiles={(files) => void handleImportFiles(files)}
          />
        )}
      </main>

      {/* Fixed Flex App-Shell Bottom Bar (guaranteed visible on iOS Safari & Windows) */}
      {!activeDoc ? (
        <BottomTabBar
          activeTab={activeTab}
          isBusy={isBusy}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            if (tab === 'documents') {
              void refreshLibrary();
            }
          }}
          onStartCapture={() => void handleStartCapture()}
          onImportFiles={(files) => void handleImportFiles(files)}
        />
      ) : (
        <DocumentBottomBar
          pageCount={activePages.length}
          isBusy={isBusy}
          showFilterMenu={showDocFilterMenu}
          onAddCapture={() => {
            setRetakeTargetPageId(null);
            setShowCapture(true);
          }}
          onImportFiles={(files) => void handleImportFiles(files)}
          onToggleFilterMenu={() => setShowDocFilterMenu((s) => !s)}
          onOpenExport={() => setShowExport(true)}
        />
      )}

      {showCapture && (
        <CaptureView
          existingPages={activePages}
          autoCaptureEnabled={settings.autoCapture}
          autoSplitEnabled={settings.autoSplitSpread}
          defaultFilter={settings.defaultFilter}
          isBusy={isBusy}
          singleRetakeMode={Boolean(retakeTargetPageId)}
          onToggleAutoCapture={() => void updateSettings({ autoCapture: !settings.autoCapture })}
          onToggleAutoSplit={() => void updateSettings({ autoSplitSpread: !settings.autoSplitSpread })}
          onChangeDefaultFilter={(f) => void updateSettings({ defaultFilter: f })}
          onCapturedBlob={(blob) => handleIngestBlob(blob, true)}
          onImportFiles={handleImportFiles}
          onClose={() => {
            setShowCapture(false);
            setRetakeTargetPageId(null);
          }}
        />
      )}

      {editingPage && (
        <PageEditorModal
          page={editingPage}
          isBusy={isBusy}
          onSaveEdits={handleSaveEditorEdits}
          onUndo={handleUndoPage}
          onRedo={handleRedoPage}
          onResetOriginal={handleResetOriginal}
          onSplitDoublePage={handleSplitManual}
          onSaveOcr={handleSaveOcr}
          onClose={() => setEditingPageId(null)}
        />
      )}

      {showExport && activeDoc && (
        <ExportModal
          defaultFileName={buildExportFileName(activeCourseName, activeDoc.title, activeDoc.date, 'pdf')}
          pageCount={activePages.length}
          ocrReadyCount={activePages.filter((p) => Boolean(p.ocr)).length}
          onExportPdf={handleExportPdf}
          onExportImages={handleExportImages}
          onDeliver={handleDeliverFile}
          onClose={() => setShowExport(false)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
