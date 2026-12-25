import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { CurrencyProvider, FeedbackToaster } from '@cluberp/ui';
import '@cluberp/ui/styles.css';
import { App } from './app.js';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <CurrencyProvider>
          <FeedbackToaster />
          <App />
        </CurrencyProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
