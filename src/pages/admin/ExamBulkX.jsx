import { useMemo } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { adminApiFetch } from '../../services/adminApiClient';
import { invalidateExamCatalog } from '../../services/examEngineService';
import { clearCache } from '../../services/cacheService';
import BulkSyncWorkspace from '../../components/admin/BulkSyncWorkspace';

const EXAM_COLUMNS = [
  'paperId', 'identityKind', 'slug', 'title', 'description', 'kind',
  'category', 'subCategory', 'tags', 'subject', 'university', 'course',
  'examination', 'academicYear', 'examYear', 'semester', 'language', 'difficulty',
  'durationMinutes', 'positiveMark', 'negativeMark', 'price', 'discountPrice',
  'free', 'visibility', 'status', 'featured', 'thumbnail',
  'seoTitle', 'seoDescription', 'seoKeywords', 'passingPercent', 'instructions',
  'questionCount', 'sectionCount', 'totalMarks', 'versionId', 'createdAt', 'updatedAt',
];

const EXAM_TAXONOMY_FIELDS = [
  'category', 'subCategory', 'tags', 'subject', 'university',
  'course', 'examination', 'academicYear', 'semester', 'language', 'difficulty',
];

const EXAM_EDITABLE_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'description', label: 'Description' },
  { key: 'kind', label: 'Exam Type', type: 'select', options: ['mock', 'quiz'] },
  { key: 'category', label: 'Category' },
  { key: 'subCategory', label: 'Sub-Category' },
  { key: 'tags', label: 'Tags (comma separated)' },
  { key: 'subject', label: 'Subject' },
  { key: 'university', label: 'University' },
  { key: 'course', label: 'Course' },
  { key: 'examination', label: 'Examination' },
  { key: 'academicYear', label: 'Academic Year' },
  { key: 'examYear', label: 'Exam Year' },
  { key: 'semester', label: 'Semester' },
  { key: 'language', label: 'Language' },
  { key: 'difficulty', label: 'Difficulty' },
  { key: 'durationMinutes', label: 'Duration (minutes)' },
  { key: 'positiveMark', label: 'Positive Marks' },
  { key: 'negativeMark', label: 'Negative Marks' },
  { key: 'price', label: 'Price (₹)' },
  { key: 'discountPrice', label: 'Discount Price (₹)' },
  { key: 'free', label: 'Free Access', type: 'select', options: ['true', 'false'] },
  { key: 'visibility', label: 'Visibility', type: 'select', options: ['visible', 'hidden'] },
  { key: 'featured', label: 'Featured', type: 'select', options: ['true', 'false'] },
  { key: 'thumbnail', label: 'Thumbnail URL' },
  { key: 'seoTitle', label: 'SEO Title' },
  { key: 'seoDescription', label: 'SEO Description' },
  { key: 'seoKeywords', label: 'SEO Keywords' },
  { key: 'passingPercent', label: 'Passing Percent' },
  { key: 'instructions', label: 'Instructions' },
];

export default function ExamBulkX() {
  const { user } = useAuth();

  const adapter = useMemo(() => {
    const call = async (action, data = undefined) => {
      const token = await user?.getIdToken();
      const res = await adminApiFetch('/api/examenginex', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify({ action, data }),
      }, { module: 'ExamBulkX' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'ExamBulkX request failed');
      return payload;
    };
    return {
      exportCatalog: () => call('bulkExport'),
      preview: (rows) => call('bulkPreview', { rows }),
      apply: (payload) => call('bulkApply', payload),
      rollback: (backupId) => call('bulkRollback', { backupId }),
      getHistory: () => call('bulkHistory'),
      getSettings: () => call('bulkSettings'),
      saveSettings: (settings) => call('bulkSettingsSave', settings),
      saveTaxonomy: (entry) => call('bulkTaxonomySave', entry),
      deleteTaxonomy: (entry) => call('bulkTaxonomyDelete', entry),
      callGas: (payload) => call('bulkGas', payload),
    };
  }, [user]);

  return (
    <BulkSyncWorkspace
      title="ExamBulkX V1.0"
      subtitle="Independent Google Sheets & native bulk metadata manager for ExamEngineX (questions, options, answers, and attempts remain untouched)."
      backTo="/admin/examenginex"
      backLabel="Back to ExamEngineX"
      storageKey="onlibry_exambulkx_progress"
      idField="paperId"
      columns={EXAM_COLUMNS}
      editableFields={EXAM_EDITABLE_FIELDS}
      taxonomyFields={EXAM_TAXONOMY_FIELDS}
      adapter={adapter}
      onAfterMutate={() => {
        invalidateExamCatalog();
        clearCache();
      }}
    />
  );
}
