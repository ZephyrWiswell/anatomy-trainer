import { exportBackup, importBackup } from '../storage/backup.ts';
import { friendlyError } from '../sync/sync.ts';
import { highQualityShading, setHighQualityShading } from '../viewer/shading.ts';
import type { App, Cleanup } from './app.ts';
import { backHome, dayKey, downloadText, h } from './dom.ts';

/** Downloads a backup file. Returns false (and reports) if it couldn't be created. */
export async function downloadBackup(app: App, onError: (text: string) => void): Promise<boolean> {
  try {
    const now = new Date();
    downloadText(`anatomy-trainer-backup-${dayKey(now)}.json`, await exportBackup(app.store, now));
    return true;
  } catch {
    onError("Couldn't create the backup file.");
    return false;
  }
}

export function renderSettings(app: App): Cleanup {
  const page = h('main', { className: 'page' });
  const notice = h('div', { className: 'banner error', role: 'alert', hidden: true });
  const showNotice = (text: string) => {
    notice.hidden = false;
    notice.textContent = text;
  };
  app.root.append(page);

  /** Shuts down the local server that the Anatomy Trainer launcher started. Progress is already saved. */
  async function quit(): Promise<void> {
    try {
      const res = await fetch('/__api/quit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      showNotice("Couldn't stop the app. Close this tab and run \"npm run stop\" instead.");
      return;
    }
    page.replaceChildren(
      h('h1', { textContent: 'Anatomy Trainer has stopped' }),
      h('p', { className: 'muted', textContent: 'Your progress is saved. You can close this tab. Open Anatomy Trainer again to keep studying.' }),
    );
  }

  function importControls(): HTMLElement {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const status = h('span', { className: 'muted', role: 'status' });
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      let text: string;
      try {
        text = await chosen.text();
      } catch {
        file.value = '';
        showNotice("Couldn't read that file.");
        return;
      }
      file.value = '';
      const replace = h('button', { className: 'primary', textContent: 'Replace my progress' });
      const cancel = h('button', { textContent: 'Cancel', onclick: () => status.replaceChildren() });
      replace.onclick = async () => {
        try {
          const count = await importBackup(app.store, text);
          status.textContent = `Imported ${count} items.`;
        } catch (e) {
          status.textContent = (e as Error).message;
        }
      };
      status.replaceChildren(`Replace all current progress with ${chosen.name}? `, replace, ' ', cancel);
    };
    return h('span', { className: 'row' }, h('button', { textContent: 'Import backup', onclick: () => file.click() }), file, status);
  }

  // Sign-in and sync status. Redrawn when the sync state changes, but the sign-in form is left alone so typing isn't lost.
  const syncBox = h('div', { className: 'sync-box' });
  const msg = h('p', { className: 'sync-msg', role: 'status' });
  let emailOpen = false;
  let confirmDelete = false;
  let busy = false;
  let drawnFor: string | null | undefined; // the user id the box was last drawn for (null: signed out)

  const act = (fn: () => Promise<void>, done = '') => async () => {
    if (busy) return;
    busy = true;
    msg.textContent = 'Working…';
    try {
      await fn();
      msg.textContent = done;
    } catch (e) {
      msg.textContent = friendlyError(e);
    }
    busy = false;
  };

  const drawSignedIn = () => {
    const sync = app.sync;
    const { state, lastSync, error } = sync.status;
    const when = lastSync ? new Date(lastSync).toLocaleString() : 'not yet';
    const status = state === 'syncing' ? 'Syncing…' : state === 'error' ? `Last sync failed: ${error}` : `Last synced ${when}`;
    const setConfirm = (on: boolean, focusId: string) => {
      confirmDelete = on;
      msg.textContent = '';
      drawSync();
      document.getElementById(focusId)?.focus();
    };
    const focused = syncBox.contains(document.activeElement) ? document.activeElement!.id : '';
    syncBox.replaceChildren(
      h('p', {}, 'Signed in as ', h('strong', { textContent: sync.user?.email ?? 'your account' })),
      h('p', { className: 'muted', textContent: status }),
      h('div', { className: 'row' },
        h('button', { id: 'sync-now', textContent: 'Sync now', disabled: state === 'syncing', onclick: () => void sync.request() }),
        h('button', { id: 'sign-out', textContent: 'Sign out', onclick: act(() => sync.signOut(), 'Signed out. Your progress stays on this device.') }),
        h('button', { id: 'delete-account', textContent: 'Delete account', hidden: confirmDelete, onclick: () => setConfirm(true, 'delete-cancel') })),
      h('div', { className: 'banner error', hidden: !confirmDelete },
        h('span', { textContent: 'Delete your account and its synced progress? This can’t be undone. Progress on this device stays.' }),
        h('button', { id: 'delete-confirm', textContent: 'Delete my account', onclick: act(() => sync.deleteAccount(), 'Account deleted. Your progress stays on this device.') }),
        h('button', { id: 'delete-cancel', textContent: 'Keep account', onclick: () => setConfirm(false, 'delete-account') })),
      msg,
    );
    if (focused) document.getElementById(focused)?.focus();
  };

  const drawSignedOut = () => {
    const sync = app.sync;
    // Both Google sign-in and "Create account" can make a new account, so both need the box ticked.
    const agree = h('input', { type: 'checkbox' });
    const newTab = (text: string, href: string) => h('a', { href, target: '_blank', textContent: text, title: 'Opens in a new tab' });
    const consent = h('label', { className: 'consent' }, agree, h('span', {},
      'I’m 13 or older, and I agree to the ', newTab('terms of use', '#terms'), ' and ', newTab('privacy policy', '#privacy'), '.'));
    const ifAgreed = (run: () => Promise<void>) => () => {
      if (agree.checked) return void run();
      msg.textContent = 'Tick the box to agree to the terms and privacy policy first.';
      agree.focus();
    };

    const email = h('input', { type: 'email', name: 'email', autocomplete: 'email', required: true });
    const password = h('input', { type: 'password', name: 'password', autocomplete: 'current-password' });
    const signIn = act(() => sync.signInEmail(email.value.trim(), password.value));
    const form = h('form', { className: 'email-form', id: 'email-form', noValidate: true, hidden: !emailOpen },
      h('label', {}, 'Email', email),
      h('label', {}, 'Password (6 or more characters)', password),
      h('div', { className: 'row' },
        h('button', { type: 'submit', className: 'primary', textContent: 'Sign in' }),
        h('button', { type: 'button', textContent: 'Create account', onclick: ifAgreed(act(() => sync.createAccount(email.value.trim(), password.value))) }),
        h('button', { type: 'button', className: 'link-btn', textContent: 'Forgot password?', onclick: act(() => sync.resetPassword(email.value.trim()), 'Check your email for a reset link.') })));
    form.onsubmit = (e) => {
      e.preventDefault();
      void signIn();
    };

    const emailToggle = h('button', { textContent: '' });
    emailToggle.setAttribute('aria-controls', form.id);
    const showEmail = (open: boolean) => {
      emailOpen = open;
      form.hidden = !open;
      emailToggle.textContent = open ? 'Hide email sign-in' : 'Sign in with email';
      emailToggle.setAttribute('aria-expanded', String(open));
    };
    showEmail(emailOpen);
    emailToggle.onclick = () => {
      showEmail(!emailOpen);
      msg.textContent = '';
      if (emailOpen) email.focus();
    };

    syncBox.replaceChildren(
      h('p', { className: 'muted', textContent: 'Optional. Sign in on each device (phone, Mac, other browsers) and your progress follows you automatically.' }),
      consent,
      h('div', { className: 'row' },
        h('button', { className: 'primary', textContent: 'Sign in with Google', onclick: ifAgreed(act(() => sync.signInGoogle())) }), emailToggle),
      form,
      msg,
      h('p', { className: 'muted small', textContent: "Your email and progress are stored in this app's Firebase project (a Google service); the app's owner can see them. You can delete your account here at any time." }),
    );
  };

  function drawSync(): void {
    const uid = app.sync.user?.uid ?? null;
    if (uid === null && drawnFor === null) return;
    if (uid !== drawnFor) confirmDelete = false;
    drawnFor = uid;
    if (uid === null) drawSignedOut();
    else drawSignedIn();
  }
  drawSync();
  const unsubscribe = app.sync.onChange(drawSync);

  void (async () => {
    const settings = await app.store.getSettings();
    const save = async (change: Partial<typeof settings>) => {
      try {
        await app.store.putSettings({ ...(await app.store.getSettings()), ...change });
      } catch {
        showNotice("Couldn't save that setting.");
      }
    };

    const lenient = h('input', { type: 'radio', name: 'mode', value: 'lenient', checked: settings.mode === 'lenient' });
    const strict = h('input', { type: 'radio', name: 'mode', value: 'strict', checked: settings.mode === 'strict' });
    lenient.onchange = strict.onchange = () => void save({ mode: strict.checked ? 'strict' : 'lenient' });

    const newPerDay = h('input', { type: 'number', min: '0', max: '500', value: String(settings.newPerDay) });
    newPerDay.onchange = () => {
      const n = Math.max(0, Math.min(500, Math.round(Number(newPerDay.value) || 0)));
      newPerDay.value = String(n);
      void save({ newPerDay: n });
    };

    const shading = h('input', { type: 'checkbox', checked: highQualityShading() });
    shading.onchange = () => {
      try {
        setHighQualityShading(shading.checked);
      } catch {
        showNotice("Couldn't save that setting.");
      }
    };

    const backupStatus = h('span', { className: 'muted', role: 'status' });
    const exportBtn = h('button', {
      textContent: 'Export backup',
      onclick: async () => {
        if (await downloadBackup(app, showNotice)) backupStatus.textContent = 'Saved to your downloads.';
      },
    });

    const more = h('div', { className: 'row' },
      h('button', { textContent: 'Progress details', onclick: () => app.go({ name: 'progress' }) }),
      h('button', { textContent: 'About & credits', onclick: () => app.go({ name: 'about' }) }),
      h('button', { textContent: 'Privacy policy', onclick: () => app.go({ name: 'privacy' }) }),
      h('button', { textContent: 'Terms of use', onclick: () => app.go({ name: 'terms' }) }),
    );
    if (import.meta.env.DEV) {
      more.append(
        h('button', { textContent: 'Landmark editor', onclick: () => app.go({ name: 'editor' }) }),
        h('button', { textContent: 'Quit', onclick: () => void quit() }),
      );
    }

    page.append(
      backHome(app),
      h('h1', { textContent: 'Settings' }),
      notice,
      h('h2', { textContent: 'Studying' }),
      h('div', { className: 'row', role: 'radiogroup', ariaLabel: 'Spelling' }, h('label', {}, lenient, ' Lenient spelling'), h('label', {}, strict, ' Strict spelling')),
      h('p', {}, h('label', {}, 'New items per day ', newPerDay)),
      h('p', {}, h('label', {}, shading, ' High-quality shading')),
      h('p', { className: 'muted small', textContent: 'Soft shadows in grooves and hollows. Turn this off on this device if the 3D view feels slow.' }),
      h('h2', { textContent: 'Sync across devices' }),
      syncBox,
      h('h2', { textContent: 'Backup' }),
      h('p', { className: 'muted', textContent: 'A backup file holds all your progress. Import it on another device or browser to pick up where you left off.' }),
      h('div', { className: 'row' }, exportBtn, importControls(), backupStatus),
      h('h2', { textContent: 'More' }),
      more,
    );
  })();

  return () => unsubscribe();
}
