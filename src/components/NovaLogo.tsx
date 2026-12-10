import React from 'react';
import { NovaAsterisk } from './NovaAsterisk';

interface NovaLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export const NovaLogo: React.FC<NovaLogoProps> = ({ size = 'md', showText = true }) => {
  const dimensions = {
    sm: { box: 32, textClass: 'text-base' },
    md: { box: 44, textClass: 'text-xl' },
    lg: { box: 64, textClass: 'text-3xl' }
  }[size];

  return (
    <div className="flex items-center gap-3 select-none">
      <NovaAsterisk size={dimensions.box} />
      {showText && (
        <span className={`font-bold tracking-tight text-neutral-900 dark:text-white ${dimensions.textClass}`}>
          Sora
        </span>
      )}
    </div>
  );
};
