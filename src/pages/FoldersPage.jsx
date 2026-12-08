import React from 'react';
import CategoryFolderBrowser from '../algorithmx/CategoryFolderBrowser';

function FoldersPage() {
  return (
    <div className="py-3 md:py-6 max-w-7xl mx-auto px-2 sm:px-4">
      <div className="mb-4">
        <h1 className="text-xl md:text-3xl font-bold text-slate-900 mb-1">Resource Folders</h1>
        <p className="text-xs md:text-sm text-slate-500">
          Browse categorized study materials, past question papers, and syllabus folders.
        </p>
      </div>
      <CategoryFolderBrowser />
    </div>
  );
}

export default FoldersPage;
