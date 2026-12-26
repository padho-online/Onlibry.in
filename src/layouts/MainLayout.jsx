import { useLocation } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';

function MainLayout({ children }) {
  const pathname = useLocation().pathname;
  const fullReading = /^\/books\/[^/]+\/read(?:\/|$)/.test(pathname);
  if (fullReading) return <main className="onlibry-reading-layout">{children}</main>;
  const fullBooks = /^\/(?:admin\/)?books(?:\/|$)/.test(pathname);
  const isFiles = pathname === '/files' || pathname.startsWith('/files/');
  const isNotificationDetail = pathname.startsWith('/notification/');
  const isHome = pathname.startsWith('/current-affairs') || ['/exam-updates','/notifications'].includes(pathname) || pathname === '/' || pathname === '/blog' || pathname.startsWith('/blog/');
  return (
    <div className="flex flex-col min-h-screen w-full min-w-0">
      <Header />
      <main className={isHome || fullBooks || isFiles || isNotificationDetail ? "flex-1 w-full min-w-0 px-3 lg:px-4 py-4 md:py-6" : "flex-1 w-full min-w-0 container mx-auto px-4 py-6 max-w-7xl"}>
        {children}
      </main>
      <Footer />
    </div>
  );
}

export default MainLayout;
