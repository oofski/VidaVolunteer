# VIDA Dental

Offline dental clinic software for **VIDA (Vida Volunteer)** pop-up clinics and mission trips. It runs on a Windows laptop, keeps every record on that laptop, and works with no internet.

## For the clinic team

1. **Install.** Download `VIDA-Dental-Setup-x.y.z.exe` from the [latest release](https://github.com/oofski/VidaVolunteer/releases/latest) and run it.
   - If Windows says "Unknown publisher", choose **More info → Run anyway**. The installer is not code-signed yet.
   - Prefer not to install? Use `VIDA-Dental-Portable-x.y.z.exe` instead.
2. **First run.** Create the administrator, with a name and a 4–6 digit PIN.
3. **Before the clinic:**
   - Under **Staff**, add each volunteer and give them a PIN.
   - Under **Clinic events**, create the clinic and start it.
4. **Training:** each person is offered the **registration walkthrough** the first time they sign in. It is a hands-on practice that saves nothing. Replay it from the **?** button in the header.
5. **On the day:** Registration → Triage → Education → Treatment (Cleaning, or Restorative / extraction) → Checkout.
6. **After each day:** under **Settings & backup**, choose **Back up now** and copy the file to VIDA's Google Drive.

### Updates

- Click the version number (or **Update …**) in the header.
- **Check for updates → Download**, then an administrator presses **Restart & install**.
- With no internet, copy a newer `VIDA-Dental-Setup-x.y.z.exe` onto a USB drive. Then choose **From a USB drive or folder → Choose installer file**.

## How it works

| Part | Where |
|---|---|
| Screens (plain HTML, CSS and JavaScript, no build step) | `src/renderer/` |
| Look and feel: IBM Carbon Design System tokens, IBM Plex fonts and Carbon icons, bundled for offline use | `src/renderer/styles.css`, `src/renderer/fonts/`, `src/renderer/icons.js` |
| Guided walkthrough engine | `src/renderer/tour.js` |
| Forms, questions, consent text and validation, shared by the screens and the data layer | `src/shared/forms.js` |
| Every allowed action, with who may run it (public / staff / admin), checked in the main process | `src/main/api.js` |
| Local database (built-in `node:sqlite`, no native modules) and all clinic rules | `src/main/db.js` |
| Window, security settings, backups | `src/main/main.js` |
| Online and USB updates | `src/main/updater.js` |

Data lives in `%APPDATA%\VIDA Dental\vida-dental.db`. Automatic copies go to the `backups` folder beside it every hour and when the app starts or quits.

## Developing

```bash
npm install
```

```bash
npm test
```

```bash
npm start
```

To click through a whole visit and save screenshots to `.smoke/`:

```bash
npm run smoke
```

On Linux, run that inside `xvfb-run -a`.

Every push to the release branch runs the tests on Windows, then builds the installer and the portable app. It publishes them as a GitHub release, and installed copies pick that release up through **Software updates**.

- The version is `major.minor` from `package.json`, plus the build number.
- To start a new series, bump `major.minor` in `package.json`.

### Email when a new version is published

After each release is published, the build emails the clinic team. The email gives the version number, what changed since the last version, how to update, and the download links. The script is `scripts/release-email.js`.

To turn it on, open the repository on GitHub → **Settings → Secrets and variables → Actions** and add:

| Name | Type | Value |
|---|---|---|
| `MAIL_USERNAME` | secret | The address that sends the email, e.g. a VIDA Google Workspace account |
| `MAIL_PASSWORD` | secret | Its password. For Google Workspace or Gmail, an **app password** (Google Account → Security → 2-Step Verification → App passwords) |
| `MAIL_SERVER` | secret, optional | Default `smtp.gmail.com` |
| `MAIL_PORT` | secret, optional | Default `465` |
| `NOTIFY_EMAIL` | variable, optional | Who receives it, comma-separated. Default `lucia@vidavolunteertravel.org` |

Until the two secrets are added, builds still publish normally and show a "Release email not sent" note.

To preview the email without sending it:

```bash
node scripts/release-email.js --dry-run
```

See [docs/PRODUCT_SPEC.md](docs/PRODUCT_SPEC.md) for the full specification and [docs/ROADMAP.md](docs/ROADMAP.md) for what comes next.
