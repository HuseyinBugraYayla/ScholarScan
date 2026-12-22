import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  FileText,
  ImagePlus,
  LayoutGrid,
  List,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { Course, ScanDocument } from '../types/models.ts';
import { formatTurkishDate } from '../lib/format.ts';
import { BlobImage } from './BlobImage.tsx';

interface LibraryViewProps {
  courses: Course[];
  documents: ScanDocument[];
  covers: Record<string, Blob>;
  selectedCourseId: string | 'all';
  isBusy: boolean;
  onSelectCourse: (courseId: string | 'all') => void;
  onOpenDocument: (docId: string) => void;
  onQuickShareDocument: (docId: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onStartCapture: () => void;
  onImportFiles: (files: FileList) => void;
}

export function LibraryView({
  courses,
  documents,
  covers,
  selectedCourseId,
  isBusy,
  onSelectCourse,
  onOpenDocument,
  onQuickShareDocument,
  onDeleteDocument,
  onStartCapture,
  onImportFiles,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      const saved = localStorage.getItem('scholarscan_view_mode');
      if (saved === 'list' || saved === 'grid') return saved;
    } catch {
      // ignore storage errors
    }
    return 'list';
  });

  const handleToggleView = (mode: 'list' | 'grid') => {
    setViewMode(mode);
    try {
      localStorage.setItem('scholarscan_view_mode', mode);
    } catch {
      // ignore
    }
  };

  const courseMap = useMemo(() => {
    const m = new Map<string, Course>();
    for (const c of courses) m.set(c.id, c);
    return m;
  }, [courses]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    return documents.filter((doc) => {
      if (selectedCourseId !== 'all' && doc.courseId !== selectedCourseId) return false;
      if (!q) return true;
      const cName = courseMap.get(doc.courseId)?.name ?? '';
      return (
        doc.title.toLocaleLowerCase('tr').includes(q) ||
        cName.toLocaleLowerCase('tr').includes(q) ||
        doc.date.includes(q)
      );
    });
  }, [documents, selectedCourseId, query, courseMap]);

  const unexportedCount = useMemo(
    () => documents.filter((d) => d.pageIds.length > 0 && !d.lastExportedAt).length,
    [documents],
  );

  const selectedCourseName =
    selectedCourseId === 'all' ? 'Belgeler' : courseMap.get(selectedCourseId)?.name ?? 'Belgeler';

  return (
    <div className="ios-view">
      <div className="ios-large-header">
        <div>
          <h1>{selectedCourseName}</h1>
          <p className="ios-subtitle">
            {filtered.length} belge · Tümü cihaz içinde saklanıyor
          </p>
        </div>
        <div className="view-toggle" role="group" aria-label="Görünüm modu">
          <button
            type="button"
            className={viewMode === 'list' ? 'active' : ''}
            onClick={() => handleToggleView('list')}
            title="Liste görünümü"
          >
            <List size={17} />
          </button>
          <button
            type="button"
            className={viewMode === 'grid' ? 'active' : ''}
            onClick={() => handleToggleView('grid')}
            title="Izgara görünümü"
          >
            <LayoutGrid size={17} />
          </button>
        </div>
      </div>

      {/* Backup reminder banner */}
      {unexportedCount > 0 && (
        <div className="info-banner warning">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} />
            <span>
              <strong>{unexportedCount}</strong> belgenin henüz PDF yedeği alınmadı. Düzenli paylaşım / yedekleme önerilir.
            </span>
          </div>
        </div>
      )}

      {/* Search */}
      <div className="toolbar-row">
        <div className="search-box">
          <Search size={16} />
          <input
            className="search-input"
            placeholder="Belge, ders veya tarih ara..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Course filter chips */}
      <div className="course-bar" role="tablist" aria-label="Ders filtreleri">
        <button
          type="button"
          className={`course-chip ${selectedCourseId === 'all' ? 'active' : ''}`}
          onClick={() => onSelectCourse('all')}
        >
          Tümü ({documents.length})
        </button>
        {courses.map((course) => {
          const count = documents.filter((d) => d.courseId === course.id).length;
          return (
            <button
              type="button"
              key={course.id}
              className={`course-chip ${selectedCourseId === course.id ? 'active' : ''}`}
              onClick={() => onSelectCourse(course.id)}
            >
              <span className="course-dot" style={{ background: course.color }} />
              {course.name} ({count})
            </button>
          );
        })}
      </div>

      {/* Empty state */}
      {filtered.length === 0 ? (
        <div className="empty-state">
          <FileText size={42} color="var(--text-subtle)" />
          <h3>Henüz taranmış belge yok</h3>
          <p>
            Alt ortadaki mavi <strong>Tara</strong> düğmesiyle defterinizi çekin veya galeriden birden fazla görsel seçin.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={onStartCapture}>
              <Camera size={18} /> Kamerayla Tara
            </button>
            <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
              <ImagePlus size={18} /> Galeriden Seç
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onImportFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>
      ) : viewMode === 'list' ? (
        /* CamScanner style clean list view */
        <div className="doc-list">
          {filtered.map((doc) => {
            const course = courseMap.get(doc.courseId);
            const cover = covers[doc.id];
            return (
              <div
                key={doc.id}
                className="doc-list-row"
                role="button"
                tabIndex={0}
                onClick={() => onOpenDocument(doc.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onOpenDocument(doc.id);
                }}
              >
                <div className="doc-list-thumb">
                  {cover ? (
                    <BlobImage blob={cover} alt={doc.title} />
                  ) : (
                    <FileText size={24} color="var(--text-subtle)" />
                  )}
                </div>

                <div className="doc-list-info">
                  <div className="doc-list-title">{doc.title}</div>
                  <div className="doc-list-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span className="course-dot" style={{ background: course?.color ?? '#64748b' }} />
                      {course?.name ?? 'Genel'}
                    </span>
                    <span>{formatTurkishDate(doc.date)}</span>
                    <span>{doc.pageIds.length} s.</span>
                    <span className={`mini-pill ${doc.lastExportedAt ? 'saved' : 'draft'}`}>
                      {doc.lastExportedAt ? 'PDF hazır' : 'Taslak'}
                    </span>
                  </div>
                </div>

                <div className="doc-list-actions">
                  {doc.pageIds.length > 0 && (
                    <button
                      type="button"
                      className="btn-icon"
                      title="Hızlı PDF Paylaş (WhatsApp / Dosyalar)"
                      disabled={isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onQuickShareDocument(doc.id);
                      }}
                    >
                      <Share2 size={16} color="var(--accent)" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-icon"
                    title="Belgeyi Sil"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`"${doc.title}" belgesi ve tüm sayfaları silinsin mi?`)) {
                        void onDeleteDocument(doc.id);
                      }
                    }}
                  >
                    <Trash2 size={15} color="var(--danger)" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Grid view */
        <div className="doc-grid">
          {filtered.map((doc) => {
            const course = courseMap.get(doc.courseId);
            const cover = covers[doc.id];
            return (
              <div
                key={doc.id}
                className="doc-card"
                onClick={() => onOpenDocument(doc.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onOpenDocument(doc.id);
                }}
              >
                <div className="doc-card-thumb">
                  {cover ? (
                    <BlobImage blob={cover} alt={doc.title} />
                  ) : (
                    <FileText size={36} color="var(--text-subtle)" />
                  )}
                  {!doc.lastExportedAt && doc.pageIds.length > 0 && (
                    <span className="draft-badge">Taslak</span>
                  )}
                  <span className="page-count-badge">{doc.pageIds.length} s.</span>
                </div>
                <div className="doc-card-body">
                  <div className="doc-card-title">{doc.title}</div>
                  <div className="doc-card-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span className="course-dot" style={{ background: course?.color ?? '#64748b' }} />
                      {course?.name ?? 'Genel'}
                    </span>
                    <span>{formatTurkishDate(doc.date)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: '2px 6px', minHeight: 28, color: 'var(--accent)', fontSize: '0.73rem' }}
                      disabled={doc.pageIds.length === 0 || isBusy}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onQuickShareDocument(doc.id);
                      }}
                    >
                      <Share2 size={13} /> Paylaş
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: 4, borderRadius: 6 }}
                      title="Belgeyi Sil"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (confirm(`"${doc.title}" belgesi ve tüm sayfaları silinsin mi?`)) {
                          void onDeleteDocument(doc.id);
                        }
                      }}
                    >
                      <Trash2 size={14} color="var(--danger)" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
