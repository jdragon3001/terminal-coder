# Terminal Coder (Project Logo)

A small VS Code extension for telling your editor windows apart. Each project gets a logo and a colour, shown in the Explorer sidebar, in the title bar, and in Claude Code notifications and the Claude Code status line.

**Status:** small personal utility. It works on my machine (macOS, VS Code 1.90+) and has unit tests for the logo and colour logic. The notification hook is macOS-only and needs `terminal-notifier`. The title-bar buttons use a VS Code proposed API (`contribTitleBar`), so VS Code must be allowed to load them.

## What it does

- Shows the project's logo (an image file in the project, or a monogram of its name) in a sidebar view, and as a title-bar button.
- Colours the window's title bar with the project's colour. Change the logo, colour or name from the view's toolbar.
- `hooks/notify.js` is a Claude Code Stop/Notification hook that shows a macOS notification with the project's logo.
- `hooks/statusline.js` is a Claude Code status line that shows the project's name beside a block of its colour.

## Run it

```
npm test                      # unit tests, no dependencies
npm run package               # builds project-logo.vsix (uses npx @vscode/vsce)
code --install-extension project-logo.vsix --force
```

## License

[MIT](LICENSE)
