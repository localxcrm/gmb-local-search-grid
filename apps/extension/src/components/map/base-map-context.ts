import { createContext } from 'react';
import type { BaseMapMode } from '@/lib/settings';

/**
 * The "Base map" setting for every grid map below. `null` while it is still
 * being read: no map request is made before the choice is known.
 */
export const BaseMapModeContext = createContext<BaseMapMode | null>('public');
