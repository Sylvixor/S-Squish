import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './components/App';
import '../style.css';

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
