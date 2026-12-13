import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/500.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import './styles/theme.css';
import App from './App.tsx';
import { ActionFeedbackProvider } from './components/ActionFeedback';
import { captureActivationToken } from './features/accounts/activation-link';

const activationToken = captureActivationToken();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ActionFeedbackProvider>
      <App activationToken={activationToken} />
    </ActionFeedbackProvider>
  </StrictMode>,
);
