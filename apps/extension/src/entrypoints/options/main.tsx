import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import { LocaleRoot } from '@/components/LocaleRoot';
import { initLocale } from '@/lib/i18n/init';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

void initLocale().then(() => {
  createRoot(root).render(
    <StrictMode>
      <LocaleRoot>
        <App />
      </LocaleRoot>
    </StrictMode>,
  );
});
