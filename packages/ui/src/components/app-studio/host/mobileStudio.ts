import { createContext } from 'react';

export const MobileStudioChatContext = createContext<(() => void) | null>(null);
