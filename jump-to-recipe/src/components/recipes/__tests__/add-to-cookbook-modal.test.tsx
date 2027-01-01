import { render, waitFor, fireEvent } from '@testing-library/react';
import { screen } from '@testing-library/dom';

import { AddToCookbookModal } from '../add-to-cookbook-modal';

// Mock the dependencies
jest.mock('next/navigation', () => {
  const router = { push: jest.fn() };
  return { useRouter: () => router };
});

// One stable object: the modal's fetch effect depends on the session, so a new
// object on every render would re-run it and abort the request
jest.mock('next-auth/react', () => {
  const session = {
    data: { user: { id: 'user-1', name: 'Test User' }, expires: '2099-01-01' },
    status: 'authenticated',
  };
  return { useSession: () => session };
});

// Stable like the real hook (toast is a module-level function)
jest.mock('@/components/ui/use-toast', () => {
  const result = { toast: jest.fn() };
  return { useToast: () => result };
});

// Mock fetch
global.fetch = jest.fn();

const mockCookbooks = [
  {
    id: '1',
    name: 'My Cookbook',
    isChecked: false,
    isOwned: true,
    permission: 'owner' as const,
  },
  {
    id: '2',
    name: 'Shared Cookbook',
    isChecked: true,
    isOwned: false,
    permission: 'edit' as const,
  },
];

describe('AddToCookbookModal', () => {
  beforeEach(() => {
    (fetch as jest.Mock).mockClear();
  });

  it('renders modal when open', async () => {
    (fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ cookbooks: mockCookbooks }),
    });

    render(
      <AddToCookbookModal
        recipeId="recipe-1"
        isOpen={true}
        onClose={jest.fn()}
      />
    );

    expect(screen.getByText('Add to Cookbook')).toBeInTheDocument();
    
    await waitFor(() => {
      expect(screen.getByText('My Cookbook')).toBeInTheDocument();
      expect(screen.getByText('Shared Cookbook')).toBeInTheDocument();
    });
  });

  it('handles optimistic UI updates', async () => {
    (fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cookbooks: mockCookbooks }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true }),
      });

    render(
      <AddToCookbookModal
        recipeId="recipe-1"
        isOpen={true}
        onClose={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My Cookbook')).toBeInTheDocument();
    });

    // Find the checkbox for "My Cookbook" and click it
    const checkbox = screen.getByRole('checkbox', { name: /my cookbook/i });
    fireEvent.click(checkbox);

    // Should immediately show as checked (optimistic update)
    expect(checkbox).toBeChecked();
  });

  it('reverts optimistic update on API failure', async () => {
    (fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cookbooks: mockCookbooks }),
      })
      // Every save attempt fails, including the modal's one retry
      .mockResolvedValue({
        ok: false,
        status: 500,
        text: async () => 'Server Error',
      });

    render(
      <AddToCookbookModal
        recipeId="recipe-1"
        isOpen={true}
        onClose={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My Cookbook')).toBeInTheDocument();
    });

    const checkbox = screen.getByRole('checkbox', { name: /my cookbook/i });
    fireEvent.click(checkbox);

    // Should initially show as checked (optimistic update)
    expect(checkbox).toBeChecked();

    // Wait for the save and its retry (1s backoff) to fail, then revert
    await waitFor(() => {
      expect(checkbox).not.toBeChecked();
    }, { timeout: 4000 });
  });

  it('prevents closing modal when operations are pending', async () => {
    const onClose = jest.fn();
    
    (fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ cookbooks: mockCookbooks }),
      })
      .mockImplementationOnce(() => new Promise(() => {})); // Never resolves

    render(
      <AddToCookbookModal
        recipeId="recipe-1"
        isOpen={true}
        onClose={onClose}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('My Cookbook')).toBeInTheDocument();
    });

    // Start an operation
    const checkbox = screen.getByRole('checkbox', { name: /my cookbook/i });
    fireEvent.click(checkbox);

    // Try to close modal
    // While saving, the close button explains why it won't close
    const closeButton = screen.getByRole('button', { name: /wait for operations to complete before closing/i });
    fireEvent.click(closeButton);

    // Should not close
    expect(onClose).not.toHaveBeenCalled();
  });
});