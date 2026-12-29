import { friendlyError } from '../sync/sync.ts';
import type { App } from './app.ts';
import { h } from './dom.ts';

const SYNC_INTRO = 'Optional. Sign in on each device (phone, Mac, other browsers) and your progress follows you automatically.';

/** Sign-in form, or the account and its sync status once signed in. `intro` says why to sign in. */
export function accountBox(app: App, intro = SYNC_INTRO): { el: HTMLElement; stop: () => void } {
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
        h('span', { textContent: 'Delete your account, its synced progress, and your challenges and scores? This can’t be undone. Progress on this device stays.' }),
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
      h('p', { className: 'muted', textContent: intro }),
      consent,
      h('div', { className: 'row' },
        h('button', { className: 'primary', textContent: 'Sign in with Google', onclick: ifAgreed(act(() => sync.signInGoogle())) }), emailToggle),
      form,
      msg,
      h('p', { className: 'muted small', textContent: "Your email and progress are stored in this app's Firebase project (a Google service); the app's owner can see them. You can delete your account in Settings at any time." }),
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
  return { el: syncBox, stop: () => unsubscribe() };
}
