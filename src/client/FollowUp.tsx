import { ChevronDown } from 'lucide-react';
import type { FollowUp } from '../shared/contract';
import { isCalendarDay } from '../shared/followUp';
import { latinDigits, useCopy } from './locale';

export type AssignmentDraft = Record<keyof FollowUp, string>;

function useAssignmentCopy() {
  const { t } = useCopy();
  const teams: Record<FollowUp['team'], string> = {
    reporting: t('Reporting', 'التقارير'),
    operations: t('Operations', 'العمليات'),
    quality: t('Quality', 'الجودة'),
  };
  const tasks: Record<FollowUp['task'], string> = {
    exclusions: t('Check cancellation exclusions', 'مراجعة استبعاد التذاكر الملغاة'),
    deadlines: t('Investigate late ticket closures', 'بحث أسباب التأخر في إغلاق التذاكر'),
    timestamps: t('Verify source timestamps', 'التحقق من التوقيتات في السجل الأصلي'),
  };
  return { teams, tasks };
}

interface SelectProps {
  id: string;
  label: string;
  prompt: string;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  checked: boolean;
}

function AssignmentSelect({ id, label, prompt, options, value, onChange, checked }: SelectProps) {
  const invalid = checked && !value;
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <div className="assignment-select">
        {/* Let the text wrap at large zoom while retaining the native picker. */}
        <span aria-hidden="true">{options[value] ?? prompt}</span>
        <ChevronDown aria-hidden="true" />
        <select
          id={id}
          required
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
          aria-invalid={invalid}
          aria-describedby={invalid ? id + '-error' : undefined}
        >
          <option value="">{prompt}</option>
          {Object.entries(options).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </select>
      </div>
      {invalid && (
        <p id={id + '-error'} className="error">
          {prompt}.
        </p>
      )}
    </div>
  );
}

interface FieldsProps {
  value: AssignmentDraft;
  onChange: (value: AssignmentDraft) => void;
  checked: boolean;
  busy: boolean;
}

export function FollowUpFields({ value, onChange, checked, busy }: FieldsProps) {
  const { t } = useCopy();
  const { teams, tasks } = useAssignmentCopy();
  const invalid = checked && !isCalendarDay(value.dueOn);
  return (
    <fieldset className="assignment-fields" disabled={busy}>
      <legend className="sr">{t('Follow-up details', 'تفاصيل المتابعة')}</legend>
      <AssignmentSelect
        id="followup-team"
        label={t('Responsible team', 'الفريق المسؤول')}
        prompt={t('Choose a team', 'اختر فريقًا')}
        options={teams}
        value={value.team}
        onChange={(team) => onChange({ ...value, team })}
        checked={checked}
      />
      <AssignmentSelect
        id="followup-task"
        label={t('Task', 'المهمة')}
        prompt={t('Choose a task', 'اختر مهمة')}
        options={tasks}
        value={value.task}
        onChange={(task) => onChange({ ...value, task })}
        checked={checked}
      />
      <div className="assignment-date">
        <label htmlFor="followup-due">{t('Due date', 'تاريخ الاستحقاق')}</label>
        <input
          id="followup-due"
          dir="ltr"
          autoComplete="off"
          required
          placeholder="YYYY-MM-DD"
          value={value.dueOn}
          onChange={(event) =>
            onChange({ ...value, dueOn: latinDigits(event.currentTarget.value) })
          }
          aria-invalid={invalid}
          aria-describedby={invalid ? 'due-help due-error' : 'due-help'}
        />
        <p id="due-help" className="help">
          <bdi dir="ltr">YYYY-MM-DD</bdi>
          {t(', e.g. ', '، مثال ')}
          <bdi dir="ltr">2026-07-15</bdi>
        </p>
        {invalid && (
          <p className="error" id="due-error">
            {t('Enter a valid calendar date.', 'أدخل تاريخًا ميلاديًا صحيحًا.')}
          </p>
        )}
      </div>
    </fieldset>
  );
}

export function OpenAssignment({ value }: { value: FollowUp }) {
  const { t } = useCopy();
  const { teams, tasks } = useAssignmentCopy();
  return (
    <div className="attention open-assignment">
      <strong>{teams[value.team]}</strong>
      <span>{tasks[value.task]}</span>
      <span>
        {t('Due ', 'تاريخ الاستحقاق ')}
        <time dateTime={value.dueOn} dir="ltr">
          {value.dueOn}
        </time>
      </span>
    </div>
  );
}

export function FollowUpDetails({ value }: { value: AssignmentDraft }) {
  const { t } = useCopy();
  const { teams, tasks } = useAssignmentCopy();
  return (
    <dl className="followup-details">
      <div>
        <dt>{t('Team', 'الفريق')}</dt>
        <dd>{teams[value.team as FollowUp['team']] ?? '—'}</dd>
      </div>
      <div>
        <dt>{t('Due date', 'تاريخ الاستحقاق')}</dt>
        <dd>
          {isCalendarDay(value.dueOn) ? (
            <time dir="ltr" dateTime={value.dueOn}>
              {value.dueOn}
            </time>
          ) : (
            <bdi dir="ltr">{value.dueOn || '—'}</bdi>
          )}
        </dd>
      </div>
      <div>
        <dt>{t('Task', 'المهمة')}</dt>
        <dd>{tasks[value.task as FollowUp['task']] ?? '—'}</dd>
      </div>
    </dl>
  );
}
