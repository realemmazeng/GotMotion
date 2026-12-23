# frontend

The GotMotion chat as a web page inside After Effects (Adobe calls this a CEP extension). It's the part people see.
The cutting, animating and judging stay in `app/`, which is the backend.

## Design it in a browser
1. Run `npm run panel` once in the main folder.
2. Open `frontend/index.html` in a browser. It gives pretend answers, so you don't need After Effects or Claude.
3. Edit a file, save, and refresh.

- `style.css`: colours, fonts, sizes and animations. Start here.
- `index.html`: what is on the page.
- `chat.js`: what GotMotion says, and what it does with each answer.
- `view.js`: puts messages, buttons and the mascot on the page. The mascot itself is drawn in `app/panel/look.ts`.
- `after-effects.js`: talks to After Effects and starts jobs.
- `pretend.js`: the pretend answers.
- `generated/`: made by `npm run panel`. Don't edit it.

## Use it in After Effects
1. Run `npm run panel:install` once. It links this folder into Adobe's extensions folder, and turns on Adobe's
   developer setting that allows panels that aren't signed, for your Windows account.
2. Restart After Effects, then choose **Window > Extensions > GotMotion**. You can dock it like any other panel.

After an edit, close the panel and open it again. Use this or the `out/connect.jsx` window, not both at once.
To remove it, run `npm run panel:remove`. It takes out the link and leaves the developer setting on, as other panels may use it.
