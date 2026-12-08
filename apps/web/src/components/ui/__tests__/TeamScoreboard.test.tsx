import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../../i18n/provider';
import { apiGet } from '../../../lib/apiClient';
import { TeamProvider } from '../../../stores/team';
import TeamScoreboard from '../TeamScoreboard';

vi.mock('../../../lib/apiClient', () => ({
  apiGet: vi.fn(),
}));

function renderScoreboard() {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <TeamProvider>
          <TeamScoreboard />
        </TeamProvider>
      </LanguageProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.mocked(apiGet).mockReset();
});

describe('TeamScoreboard — a real comparison bar, not a line of text', () => {
  it('shows a neutral, uncoloured 50/50 bar (never a fabricated ratio) when there is not yet a single real sale', async () => {
    vi.mocked(apiGet).mockResolvedValue({ cookieUnits: 0, brownieUnits: 0, hasEnoughData: false, leadingTeam: null });
    renderScoreboard();

    const bar = await screen.findByRole('progressbar');
    await waitFor(() => expect(bar).toHaveAttribute('aria-valuetext', 'Not enough orders yet for a real score — check back soon.'));
    expect(bar).not.toHaveAttribute('aria-valuenow');
  });

  it('fills the bar toward the real proportion and reports who is leading once there is real data', async () => {
    vi.mocked(apiGet).mockResolvedValue({ cookieUnits: 30, brownieUnits: 10, hasEnoughData: true, leadingTeam: 'cookie' });
    renderScoreboard();

    const bar = await screen.findByRole('progressbar');
    await waitFor(() => expect(bar).toHaveAttribute('aria-valuenow', '75'));
    expect(screen.getByText('Team Cookie is in the lead')).toBeInTheDocument();
    expect(screen.getByText('30 sold')).toBeInTheDocument();
    expect(screen.getByText('10 sold')).toBeInTheDocument();
  });

  it("reports a dead heat when the two sides are exactly tied, rather than picking a side", async () => {
    vi.mocked(apiGet).mockResolvedValue({ cookieUnits: 12, brownieUnits: 12, hasEnoughData: true, leadingTeam: null });
    renderScoreboard();

    await screen.findByText("It's a dead heat.");
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '50');
  });

  it('lets a visitor pick a side by clicking either mascot, purely cosmetic (no account)', async () => {
    vi.mocked(apiGet).mockResolvedValue({ cookieUnits: 5, brownieUnits: 2, hasEnoughData: false, leadingTeam: null });
    renderScoreboard();
    await screen.findByRole('progressbar');

    const cookieButton = screen.getByRole('button', { name: 'Team Cookie' });
    expect(cookieButton).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(cookieButton);

    expect(cookieButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Team Brownie' })).toHaveAttribute('aria-pressed', 'false');
  });

  // Owner, 2026-10-25: the phone-number score page is gone (it told anyone a stranger's purchase history), and so is
  // this widget's link to it. The site-wide score stays.
  it('no longer links to a personal, phone-based score page', async () => {
    vi.mocked(apiGet).mockResolvedValue({ cookieUnits: 0, brownieUnits: 0, hasEnoughData: false, leadingTeam: null });
    renderScoreboard();
    await screen.findByRole('progressbar');

    expect(screen.queryByRole('link', { name: 'My Cookie vs Brownie Score' })).toBeNull();
    expect(document.querySelector('a[href="/my-team-score"]')).toBeNull();
  });
});
