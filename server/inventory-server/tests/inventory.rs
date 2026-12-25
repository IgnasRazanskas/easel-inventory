//! Two players and a server with this package, connected in memory.

use easel_net::math::NO_ROTATION;
use easel_net::memory::MemoryNetwork;
use easel_net_client::{Client, Event, RpcTarget};
use easel_net_server::{
    json, App, Config, Game, ObjectId, Packages, PlayerId, Server, Value, World,
};
use inventory_server::{add, drop_all, move_item, slots, take, Item, Refusal};
use std::path::PathBuf;

const PLAYER: &str = "prefabs/Player.prefab.json";
const APPLE: &str = "prefabs/Apple.prefab.json";
const BOX: &str = "__packages/inventory/assets/Item.prefab.json";
const APPLE_FILE: &str = "public/prefabs/Apple.prefab.json";
const PLAYER_FILE: &str = "public/prefabs/Player.prefab.json";
const BOX_FILE: &str = "inventory/assets/Item.prefab.json";

/// Uses the functions that the package has for others.
struct TestGame;

impl Game for TestGame {
    fn rpc(&mut self, world: &mut World, from: PlayerId, name: &str, _args: &Value) {
        let bag = world.objects_of(from)[0];
        match name {
            "reward" => {
                let sword = Item::new("sword").with_prefab("prefabs/None.prefab.json");
                assert_eq!(add(world, bag, sword), Ok(0));
                assert_eq!(take(world, bag, 0).unwrap().name, "sword");
                assert_eq!(take(world, bag, 0), None);
                assert_eq!(move_item(world, (bag, 0), (bag, 1)), Err(Refusal::Gone));
                assert_eq!(add(world, 0, Item::new("sword")), Err(Refusal::Gone));
                assert_eq!(slots(world, 0), []);
                add(
                    world,
                    bag,
                    Item::new("medal").with_prefab("prefabs/None.prefab.json"),
                )
                .unwrap();
            }
            "die" => {
                drop_all(world, bag);
                world.despawn(bag);
                // The code of the new one has not run yet.
                let next = world.spawn_player(from).unwrap();
                assert_eq!(add(world, next, Item::new("torch")), Ok(0));
            }
            _ => {}
        }
    }
}

