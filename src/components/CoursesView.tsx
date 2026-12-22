import { useState } from 'react';
import { ChevronRight, Folder, FolderPlus, Trash2 } from 'lucide-react';
import type { Course, ScanDocument } from '../types/models.ts';
import { DEFAULT_COURSE_ID } from '../db/storage.ts';

interface CoursesViewProps {
  courses: Course[];
  documents: ScanDocument[];
  onOpenCourse: (courseId: string) => void;
  onAddCourse: (name: string) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
}

export function CoursesView({
  courses,
  documents,
  onOpenCourse,
  onAddCourse,
  onDeleteCourse,
}: CoursesViewProps) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    await onAddCourse(trimmed);
    setName('');
    setShowAdd(false);
  };

  return (
    <div className="ios-view">
      <div className="ios-large-header">
        <div>
          <h1>Dersler</h1>
          <p className="ios-subtitle">Taramalarınızı ders klasörlerine göre düzenleyin</p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => setShowAdd((s) => !s)}
        >
          <FolderPlus size={16} /> Yeni Ders
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleSubmit} className="ios-group" style={{ padding: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="Ders adı (ör. Kontrol Teorisi)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="btn btn-primary btn-sm">
              Ekle
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowAdd(false)}
            >
              İptal
            </button>
          </div>
        </form>
      )}

      <div className="course-grid">
        {courses.map((course) => {
          const courseDocs = documents.filter((d) => d.courseId === course.id);
          const totalPages = courseDocs.reduce((sum, d) => sum + d.pageIds.length, 0);
          return (
            <div
              key={course.id}
              className="course-folder-card"
              role="button"
              tabIndex={0}
              onClick={() => onOpenCourse(course.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenCourse(course.id);
              }}
            >
              <div className="course-folder-top">
                <span
                  className="course-folder-icon"
                  style={{ background: `${course.color}1a`, color: course.color }}
                >
                  <Folder size={22} fill="currentColor" fillOpacity={0.25} />
                </span>
                {course.id !== DEFAULT_COURSE_ID ? (
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: 6, borderRadius: 8 }}
                    title="Klasörü sil"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm(`"${course.name}" klasörü silinsin mi? Belgeler "Genel" klasörüne taşınır.`)) {
                        void onDeleteCourse(course.id);
                      }
                    }}
                  >
                    <Trash2 size={15} color="var(--danger)" />
                  </button>
                ) : (
                  <ChevronRight size={17} color="var(--text-subtle)" />
                )}
              </div>
              <div className="course-folder-name">{course.name}</div>
              <div className="course-folder-meta">
                {courseDocs.length} belge · {totalPages} sayfa
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
