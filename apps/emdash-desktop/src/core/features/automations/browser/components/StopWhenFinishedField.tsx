import { Field, Label, Switch } from '@emdash/ui/react/primitives';
import { useId } from 'react';

interface StopWhenFinishedFieldProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  agentReportsFinish: boolean;
}

export function StopWhenFinishedField({
  checked,
  onCheckedChange,
  agentReportsFinish,
}: StopWhenFinishedFieldProps) {
  const labelId = useId();
  const descriptionId = useId();
  return (
    <Field.Root>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Label id={labelId}>Stop the agent when it finishes</Label>
          <Field.Description id={descriptionId}>
            {agentReportsFinish
              ? 'Ends the agent session after its turn. The task, worktree and transcript stay, and you can resume the conversation.'
              : 'This agent does not report when it finishes, so this setting has no effect with it.'}
          </Field.Description>
        </div>
        <Switch
          checked={checked}
          onCheckedChange={onCheckedChange}
          aria-labelledby={labelId}
          aria-describedby={descriptionId}
        />
      </div>
    </Field.Root>
  );
}
