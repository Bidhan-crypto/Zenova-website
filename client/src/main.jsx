import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import PwaStatus from './components/ui/PwaStatus.jsx';
import ErrorBoundary from './components/ui/ErrorBoundary.jsx';
import './styles.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.error('Zenova service worker registration failed:', error);
    });
  });
}

const Root = () => {
  const location = useLocation();
  return (
    <ErrorBoundary
      title="Zenova could not be loaded"
      className="zn-page"
      resetKey={`${location.pathname}${location.search}`}
    >
      <AuthProvider>
        <PwaStatus />
        <App />
      </AuthProvider>
    </ErrorBoundary>
  );
};

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <Root />
    </BrowserRouter>
  </React.StrictMode>
);
