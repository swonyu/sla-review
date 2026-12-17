import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Globe2, Moon, Sun } from 'lucide-react';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource/instrument-serif/latin-400-italic.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-300.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import './theme.css';
import './style.css';
import './dashboard.css';
import './navigation.css';
import mark from './mark.svg';
import { initialLanguage, LanguageContext, useCopy } from './locale';

export function LocalizedApp({
  titles,
  children,
}: {
  titles: Record<'en' | 'ar', string>;
  children: (toggle: () => void) => ReactNode;
}) {
  const [language, setLanguage] = useState(initialLanguage);
  const title = titles[language];
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.title = title;
    try {
      localStorage.setItem('sla-language', language);
    } catch {
      // The language switch also works when storage is disabled.
    }
  }, [language, title]);

  return (
    <LanguageContext.Provider value={language}>
      {children(() => setLanguage(language === 'ar' ? 'en' : 'ar'))}
    </LanguageContext.Provider>
  );
}

type Appearance = 'dark' | 'light';

function preferredTheme(): Appearance {
  try {
    return localStorage.getItem('sla-theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function ThemeSwitch() {
  const { t } = useCopy();
  const [theme, setTheme] = useState(preferredTheme);
  const dark = theme === 'dark';
  const label = dark
    ? t('Use light mode', 'استخدم المظهر الفاتح')
    : t('Use dark mode', 'استخدم المظهر الداكن');

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#020609' : '#f3f7f6');
  }, [dark, theme]);

  function toggle() {
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    try {
      localStorage.setItem('sla-theme', next);
    } catch {
      // This page still switches when persistent storage is unavailable.
    }
  }

  return (
    <button
      type="button"
      className="language"
      id="theme"
      onClick={toggle}
      aria-label={label}
      title={label}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}

export function Header({
  toggleLanguage,
  navigation,
  children,
}: {
  toggleLanguage: () => void;
  navigation: ReactNode;
  children: ReactNode;
}) {
  const { t, ar } = useCopy();
  return (
    <>
      <button
        className="skip-content"
        type="button"
        onClick={() => document.querySelector('main')?.focus()}
      >
        {t('Skip to content', 'انتقل إلى المحتوى')}
      </button>
      <header className="masthead">
        <div className="wrap mast-content">
          <div className="brand-group">
            <div className="brand">
              <img alt="" src={mark} width="34" height="34" />
              {ar ? (
                <span>
                  مراجعة <span className="long-name">مستوى </span>الخدمة
                </span>
              ) : (
                'SLA Review'
              )}
            </div>
          </div>
          {navigation}
          <div className="utilities">
            <ThemeSwitch />
            <button
              id="language"
              aria-label={ar ? 'EN · English' : 'العربية'}
              lang={ar ? 'en' : 'ar'}
              type="button"
              className="language"
              onClick={toggleLanguage}
            >
              <Globe2 />
              {ar ? 'EN' : 'العربية'}
            </button>
            {children}
          </div>
        </div>
      </header>
    </>
  );
}
