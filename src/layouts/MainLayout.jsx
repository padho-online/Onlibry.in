import { useLocation } from 'react-router-dom';
import Header from '../components/Header';
import Footer from '../components/Footer';

function MainLayout({ children }) {
  const pathname = useLocation().pathname;
  const isHome = pathname.startsWith('/current-affairs') || ['/exam-updates','/notifications'].includes(pathname) || pathname === '/' || pathname === '/blog' || pathname.startsWith('/blog/');
  const isExamArea = pathname.startsWith('/mock-test') || pathname.startsWith('/quiz');
  return (
    <div className="flex flex-col min-h-screen w-full min-w-0">
      <Header />
      <main className={`${isHome ? "flex-1 w-full min-w-0 px-3 lg:px-3 py-6" : "flex-1 w-full min-w-0 container mx-auto px-4 py-6 max-w-7xl"}${isExamArea ? ' is-exam-area' : ''}`}>
        {children}
      </main>
      <Footer />
    </div>
  );
}

export default MainLayout;