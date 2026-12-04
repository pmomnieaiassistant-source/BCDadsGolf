import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { serverConfig, ServerApp, takeLinkFromAddress } from './app/ServerApp';
import { registerServiceWorker } from './pwa/update';
import './theme/press.css';

const cfg = serverConfig();
if (cfg) {
  const next = takeLinkFromAddress(window.location);
  if (next) history.replaceState(null, '', `${location.pathname}${next}`); // the tokens never stay in the address bar or history
}
createRoot(document.getElementById('root')!).render(<StrictMode>{cfg ? <ServerApp cfg={cfg} /> : <App />}</StrictMode>);
registerServiceWorker();
