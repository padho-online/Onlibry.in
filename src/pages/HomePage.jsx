// src/pages/HomePage.jsx
import React from 'react';
import { HomeDiscovery } from '../algorithmx/Discovery';
import '../components/SidebarLayout.css';
import RecentCurrentAffairs from '../components/RecentCurrentAffairs';
import SurfaceAd from '../adsmanagerx/components/SurfaceAd';
import DisplayAd from '../adsmanagerx/components/DisplayAd';
import {useAdsConfig} from '../adsmanagerx/context/AdsContext';
import {useHomepageAdAccess} from '../adsmanagerx/hooks/useHomepageAdAccess';
import CompactHomeLinks from '../components/CompactHomeLinks';
import RecentPosts from '../components/RecentPosts';
import RecentNotices from '../components/RecentNotices';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import QuickAccessButtons from '../components/QuickAccessButtons';
import NotificationSlider from '../components/NotificationSlider';
import { FileText, CreditCard, BookOpen, SquarePen, TrendingUp, Shield, Zap } from 'lucide-react';

function HomePage() {
  const { user, loading, isSubscribed } = useAuth();
  const adConfig = useAdsConfig();
  const adAccess = useHomepageAdAccess({user, loading, isSubscribed, enabled: adConfig.enabled});

  return (
    <div className="w-full py-4 md:py-8 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(280px,3fr)] lg:grid-rows-[min-content_1fr] lg:gap-x-4 lg:items-start">
      <div className="min-w-0 lg:col-start-1 lg:row-start-1">

      {/* 🎠 CARDS SLIDER - Dynamic from Admin */}
      <NotificationSlider />
      
      {/* 🔥 QUICK ACCESS BUTTONS - Dynamic from Admin */}
      <QuickAccessButtons />
      <CompactHomeLinks />
      <DisplayAd placement="homepage_top" config={adConfig} access={adAccess} />

        {/* Hero Section */}
      <section className="text-center py-8 md:py-12">
        <h1 className="text-2xl md:text-4xl font-bold text-gray-800 mb-2">
          Welcome to{' '}
          <span className="text-green-600">Onlibry</span>
        </h1>
        <p className="text-sm md:text-base text-gray-500 max-w-md mx-auto mb-6">
          Your one-stop platform for educational resources, mock tests, and study materials
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {/* <Link
            to="/files"
            className="px-5 py-2 bg-green-600 text-white rounded-lg font-medium text-sm hover:bg-green-700 transition flex items-center justify-center gap-2"
          >
            <FileText size={16} /> Browse Files
          </Link>
          <Link
            to="/pricing"
            className="px-5 py-2 border-2 border-green-600 text-green-600 rounded-lg font-medium text-sm hover:bg-green-50 transition flex items-center justify-center gap-2"
          >
            <CreditCard size={16} /> View Plans
          </Link> */}
        </div>
      </section>
      <DisplayAd placement="homepage_middle" config={adConfig} access={adAccess} />
      </div>
      <aside className="home-sidebar min-w-0 flex flex-col gap-4 lg:col-start-2 lg:row-start-1 lg:row-span-2">
        <RecentPosts />
        <SurfaceAd placement="homepage_sidebar" desktopMin={1024}/>
        <RecentNotices />
      </aside>
      <div className="min-w-0 lg:col-start-1 lg:row-start-2">
      <RecentCurrentAffairs />
      <HomeDiscovery />

      {/* CTA Section */}
      {!user && (
        <section className="mt-6 p-5 bg-gradient-to-r from-green-50 to-orange-50 rounded-xl text-center">
          <h3 className="font-bold text-gray-800 mb-2">Ready to start learning?</h3>
          <p className="text-xs text-gray-500 mb-4">Join thousands of students already using Onlibry</p>
          <Link to="/login" className="inline-flex items-center gap-2 px-5 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition">
            Get Started <Zap size={14} />
          </Link>
        </section>
      )}
      <DisplayAd placement="homepage_bottom" config={adConfig} access={adAccess} />
      </div>
    </div>
  );
}

export default HomePage;