import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Navbar from '../navbar/Navbar.jsx';
import MobileBottomNav from '../navbar/MobileBottomNav.jsx';
import Sidebar from '../sidebar/Sidebar.jsx';
import SiteFooter from '../footer/SiteFooter.jsx';
import ErrorBoundary from '../ui/ErrorBoundary.jsx';

const FOOTER_HIDDEN_PATHS = [/^\/watch(\/|$)/, /^\/admin(\/|$)/];

const AppLayout = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  const showFooter = !FOOTER_HIDDEN_PATHS.some((pattern) => pattern.test(location.pathname));
  const showMobileNav = !/^\/watch(\/|$)/.test(location.pathname);

  return (
    <div className="zn-app">
      <Navbar onOpenMenu={() => setSidebarOpen(true)} />
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className={`zn-app-body${showMobileNav ? '' : ' is-watch-page'}`}>
        <ErrorBoundary
          title="This page could not be displayed"
          resetKey={`${location.pathname}${location.search}`}
        >
          <Outlet />
        </ErrorBoundary>
        {showFooter ? <SiteFooter /> : null}
        {showMobileNav ? <MobileBottomNav /> : null}
      </div>
    </div>
  );
};

export default AppLayout;
