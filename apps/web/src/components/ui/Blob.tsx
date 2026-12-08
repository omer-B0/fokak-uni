import type { SVGProps } from 'react';

// Organic packaging-style blob shapes — purely decorative background
// texture (never load-bearing content), always aria-hidden. Two variants
// so adjacent sections don't look identical.
export const BLOB_PATHS = {
  a: 'M 179.5,100.0 C 179.9,127.8 197.7,165.3 184.5,184.5 C 171.2,203.6 124.2,218.7 100.0,214.8 C 75.8,210.9 55.6,180.1 39.0,161.0 C 22.4,141.9 1.5,121.6 0.3,100.0 C -1.0,78.4 14.7,49.4 31.3,31.3 C 47.9,13.2 74.9,-6.3 100.0,-8.5 C 125.1,-10.7 168.9,-0.2 182.1,17.9 C 195.4,35.9 179.1,72.2 179.5,100.0 Z',
  b: 'M 185.2,100.0 C 180.6,122.9 169.2,139.3 155.0,155.0 C 140.8,170.7 118.7,193.8 100.0,194.2 C 81.3,194.5 55.6,172.7 43.0,157.0 C 30.3,141.4 25.9,120.6 24.3,100.0 C 22.6,79.4 20.6,53.8 33.2,33.2 C 45.8,12.6 75.1,-20.8 100.0,-23.4 C 124.9,-26.0 168.4,-3.2 182.6,17.4 C 196.8,38.0 189.8,77.1 185.2,100.0 Z',
};

export default function Blob({
  variant = 'a',
  className = '',
  ...props
}: { variant?: keyof typeof BLOB_PATHS } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="-30 -30 260 260"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d={BLOB_PATHS[variant]} fill="currentColor" />
    </svg>
  );
}
