# Pocket Enigma Machine (web app)

An installable, offline-capable web version of the Android app in the root of
this repository: a working simulation of the three-rotor Enigma I.

Live at <https://mckoss.com/pocket-enigma/>.

- **Enigma**: the machine itself. Press the lid to open it, press and hold a
  key (or type) to light its code letter, drag a rotor to turn it, and press a
  red-ringed cover screw to look inside. A sheet of paper beside it records
  the message: each letter typed in black, the letter it lit beneath in red,
  in groups of five. Undo, Clear, Paste and Copy text work on that record,
  and Copy link makes a link that delivers the message to someone else.
- **Settings**: rotors, start position, ring settings and plugboard, or a
  passkey that sets all four. The app starts from the passkey: your own if
  you have set one, otherwise today's date. Sound effects can be turned off.
- **Info**: background and instructions.

## Develop

Needs Node 26, the current LTS release. The version is pinned in `.nvmrc`,
which `nvm use` and the deploy workflow both read.

    cd web
    nvm use            # or install Node 26 another way
    npm install
    npm run dev        # dev server with hot reload
    npm test           # cipher tests (Vitest)
    npm run typecheck
    npm run build      # typecheck, then build to dist/
    npm run preview    # serve dist/ to try the service worker

## Layout

    src/enigma.ts      the cipher (port of src/org/startpad/Enigma.java)
    src/sim.ts         the simulator canvas (port of EnigmaView.java)
    src/tape.ts        the record of the message typed, with undo
    src/wheel.ts       the thumbwheels on the Settings page
    src/link.ts        links that carry a message
    src/passkey.ts     machine setup from a passkey
    src/random.ts, src/mersenne-twister.ts
                       the passkey's random numbers, copied unchanged from
                       github.com/mckoss/enigma-simulator-js
    src/main.ts        tabs, paper record and settings (port of EnigmaApp.java)
    src/sound.ts       sound effects
    src/store.ts       preferences remembered on the device
    src/toast.ts       hint messages
    public/            app icons (regenerate with scripts/make-icons.py)

The photos, tab icons and sounds are not copied: they are imported from the
Android app's `../res` directory, so both apps share one set of media.

## Differences from the Android app

- The machine photo is never stretched. On a phone it sits at the bottom of
  the screen at full width, and the room above it holds the paper record; on
  a wide screen the paper goes beside it. The closed lid, being plain wood,
  stretches to cover both.
- The lid says "Press to open", cut into the wood, in place of the Android
  app's pop-up message, and swings up on a hinge along its top edge when
  pressed (it fades instead if the device asks for reduced motion). A message
  waiting from a link is a slip of paper on the lid.
- The rotors, start letters and ring settings are thumbwheels rather than
  drop-down lists: slide one with a finger, press the value above or below
  to step to it, or use the arrow buttons shown for a mouse. From the
  keyboard they are spinbuttons (arrow keys, Home, End, or type the value).
- There is no Message tab. The paper record does its job: Paste types a whole
  text through the machine (spelling out digits, as `7` to SEVEN), Copy copies the result (browsers do not allow
  copying on every keystroke, as the Android app did), Undo takes back a
  letter and turns the rotors back, and Clear wipes the paper and returns the
  rotors to the Start position.
- One machine setup is shared by all tabs. Turning a rotor on the simulator
  changes the Start position in Settings. Changing a setting runs the message
  on the paper through the newly set-up machine.
- A physical keyboard works the simulator's keys; Backspace is Undo.
- Copy link copies a link to the app with the coded letters in its fragment
  (`#m=LETTERS`), but never the settings. Opening it types the message out on
  the receiver's machine at two letters a second (Skip finishes it at once).
  If the installed app is already open the link goes to that window
  (`launch_handler` in the manifest) rather than opening another.
  It decodes by itself if the receiver's machine is set up like the sender's;
  otherwise the receiver chooses the sender's settings, and the paper is
  re-run through them to show the original text.
- A link written on a passkey that ends in a date also carries that date
  (`#m=DLTBB&d=2026-12-8`), whether it is the passkey of the day or one the
  sender typed (`2026-12-8`, `kitten-2026-12-8`). The receiving machine is
  set for that date, keeping whatever comes before the date in the
  receiver's own passkey, so the message decodes however much later it is
  opened. Only the date goes in the link, never the rest of the passkey. A
  link has no date when the passkey has none in it (`kitten`) or the sender
  has changed the setup by hand; the receiver's machine is then left alone.
- The app does not start at I-II-III MCK but from a passkey. By default that
  is the passkey of the day: today's date (`2026-12-8`), so every copy of the
  app has the same setup on the same date and links decode by themselves.
- A **daily prefix** set in Settings goes before the date
  (`kitten-2026-12-8`), so a group who share one get a private passkey that
  still changes every day. With no prefix the passkey of the day is the plain
  date, which is what the Enigma Simulator offers.
- A passkey the user types and sets is fixed if it has no date in it
  (`kitten`): it is used every day until changed. One that ends in a date
  (`2026-12-8`, `fox-2026-12-1`) sets the machine for that date, and from the
  next Clear or opening of the app follows today's date with the same words
  before it, in place of the remembered prefix. The button beside the prefix
  ("Use prefix", or "Use today's date" when the prefix is empty) goes back to
  the passkey of the day. The prefix and a passkey of the user's own are
  kept in `localStorage`; other settings
  changes are not kept. While following the date, the setup is today's when
  the app opens and never changes by itself, even past midnight: Clear (or
  the button beside the prefix) moves a machine on another day's setup to
  today's, and a dated link sets it for the day the message was written.
- Settings has a Passkey: a date, word or phrase that sets the rotors, start,
  rings and plugboard. It uses the same algorithm as the
  [Enigma Simulator](https://mckoss.com/enigma-simulator-js/), so the same
  passkey gives the same setup in both (`src/passkey.test.ts` holds keys
  generated by that app).
- The Info tab is a built-in page, so it works offline, rather than Wikipedia
  in a web view.

## Versioning and deployment

The version in `package.json` is the single source of truth and is shown in
the app's header. Bump it with `npm version <patch|minor> --no-git-tag-version`.

Pushing to `master` runs `.github/workflows/pages.yml`, which tests, builds
and deploys `web/dist` to GitHub Pages (Settings > Pages > Source must be
"GitHub Actions"). The service worker updates installed copies automatically
the next time they are opened online, reloading the page as soon as the new
version is ready. That wipes the paper, but not a message from a link: it is
kept in `localStorage` until all of it has been typed out, and put back if the
update arrives while it is still what the paper shows, so it is delivered
again after the reload.

## Analytics

`index.html` loads `https://mckoss.com/js/mk.js`, the shared loader for the
Umami tracker at stats.mckoss.com, which records page views under the
mckoss.com website (no cookies; not on localhost). The tag has
`data-exclude-hash`, because a message link carries its letters in the
address's fragment: the fragment is left out of recorded URLs and referrers.
The script is not precached, so offline the app simply runs without it.

## Licence

[MIT](../LICENSE). `src/mersenne-twister.ts` is a port of the reference
MT19937 and keeps its authors' own (BSD-style) notice.
