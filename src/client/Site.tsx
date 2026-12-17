import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Globe2 } from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/noto-sans-arabic';
import './style.css';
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

export function Header({
  toggleLanguage,
  label,
  children,
}: {
  toggleLanguage: () => void;
  label?: string;
  children: ReactNode;
}) {
  const { t, ar } = useCopy();
  return (
    <header className="masthead">
      <div className="wrap mast-content">
        <div className="brand-group">
          <div className="brand">
            <img alt="" src={mark} width="34" height="34" />
            {t('SLA Review', 'مراجعة مستوى الخدمة')}
          </div>
          {label && <span className="sample">{label}</span>}
        </div>
        <div className="utilities">
          {children}
          <button
            id="language"
            lang={ar ? 'en' : 'ar'}
            type="button"
            className="language"
            onClick={toggleLanguage}
          >
            <Globe2 />
            {ar ? 'English' : 'العربية'}
          </button>
        </div>
      </div>
    </header>
  );
}
