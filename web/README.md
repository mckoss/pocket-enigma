# Pocket Enigma Machine (web app)

An installable, offline-capable web version of the Android app in the root of
this repository: a working simulation of the three-rotor Enigma I.

Live at <https://mckoss.com/pocket-enigma/>.

- **Enigma**: the machine itself. Press the lid to open it, press and hold a
  key (or type) to light its code letter, drag a rotor to turn it, and press a
  red-ringed cover screw to look inside. A sheet of paper beside it records
  the message: each letter typed in black, the letter it lit beneath in red,
  in groups of five. Undo, Clear, Paste and Copy work on that record.
- **Settings**: rotors, start position, ring settings and plugboard.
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
    src/main.ts        tabs, paper record and settings (port of EnigmaApp.java)
    src/sound.ts       sound effects
    src/toast.ts       hint messages
    public/            app icons (regenerate with scripts/make-icons.py)

The photos, tab icons and sounds are not copied: they are imported from the
Android app's `../res` directory, so both apps share one set of media.

## Differences from the Android app

- The machine photo is never stretched. On a phone it sits at the bottom of
  the screen at full width, and the room above it holds the paper record; on
  a wide screen the paper goes beside it. The closed lid, being plain wood,
  stretches to cover both.
- There is no Message tab. The paper record does its job: Paste types a whole
  text through the machine, Copy copies the result (browsers do not allow
  copying on every keystroke, as the Android app did), Undo takes back a
  letter and turns the rotors back, and Clear wipes the paper and returns the
  rotors to the Start position.
- One machine setup is shared by all tabs. Turning a rotor on the simulator
  changes the Start position in Settings. Changing a setting runs the message
  on the paper through the newly set-up machine.
- A physical keyboard works the simulator's keys; Backspace is Undo.
- The Info tab is a built-in page, so it works offline, rather than Wikipedia
  in a web view.

## Versioning and deployment

The version in `package.json` is the single source of truth and is shown in
the app's header. Bump it with `npm version <patch|minor> --no-git-tag-version`.

Pushing to `master` runs `.github/workflows/pages.yml`, which tests, builds
and deploys `web/dist` to GitHub Pages (Settings > Pages > Source must be
"GitHub Actions"). The service worker updates installed copies automatically
the next time they are opened online.
