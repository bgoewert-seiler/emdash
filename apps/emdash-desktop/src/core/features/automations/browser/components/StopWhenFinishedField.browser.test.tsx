import '@emdash/ui/style.css';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { StopWhenFinishedField } from './StopWhenFinishedField';

beforeAll(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('StopWhenFinishedField', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('is a labeled switch that turns on and off', async () => {
    const onChange = vi.fn();
    function Harness() {
      const [checked, setChecked] = useState(false);
      return (
        <StopWhenFinishedField
          checked={checked}
          onCheckedChange={(next) => {
            onChange(next);
            setChecked(next);
          }}
          agentReportsFinish={true}
        />
      );
    }
    await act(async () => root.render(<Harness />));
    const toggle = page.getByRole('switch', { name: 'Stop the agent when it finishes' });
    await expect.element(toggle).not.toBeChecked();
    await expect.element(toggle).toHaveAccessibleDescription(/task, worktree and transcript stay/);

    await act(async () => toggle.click());
    await expect.element(toggle).toBeChecked();
    await act(async () => toggle.click());
    await expect.element(toggle).not.toBeChecked();
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('says the setting has no effect for an agent that does not report finishing', async () => {
    await act(async () =>
      root.render(
        <StopWhenFinishedField
          checked={true}
          onCheckedChange={vi.fn()}
          agentReportsFinish={false}
        />
      )
    );
    const toggle = page.getByRole('switch', { name: 'Stop the agent when it finishes' });
    await expect.element(toggle).toHaveAccessibleDescription(/does not report when it finishes/);
  });
});
