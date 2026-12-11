// What version of The Press is running: the web build (date and commit) and, inside the iPhone app, its build number.
export interface WebBuild { commit: string; at: string }
export interface AppBuild { appVersion?: string; appBuild?: string }

/** Pure: "Dec 11, 11:52 AM" in the given time zone. */
export function builtWhen(at: string, timeZone?: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return 'unknown date';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
}

/** Pure: the lines shown at the bottom of Home. */
export function versionLines(web: WebBuild, app: AppBuild | undefined, timeZone?: string): string[] {
  const lines = [`Web app updated ${builtWhen(web.at, timeZone)} (${web.commit})`];
  if (app?.appBuild) lines.push(`iPhone app ${app.appVersion ?? ''} build ${app.appBuild}`.replace('  ', ' '));
  return lines;
}
