import { useLayoutEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Summary } from '../shared/contract';
import type { Impact, Policy } from '../shared/policy';
import { browserOnly, checkPolicy } from './api';
import { downloadFile } from './evidence';
import { useCopy } from './locale';
import { policyBrief } from './briefText';

interface Props {
  summary: Summary;
  policy: Policy;
  impact: Impact;
}

export function PolicyBrief({ summary, policy, impact }: Props) {
  const { t } = useCopy();
  const [state, setState] = useState<'idle' | 'checking' | 'error'>('idle');
  const generation = useRef(0);

  // The parent keys this component by the rule settings. An old SQL response
  // must never start a download after a change, a reset or a closed panel.
  useLayoutEffect(() => {
    setState('idle');
    return () => {
      generation.current++;
    };
  }, [summary]);

  async function download() {
    const request = ++generation.current;
    setState('checking');
    try {
      if (!browserOnly) await checkPolicy(summary, policy, impact);
      if (request !== generation.current) return;
      const file = new Blob([policyBrief(summary, policy, impact, browserOnly)], {
        type: 'text/plain;charset=utf-8',
      });
      downloadFile(`sla-policy-${summary.period}.txt`, file);
      setState('idle');
    } catch {
      if (request === generation.current) setState('error');
    }
  }

  return (
    <div className="rule-download">
      <button
        id="policy-brief"
        className="secondary"
        type="button"
        disabled={state === 'checking'}
        onClick={download}
        aria-describedby="policy-brief-status"
      >
        <Download />
        {state === 'checking'
          ? t('Checking results…', 'جارٍ التحقق من النتائج…')
          : t('Download rule brief', 'تنزيل ملخص القاعدة')}
      </button>
      <p id="policy-brief-status" role="status" className={state === 'error' ? 'error' : 'muted'}>
        {state === 'error'
          ? t(
              'Could not confirm these results. Try downloading again.',
              'تعذّر تأكيد النتائج. حاول تنزيل الملخص مجددًا.',
            )
          : browserOnly
            ? t(
                'English and Arabic · Browser calculation on sample data',
                'العربية والإنجليزية · حساب في المتصفح على بيانات تجريبية',
              )
            : t(
                'English and Arabic · Checks against local SQL before download',
                'العربية والإنجليزية · تُراجع النتائج باستعلام SQL محلي قبل التنزيل',
              )}
      </p>
    </div>
  );
}
