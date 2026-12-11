// Bottom of Home: which version of The Press this is, so you can tell an update has arrived.
import { versionLines } from '../domain/app/version';

export function VersionLine() {
  const app = typeof window !== 'undefined' ? window.pressNative : undefined;
  return (
    <p className="small muted" style={{ textAlign: 'center', marginTop: 16 }}>
      {versionLines(__PRESS_BUILD__, app).map((l) => <span key={l} style={{ display: 'block' }}>{l}</span>)}
    </p>
  );
}
