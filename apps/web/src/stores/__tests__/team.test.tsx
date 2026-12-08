import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { TeamProvider, useTeam } from '../team';

function Probe() {
  const { team, setTeam, clearTeam } = useTeam();
  return (
    <div>
      <span>team:{team ?? 'none'}</span>
      <button onClick={() => setTeam('cookie')}>pick cookie</button>
      <button onClick={() => setTeam('brownie')}>pick brownie</button>
      <button onClick={clearTeam}>clear</button>
    </div>
  );
}

describe('TeamProvider — Team Cookie / Team Brownie, no accounts, no server', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('defaults to no team when nothing is stored', () => {
    render(
      <TeamProvider>
        <Probe />
      </TeamProvider>,
    );
    expect(screen.getByText('team:none')).toBeInTheDocument();
  });

  it('picking a team updates state and persists to localStorage only (no network call involved)', async () => {
    const user = userEvent.setup();
    render(
      <TeamProvider>
        <Probe />
      </TeamProvider>,
    );

    await user.click(screen.getByText('pick brownie'));

    expect(screen.getByText('team:brownie')).toBeInTheDocument();
    expect(window.localStorage.getItem('fokak.team')).toBe('brownie');
  });

  it('a fresh mount picks up a previously stored team', () => {
    window.localStorage.setItem('fokak.team', 'cookie');

    render(
      <TeamProvider>
        <Probe />
      </TeamProvider>,
    );

    expect(screen.getByText('team:cookie')).toBeInTheDocument();
  });

  it('clearing the team removes it from localStorage', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('fokak.team', 'cookie');
    render(
      <TeamProvider>
        <Probe />
      </TeamProvider>,
    );

    await user.click(screen.getByText('clear'));

    expect(screen.getByText('team:none')).toBeInTheDocument();
    expect(window.localStorage.getItem('fokak.team')).toBeNull();
  });

  it('ignores a garbage value in localStorage rather than crashing', () => {
    window.localStorage.setItem('fokak.team', 'not-a-real-team');

    render(
      <TeamProvider>
        <Probe />
      </TeamProvider>,
    );

    expect(screen.getByText('team:none')).toBeInTheDocument();
  });
});
