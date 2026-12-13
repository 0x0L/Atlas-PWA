# Atlas

[Play Atlas online](https://0x0l.github.io/Atlas-PWA/)

Atlas is an installable geography quiz in English and French. Play a fixed round or a 60-second challenge. Returning to the menu pauses the countdown. The app ships with its questions and a playable world map. It stores review items, quiz statistics and language preferences on the device. You can reset statistics and keep your review list. Production hosting only needs static files.

## Local development with auto-reload

Use Node.js 24 LTS and npm. If you use nvm, run `nvm install` in the project directory to select the version used by CI. Install the locked dependencies and start Vite:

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

1. For a first push to a new GitHub repository, create an empty repository and set its URL as the remote with `git remote add origin https://github.com/OWNER/REPOSITORY.git`. Replace `OWNER` and `REPOSITORY` with the destination owner and repository name.
2. Push the local branch with `git push -u origin main`. In **Settings → Pages → Build and deployment**, select **GitHub Actions**.
3. Run **Deploy Atlas to GitHub Pages** from the **Actions** tab after enabling Pages. Further pushes to `main` trigger it automatically. The workflow runs `npm ci`, tests and the Vite build, then uploads only `dist/`.
4. Open the HTTPS URL in the deployment environment. Relative asset URLs and a project-scoped service worker support both a domain root and a repository subpath.

## Installing on iPhone

Open the published URL in Safari. Tap **Share → Add to Home Screen**, turn on **Open as Web App** if prompted, then tap **Add**. Launch Atlas once from the new icon while connected. After the offline-ready message appears, enable Airplane Mode, close and reopen Atlas, and play a round. Check that the selected language and review list survive relaunch.
