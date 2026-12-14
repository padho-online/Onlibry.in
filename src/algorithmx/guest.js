const key='onlibry:algorithmx:guest';
const kinds=new Set(['file','blog','current_affairs','notice','mock','quiz','category','collection','book']);
const events=new Set(['file_view','file_read','reading_progress','blog_view','current_affairs_view',
  'article_open','article_read','mock_start','quiz_start','category_explored','category_search','recommendation_click',
  'book_read','collection_open','collection_revisit','collection_read','collection_saved','collection_unsaved']);
export function guestState() {
  try {
    const data=JSON.parse(sessionStorage.getItem(key)||'{}');
    return {enabled:data.enabled!==false,signals:(data.signals||[]).filter(x=>x.at>Date.now()-86400000), hidden:data.hidden||[]};
  } catch { return {enabled:true,signals:[],hidden:[]}; }
}
function save(data) { try { sessionStorage.setItem(key,JSON.stringify(data)); } catch {} }
export function observeGuestEvent(event) {
  const {event_type:eventName,resource_type:type,resource_id:id,timestamp:at,metadata}=event;
  if (!events.has(eventName)||!kinds.has(type)||!id||[...id].length>160 ||
    (eventName==='file_read' && metadata.time_spent<30)) return;
  const state=guestState();
  if (!state.enabled) return;
  const same=x=>x.type===type&&x.id===id&&x.event===eventName;
  if (state.signals.some(x=>same(x)&&x.at>=at-60000)) return;
  state.signals=[...state.signals.filter(x=>!same(x)).slice(-39),{type,id,event:eventName,at}];
  save(state);
}
export function updateGuestPreferences({enabled,reset,hide}) {
  const data=guestState();
  if (typeof enabled==='boolean') {data.enabled=enabled;if (!enabled) data.signals=[];}
  if (reset) {data.signals=[];data.hidden=[];}
  if (hide) data.hidden=[...data.hidden.filter(x=>x!==hide).slice(-79),hide];
  save(data);
}
