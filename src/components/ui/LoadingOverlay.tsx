import React from 'react';
import { Loader2 } from 'lucide-react';

/** Matches the centered translucent dark Loading... modal from the reference video. */
export const LoadingOverlay: React.FC<{ visible: boolean; label?: string }> = ({
  visible,
  label = 'Loading...',
}) => {
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center pointer-events-none">
      <div className="bg-black/75 text-white rounded-md px-7 py-5 flex flex-col items-center gap-2.5 shadow-none backdrop-blur-sm">
        <Loader2 className="w-7 h-7 animate-spin text-white" />
        <span className="text-xs font-medium tracking-wide">{label}</span>
      </div>
    </div>
  );
};
