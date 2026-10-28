import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect } from 'vitest';
import { App } from '../../src/app/App';
describe('app routes', () => {
  it('protects business routes when signed out and fails closed without config', () => {
    render(
      <MemoryRouter initialEntries={['/board']}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Welcome to Iterday' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Firebase is not configured');
    expect(screen.queryByRole('heading', { name: 'Board' })).not.toBeInTheDocument();
  });
});
