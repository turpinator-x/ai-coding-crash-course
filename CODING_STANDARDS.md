# Coding standards

Code review checks changes against these.

- **Format only the files you changed.** Pass Prettier the file names, not a directory or a glob.
- **Don't hardcode a value that is stored per record.** For example, a quiz is passed or failed against its own `passingScore`.
- **Label a figure with only what the data can show.** For example, a buyer's country gives a "PPP tier", not proof that they paid a discounted price.
- **Check new or changed layouts at phone width** (about 390px), as well as desktop.
