import { AsyncLocalStorage } from 'node:async_hooks';

export interface Actor {
  id: string | null;
  name: string;
  ip: string;
}

const SYSTEM: Actor = { id: null, name: 'System', ip: '' };
const storage = new AsyncLocalStorage<Actor>();

/** Who is behind the current request. Background work started by a request keeps its actor. */
export const actor = (): Actor => storage.getStore() ?? SYSTEM;
export const runAs = <T,>(who: Actor, fn: () => T): T => storage.run(who, fn);
