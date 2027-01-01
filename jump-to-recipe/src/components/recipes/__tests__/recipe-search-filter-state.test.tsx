/**
 * Filters apply immediately; typed text waits for the Search button or Enter.
 * (Product decision 2026-11-25: keep the live behavior shipped in Feb 2026.)
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RecipeSearch } from '../recipe-search';
import { useRouter, useSearchParams } from 'next/navigation';

jest.mock('next/navigation', () => ({
  useRouter: jest.fn(),
  useSearchParams: jest.fn(),
}));

describe('RecipeSearch - filters apply immediately', () => {
  const mockOnSearch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push: jest.fn(), replace: jest.fn() });
    (useSearchParams as jest.Mock).mockReturnValue({ get: jest.fn(() => null) });
    Object.defineProperty(window, 'history', {
      writable: true,
      value: { replaceState: jest.fn() },
    });
  });

  function openFilters() {
    fireEvent.click(screen.getByRole('button', { name: /show advanced filters/i }));
  }

  function addTag(tag: string) {
    fireEvent.change(screen.getByPlaceholderText('Add tag...'), { target: { value: tag } });
    fireEvent.click(screen.getByRole('button', { name: /^add tag$/i }));
  }

  function lastSearch() {
    return mockOnSearch.mock.calls[mockOnSearch.mock.calls.length - 1][0];
  }

  it('does not search on first render', () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);

    expect(mockOnSearch).not.toHaveBeenCalled();
  });

  it('searches as soon as a tag is added', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();

    addTag('vegetarian');

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(1));
    expect(lastSearch()).toEqual({ sortBy: 'random', tags: ['vegetarian'] });
  });

  it('searches as soon as difficulty changes', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();

    fireEvent.click(screen.getByLabelText('Difficulty'));
    fireEvent.click(screen.getByRole('option', { name: /^easy$/i }));

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(1));
    expect(lastSearch()).toMatchObject({ difficulty: 'easy' });
  });

  it('searches with each time-range change', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();

    fireEvent.change(screen.getByLabelText('Minimum cook time in minutes'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Maximum cook time in minutes'), { target: { value: '30' } });
    fireEvent.change(screen.getByLabelText('Minimum prep time in minutes'), { target: { value: '5' } });

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(3));
    expect(lastSearch()).toMatchObject({ minCookTime: 10, maxCookTime: 30, minPrepTime: 5 });
  });

  it('does not search while typing; Search button sends the text with current filters', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();
    addTag('italian');
    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByPlaceholderText(/search recipes/i), { target: { value: 'pasta' } });
    expect(mockOnSearch).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /^search recipes$/i }));

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(2));
    expect(lastSearch()).toMatchObject({ query: 'pasta', tags: ['italian'] });
  });

  it('Enter in the search box sends the text with current filters', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    const searchInput = screen.getByPlaceholderText(/search recipes/i);
    fireEvent.change(searchInput, { target: { value: 'pasta' } });
    expect(mockOnSearch).not.toHaveBeenCalled();

    fireEvent.keyDown(searchInput, { key: 'Enter', code: 'Enter' });

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(1));
    expect(lastSearch()).toMatchObject({ query: 'pasta' });
  });

  it('keeps every filter in the latest search', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();

    addTag('breakfast');
    addTag('quick');
    fireEvent.click(screen.getByLabelText('Difficulty'));
    fireEvent.click(screen.getByRole('option', { name: /^medium$/i }));
    fireEvent.change(screen.getByLabelText('Minimum prep time in minutes'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Maximum prep time in minutes'), { target: { value: '10' } });

    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(5));
    expect(lastSearch()).toMatchObject({
      tags: ['breakfast', 'quick'],
      difficulty: 'medium',
      minPrepTime: 5,
      maxPrepTime: 10,
    });
  });

  it('does not repeat a search when Search is pressed with unchanged filters', async () => {
    render(<RecipeSearch onSearch={mockOnSearch} />);
    openFilters();
    addTag('vegan');
    await waitFor(() => expect(mockOnSearch).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /^search recipes$/i }));

    expect(mockOnSearch).toHaveBeenCalledTimes(1);
  });
});
