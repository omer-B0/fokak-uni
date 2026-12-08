import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from '../ErrorBoundary';
import * as errorReporting from '../../lib/errorReporting';

function Boom(): never {
  throw new Error('render blew up');
}

describe('ErrorBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders children when nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>all good</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeInTheDocument();
  });

  it('renders the fallback and reports the error when a child throws during render', () => {
    const reportErrorSpy = vi.spyOn(errorReporting, 'reportError').mockImplementation(() => {});
    // React logs the caught error to the console by default — silence it so
    // the test output isn't noisy with an expected error.
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByText(/Something went wrong/)).toBeInTheDocument();
    expect(reportErrorSpy).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ source: 'react-error-boundary' }),
    );
  });
});
