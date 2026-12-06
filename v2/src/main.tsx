import { StrictMode, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { serverConfig, ServerApp, takeLinkFromAddress, type ServerConfig } from './app/ServerApp';
import { GuestScorecard } from './app/GuestApp';
import { isGuestToken, remoteGuest } from './data/guest';
import { restRpc } from './data/rpc';
import { useRoute } from './app/router';
import { registerServiceWorker } from './pwa/update';
import './theme/press.css';

const cfg = serverConfig();
if (cfg) {
  const next = takeLinkFromAddress(window.location);
  if (next) history.replaceState(null, '', `${location.pathname}${next}`); // the tokens never stay in the address bar or history
}

/** A guest's scorecard link (#/guest/<token>) needs no sign-in: it talks to the club server as a signed-out visitor. */
function Guest({ cfg, token, tab, arg }: { cfg: ServerConfig; token: string; tab?: string; arg?: string }) {
  const port = useMemo(() => remoteGuest(restRpc({ url: cfg.url, publishableKey: cfg.publishableKey, schema: 'press', token: async () => null }), token), [cfg, token]);
  return <GuestScorecard port={port} base={`/guest/${token}`} tab={tab} arg={arg} />;
}

function Root() {
  const route = useRoute();
  if (cfg && route[0] === 'guest' && isGuestToken(route[1])) return <Guest cfg={cfg} token={route[1]} tab={route[2]} arg={route[3]} />;
  return cfg ? <ServerApp cfg={cfg} /> : <App />;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
registerServiceWorker();
