import { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import '../src/index.css';
import BulkSyncWorkspace from '../src/components/admin/BulkSyncWorkspace.jsx';

const mode = new URLSearchParams(window.location.search).get('mode') || 'exam';

function FixtureApp() {
  const isExam = mode === 'exam';
  const idField = isExam ? 'paperId' : 'id';

  const adapter = useMemo(() => {
    const items = isExam
      ? [
          {
            paperId: 'exam-1', slug: 'exam-1', title: 'CPGET Mock 1', category: 'CPGET',
            subject: 'Mathematics', status: 'published', free: false, price: 99, visibility: 'visible',
            tags: ['math'], updatedAt: 1700000000000, versionId: 'v1',
          },
          {
            paperId: 'exam-2', slug: 'exam-2', title: 'SSC Quiz 2', category: 'SSC',
            subject: 'General', status: 'draft', free: true, price: 0, visibility: 'visible',
            tags: ['gk'], updatedAt: 1700000001000, versionId: 'v2',
          },
        ]
      : [
          {
            id: 'book-1', slug: 'book-1', title: 'Quantum Physics', category: 'Physics',
            subject: 'Quantum', status: 'published', readingAccess: 'restricted', price: 249, visibility: 'visible',
            tags: ['physics'], updatedAt: '2026-12-20', revision: 3,
          },
          {
            id: 'book-2', slug: 'book-2', title: 'Organic Notes', category: 'Chemistry',
            subject: 'Organic', status: 'draft', readingAccess: 'free', price: 0, visibility: 'visible',
            tags: ['chem'], updatedAt: '2026-12-21', revision: 1,
          },
        ];

    return {
      exportCatalog: async () => ({
        items,
        summary: { total: 2, published: 1, draft: 1, archived: 0, free: 1, premium: 1, hidden: 0 },
        taxonomy: { category: [{ value: isExam ? 'CPGET' : 'Physics', aliases: [] }] },
      }),
      preview: async (rows) => ({
        total: rows.length,
        validCount: rows.length,
        invalidCount: 0,
        conflictCount: 0,
        previews: rows.map((r, idx) => ({
          rowIndex: idx,
          [idField]: r[idField],
          title: r.title || items[0].title,
          operation: r.operation || 'UPDATE',
          valid: true,
          changes: [{ field: 'category', before: 'CPGET', after: r.category || 'Updated' }],
        })),
      }),
      apply: async (payload) => ({
        jobId: 'job-1',
        status: 'completed',
        done: true,
        succeeded: payload.rows.length,
        failed: 0,
        results: payload.rows.map((r, i) => ({ rowIndex: i, [idField]: r[idField], status: 'success', operation: r.operation })),
      }),
      rollback: async () => ({ rolledBack: true }),
      getHistory: async () => ({
        jobs: [{ id: 'job-1', status: 'completed', processed_rows: 1, total_rows: 1, succeeded_rows: 1, failed_rows: 0, created_at: Date.now() }],
        logs: [],
        backups: [{ id: 'bak-1', job_id: 'job-1', [isExam ? 'paper_id' : 'book_id']: items[0][idField], created_at: Date.now() }],
      }),
      getSettings: async () => ({
        spreadsheetId: 'sheet-123', appsScriptUrl: '', gasSecretConfigured: false,
        batchSize: 10, autoImport: false, autoPublish: false,
      }),
      saveSettings: async (s) => s,
      saveTaxonomy: async () => ({ taxonomy: {} }),
      deleteTaxonomy: async () => ({ taxonomy: {} }),
      callGas: async () => ({ success: true, spreadsheetName: 'Test Sheet', engine: isExam ? 'ExamBulkX' : 'BookBulkX' }),
    };
  }, [isExam, idField]);

  return (
    <MemoryRouter>
      <BulkSyncWorkspace
        title={isExam ? 'ExamBulkX V1.0' : 'BookBulkX V1.0'}
        subtitle="Browser E2E Fixture"
        backTo="/admin"
        backLabel="Back"
        storageKey={`fixture_${mode}`}
        idField={idField}
        columns={[idField, 'slug', 'title', 'category', 'status']}
        editableFields={[
          { key: 'title', label: 'Title' },
          { key: 'category', label: 'Category' },
          { key: 'tags', label: 'Tags' },
        ]}
        taxonomyFields={['category', 'subject', 'university']}
        adapter={adapter}
      />
    </MemoryRouter>
  );
}

createRoot(document.getElementById('root')).render(<FixtureApp />);
