import { useCallback, useState } from 'react';
import type { Toast } from '../types.js';

export interface ToastApi {
  list: Toast[];
  push: (t: Omit<Toast, 'id'>) => void;
  dismiss: (id: string) => void;
}

export function useToast(): ToastApi {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Math.random().toString(36).slice(2, 10);
    setList((prev) => [...prev, { ...t, id }]);
    setTimeout(() => setList((prev) => prev.filter((x) => x.id !== id)), 4000);
  }, []);
  const dismiss = useCallback((id: string) => {
    setList((prev) => prev.filter((x) => x.id !== id));
  }, []);
  return { list, push, dismiss };
}
