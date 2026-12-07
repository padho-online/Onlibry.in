import PageSkeleton from '../components/PageSkeleton';
// src/pages/FilesPage.jsx - with Exact/Subpage/Basic Search + URL Routes
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import FileCard from '../components/FileCard';
import { logSearch } from '../services/loggerService';
import { useAuth } from '../contexts/AuthContext';
import { Search, X, ChevronLeft, ChevronRight } from 'lucide-react';

import SurfaceAd from '../adsmanagerx/components/SurfaceAd';

function FilesPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { mode: urlMode, query: urlQuery } = useParams();
  
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchInputValue, setSearchInputValue] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState('basic');
  const [totalCount, setTotalCount] = useState(0);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 20,
    totalPages: 1
  });
  const [nestedQuery,setNestedQuery]=useState('');
  const debounceTimerRef = useRef(null);
  const lastLoggedQueryRef = useRef('');

  // Parse URL parameters and update state
  useEffect(() => {
    let mode = 'basic';
    let query = '';
    
    if (urlMode && ['basic', 'exact', 'subpage'].includes(urlMode)) {
      mode = urlMode;
      if (urlQuery) {
        const queryPart = Array.isArray(urlQuery) ? urlQuery.join('/') : urlQuery;
        query = decodeURIComponent(queryPart.replace(/\+/g, ' '));
      }
    } else if (urlMode && !['basic', 'exact', 'subpage'].includes(urlMode)) {
      const queryPart = Array.isArray(urlMode) ? urlMode.join('/') : urlMode;
      query = decodeURIComponent(queryPart.replace(/\+/g, ' '));
      mode = 'basic';
    } else if (!urlMode && urlQuery) {
      const queryPart = Array.isArray(urlQuery) ? urlQuery.join('/') : urlQuery;
      query = decodeURIComponent(queryPart.replace(/\+/g, ' '));
      mode = 'basic';
    }
    
    setSearchMode(mode);
    setActiveSearchQuery(query);
    
    // Set search input value
    if (mode === 'subpage') {
      setSearchInputValue('');
    } else if (mode === 'exact' && query) {
      setSearchInputValue(`exact: ${query}`);
    } else if (mode === 'basic' && query) {
      setSearchInputValue(query);
    } else {
      setSearchInputValue('');
    }
    
    const stored=new URLSearchParams(location.search);
    setNestedQuery(mode==='subpage'?stored.get('within')||'':'');
    if(mode==='subpage')setSearchInputValue(stored.get('within')||'');
    const savedPage=Number(stored.get('page')||1);
    setPagination(prev=>({...prev,page:Number.isSafeInteger(savedPage)&&savedPage>0?savedPage:1}));
  },[urlMode,urlQuery,location.search]);

  useEffect(()=>{
    const controller=new AbortController();
    let active=true;
    const params=new URLSearchParams({mode:searchMode,q:activeSearchQuery,nested:nestedQuery,page:String(pagination.page)});
    async function load(){
      const response=await fetch((import.meta.env.VITE_BLOG_API_URL||'https://onlibry-blog-api.mdhabibul12212141.workers.dev').replace(/\/$/,'')+'/api/library?'+params,{signal:controller.signal});
      if(!response.ok)throw Error('File library unavailable');
      const {files:rows,total}=await response.json();
      if(!active)return;
      const pages=Math.max(1,Math.ceil(total/20));
      if(pagination.page>pages){const q=new URLSearchParams(location.search);q.set('page',String(pages));navigate({search:q.toString()},{replace:true});return;}
      setFiles(rows);setTotalCount(total);setError(null);setLoading(false);
      setPagination(prev=>({...prev,totalPages:pages}));
      const logged=nestedQuery||activeSearchQuery;
      if(user&&logged&&lastLoggedQueryRef.current!==logged){
        debounceTimerRef.current=setTimeout(()=>{lastLoggedQueryRef.current=logged;logSearch(logged,total,location.pathname,searchMode);},800);
      }
    }
    load().catch(error=>{if(active){setError(error.message);setLoading(false);}});
    return ()=>{active=false;controller.abort();clearTimeout(debounceTimerRef.current);};
  },[pagination.page,activeSearchQuery,nestedQuery,searchMode,user,location.pathname,location.search,navigate]);

  const detectModeFromInput = (inputText) => {
    const trimmed = inputText.trim();
    if (trimmed.startsWith('exact:')) {
      let query = trimmed.substring(6).trim();
      return { mode: 'exact', query: query };
    } else if (trimmed.startsWith('subpage:')) {
      let query = trimmed.substring(8).trim();
      return { mode: 'subpage', query: query };
    } else {
      return { mode: 'basic', query: trimmed };
    }
  };

  // Handle search submission
  const handleSearch = (e) => {
    e.preventDefault();
    
    if (!searchInputValue.trim()) {
      navigate('/files');
      setActiveSearchQuery('');
      setSearchInputValue('');
      setNestedQuery('');
      setPagination(prev => ({ ...prev, page: 1 }));
      return;
    }
    
    const { mode, query } = detectModeFromInput(searchInputValue);
    
    if (!query) {
      navigate('/files');
      setActiveSearchQuery('');
      setNestedQuery('');
      setPagination(prev => ({ ...prev, page: 1 }));
      return;
    }
    
    setSearchMode(mode);
    setActiveSearchQuery(query);
    
    if (mode === 'subpage') {
      setSearchInputValue('');
      setNestedQuery(''); // Clear so it refilters
    }
    
    const encodedQuery = encodeURIComponent(query).replace(/%20/g, '+');
    navigate(`/files/search/${mode}/${encodedQuery}`);
    setPagination(prev => ({ ...prev, page: 1 }));
  };

  // Handle nested search within subpage results
  const handleSubpageNestedSearch = (e) => {
    e.preventDefault();
    
    const params=new URLSearchParams();
    if(searchInputValue.trim())params.set('within',searchInputValue.trim());
    navigate({search:params.toString()});
  };

  const handleClearSearch = () => {
    setSearchInputValue('');
    setActiveSearchQuery('');
    setSearchMode('basic');
    setNestedQuery('');
    navigate('/files');
    setPagination(prev => ({ ...prev, page: 1 }));
    lastLoggedQueryRef.current = '';
  };

  const handlePageChange = (newPage) => {
    if (newPage < 1 || newPage > pagination.totalPages) return;
    const params=new URLSearchParams(location.search);
    params.set('page',String(newPage));navigate({search:params.toString()});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const getPlaceholder = () => {
    if (searchMode === 'subpage') {
      return 'Search within results...';
    }
    return 'Search files... (exact: "query" for exact match)';
  };

  // Determine form submit handler based on mode
  const formSubmitHandler = searchMode === 'subpage' ? handleSubpageNestedSearch : handleSearch;

  return (
    <div className="py-3 md:py-6">
      <h1 className="text-xl md:text-3xl font-bold text-gray-800 mb-1 md:mb-2">Resources</h1>
      <p className="text-xs md:text-sm text-gray-500 mb-4 md:mb-6">Books, PYQs, notes & more</p>

      <form onSubmit={formSubmitHandler} className="flex gap-2 mb-4 md:mb-6">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={searchInputValue}
            onChange={(e) => setSearchInputValue(e.target.value)}
            aria-label="Search files"
            type="search"
            placeholder={getPlaceholder()}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500"
          />
        </div>
        <button type="submit" className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium">
          Search
        </button>
        {(activeSearchQuery || location.pathname !== '/files') && (
          <button type="button" onClick={handleClearSearch} className="px-3 py-2 bg-gray-200 text-gray-700 rounded-lg text-sm">
            <X size={16} />
          </button>
        )}
      </form>

      {error && (
        <div className="mb-4 p-3 bg-red-100 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}

      {!loading && !error && (
        <p className="text-xs text-gray-500 mb-3">
          {totalCount} file{totalCount !== 1 ? 's' : ''}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <PageSkeleton />
        </div>
      ) : files.length > 0 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-3 md:gap-4">
            {files.map(file => (
              <FileCard 
                key={file.id} 
                file={{
                  id: file.id,
                  name: file.name,
                  size: file.size,
                  price: file.price,
                  isPremium: file.is_premium === 1,
                  showOnWebsite: file.show_on_website === 1,
                  tagsString: file.tags,
                  cloudflareKey: file.cloudflare_key,
                  mimeType: file.mime_type
                }} 
              />
            ))}
          </div>

          {!error && files.length >= 8 && files.every(f=>f.is_premium===0 || f.is_premium===false) && <SurfaceAd placement="file_library"/>}

          {pagination.totalPages > 1 && (
            <div className="flex justify-center items-center gap-2 mt-8">
              <button
                onClick={() => handlePageChange(pagination.page - 1)}
                disabled={pagination.page === 1}
                className={`px-3 py-2 rounded-lg text-sm flex items-center gap-1 ${
                  pagination.page === 1
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                <ChevronLeft size={14} /> Prev
              </button>
              <span className="px-4 py-2 text-sm text-gray-600">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <button
                onClick={() => handlePageChange(pagination.page + 1)}
                disabled={pagination.page === pagination.totalPages}
                className={`px-3 py-2 rounded-lg text-sm flex items-center gap-1 ${
                  pagination.page === pagination.totalPages
                    ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                }`}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-12">
          <p className="text-gray-500">No files found.</p>
          {activeSearchQuery && (
            <button onClick={handleClearSearch} className="mt-3 text-green-600 text-sm">
              Clear search
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default FilesPage;