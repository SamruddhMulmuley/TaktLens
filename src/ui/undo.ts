import { createContext, useContext } from 'react';

/** Lets any view offer "Undo" on its own toasts. Provided by App. */
export const UndoContext = createContext<() => void>(() => {});

export function useUndo(): () => void {
  return useContext(UndoContext);
}
