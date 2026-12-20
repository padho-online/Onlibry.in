import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '../src/contexts/AuthContext';
import NotificationSlider from '../src/components/NotificationSlider';
import '../src/index.css';

const studio = location.search.includes('studio');
const homeEditor = location.search.includes('homeeditor');
const Workspace = React.lazy(() => import('../src/homesliderx/Workspace'));
const HomeEditor = React.lazy(() => import('../src/pages/admin/HomeEditor'));
const user = studio || homeEditor ? { uid: 'fixture-admin', getIdToken: async () => 'admin' } : null;
const legacy = [{ id: 'legacy1', order: 1, is_active: 1, title: 'Legacy banner', link: '/files',
  image_url: 'template:emerald', description: 'Existing card', button_text: 'Browse' }];
export function Fixture() {
  return <AuthContext.Provider value={{ user, loading: false }}>
    <main className={studio || homeEditor ? 'p-2' : 'w-full max-w-[1500px] mx-auto p-3 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(280px,3fr)] lg:gap-x-4'}>
      <React.Suspense fallback={null}>{homeEditor ? <MemoryRouter><HomeEditor /></MemoryRouter>
        : studio ? <Workspace legacy={legacy} /> : <NotificationSlider />}</React.Suspense>
    </main>
  </AuthContext.Provider>;
}

createRoot(document.getElementById('root')).render(<Fixture />);
