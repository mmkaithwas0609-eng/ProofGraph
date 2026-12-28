import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/anek-latin/wdth.css';
import '@fontsource-variable/anek-devanagari';
import '@fontsource-variable/anek-kannada';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/public-sans';
import './styles.css';
import './theme.css';
import './explain/explain.css';
import './fx/fx.css';
import App from './IntegratedApp.jsx';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
