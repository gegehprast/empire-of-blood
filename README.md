# Empire of Blood

A real-time strategy game. You rule the vampires of Nocturne, and must take all
sixteen lands from humans, elves and dwarves, and from the trolls, werewolves
and dragon that live between them.

The rules, rivals, models, animation, music and sounds are written in
[Blood](https://blood-lang.org/) and compiled to WebAssembly. A thin page in
`web/` draws with WebGL 2, plays the audio and passes on clicks and keys.

## Play

    ./build.sh          # needs Blood 0.0.26; it looks in ~/.blood/bin
    xdg-open web/index.html

No server is needed. A recent browser with hardware acceleration is.
Add `?seed=11` to the address to play the same land again.

*How to play* on the title screen lists the controls. In short: send thralls to
the gold mine and the trees, build a Crypt and a Hall of Blood, then stand
fighters beside a land's altar to claim it. March at night, when vampires are
strongest. Leave the lairs until you have a real army.

All the peoples hate vampires. Dwarves and elves fight each other; humans are
the dwarves' friends and neutral toward the elves. `bond` in `src/lore.blood`
sets this.

Wounded followers heal on land you hold. Deer and wild boar can be hunted for
blood. `Tab` lists every follower and what they are doing. Formations drawn up in the
Citadel (`F`) are trained and gathered as a group with one click.

## Saves

Games are saved in the browser: an autosave every minute and whenever the game
pauses (the last three wars are kept), and your own with `Ctrl+S` or the menu.
*Saved games* loads and deletes them.

Clearing the browser's data deletes them, and another browser does not see
them. *Back up all to a file* writes every save to one JSON file, and *Restore
from a file* brings them back without replacing any that are there. The land is
made again from its seed, so a change to `src/land.blood` breaks old saves:
raise `VERSION` in `src/save.blood` with it.

## Deploy

`docker-compose.yml` runs it on Dokploy: see [Deploying on Dokploy](docs/deploy.md).

## Version

The version is on the title screen and in the pause menu. Its last number goes
up by one with every commit; raise the first two by hand in `package.blood`.
A hook does this, and each clone has to turn it on once:

    git config core.hooksPath .githooks

## Where things are

| Path | What it does |
| --- | --- |
| `src/lore.blood` | Names, costs and strengths. Balance the game here. |
| `src/sim.blood` | The rules, at 20 steps a second |
| `src/mind.blood` | The three rivals and the beasts' raids |
| `src/save.blood` | Writing a game down and reading it back |
| `src/land.blood`, `src/path.blood` | The land, and finding a way across it |
| `src/geo.blood`, `src/figures.blood`, `src/masonry.blood`, `src/nature.blood` | Models and skeletons |
| `src/scene.blood` | What each frame shows and sounds like |
| `src/table.blood` | Selection, orders and panels |
| `src/organ.blood`, `src/sound.blood` | The organ and its music; every other sound |
| `src/web.blood` | What the page may call |
| `web/` | The page, shaders and camera |
| `tests/` | `blood test` |

The view is 2.5D: solid models and real shadows, seen from a fixed angle.

The music is original, written for this game around a single theme, and all
sounds are synthesised. No recordings or existing pieces are used.

## Licence

[MIT](LICENSE), except the fonts: `web/fonts` holds IM Fell English by Igino
Marini, under the [SIL Open Font License 1.1](web/fonts/OFL.txt).
