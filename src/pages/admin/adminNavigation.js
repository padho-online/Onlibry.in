import { BarChart3, Bell, BookOpen, Calendar, Camera as Instagram, CreditCard, Files, Home, LayoutDashboard, Upload, Users } from 'lucide-react';

import { booksEnabled } from '../../booksenginex/client.js';

export const adminTabs = [
  { id: 'upload', name: 'Upload', icon: Upload, path: '/admin/upload' },
  { id: 'notice-feedback', name: 'Notice & Feedback', icon: Bell, path: '/admin/notice-feedback' },
  { id: 'files', name: 'Files', icon: Files, path: '/admin/files' },
  ...(booksEnabled ? [{ id: 'books', name: 'BookAdminX', icon: BookOpen, path: '/admin/books' }] : []),
  { id: 'filecollectionsx', name: 'FileCollectionsX', icon: Files, path: '/admin/filecollectionsx' },
  { id: 'home', name: 'Home Editor', icon: Home, path: '/admin/home' },
  { id: 'users', name: 'Users', icon: Users, path: '/admin/users' },
  { id: 'algorithmx', name: 'AlgorithmX', icon: BarChart3, path: '/admin/algorithmx' },
  { id: 'user-activity', name: 'User activity', icon: BarChart3, path: '/admin/user-activity' },
  { id: 'seo', name: 'IndexX SEO', icon: BarChart3, path: '/admin/seo' },
  { id: 'currentaffairsx', name: 'CurrentAffairsX', icon: Calendar, path: '/admin/currentaffairsx' },
  { id: 'recruitfetchx', name: 'AutoBlogX', icon: Calendar, path: '/admin/recruitfetchx' },
  { id: 'adsmanagerx', name: 'AdsManagerX', icon: LayoutDashboard, path: '/admin/adsmanagerx' },
  { id: 'examenginex', name: 'ExamEngineX', icon: LayoutDashboard, path: '/admin/examenginex' },
  { id: 'subscriptionx', name: 'SubscriptionX', icon: CreditCard, path: '/admin/subscriptionx' },
  { id: 'instagram', name: 'InstaPublishX', icon: Instagram, path: '/admin/instagram' },
  { id: 'user-manual', name: 'User Manual', icon: BookOpen, path: '/admin/user-manual' }
];
