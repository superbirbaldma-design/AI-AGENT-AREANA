import { useState } from 'react';
import { Shield, Sun } from 'lucide-react';
import { SOLARIS_CREST_URL, VESPER_CREST_URL } from '../game/presets';
import type { SideId } from '../game/types';

interface FactionCrestProps {
  side: SideId;
  size?: number;
  className?: string;
}

export function FactionCrest({ side, size = 44, className = '' }: FactionCrestProps) {
  const [failed, setFailed] = useState(false);
  const src = side === 'solaris' ? SOLARIS_CREST_URL : VESPER_CREST_URL;
  const alt = side === 'solaris' ? 'Solaris crest emblem' : 'Vesper crest emblem';

  return (
    <div
      style={{ width: size, height: size }}
      className={`relative shrink-0 overflow-hidden rounded-xl bg-white flex items-center justify-center ${className}`}
    >
      {!failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain mix-blend-multiply p-0.5"
        />
      ) : (
        <div
          className={`h-full w-full flex items-center justify-center ${
            side === 'solaris'
              ? 'bg-gradient-to-br from-orange-100 to-amber-50 text-[#D9480F]'
              : 'bg-gradient-to-br from-blue-100 to-sky-50 text-[#1D4ED8]'
          }`}
        >
          {side === 'solaris' ? <Sun size={size * 0.52} /> : <Shield size={size * 0.52} />}
        </div>
      )}
    </div>
  );
}
