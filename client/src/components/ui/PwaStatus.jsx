import React, { useEffect, useState } from 'react';

const PwaStatus = () => {
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);

  useEffect(() => {
    const updateConnection = () => setIsOffline(!navigator.onLine);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    return () => {
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div className="zn-offline-banner" role="status" aria-live="assertive">
      <div>
        <strong>You&apos;re offline</strong>
        <span>Some cached pages may still work. Streaming requires an internet connection.</span>
      </div>
      <button type="button" onClick={() => window.location.reload()}>
        Retry
      </button>
    </div>
  );
};

export default PwaStatus;
