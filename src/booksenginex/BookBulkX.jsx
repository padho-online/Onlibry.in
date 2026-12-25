import { useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { requestBooks } from './client';
import { clearCache } from '../services/cacheService';
import BulkSyncWorkspace from '../components/admin/BulkSyncWorkspace';

const BOOK_COLUMNS = [
  'id', 'slug', 'title', 'subtitle', 'description', 'shortDescription',
  'author', 'publisher', 'edition', 'isbn', 'bookType',
  'category', 'subcategory', 'tags', 'keywords', 'subject', 'university',
  'course', 'examination', 'academicYear', 'semester', 'year', 'language', 'difficulty',
  'price', 'discountPrice', 'readingAccess', 'visibility', 'status', 'featured', 'coverAssetId',
  'seoTitle', 'seoDescription', 'seoKeywords',
  'unitCount', 'topicCount', 'questionCount', 'contentBytes', 'revision', 'publishedVersion', 'createdAt', 'updatedAt',
];

const BOOK_TAXONOMY_FIELDS = [
  'category', 'subcategory', 'tags', 'subject', 'university',
  'course', 'examination', 'academicYear', 'semester', 'language', 'difficulty',
];

const BOOK_EDITABLE_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'subtitle', label: 'Subtitle' },
  { key: 'description', label: 'Description' },
  { key: 'shortDescription', label: 'Short Description' },
  { key: 'author', label: 'Author' },
  { key: 'publisher', label: 'Publisher' },
  { key: 'edition', label: 'Edition' },
  { key: 'isbn', label: 'ISBN' },
  {
    key: 'bookType',
    label: 'Book Type',
    type: 'select',
    options: ['textbook', 'question-answer', 'previous-year', 'study-notes', 'formula', 'mcq-practice', 'revision', 'current-affairs', 'custom'],
  },
  { key: 'category', label: 'Category' },
  { key: 'subcategory', label: 'Subcategory' },
  { key: 'tags', label: 'Tags (comma separated)' },
  { key: 'keywords', label: 'Keywords (comma separated)' },
  { key: 'subject', label: 'Subject' },
  { key: 'university', label: 'University' },
  { key: 'course', label: 'Course' },
  { key: 'examination', label: 'Examination' },
  { key: 'academicYear', label: 'Academic Year' },
  { key: 'semester', label: 'Semester' },
  { key: 'year', label: 'Publication Year' },
  { key: 'language', label: 'Language' },
  { key: 'difficulty', label: 'Difficulty' },
  { key: 'price', label: 'Price (₹)' },
  { key: 'discountPrice', label: 'Discount Price (₹)' },
  { key: 'readingAccess', label: 'Access', type: 'select', options: ['free', 'restricted'] },
  { key: 'visibility', label: 'Visibility', type: 'select', options: ['visible', 'hidden'] },
  { key: 'featured', label: 'Featured', type: 'select', options: ['true', 'false'] },
  { key: 'coverAssetId', label: 'Cover Asset ID (64-hex)' },
  { key: 'seoTitle', label: 'SEO Title' },
  { key: 'seoDescription', label: 'SEO Description' },
  { key: 'seoKeywords', label: 'SEO Keywords' },
];

export default function BookBulkX() {
  const { user } = useAuth();

  const adapter = useMemo(() => ({
    exportCatalog: () => requestBooks('bulk-export', { user }),
    preview: (rows) => requestBooks('bulk-preview', { user, body: { rows } }),
    apply: (payload) => requestBooks('bulk-apply', { user, body: payload }),
    rollback: (backupId) => requestBooks('bulk-rollback', { user, body: { backupId } }),
    getHistory: () => requestBooks('bulk-history', { user }),
    getSettings: () => requestBooks('bulk-settings', { user }),
    saveSettings: (settings) => requestBooks('bulk-settings-save', { user, body: settings }),
    saveTaxonomy: (entry) => requestBooks('bulk-taxonomy-save', { user, body: entry }),
    deleteTaxonomy: (entry) => requestBooks('bulk-taxonomy-delete', { user, body: entry }),
    callGas: (payload) => requestBooks('bulk-gas', { user, body: payload }),
  }), [user]);

  return (
    <BulkSyncWorkspace
      title="BookBulkX V1.0"
      subtitle="Independent Google Sheets & native bulk metadata manager for BooksEngineX (units, topics, blocks, media, highlights, and progress remain untouched)."
      backTo="/admin/books"
      backLabel="Back to BookAdminX"
      storageKey="onlibry_bookbulkx_progress"
      idField="id"
      columns={BOOK_COLUMNS}
      editableFields={BOOK_EDITABLE_FIELDS}
      taxonomyFields={BOOK_TAXONOMY_FIELDS}
      adapter={adapter}
      onAfterMutate={() => clearCache()}
    />
  );
}
