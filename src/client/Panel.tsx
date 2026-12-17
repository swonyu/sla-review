import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useCopy } from './locale';

interface Props {
  title: string;
  subtitle: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
}

export function Panel({ title, subtitle, close, children, busy }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useCopy();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="panel-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
      onClick={(event) => {
        if (!busy && event.target === event.currentTarget) close();
      }}
    >
      <div className="panel">
        <header className="panel-head">
          <div>
            <p className="muted">{subtitle}</p>
            <h2 id="panel-title" dir="auto">
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="icon"
            aria-label={t('Close', 'إغلاق')}
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
