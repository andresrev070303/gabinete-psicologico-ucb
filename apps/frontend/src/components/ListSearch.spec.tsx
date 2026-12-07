// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ListSearch } from './ListSearch';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('searches after typing pauses, flushes on submit and clears without duplicate requests', () => {
  vi.useFakeTimers();
  const search = vi.fn();
  render(
    <ListSearch
      label="Buscar personas"
      placeholder="Nombre"
      onSearch={search}
    />,
  );
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'An' } });
  act(() => vi.advanceTimersByTime(200));
  fireEvent.change(input, { target: { value: ' Ana   Pe\u0301rez ' } });
  act(() => vi.advanceTimersByTime(299));
  expect(search).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(search).toHaveBeenLastCalledWith('Ana Pérez');
  fireEvent.change(input, { target: { value: 'Beatriz' } });
  fireEvent.submit(screen.getByRole('form', { name: 'Buscar personas' }));
  expect(search).toHaveBeenLastCalledWith('Beatriz');
  act(() => vi.advanceTimersByTime(300));
  expect(search).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
  expect(search).toHaveBeenLastCalledWith('');
  act(() => vi.advanceTimersByTime(300));
  expect(search).toHaveBeenCalledTimes(3);
});

it('retains a restored query and cancels pending searches on unmount', () => {
  vi.useFakeTimers();
  const search = vi.fn();
  const view = render(
    <ListSearch
      label="Buscar personas"
      placeholder="Nombre"
      initialQuery="Ana"
      onSearch={search}
    />,
  );
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('Ana');
  act(() => vi.advanceTimersByTime(300));
  expect(search).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Bea' } });
  view.unmount();
  act(() => vi.advanceTimersByTime(300));
  expect(search).not.toHaveBeenCalled();
});
