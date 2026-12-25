# Inventory

A package for the [Easel](https://github.com/IgnasRazanskas/easel-editor) editor with bags, chests and items. Players pick
things up, drop them and move them between containers.

It works in games for one player, and with several players over the package
[Multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer). Its rules decide who gets what: two players never get the same item,
nobody can take what another player has, and what someone carries stays in the game when they leave.

- [The guide](docs/guide.md) says how to use it: the components, `entity.container` and `app.inventory` in scripts, the
  rules for players, and the functions for the rules of a game.
- [`ai/instructions.md`](ai/instructions.md) is what Claude and ChatGPT in Easel get to know about it.

## Install

In Easel, open **File ▸ Package Manager… ▸ Add from Git…**, enter
`https://github.com/IgnasRazanskas/easel-inventory`, and add it to your project. Easel offers to add Multiplayer with
it.

## Working on it

| Folder        | What it has                                                                             |
| ------------- | --------------------------------------------------------------------------------------- |
| `components/` | The fields of `inventory:container` and `inventory:item`                                |
| `game/`       | What the components do, in games and as rules. `container.ts` has nearly all of it      |
| `index.d.ts`  | The types of `entity.container`, `entity.item` and `app.inventory` for scripts of games |
| `assets/`     | The box that appears for items without a prefab                                         |

It is also an example of a package with [rules](https://github.com/IgnasRazanskas/easel-multiplayer/blob/main/docs/scripts.md#in-a-package).

```sh
npm install
npm run typecheck
npm test
```

This needs [Easel](https://github.com/IgnasRazanskas/easel-editor) and [Multiplayer](https://github.com/IgnasRazanskas/easel-multiplayer) with its
`npm install` next to this folder, in `../easel-editor` and `../easel-multiplayer`. The tests play the same steps alone, and with two players
and a real server if there is one: run `cargo build` in `ready/` of Multiplayer, or name the program in `EASEL_NET_SERVER`.

## License

[MIT](LICENSE)

Games do not have to credit Inventory. Its files may be used, changed and shared as part of a game and its
server without the copyright and license notice.
