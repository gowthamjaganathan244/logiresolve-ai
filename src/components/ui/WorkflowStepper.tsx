import { Icon } from './Icon';

export function WorkflowStepper({ label, steps, step }: { label?: string; steps: string[]; step: number }) {
  return (
    <ol className="wf" aria-label={`${label ?? ''} workflow`}>
      {steps.map((s, i) => (
        <li key={s} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}>
          <span className="wf-dot">{i < step ? <Icon name="check" /> : null}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}
