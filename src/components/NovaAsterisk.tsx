import React from 'react';

interface NovaAsteriskProps {
  className?: string;
  size?: number;
}

// The Sora mark: the folded-S hexagon. The served artwork is white on transparent,
// so it is inverted to black in the light theme.
export const NovaAsterisk: React.FC<NovaAsteriskProps> = ({ className = '', size = 48 }) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src="/logo.png?v=2"
        alt=""
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
        width={size}
        height={size}
        draggable={false}
        className="w-full h-full object-contain invert dark:invert-0"
      />
    </div>
  );
};