/// A game, deleted afterwards.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("easel-{name}-{}", std::process::id()));
        for path in ["public/scenes", "public/prefabs", "inventory/assets"] {
            std::fs::create_dir_all(folder.join(path)).unwrap();
        }
        let folder = Self(folder);
        let network = json!({ "type": "network-object" });
        let item = |name: &str, prefab: Value| json!({ "type": "inventory:item", "name": name, "prefab": prefab });
        let chest = json!({ "type": "inventory:container", "slots": 2, "items": [
            { "name": "gem", "prefab": null }, { "name": "rope" }, { "name": "too many" }
        ] });
        let at = |x: f32| json!({ "type": "transform", "position": [x, 0, 0] });
        folder.write(
            "public/scenes/Main.scene.json",
            &[
                ("chest", json!([at(2.0), network, chest])),
                (
                    "apple",
                    json!([at(1.0), network, item("apple", json!(APPLE))]),
                ),
                ("far", json!([at(9.0), network, item("far", json!(null))])),
            ],
        );
        folder.write(
            APPLE_FILE,
            &[("apple", json!([network, item("apple", json!(null))]))],
        );
        folder.write(
            BOX_FILE,
            &[("box", json!([network, item("item", json!(null))]))],
        );
        let mine = json!({ "type": "network-object", "authority": "owner" });
        let bag = json!({ "type": "inventory:container", "slots": 3 });
        folder.write(PLAYER_FILE, &[("player", json!([mine, bag]))]);
        folder
    }

    fn write(&self, path: &str, objects: &[(&str, Value)]) {
        let objects = objects.iter().map(|(id, components)| {
            json!({ "id": id, "name": id, "parent": null, "components": components })
        });
        let file = json!({ "objects": objects.collect::<Vec<_>>() });
        std::fs::write(self.0.join(path), file.to_string()).unwrap();
    }

    fn server(&self) -> (Server, MemoryNetwork) {
        let mut packages = Packages::new(include_str!("../../easel-packages/packages.json"));
        packages.add("inventory", inventory_server::register);
        let config = Config {
            public: self.0.join("public"),
            packages: [("inventory".to_string(), self.0.join("inventory"))].into(),
            player_prefab: Some(PLAYER.to_string()),
            ..Config::default()
        };
        let (transport, network) = MemoryNetwork::create();
        let app = App::new(|| TestGame).packages(packages);
        (
            app.server(&config, vec![Box::new(transport)]).unwrap(),
            network,
        )
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Player {
    client: Client,
    refused: Vec<String>,
}

impl Player {
    fn join(server: &mut Server, network: &MemoryNetwork, name: &str) -> Self {
        let client = Client::new(Box::new(network.connect()), name, Value::Null);
        let mut player = Self {
            client,
            refused: Vec::new(),
        };
        player.poll();
        server.tick();
        player.poll();
        player
    }

    fn poll(&mut self) {
        for event in self.client.poll() {
            if let Event::Rpc { name, args, .. } = event {
                assert_eq!(name, "inventory/refused");
                let text = |key: &str| args[key].as_str().unwrap().to_string();
                self.refused
                    .push(format!("{}: {}", text("action"), text("reason")));
            }
        }
    }

    fn ask(&mut self, container: ObjectId, action: &str, args: Value) {
        let name = format!("inventory/{action}");
        self.client.call(container, &name, args, RpcTarget::Server);
    }

    fn bag(&self) -> ObjectId {
        self.client.owned()[0]
    }

    /// The names of what this player sees in a container.
    fn sees(&self, container: ObjectId) -> Vec<String> {
        let slots = &self.client.object(container).unwrap().vars["inventory/slots"];
        let slots = slots.as_array().unwrap().iter();
        slots
            .map(|slot| slot["name"].as_str().unwrap_or("-").to_string())
            .collect()
    }

    /// What lies around for this player and was dropped: the names, and the prefabs.
    fn dropped(&self) -> Vec<(String, String)> {
        let objects = self.client.objects();
        let dropped = objects.filter_map(|object| {
            let name = object.vars.get("inventory/name")?.as_str()?.to_string();
            Some((name, object.prefab.clone()?))
        });
        dropped.collect()
    }
}

struct Table {
    server: Server,
    network: MemoryNetwork,
    ada: Player,
    bob: Player,
    _folder: Folder,
}

impl Table {
    fn new(name: &str) -> Self {
        let folder = Folder::new(name);
        let (mut server, network) = folder.server();
        let ada = Player::join(&mut server, &network, "Ada");
        let bob = Player::join(&mut server, &network, "Bob");
        let mut table = Self {
            server,
            network,
            ada,
            bob,
            _folder: folder,
        };
        table.wait();
        table
    }

    fn wait(&mut self) {
        for _ in 0..4 {
            self.server.tick();
            self.ada.poll();
            self.bob.poll();
        }
    }

    fn scene(&self, id: &str) -> ObjectId {
        self.server.world().scene_object(id).unwrap()
    }

    /// What was refused since the last time.
    fn refused(&mut self) -> [Vec<String>; 2] {
        [&mut self.ada, &mut self.bob].map(|player| std::mem::take(&mut player.refused))
    }
}

const NOTHING: [&str; 3] = ["-", "-", "-"];

#[test]
fn only_one_of_two_players_gets_an_item() {
    let mut table = Table::new("race");
    let (apple, chest) = (table.scene("apple"), table.scene("chest"));
    let (a, b) = (table.ada.bag(), table.bob.bag());
    assert_eq!(
        table.ada.sees(chest),
        ["gem", "rope"],
        "what does not fit is left out"
    );

    // Both in the same tick.
    table.bob.ask(b, "pickUp", json!({ "item": apple }));
    table.ada.ask(a, "pickUp", json!({ "item": apple }));
    table.wait();
    let mut bags = [table.ada.sees(a), table.ada.sees(b)];
    assert_eq!(bags, [table.bob.sees(a), table.bob.sees(b)]);
    bags.sort();
    assert_eq!(bags, [NOTHING, ["apple", "-", "-"]]);
    assert!(!table.server.world().exists(apple));
    let mut refused = table.refused();
    refused.sort();
    assert_eq!(refused, [vec![], vec!["pickUp: gone".to_string()]]);

    // Whoever has it drops it, and the prefab of the item appears for both.
    let (winner, bag) = match table.ada.sees(a)[0].as_str() {
        "apple" => (&mut table.ada, a),
        _ => (&mut table.bob, b),
    };
    winner.ask(bag, "drop", json!({ "slot": 0, "name": "apple" }));
    table.wait();
    let expected = [("apple".to_string(), APPLE.to_string())];
    assert_eq!(table.ada.dropped(), expected);
    assert_eq!(table.bob.dropped(), expected);
    assert_eq!(table.bob.sees(bag), NOTHING);
}

#[test]
fn players_share_chests_and_not_bags() {
    let mut table = Table::new("chest");
    let chest = table.scene("chest");
    let (a, b) = (table.ada.bag(), table.bob.bag());
    let from_chest = |to: usize, other: ObjectId, name: &str| json!({ "from": 0, "to": to, "other": other, "name": name });

    // Bob asks for the same gem a moment too late.
    table.ada.ask(chest, "move", from_chest(2, a, "gem"));
    table.bob.ask(chest, "move", from_chest(0, b, "gem"));
    table.wait();
    assert_eq!(table.bob.sees(a), ["-", "-", "gem"]);
    assert_eq!(table.bob.sees(chest), ["-", "rope"]);
    assert_eq!(table.refused(), [vec![], vec!["move: gone".to_string()]]);

    // Within a container, and what is in the other slot comes back.
    table.ada.ask(
        a,
        "move",
        json!({ "from": 2, "to": 0, "other": a, "name": "gem" }),
    );
    table.ada.ask(
        a,
        "move",
        json!({ "from": 0, "to": 1, "other": chest, "name": "gem" }),
    );
    table.wait();
    assert_eq!(table.bob.sees(a), ["rope", "-", "-"]);
    assert_eq!(table.bob.sees(chest), ["-", "gem"]);

    // Bob may not touch the bag of Ada, whichever way he asks.
    table.bob.ask(
        a,
        "move",
        json!({ "from": 0, "to": 0, "other": b, "name": "rope" }),
    );
    table.bob.ask(
        b,
        "move",
        json!({ "from": 0, "to": 0, "other": a, "name": "rope" }),
    );
    table
        .bob
        .ask(a, "drop", json!({ "slot": 0, "name": "rope" }));
    table
        .bob
        .ask(a, "pickUp", json!({ "item": table.scene("apple") }));
    let forged = json!([{ "name": "crown", "prefab": null }, null, null]);
    table.bob.client.set_var(b, "inventory/slots", forged);
    table.wait();
    assert_eq!(
        table.refused()[1],
        [
            "move: notYours",
            "move: notYours",
            "drop: notYours",
            "pickUp: notYours"
        ]
    );
    assert_eq!(table.ada.sees(a), ["rope", "-", "-"]);
    assert_eq!(table.ada.sees(b), NOTHING);
}

#[test]
fn refuses_what_is_too_far_full_or_nonsense() {
    let mut table = Table::new("refuse");
    let (chest, far, apple) = (
        table.scene("chest"),
        table.scene("far"),
        table.scene("apple"),
    );
    let a = table.ada.bag();
    table.ada.ask(a, "pickUp", json!({ "item": far }));
    table.ada.ask(a, "pickUp", json!({ "item": chest }));
    table.ada.ask(a, "pickUp", json!({ "item": -1 }));
    table
        .ada
        .ask(a, "drop", json!({ "slot": 1e9, "name": "gem" }));
    table.ada.ask(a, "move", json!("everything"));
    table.ada.ask(a, "explode", json!(null));
    table.wait();
    let gone = ["pickUp: gone", "pickUp: gone", "drop: gone", "move: gone"];
    assert_eq!(
        table.refused()[0],
        [&["pickUp: tooFar"][..], &gone].concat()
    );

    // Next to the far item, the chest is too far.
    table.ada.client.move_to(a, [9.0, 0.0, 0.0], NO_ROTATION);
    table.ada.ask(a, "pickUp", json!({ "item": far }));
    table.ada.ask(
        chest,
        "move",
        json!({ "from": 0, "to": 1, "other": a, "name": "gem" }),
    );
    table.wait();
    assert_eq!(table.bob.sees(a), ["far", "-", "-"]);
    assert_eq!(table.refused()[0], ["move: tooFar"]);

    // Back again, until nothing fits in.
    table.ada.client.move_to(a, [0.0; 3], NO_ROTATION);
    for name in ["gem", "rope"] {
        let slot = usize::from(name == "rope");
        table.ada.ask(
            chest,
            "move",
            json!({ "from": slot, "to": slot + 1, "other": a, "name": name }),
        );
    }
    table.ada.ask(a, "pickUp", json!({ "item": apple }));
    table.wait();
    assert_eq!(table.bob.sees(a), ["far", "gem", "rope"]);
    assert_eq!(table.refused()[0], ["pickUp: full"]);
    assert!(table.server.world().exists(apple));
}

#[test]
fn keeps_what_players_carry_when_they_leave_or_die() {
    let mut table = Table::new("leave");
    let (chest, apple) = (table.scene("chest"), table.scene("apple"));
    let a = table.ada.bag();
    table.ada.ask(a, "pickUp", json!({ "item": apple }));
    table.ada.ask(
        chest,
        "move",
        json!({ "from": 0, "to": 1, "other": a, "name": "gem" }),
    );
    table.wait();
    table.ada.client.leave();
    table.wait();
    let mut dropped = table.bob.dropped();
    dropped.sort();
    let (apple, gem) = (("apple", APPLE), ("gem", BOX));
    let expected = [apple, gem].map(|(name, prefab)| (name.to_string(), prefab.to_string()));
    assert_eq!(dropped, expected);

    // Someone who comes later sees the same.
    let late = Player::join(&mut table.server, &table.network, "Cleo");
    let mut dropped = late.dropped();
    dropped.sort();
    assert_eq!(dropped, expected);
    assert_eq!(late.sees(chest), ["-", "rope"]);

    // The game gives something and lets a player die. What cannot be dropped stays until then.
    let b = table.bob.bag();
    table
        .bob
        .client
        .call(0, "reward", Value::Null, RpcTarget::Server);
    table.wait();
    assert_eq!(table.bob.sees(b), ["medal", "-", "-"]);
    table
        .bob
        .ask(b, "drop", json!({ "slot": 0, "name": "medal" }));
    table.wait();
    assert_eq!(table.bob.sees(b), ["medal", "-", "-"]);
    assert_eq!(table.refused()[1], ["drop: broken"]);
    table
        .bob
        .client
        .call(0, "die", Value::Null, RpcTarget::Server);
    table.wait();
    assert!(!table.server.world().exists(b));
    assert_eq!(table.bob.sees(table.bob.bag()), ["torch", "-", "-"]);
}
