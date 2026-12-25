import { useSettings } from '../../context/SettingsContext';

import { useEffect } from 'react';

export function GlobalBackground() {
  const { panelBackgroundImage, panelBackgroundBlur } = useSettings();

  useEffect(() => {
    if (panelBackgroundImage) {
      document.documentElement.classList.add('has-bg-image');
    } else {
      document.documentElement.classList.remove('has-bg-image');
    }
    return () => {
      document.documentElement.classList.remove('has-bg-image');
    }
  }, [panelBackgroundImage]);

  if (!panelBackgroundImage) return null;

  return (
    <div 
      className="fixed inset-0 z-0 pointer-events-none bg-cover bg-center bg-no-repeat transition-all duration-500"
      style={{ 
        backgroundImage: `url("${panelBackgroundImage}")`,
        filter: `blur(${panelBackgroundBlur || 0}px)`,
        transform: 'scale(1.08)', // To prevent blurred edges from showing
      }}
    >
      <div className="absolute inset-0 bg-[rgb(7_10_20/0.62)]" /> {/* Keeps the words in front of it easy to read. */}
    </div>
  );
}

