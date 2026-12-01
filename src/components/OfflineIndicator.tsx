import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../lib/usePWAInstall';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 left-4 z-50 md:bottom-4 inline-flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#12121a] px-3.5 py-2 text-xs font-medium text-amber-300 shadow-lg"
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Modo sin conexión — Reproduciendo datos y episodios guardados</span>
    </div>
  );
};
