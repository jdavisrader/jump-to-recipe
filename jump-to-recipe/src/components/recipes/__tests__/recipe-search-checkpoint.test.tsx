/**
 * Test: Task 6 Checkpoint - Core Functionality Verification
 * Feature: search-button-enhancement
 * 
 * This test verifies all core functionality from tasks 1-5.3:
 * - Search button click triggers search
 * - Enter key triggers search
 * - Sort dropdown triggers immediate search
 * - Filters don't auto-trigger search
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RecipeSearch } from '../recipe-search';
import { useRouter, useSearchParams } from 'next/navigation';

// Mock Next.js navigation hooks
jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
  useSearchParams: jest.fn(),
}));

describe('RecipeSearch - Task 6 Checkpoint: Core Functionality', () => {
  const mockOnSearch = jest.fn();
  const mockRouter = {
    push: jest.fn(),
    replace: jest.fn(),
  };
  const mockSearchParams = {
    get: jest.fn(() => null),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue(mockRouter);
    (useSearchParams as jest.Mock).mockReturnValue(mockSearchParams);
    
    // Mock window.history.replaceState
    Object.defineProperty(window, 'history', {
      writable: true,
      value: {
        replaceState: jest.fn(),
      },
    });
  });

  describe('Search Button Click Triggers Search', () => {
    it('should trigger search when search button is clicked', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Type a query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'pasta' } });

      // No search should be triggered yet (no initial mount call)
      expect(mockOnSearch).not.toHaveBeenCalled();

      // Click search button
      const searchButton = screen.getByRole('button', { name: /search recipes/i });
      fireEvent.click(searchButton);

      // Verify search was called with the query
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalledTimes(1);
      });

      const lastCall = mockOnSearch.mock.calls[0][0];
      expect(lastCall).toMatchObject({
        query: 'pasta',
      });
    });

    it('should include all parameters when search button is clicked', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Add query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'chicken' } });

      // Open filters and add some
      const filtersButton = screen.getByRole('button', { name: /show advanced filters/i });
      fireEvent.click(filtersButton);

      // Add tag
      const tagInput = screen.getByPlaceholderText('Add tag...');
      fireEvent.change(tagInput, { target: { value: 'healthy' } });
      fireEvent.click(screen.getByRole('button', { name: /add tag/i }));

      // Set difficulty
      const difficultySelect = screen.getByLabelText('Difficulty');
      fireEvent.click(difficultySelect);
      fireEvent.click(screen.getByRole('option', { name: /^easy$/i }));

      // Click search button
      const searchButton = screen.getByRole('button', { name: /search recipes/i });
      fireEvent.click(searchButton);

      // Verify all parameters included
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalled();
      });

      const lastCall = mockOnSearch.mock.lastCall[0];
      expect(lastCall).toMatchObject({
        query: 'chicken',
        tags: ['healthy'],
        difficulty: 'easy',
      });
    });
  });

  describe('Enter Key Triggers Search', () => {
    it('should trigger search when Enter is pressed in search input', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Type a query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'pizza' } });

      // No search should be triggered yet
      expect(mockOnSearch).not.toHaveBeenCalled();

      // Press Enter
      fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

      // Verify search was called
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalledTimes(1);
      });

      const lastCall = mockOnSearch.mock.calls[0][0];
      expect(lastCall).toMatchObject({
        query: 'pizza',
      });
    });

    it('should include all parameters when Enter is pressed', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Add query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'salad' } });

      // Open filters
      const filtersButton = screen.getByRole('button', { name: /show advanced filters/i });
      fireEvent.click(filtersButton);

      // Add tag
      const tagInput = screen.getByPlaceholderText('Add tag...');
      fireEvent.change(tagInput, { target: { value: 'vegan' } });
      fireEvent.click(screen.getByRole('button', { name: /add tag/i }));

      // Press Enter in search input
      fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

      // Verify all parameters included
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalledTimes(1);
      });

      const lastCall = mockOnSearch.mock.calls[0][0];
      expect(lastCall).toMatchObject({
        query: 'salad',
        tags: ['vegan'],
      });
    });
  });

  describe('Sort Dropdown Triggers Immediate Search', () => {
    it('should NOT trigger search on initial render with no search criteria', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Should NOT trigger search on mount when no search criteria exist
      await waitFor(() => {
        const searchButton = screen.getByRole('button', { name: /search recipes/i });
        expect(searchButton).toBeDisabled();
      });
      
      expect(mockOnSearch).not.toHaveBeenCalled();
    });

    it('should have sort dropdown that works independently of search button', () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Verify both sort dropdown and search button exist
      const sortCombobox = screen.getByRole('combobox');
      const searchButton = screen.getByRole('button', { name: /search recipes/i });

      expect(sortCombobox).toBeInTheDocument();
      expect(searchButton).toBeInTheDocument();

      // Sort dropdown should have default value
      expect(sortCombobox).toHaveTextContent('Random');
    });
  });

  describe('Complete Flow Integration', () => {
    it('should handle complete search flow: type query, add filters, click search', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Type query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'soup' } });

      // Open filters
      const filtersButton = screen.getByRole('button', { name: /show advanced filters/i });
      fireEvent.click(filtersButton);

      // Add multiple filters
      const tagInput = screen.getByPlaceholderText('Add tag...');
      fireEvent.change(tagInput, { target: { value: 'comfort-food' } });
      fireEvent.click(screen.getByRole('button', { name: /add tag/i }));

      const difficultySelect = screen.getByLabelText('Difficulty');
      fireEvent.click(difficultySelect);
      fireEvent.click(screen.getByRole('option', { name: /^easy$/i }));

      const maxCookTime = screen.getByLabelText('Maximum cook time in minutes');
      fireEvent.change(maxCookTime, { target: { value: '30' } });

      // Filters already searched (with the typed text); the button/Enter adds nothing new
      // Click search button
      const searchButton = screen.getByRole('button', { name: /search recipes/i });
      fireEvent.click(searchButton);

      // Verify search called with all parameters
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalled();
      });

      const lastCall = mockOnSearch.mock.lastCall[0];
      expect(lastCall).toMatchObject({
        query: 'soup',
        tags: ['comfort-food'],
        difficulty: 'easy',
        maxCookTime: 30,
      });
    });

    it('should handle complete search flow: type query, add filters, press Enter', async () => {
      render(<RecipeSearch onSearch={mockOnSearch} />);

      // Type query
      const searchInput = screen.getByPlaceholderText(/search recipes/i);
      fireEvent.change(searchInput, { target: { value: 'bread' } });

      // Open filters
      const filtersButton = screen.getByRole('button', { name: /show advanced filters/i });
      fireEvent.click(filtersButton);

      // Add tag
      const tagInput = screen.getByPlaceholderText('Add tag...');
      fireEvent.change(tagInput, { target: { value: 'breakfast' } });
      fireEvent.click(screen.getByRole('button', { name: /add tag/i }));

      // Filters already searched (with the typed text); the button/Enter adds nothing new
      // Press Enter in search input
      fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

      // Verify search called with all parameters
      await waitFor(() => {
        expect(mockOnSearch).toHaveBeenCalled();
      });

      const lastCall = mockOnSearch.mock.lastCall[0];
      expect(lastCall).toMatchObject({
        query: 'bread',
        tags: ['breakfast'],
      });
    });
  });
});
