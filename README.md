# Atlas

Atlas is an installable geography quiz in English and French. Play a fixed round or a 60-second challenge. Returning to the menu pauses the countdown. The app ships with its questions and a playable world map. It stores review items, quiz statistics and language preferences on the device. You can reset statistics and keep your review list. Production hosting only needs static files.

## Local development with auto-reload

Use Node.js 24 LTS and npm. From the project directory, install the locked dependencies and start Vite:

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:5500**. Keep the terminal running while you edit. Vite applies CSS changes immediately and reloads the page when the game code changes. A page reload ends the current round. Your review list persists at the same origin. Press Ctrl+C to stop the server.

## Tests and production preview

```sh
npm test
npm run build
npm run preview
```

Open the preview URL printed in the terminal. The build creates `dist/`, including a versioned offline cache for the HTML, JavaScript, styles, manifest and icons. The service worker runs in production builds. After the first online visit, the bundled map supports offline play. The more detailed Natural Earth 1:50m map downloads separately and is cached when available.

## Deploying to GitHub Pages

1. Choose or create a GitHub repository and push the source to its `main` branch.
2. In **Settings → Pages → Build and deployment**, select **GitHub Actions**.
3. Run **Deploy Atlas to GitHub Pages** from the **Actions** tab, or push a change to `main`. The workflow runs `npm ci`, tests and the Vite build, then uploads only `dist/`.
4. Open the HTTPS URL in the deployment environment. Relative asset URLs and a project-scoped service worker support both a domain root and a repository subpath.

## Installing on iPhone

Open the published URL in Safari. Tap **Share → Add to Home Screen**, turn on **Open as Web App** if prompted, then tap **Add**. Launch Atlas once from the new icon while connected. After the offline-ready message appears, enable Airplane Mode, close and reopen Atlas, and play a round. Check that the selected language and review list survive relaunch.
