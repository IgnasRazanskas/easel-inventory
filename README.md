# Inventory

A package for the [Easel](https://github.com/IgnasRazanskas/easel-editor) editor with bags, chests and items. Players pick
things up, drop them and move them between containers.

It works in games for one player, and with the package
[Multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer) in games for several. There the server decides who gets what:
two players never get the same item, nobody can take what another player has, and what someone carries stays in the game
when they leave.

- [The guide](docs/guide.md) says how to use it: the components, `entity.container` and `app.inventory` in scripts, the
  rules for players, and the functions for the code of the server.
- [`ai/instructions.md`](ai/instructions.md) is what Claude and ChatGPT in Easel get to know about it.

## Install

In Easel, open **File ▸ Package Manager… ▸ Add from Git…**, enter
`https://github.com/IgnasRazanskas/easel-inventory`, and add it to your project. Easel offers to add Multiplayer with
it. It asks whether Inventory may run code on this computer, because a part of it is compiled into the server of your
game.

## Working on it

| Folder        | What it has                                                                          |
| ------------- | ------------------------------------------------------------------------------------ |
| `components/` | The fields of `inventory:container` and `inventory:item`                             |
| `index.js`    | `Container`, `Item` and `Inventory`, which scripts get. `index.d.ts` has their types |
| `game/`       | Adds them to a game when it starts                                                   |
| `assets/`     | The box that appears for items without a prefab                                      |
| `server/`     | The crate `inventory-server`, which Easel puts into the server of a game             |

It is also an example of a package with [code for the server](https://github.com/IgnasRazanskas/easel-multiplayer/blob/main/docs/server-code.md).

```sh
npm install
npm run typecheck
npm test              # the part for scripts
npm run test:server   # two players and a server, in Rust
```

`npm run test:server` needs [Rust](https://rustup.rs) and the package Multiplayer in `../easel-multiplayer`, or in the folder that
`EASEL_NET` names. The crate only compiles next to those of Multiplayer, so the command puts both into a temporary folder,
as Easel does it in a game. The first time takes a few minutes.

## License

[MIT](LICENSE)

Games do not have to credit Inventory. Its files may be used, changed and shared as part of a game and its
server without the copyright and license notice.
