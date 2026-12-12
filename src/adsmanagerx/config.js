export const NETWORK_CODE = '23301294554';
export const DISPLAY_SIZES = [[300,250],[336,280],[320,100],[320,50],[728,90]];
export const BOOK_PLACEMENTS = Object.freeze(['books_catalog', 'books_details', 'books_reader']);
export const PLACEMENTS = Object.freeze(['homepage_top','homepage_middle','homepage_bottom','blog_top','blog_inline','blog_bottom','file_library','pdf_reader_inline','mock_test_start','mock_test_result','quiz_test_start','quiz_test_result','homepage_sidebar','blog_sidebar','blog_listing_sidebar','current_affairs_top','current_affairs_inline','current_affairs_bottom','current_affairs_sidebar','current_affairs_listing_sidebar',...BOOK_PLACEMENTS]);
export const DEFAULT_CONFIG = Object.freeze({enabled:false,pdfInterval:5,placements:Object.freeze(Object.fromEntries(PLACEMENTS.map(p=>[p,!p.startsWith('current_affairs_')&&!BOOK_PLACEMENTS.includes(p)])))});
export function adPath(placement){if(!PLACEMENTS.includes(placement)) throw new Error('Unknown ad placement');return '/'+NETWORK_CODE+'/'+placement;}
export function canShowAd(config,placement,{loading=true,isSubscribed=false,isPaid=false,isPurchased=false,isPreview=false,isExamActive=false}={}){return Boolean(config?.enabled===true && PLACEMENTS.includes(placement) && config?.placements?.[placement]===true && !loading && !isSubscribed && !isPaid && !isPurchased && !isPreview && !isExamActive);}
export function pdfAdAfter(page,total,interval=5){return Number.isInteger(interval)&&interval>=5&&page>0&&page<total&&page%interval===0;}
