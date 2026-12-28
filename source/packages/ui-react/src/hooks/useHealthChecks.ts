import { useCallback, useEffect, useState } from 'react';
import type { HealthIssue } from '../types.js';

export interface HealthApi {
  issues: HealthIssue[];
  /** Re-run the checks (e.g. after the user granted clipboard access). */
  rerun: () => void;
}

/**
 * Browser-environment checks that gate the clipboard → Bricks paste flow:
 * SSL, localhost/dev domains, and the Clipboard API + permission state.
 * Returns an empty list when everything is fine.
 */
export function useHealthChecks(): HealthApi {
  const [issues, setIssues] = useState<HealthIssue[]>([]);

  const run = useCallback(async () => {
    const out: HealthIssue[] = [];
    const hostname = window.location.hostname;
    const protocol = window.location.protocol;

    const isLocalhost =
      hostname === 'localhost' || hostname === '127.0.0.1' || /^192\.168\./.test(hostname) ||
      /^10\./.test(hostname) || /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);

    const isDevDomain =
      isLocalhost ||
      hostname.endsWith('.local') || hostname.endsWith('.test') ||
      hostname.endsWith('.localhost') || hostname.endsWith('.dev') ||
      (!hostname.includes('.') && hostname !== '') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);

    if (protocol !== 'https:' && !isLocalhost) {
      out.push({
        id: 'ssl', type: 'error', title: 'SSL Required',
        message: 'Your site is not on HTTPS. The browser blocks clipboard writes without it, so results cannot be copied for pasting into Bricks.',
        fixable: false,
      });
    }
    if (isDevDomain) {
      out.push({
        id: 'localhost', type: 'warning', title: 'Local Environment',
        message: 'Local/dev hosts have limited clipboard support. If paste fails, test on your live HTTPS domain.',
        fixable: false,
      });
    }

    if (!window.navigator?.clipboard) {
      out.push({
        id: 'clipboard', type: 'error', title: 'Clipboard Unavailable',
        message: 'The Clipboard API is missing on this page (HTTPS required). Results cannot be copied automatically.',
        fixable: false,
      });
    } else if (navigator.permissions) {
      // Query clipboard-read (not -write): write is auto-granted on HTTPS and
      // never reports prompt/denied, while read needs explicit approval and
      // reflects the same-origin state Bricks relies on for pasting.
      let perm: PermissionStatus | null = null;
      try {
        perm = await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
      } catch {
        perm = null; // older Firefox throws on clipboard-read — skip silently
      }
      if (perm) {
        if (perm.state === 'denied') {
          out.push({
            id: 'clipboard', type: 'error', title: 'Clipboard Access Denied',
            message: 'Your browser blocked clipboard access for this site. Click "Enable Access" below, or allow it in the browser site settings.',
            fixable: true,
          });
        } else if (perm.state === 'prompt') {
          out.push({
            id: 'clipboard', type: 'warning', title: 'Clipboard Permission Not Granted',
            message: 'Clipboard access has not been approved yet. Click "Grant Access" below so results can be pasted without interruption.',
            fixable: true,
          });
        }
      }
    }

    setIssues(out);
  }, []);

  useEffect(() => {
    run();
  }, [run]);

  return { issues, rerun: run };
}
