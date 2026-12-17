import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import { useCopy } from './locale';

const narrow = matchMedia('(width < 60rem)');
function watch(callback: () => void) {
  narrow.addEventListener('change', callback);
  return () => narrow.removeEventListener('change', callback);
}

export function Navigation({ ticketsAvailable }: { ticketsAvailable: boolean }) {
  const { t } = useCopy();
  const mobile = useSyncExternalStore(watch, () => narrow.matches);
  const [expanded, setExpanded] = useState(false);
  const menu = useRef<HTMLDialogElement>(null);
  const label = t('Report navigation', 'التنقل في التقرير');

  useLayoutEffect(() => {
    if (!expanded) return;
    const dialog = menu.current;
    // Closing the menu on a wide resize also releases the inert background.
    if (!dialog) {
      setExpanded(false);
      return;
    }
    dialog.showModal();
    return () => dialog.close();
  }, [expanded, mobile]);

  function dismiss() {
    menu.current?.close();
    setExpanded(false);
  }
  function jump(selector: string) {
    dismiss();
    const section = document.querySelector<HTMLElement>(selector);
    section?.focus({ preventScroll: true });
    if (selector === 'main') window.scrollTo(0, 0);
    else section?.scrollIntoView({ block: 'start' });
  }

  const links = (
    <nav id="navigation" aria-label={label}>
      <button type="button" aria-current="page" onClick={() => jump('main')}>
        {t('Monthly report', 'التقرير الشهري')}
      </button>
      {ticketsAvailable && (
        <button type="button" onClick={() => jump('#ticket-log')}>
          {t('Ticket log', 'سجل التذاكر')}
        </button>
      )}
      <a
        href="./verify.html#incident"
        target="_blank"
        rel="noreferrer"
        onClick={dismiss}
        aria-label={t('July incident in a new tab', 'بلاغ يوليو في علامة تبويب جديدة')}
      >
        {t('July incident', 'بلاغ يوليو')} <ArrowUpRight aria-hidden className="direction" />
      </a>
    </nav>
  );
  if (!mobile) return links;
  return (
    <>
      <button
        type="button"
        className="icon menu-trigger"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        onClick={(event) => {
          event.currentTarget.focus();
          setExpanded(true);
        }}
        aria-label={t('Open navigation', 'افتح القائمة')}
      >
        <Menu aria-hidden />
      </button>
      {expanded && (
        <dialog
          className="menu-sheet"
          ref={menu}
          aria-label={label}
          onCancel={(event) => {
            event.preventDefault();
            dismiss();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) dismiss();
          }}
        >
          <div className="menu-content">
            <div className="nav-head">
              <span>{t('SLA Review', 'مراجعة مستوى الخدمة')}</span>
              <button
                className="icon"
                type="button"
                onClick={dismiss}
                aria-label={t('Close navigation', 'أغلق القائمة')}
              >
                <X aria-hidden />
              </button>
            </div>
            {links}
          </div>
        </dialog>
      )}
    </>
  );
}
