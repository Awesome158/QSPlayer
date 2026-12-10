# QSPlayer

QSPlayer is a desktop and browser player for QSP text games. It includes QSP 5.9.5 and 5.9.6 engines and supports game media, save files, rollback, and customizable panels.

## Requirements

- Node.js 22 or newer

## Run

Install dependencies and launch the desktop app:

```bash
npm install
npm start
```

Open a game directly:

```bash
npm start -- path/to/game.qsp
```

To run in a browser, start the local server:

```bash
npm run web
```

Then open http://127.0.0.1:8080. To start with a game, use:

```bash
node tools/serve.mjs path/to/game.qsp
```

The local server lets the player access the game and its media files. You can also drag a game file or folder into the player.

## Development

| Command | Description |
| --- | --- |
| `npm run build` | Build the frontend |
| `npm test` | Run unit tests |
| `npm run test:e2e` | Run end-to-end tests |
| `npm run pack` | Build an unpacked desktop app in `dist/` |
| `npm run dist` | Build an installer for the current OS |

Saves, settings, and layouts are stored locally in the app's browser storage.

## License

QSPlayer is released under the [MIT License](LICENSE). The bundled QSP and Oniguruma engine components retain their respective licenses.
