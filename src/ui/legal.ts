import type { App, Cleanup } from './app.ts';
import { backHome, h, link } from './dom.ts';

// Keep these pages true: when the app starts storing, sending or loading something new, update them and the date.
const UPDATED = 'December 29, 2026';
const ISSUES_URL = 'https://github.com/ZephyrWiswell/anatomy-trainer/issues';

type Part = string | Node;
const p = (...parts: Part[]) => h('p', {}, ...parts);
const list = (...items: Part[][]) => h('ul', {}, ...items.map((parts) => h('li', {}, ...parts)));
const h2 = (text: string) => h('h2', { textContent: text });
const b = (text: string) => h('strong', { textContent: text });

const contact = () => p(
  'Open an issue on ', link('the project’s GitHub page', ISSUES_URL),
  '. Issues are public, so don’t include your email address, password or anything else private.',
);

function page(app: App, title: string, ...body: Node[]): Cleanup {
  app.root.append(h('main', { className: 'page prose' },
    backHome(app),
    h('h1', { textContent: title }),
    h('p', { className: 'muted', textContent: `Last updated ${UPDATED}` }),
    ...body,
  ));
  return () => {};
}

export function renderPrivacy(app: App): Cleanup {
  return page(app, 'Privacy policy',
    p('Anatomy Trainer is a free study tool run by one person, not a company. You can use all of it without an account. There are no ads, no analytics and no tracking, and your information is never sold.'),

    h2('If you don’t sign in'),
    p('Your progress stays in your browser on your device, and the app’s owner can’t see it. This covers:'),
    list(
      ['which structures you’ve answered, how often you missed them, and when each is due again'],
      ['how many questions you answered each day, and how many were right'],
      ['your settings, such as spelling mode, chosen units, exam dates and view options'],
    ),
    p('The site is hosted on GitHub Pages. GitHub logs visitors’ IP addresses for security, as any web host can. See the ',
      link('GitHub privacy statement', 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement'), '.'),

    h2('If you sign in to sync'),
    p('Signing in is optional. It copies your progress between your devices using Firebase, a Google service. Firebase then stores:'),
    list(
      ['your email address'],
      ['your name and profile picture link, if you sign in with Google (the app doesn’t use them, but Google includes them)'],
      ['your password in scrambled (hashed) form, if you sign in with email. The app’s owner never sees it.'],
      ['your study progress and daily practice counts, with a random ID for each device'],
      ['sign-in times, IP addresses and browser type, which Firebase uses to prevent abuse'],
    ),
    p('The app’s owner can see account emails, sign-in times and synced progress in Firebase, and uses them only to run sync and fix problems. Other users can’t see any of this. Google handles it under the ',
      link('Firebase privacy terms', 'https://firebase.google.com/support/privacy'), ' and may store it outside your country.'),

    h2('If you use challenges'),
    p('A challenge lets friends play the same questions and compare scores. If you make one or add your score to one, Firebase stores:'),
    list(
      ['the questions in the challenge, and which account made it'],
      ['your nickname, your score and when you posted it, with your account’s random ID'],
      ['a list of the challenges you’ve made or joined'],
    ),
    p('Anyone who has the challenge’s link can see the nicknames, scores, posting times and random IDs in it, without signing in. They can’t see your email or your study progress. Pick a nickname that doesn’t identify you if you’d rather stay private.'),
    p('You can play without an account. Your score then stays on your device unless you sign in and add it. Opening a challenge connects your browser to Firebase, which sees your IP address and browser type.'),

    h2('Cookies and device storage'),
    p('The app sets no advertising or tracking cookies, so there is no cookie banner. It uses your browser’s storage only to remember your progress and settings and, if you sign in, to keep you signed in. If you use Google sign-in, Google’s own sign-in window may set Google cookies.'),

    h2('How long it’s kept'),
    list(
      [b('On your device: '), 'until you clear this site’s data in your browser.'],
      [b('In your account: '), 'until you delete the account. Challenges and scores stay until you delete them, the person who made the challenge deletes it, or you delete your account. Google says Firebase clears deleted sign-in data from its systems and backups within 180 days, and keeps logged IP addresses for a few weeks.'],
    ),

    h2('Your choices'),
    list(
      [b('Get a copy: '), 'Settings → Export backup saves your progress as a file.'],
      [b('Delete your account: '), 'Settings → Delete account removes your sign-in, synced progress, challenges and scores from Firebase.'],
      [b('Remove a score or challenge: '), 'open it from Challenges, then choose Remove my score or Delete challenge.'],
      [b('Delete what’s on this device: '), 'clear this site’s data in your browser settings.'],
      [b('Stop syncing: '), 'sign out. The app keeps working on this device.'],
    ),
    p('Depending on where you live, the law may give you more rights over your information, such as asking for a correction or complaining to a regulator. These choices are open to everyone, wherever they live.'),

    h2('Children'),
    p('Accounts are for people 13 or older, or older where your country sets a higher age for agreeing to this yourself. If a younger child has made an account, please get in touch so it can be deleted.'),

    h2('Changes'),
    p('If this policy changes, the new version and its date will appear here.'),

    h2('Contact'),
    contact(),
  );
}

export function renderTerms(app: App): Cleanup {
  return page(app, 'Terms of use',
    p('By using Anatomy Trainer, you agree to these terms. If you don’t agree, please don’t use it.'),

    h2('What it is'),
    p('A free tool for practicing the names of anatomical structures. It is run by one person and isn’t affiliated with, or endorsed by, any school, textbook or exam.'),

    h2('For study only, not medical advice'),
    p('Don’t use the app for diagnosis, treatment or any other clinical purpose. The models are simplified, and names or markings may be wrong or differ from what your course uses. Check anything important against your course materials. Using the app doesn’t guarantee any grade or result.'),

    h2('Accounts'),
    p('You need an account only to sync, or to make challenges and post scores. You must be 13 or older, or older where your country requires it. Keep your password to yourself. You can delete your account at any time in Settings.'),

    h2('Fair use'),
    p('Don’t try to break the app, overload it, or get into other people’s accounts or data. An account that does may be removed.'),

    h2('Challenges'),
    p('Keep nicknames polite, and don’t use someone else’s name. The person who made a challenge can remove scores from it, and the app’s owner can remove any challenge or score. Scores are for fun: they come from each player’s own device and aren’t checked.'),

    h2('Price and refunds'),
    p('The app is free and sells nothing, so there is nothing to refund.'),

    h2('3D models and copyright'),
    p('The models come from other people’s work under Creative Commons licenses. Some of those allow non-commercial use only. If you reuse the models, follow the licenses listed in ',
      h('a', { href: '#about', textContent: 'About & credits' }), '. If you think something here uses your work wrongly, please get in touch and it will be looked into.'),

    h2('No warranty'),
    p('The app is provided as is. It may change, stop working or lose data, so export a backup of progress you care about. As far as the law allows, its owner isn’t liable for losses that come from using it. Nothing here limits rights that your local law says can’t be limited.'),

    h2('Privacy'),
    p('The ', h('a', { href: '#privacy', textContent: 'privacy policy' }), ' explains what is stored and where.'),

    h2('Changes'),
    p('If these terms change, the new version and its date will appear here.'),

    h2('Contact'),
    contact(),
  );
}
