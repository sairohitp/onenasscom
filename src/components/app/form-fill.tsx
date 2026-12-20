import { useState, type FormEvent } from 'react';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  Questionnaire, QuestionnaireActions, QuestionnaireChoice, QuestionnaireChoices, QuestionnaireDescription, QuestionnaireError, QuestionnaireInput,
  QuestionnaireItem, QuestionnaireNext, QuestionnairePrevious, QuestionnaireProgress, QuestionnaireSubmit, QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import { Textarea } from '@/components/ui/textarea';

export type Question = { id: string; type: string; label: string; help?: string; required?: boolean; options?: string[]; max?: number; map?: string };

const INPUT: Record<string, 'text' | 'email' | 'tel' | 'url' | 'number' | 'date'> = { short: 'text', email: 'email', phone: 'tel', url: 'url', number: 'number', date: 'date', score: 'number' };
const AUTO: Record<string, string> = { email: 'email', phone: 'tel' };

/**
 * Fills in a form one question at a time (Web Form Design: one clear question per screen keeps long applications calm;
 * the progress line says how far there is to go). Sections are not steps: their heading rides above the questions they hold.
 * `onSubmit` receives answers keyed by question id, in the shapes the server's cleanAnswers expects.
 */
export function FormFill({ questions, onSubmit, disabled, busy }: {
  questions: Question[]; onSubmit?: (answers: Record<string, unknown>) => void; disabled?: boolean; busy?: boolean;
}) {
  const [step, setStep] = useState<string>();
  let section = '';
  const steps = questions.flatMap(q => { if (q.type === 'section') { section = q.label; return []; } return [{ q, section }]; });
  if (!steps.length) return <p className="text-sm text-muted-foreground">This form has no questions yet.</p>;

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (disabled || !onSubmit) return;
    const data = new FormData(e.currentTarget), out: Record<string, unknown> = {};
    for (const { q } of steps) {
      if (q.type === 'multi') out[q.id] = data.getAll(q.id).map(String);
      else { const v = data.get(q.id); if (v != null && v !== '') out[q.id] = String(v); }
    }
    onSubmit(out);
  };

  return (
    <Questionnaire item={step} onItemChange={setStep} onSubmit={submit} shortcuts="numbers">
      <QuestionnaireProgress />
      {steps.map(({ q, section }) => (
        <QuestionnaireItem key={q.id} name={q.id} required={!!q.required} multiple={q.type === 'multi'}>
          {section && <p className="text-xs font-medium text-muted-foreground">{section}</p>}
          <QuestionnaireTitle className="mb-1">{q.label}{!q.required && <span className="ms-2 text-sm font-normal text-muted-foreground">Optional</span>}</QuestionnaireTitle>
          {q.help && <QuestionnaireDescription>{q.help}</QuestionnaireDescription>}
          <Answer q={q} />
          <QuestionnaireError />
        </QuestionnaireItem>
      ))}
      <QuestionnaireActions>
        <QuestionnairePrevious variant="ghost" className="justify-self-start" />
        <QuestionnaireNext />
        <QuestionnaireSubmit disabled={disabled || busy}>{busy ? 'Submitting' : 'Submit'}</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

function Answer({ q }: { q: Question }) {
  const choices = (list: string[]) => (
    <QuestionnaireChoices>{list.map(o => <QuestionnaireChoice key={o} value={o}>{o}</QuestionnaireChoice>)}</QuestionnaireChoices>
  );
  switch (q.type) {
    case 'single': case 'multi': return choices(q.options ?? []);
    case 'yesno': return choices(['Yes', 'No']);
    case 'rating': return <QuestionnaireChoices className="grid-cols-5">{['1', '2', '3', '4', '5'].map(n => <QuestionnaireChoice key={n} value={n} aria-label={`${n} of 5`}>{n}</QuestionnaireChoice>)}</QuestionnaireChoices>;
    // A long list reads better as a select than as twenty buttons.
    case 'dropdown': return (q.options?.length ?? 0) <= 6 ? choices(q.options ?? []) : (
      <NativeSelect name={q.id} required={q.required} defaultValue="" className="w-full">
        <NativeSelectOption value="" disabled>Choose one</NativeSelectOption>
        {q.options?.map(o => <NativeSelectOption key={o} value={o}>{o}</NativeSelectOption>)}
      </NativeSelect>
    );
    case 'long': return <Textarea name={q.id} required={q.required} rows={6} maxLength={10000} />;
    default: return <QuestionnaireInput type={INPUT[q.type] ?? 'text'} autoComplete={AUTO[q.type]} maxLength={q.type === 'short' ? 1000 : undefined}
      min={q.type === 'score' ? 0 : undefined} max={q.type === 'score' ? q.max : undefined} step={q.type === 'score' ? 0.5 : undefined}
      placeholder={q.type === 'url' ? 'https://' : q.type === 'score' ? `0 to ${q.max ?? 10}` : undefined} />;
  }
}
