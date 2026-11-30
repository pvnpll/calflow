'use client';

import { useEffect } from 'react';
import { PwaInstallPrompt } from '@/components/pwa/PwaInstallPrompt';

export function PWAManager() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const registerSw = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .catch((registrationError) => {
          console.log('SW registration failed: ', registrationError);
        });
    };

    if (document.readyState === 'complete') {
      registerSw();
      return;
    }

    window.addEventListener('load', registerSw, { once: true });
    return () => {
      window.removeEventListener('load', registerSw);
    };
  }, []);

  return <PwaInstallPrompt />;
}
