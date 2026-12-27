# Atlas

[Play Atlas online](https://0x0l.github.io/Atlas-PWA/)

Atlas is an installable geography quiz in English and French. Play a fixed round, a 60-second challenge or survival with three lives. Returning to the menu pauses the countdown. The app ships with its questions, a playable world map, flags and silhouettes for 197 countries. Production hosting only needs static files.

## Version 1.1

Flags and Silhouettes support written answers, multiple choice, regional play and mistake reviews. Mixed games include both new question types. Survival works with every game mode. A wrong answer or a skip costs one life. The questions reshuffle when you finish the region.

After each flag answer or skip, Atlas explains the design in the selected language. The offline notes in `src/flag-notes.json` cover colours, symbols, history and traditional interpretations. They draw primarily on the [World Factbook archive](https://github.com/factbook/factbook.json/tree/144d6977b2b01ac1cbd220de754c0a005616760b). Other references include the [German Bundestag](https://www.bundestag.de/en/parliament/symbols/flag), the [Senegalese presidency](https://www.presidence.sn/fr/presidence/le-drapeau-et-la-devise-du-senegal/), the [Czech government](https://vlada.gov.cz/en/clenove-vlady/historie-minulych-vlad/historie-statni-vlajky/the-czech-republics-national-flag-19198/) and the [Palestinian embassy in Egypt](https://palembeg.ps/index.php/en/flag).

Personal bests count correct answers in completed games with the same mode, region, answer format and round length. Reviews and retries are practice rounds. The app stores bests, statistics, review items and preferences on the device. Clearing statistics also clears personal bests and preserves the review list.

## Offline artwork

The repository includes all artwork. Normal builds require no data downloads. To refresh the data, use the [Natural Earth 1:10m country GeoJSON](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson) from v5.1.2 and the extracted [Flagpedia vector archive](https://flagpedia.net/download/vector).

```sh
node scripts/quiz-art.js path/to/ne_10m_admin_0_countries.geojson
node scripts/map-labels.js path/to/ne_10m_admin_0_countries.geojson
node scripts/import-flags.js path/to/extracted-svg-directory
```

Silhouettes show simplified main territories with some small islands enlarged for visibility. A solid teal line marks the coastline and orange dashes mark land borders. The generator matches shared Natural Earth segments before simplifying the outlines, preserving the points where land borders reach the coast. Both the quiz and the correction use the same offline artwork.

The flags in `public/flags` preserve the source proportions and full vector artwork, including coats of arms. The importer adds a viewBox where needed. Players can zoom up to 8× and pan to examine details.

The importer preserves three files from Wikimedia Commons. The [Mexican flag](https://commons.wikimedia.org/wiki/File:Flag_of_Mexico.svg) is a vector drawing by Omar Alejandro Covarrubias Neri, based on the 1968 arms by Francisco Eppens Helguera and Juan Manuel Gabino Villascán. Atlas uses the state flags of [Peru](https://commons.wikimedia.org/wiki/File:State_flag_of_Peru.svg) and [Venezuela](https://commons.wikimedia.org/wiki/File:Flag_of_Venezuela_(state).svg) to show their arms. The [Venezuelan vector revision](https://upload.wikimedia.org/wikipedia/commons/archive/7/7b/20221128141223%21Flag_of_Venezuela_%28state%29.svg) keeps the shield scalable.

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
