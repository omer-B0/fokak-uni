import { createContext, useContext, useEffect } from 'react';
import type { Tone } from '../../lib/bands';

// The footer's top wave draws the colour of whatever sits directly above it bleeding down
// into the ink footer. That used to always be cream. A page that ends on a colour band
// declares it with `useFooterSeam(tone)`, and Layout's footer follows; it resets on unmount.
export const FooterSeamContext = createContext<(tone: Tone | null) => void>(() => {});

export function useFooterSeam(tone: Tone | null): void {
  const setSeam = useContext(FooterSeamContext);
  useEffect(() => {
    setSeam(tone);
    return () => setSeam(null);
  }, [setSeam, tone]);
}
