import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Folder, File, Search, X, ChevronRight, ChevronDown,
  Sparkles, History, TrendingUp, Grid, List, ArrowLeft
} from 'lucide-react';
import { getAllFolders, buildFolderTree, searchFolders } from '../services/folderService';
import { categoryActivity } from './activity';
import PageSkeleton from '../components/PageSkeleton';

const RECENT_FOLDERS_KEY = 'onlibry:recent:folders';

function readRecentFolders() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_FOLDERS_KEY)) || [];
  } catch {
    return [];
  }
}

function recordRecentFolder(folderName, path) {
  try {
    const list = readRecentFolders().filter(item => item.name !== folderName);
    const updated = [{ name: folderName, path: [...path, folderName], at: Date.now() }, ...list].slice(0, 6);
    localStorage.setItem(RECENT_FOLDERS_KEY, JSON.stringify(updated));
  } catch {
    /* storage unavailable */
  }
}

export default function CategoryFolderBrowser({ algorithmData, trendingCategories = [] }) {
  const navigate = useNavigate();
  const [folders, setFolders] = useState([]);
  const [tree, setTree] = useState({});
  const [stats, setStats] = useState({ folderCount: 0, fileCount: 0 });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('filemanager'); // 'filemanager' | 'tree'
  const [currentPath, setCurrentPath] = useState([]);
  const [currentItems, setCurrentItems] = useState([]);
  const [expandedPaths, setExpandedPaths] = useState(new Set());
  const [recentFolders, setRecentFolders] = useState(readRecentFolders);

  useEffect(() => {
    loadFolders();
  }, []);

  const loadFolders = async () => {
    setLoading(true);
    try {
      const folderData = await getAllFolders();
      setFolders(folderData || []);
      const { tree: folderTree, folderCount, fileCount } = buildFolderTree(folderData || []);
      setTree(folderTree || {});
      setStats({ folderCount, fileCount });
      initializeFileManager(folderTree || {});
    } catch (e) {
      console.error('Failed to load folders:', e);
    } finally {
      setLoading(false);
    }
  };

  const initializeFileManager = (treeData) => {
    const items = Object.keys(treeData).map(name => ({
      name,
      type: treeData[name]?.isLeaf ? 'file' : 'folder',
      data: treeData[name],
      link: treeData[name]?.link || ''
    }));
    setCurrentItems(items);
    setCurrentPath([]);
  };

  // AlgorithmX recommended categories: personalized topics or discovered subjects
  const recommendedCategories = useMemo(() => {
    const candidates = [];
    if (algorithmData?.categories?.length) {
      candidates.push(...algorithmData.categories);
    }
    if (algorithmData?.recommended?.length) {
      for (const item of algorithmData.recommended) {
        if (item.category && !candidates.includes(item.category)) {
          candidates.push(item.category);
        }
      }
    }
    // Match against root folders in tree for quick jumping
    const rootFolderNames = new Set(Object.keys(tree).map(k => k.toLowerCase()));
    return candidates
      .filter(cat => rootFolderNames.has(cat.toLowerCase()) || Object.keys(tree).some(k => k.toLowerCase().includes(cat.toLowerCase())))
      .slice(0, 8);
  }, [algorithmData, tree]);

  const openFolder = (folderName, folderData) => {
    if (!folderData.isLeaf) {
      categoryActivity(folderName);
      recordRecentFolder(folderName, currentPath);
      setRecentFolders(readRecentFolders());
    }

    if (folderData.isLeaf) {
      if (folderData.link) {
        window.open(folderData.link, '_self');
      } else {
        const searchTerms = [...currentPath, folderName].join(' ');
        const encodedQuery = encodeURIComponent(searchTerms).replace(/%20/g, '+');
        navigate(`/files/search/subpage/${encodedQuery}`);
      }
      return;
    }

    const newPath = [...currentPath, folderName];
    const children = folderData.children || {};
    const items = Object.keys(children).map(name => ({
      name,
      type: children[name]?.isLeaf ? 'file' : 'folder',
      data: children[name],
      link: children[name]?.link || ''
    }));
    setCurrentItems(items);
    setCurrentPath(newPath);
  };

  const jumpToPath = (targetPath) => {
    let current = tree;
    const validatedPath = [];
    for (const segment of targetPath) {
      if (current[segment]) {
        validatedPath.push(segment);
        if (current[segment].children) {
          current = current[segment].children;
        } else {
          break;
        }
      } else {
        break;
      }
    }
    const items = Object.keys(current).map(name => ({
      name,
      type: current[name]?.isLeaf ? 'file' : 'folder',
      data: current[name],
      link: current[name]?.link || ''
    }));
    setCurrentItems(items);
    setCurrentPath(validatedPath);
  };

  const jumpToCategory = (catName) => {
    // Find matching folder in tree
    const exact = Object.keys(tree).find(k => k.toLowerCase() === catName.toLowerCase());
    const match = exact || Object.keys(tree).find(k => k.toLowerCase().includes(catName.toLowerCase()));
    if (match && tree[match]) {
      openFolder(match, tree[match]);
    } else {
      categoryActivity(catName, 'category_search');
      navigate(`/files/search/basic/${encodeURIComponent(catName)}`);
    }
  };

  const goBack = () => {
    if (currentPath.length === 0) return;
    const newPath = [...currentPath];
    newPath.pop();
    let current = tree;
    for (const segment of newPath) {
      if (current[segment]) current = current[segment].children;
      else { current = tree; break; }
    }
    const items = Object.keys(current).map(name => ({
      name,
      type: current[name]?.isLeaf ? 'file' : 'folder',
      data: current[name],
      link: current[name]?.link || ''
    }));
    setCurrentItems(items);
    setCurrentPath(newPath);
  };

  const goToRoot = () => {
    initializeFileManager(tree);
  };

  const toggleExpand = (pathKey, e) => {
    e.stopPropagation();
    const newExpanded = new Set(expandedPaths);
    if (newExpanded.has(pathKey)) newExpanded.delete(pathKey);
    else newExpanded.add(pathKey);
    setExpandedPaths(newExpanded);
  };

  const handleFileClick = (fileName, fileData, currentPathArr) => {
    if (fileData.link) {
      window.open(fileData.link, '_self');
    } else {
      const searchTerms = [...currentPathArr, fileName].join(' ');
      const encodedQuery = encodeURIComponent(searchTerms).replace(/%20/g, '+');
      navigate(`/files/search/subpage/${encodedQuery}`);
    }
  };

  const renderTree = (nodes, currentPathArr = []) => {
    const sortedNames = Object.keys(nodes).sort();
    return sortedNames.map(name => {
      const node = nodes[name];
      const pathKey = [...currentPathArr, name].join('/');
      const isExpanded = expandedPaths.has(pathKey);
      const hasChildren = node?.children && Object.keys(node.children).length > 0;

      return (
        <div key={pathKey} className="mb-0.5">
          <div
            className={`flex items-center p-2 rounded-lg cursor-pointer transition ${
              node.isLeaf ? 'hover:bg-emerald-50 text-slate-800' : 'hover:bg-slate-100 text-slate-800'
            }`}
            onClick={() => {
              if (node.isLeaf) {
                handleFileClick(name, node, currentPathArr);
              } else {
                openFolder(name, node);
              }
            }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => toggleExpand(pathKey, e)}
                className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-slate-600 rounded-md"
              >
                {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
            ) : (
              <div className="w-6" />
            )}
            {node.isLeaf ? (
              <File size={16} className="text-emerald-600 mr-2 shrink-0" />
            ) : (
              <Folder size={16} className="text-amber-500 mr-2 shrink-0 fill-amber-500/20" />
            )}
            <span className={`text-sm truncate ${node.isLeaf ? 'text-emerald-700 font-medium' : 'text-slate-700 font-medium'}`}>
              {name}
            </span>
          </div>
          {hasChildren && isExpanded && (
            <div className="ml-5 pl-2 border-l-2 border-slate-200">
              {renderTree(node.children, [...currentPathArr, name])}
            </div>
          )}
        </div>
      );
    });
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      await loadFolders();
      return;
    }
    const results = searchFolders(folders, searchQuery);
    const { tree: folderTree, folderCount, fileCount } = buildFolderTree(results);
    setTree(folderTree);
    setStats({ folderCount, fileCount });
    initializeFileManager(folderTree);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    loadFolders();
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <PageSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* AlgorithmX: Recommended Categories / Subjects */}
      {recommendedCategories.length > 0 && currentPath.length === 0 && (
        <section className="bg-emerald-50/60 border border-emerald-200 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 uppercase tracking-wide">
            <Sparkles size={14} className="text-emerald-700" />
            <span>Recommended for Your Studies</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {recommendedCategories.map(cat => (
              <button
                key={cat}
                type="button"
                onClick={() => jumpToCategory(cat)}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-400 transition flex items-center gap-1 shadow-2xs"
              >
                <Folder size={12} className="text-amber-500 fill-amber-500/30" />
                <span>{cat}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Folders Quick Access */}
      {recentFolders.length > 0 && currentPath.length === 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="text-xs font-medium text-slate-500 flex items-center gap-1 shrink-0">
            <History size={13} /> Recent:
          </span>
          {recentFolders.map(recent => (
            <button
              key={recent.name}
              type="button"
              onClick={() => jumpToPath(recent.path)}
              className="px-2 py-0.5 text-xs font-medium rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 shrink-0 transition"
            >
              {recent.name}
            </button>
          ))}
        </div>
      )}

      {/* Header & View Mode Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Browse Resource Hierarchy</h2>
          <p className="text-xs text-slate-500">
            {stats.folderCount} folders · {stats.fileCount} curated documents
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'filemanager' ? 'tree' : 'filemanager')}
            className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition shadow-2xs"
          >
            {viewMode === 'filemanager' ? <List size={14} /> : <Grid size={14} />}
            <span>{viewMode === 'filemanager' ? 'Tree View' : 'Folder Grid'}</span>
          </button>
        </div>
      </div>

      {/* Search Folders Form */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="flex-1 relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search folders and categories..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-transparent bg-white"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-medium transition"
        >
          Search
        </button>
        {searchQuery && (
          <button
            type="button"
            onClick={handleClearSearch}
            className="px-3 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg transition"
            title="Clear search"
          >
            <X size={15} />
          </button>
        )}
      </form>

      {/* Breadcrumb Navigation & Back Button */}
      {viewMode === 'filemanager' ? (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 flex-wrap bg-slate-50 border border-slate-200 rounded-lg p-2.5">
            <button
              type="button"
              onClick={goToRoot}
              className={`font-semibold transition ${
                currentPath.length === 0 ? 'text-emerald-800' : 'text-slate-600 hover:text-emerald-700'
              }`}
            >
              Root
            </button>
            {currentPath.map((crumb, idx) => (
              <React.Fragment key={idx}>
                <ChevronRight size={13} className="text-slate-400" />
                <button
                  type="button"
                  onClick={() => jumpToPath(currentPath.slice(0, idx + 1))}
                  className={`font-medium transition truncate max-w-[150px] ${
                    idx === currentPath.length - 1 ? 'text-emerald-800 font-bold' : 'text-slate-600 hover:text-emerald-700'
                  }`}
                >
                  {crumb}
                </button>
              </React.Fragment>
            ))}
          </div>

          {currentPath.length > 0 && (
            <button
              type="button"
              onClick={goBack}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-medium flex items-center gap-1.5 transition"
            >
              <ArrowLeft size={13} />
              <span>Back one level</span>
            </button>
          )}

          {/* Folder Grid */}
          {currentItems.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {currentItems.map(item => (
                <div
                  key={item.name}
                  onClick={() => openFolder(item.name, item.data)}
                  className="bg-white rounded-xl shadow-xs hover:shadow-md p-3.5 border border-slate-200 hover:border-emerald-300 cursor-pointer text-center transition flex flex-col items-center justify-between group"
                >
                  <div className="p-2.5 rounded-full bg-slate-50 group-hover:bg-emerald-50 mb-2 transition">
                    {item.type === 'folder' ? (
                      <Folder size={26} className="text-amber-500 fill-amber-500/20" />
                    ) : (
                      <File size={26} className="text-emerald-600" />
                    )}
                  </div>
                  <h3 className="text-xs font-semibold text-slate-800 group-hover:text-emerald-800 line-clamp-2 w-full break-words">
                    {item.name}
                  </h3>
                  <span className="text-[10px] text-slate-400 mt-1 capitalize font-medium">
                    {item.type === 'folder' ? 'Folder' : 'Document'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-slate-500">
              <Folder size={28} className="mx-auto text-slate-400 mb-1" />
              <p className="text-sm font-medium">This folder is empty.</p>
            </div>
          )}
        </div>
      ) : (
        /* Tree View */
        <div className="bg-white rounded-xl shadow-xs p-4 border border-slate-200">
          {renderTree(tree)}
        </div>
      )}
    </div>
  );
}
