import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HomePage } from '@/pages/HomePage';
import { BusDirectoryPage } from '@/pages/BusDirectoryPage';
import { AdminPortalPage } from '@/pages/AdminPortalPage';
import { useAppStore } from '@/store/useAppStore';

describe('UI Flows & Futuristic Dashboard Integration Tests', () => {
  it('renders Home Dashboard with ROUTE, STOPPAGE, BUS search tabs and Top Cities', () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    );

    expect(screen.getByText('ROUTE')).toBeInTheDocument();
    expect(screen.getByText('STOPPAGE')).toBeInTheDocument();
    expect(screen.getByText('BUS')).toBeInTheDocument();
    expect(screen.getByText('Top Cities in West Bengal')).toBeInTheDocument();
    expect(screen.getAllByText('Kolkata').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Durgapur').length).toBeGreaterThan(0);

    // Switch to STOPPAGE tab and search for Bardhaman
    fireEvent.click(screen.getByText('STOPPAGE'));
    const stopInput = screen.getByPlaceholderText(/Search stoppage/i);
    fireEvent.change(stopInput, { target: { value: 'Bardhaman' } });
    expect(screen.getAllByText(/Bardhaman Nawabhat/i).length).toBeGreaterThan(0);
  });

  it('filters Bus Directory by category and search query', () => {
    render(
      <MemoryRouter>
        <BusDirectoryPage />
      </MemoryRouter>
    );

    expect(screen.getByText('All Bus Directory')).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/Bus name, WB reg no/i);
    fireEvent.change(searchInput, { target: { value: 'WB-29-TEST-2044' } });
    expect(screen.getByText(/Coastal Bay Liner/i)).toBeInTheDocument();
  });

  it('blocks unauthorized/guest users from Admin Portal until signed in as admin', async () => {
    await useAppStore.getState().signOut();

    render(
      <MemoryRouter>
        <AdminPortalPage />
      </MemoryRouter>
    );

    expect(screen.getByText('Administrator Access Required')).toBeInTheDocument();
    expect(screen.getByText(/bhaganh143@gmail.com/i)).toBeInTheDocument();
  });
});
