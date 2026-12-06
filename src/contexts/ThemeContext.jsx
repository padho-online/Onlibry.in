import { createContext, useState, useEffect, useContext } from 'react';

const ThemeContext = createContext();

export function ThemeProvider({ children }) {
  // The app ships a single, consistent light theme. There is no dark-mode toggle
  // in the UI, and many admin pages only had `dark:` background utilities (with
  // no matching text colours), which made text unreadable on dark-mode devices.
  // Keep the provider for compatibility but never add the `dark` class.
  const [darkMode] = useState(false);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    if (localStorage.getItem('theme') === 'dark') localStorage.removeItem('theme');
  }, []);

  const toggleDarkMode = () => {};

  return (
    <ThemeContext.Provider value={{ darkMode, toggleDarkMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme() {
  const context = useContext(ThemeContext);

  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }

  return context;
}
