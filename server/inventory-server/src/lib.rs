//! What the package Inventory does on the server: it decides who picks up, drops and moves items, and
//! tells all games what is in each container.
//!
//! The rules for players are in [`Container`], which only they are held to. The code of a game can do
//! what it wants with the functions here, such as [`add`] for a quest or [`drop_all`] when someone dies.

use easel_net_core::{
    json, math, Component, ObjectId, Package, PlayerId, Scope, Spawn, System, Value, World,
};
use std::fmt;

const PACKAGE: &str = "inventory";
const CONTAINER: &str = "inventory:container";
const ITEM: &str = "inventory:item";
/// What appears for an item without a prefab of its own.
const BOX: &str = "__packages/inventory/assets/Item.prefab.json";
/// How far from a container its items are dropped, and how high above its origin, in metres.
const DROP_DISTANCE: f32 = 1.0;
const DROP_HEIGHT: f32 = 0.5;
/// Half the size of a dropped item, about, so that it does not end up in a wall.
const ITEM_SIZE: f32 = 0.2;

/// Easel calls this through the crate `easel-packages`.
pub fn register(package: &mut Package) {
    package.component(CONTAINER, || Container);
    package.system(|| Leavers);
}

/// What is in one slot.
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub name: String,
    /// The prefab that appears when it is dropped, below the `public` folder. None for a small box.
    pub prefab: Option<String>,
}

impl Item {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            prefab: None,
        }
    }

    pub fn with_prefab(mut self, prefab: impl Into<String>) -> Self {
        self.prefab = Some(prefab.into());
        self
    }

    fn read(value: &Value) -> Option<Self> {
        Some(Self {
            name: value["name"].as_str()?.to_string(),
            prefab: value["prefab"].as_str().map(str::to_string),
        })
    }

    fn write(&self) -> Value {
        json!({ "name": self.name, "prefab": self.prefab })
    }
}

/// Why something did not happen.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// Someone else was faster, or there never was such an item, slot or container.
    Gone,
    /// It belongs to another player.
    NotYours,
    TooFar,
    /// No slot is free.
    Full,
    /// Its prefab cannot be spawned. The server prints why.
    Broken,
}

impl Refusal {
    /// As scripts get it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Gone => "gone",
            Self::NotYours => "notYours",
            Self::TooFar => "tooFar",
            Self::Full => "full",
            Self::Broken => "broken",
        }
    }
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

type Slots = Vec<Option<Item>>;

// --- For the code of a game and of other packages ------------------------------------------------

/// What each slot of a container has. Empty if the object is no container.
pub fn slots(world: &World, container: ObjectId) -> Slots {
    let value = world.var(container, "inventory/slots").as_array();
    match value {
        Some(slots) => slots.iter().map(Item::read).collect(),
        None => first_slots(world, container),
    }
}

/// What a container has at first. Its variable is only there after [`Container::spawned`], which runs when
/// the code that spawned it is done. That code may want to put something in before.
fn first_slots(world: &World, container: ObjectId) -> Slots {
    let Some(data) = world.component(container, CONTAINER) else {
        return Vec::new();
    };
    let count = data["slots"].as_f64().unwrap_or(1.0).clamp(1.0, 200.0) as usize;
    let items = data["items"].as_array().into_iter().flatten();
    let mut slots: Slots = items.map(Item::read).collect();
    slots.resize(count, None);
    slots
}

/// Puts an item into the first free slot, and gives the number of that.
pub fn add(world: &mut World, container: ObjectId, item: Item) -> Result<usize, Refusal> {
    let mut slots = existing(world, container)?;
    let free = slots.iter().position(Option::is_none);
    let free = free.ok_or(Refusal::Full)?;
    slots[free] = Some(item);
    save(world, container, &slots);
    Ok(free)
}

/// Takes an item out of its slot, which is empty then. None if it was already.
pub fn take(world: &mut World, container: ObjectId, slot: usize) -> Option<Item> {
    let mut slots = slots(world, container);
    let item = slots.get_mut(slot)?.take()?;
    save(world, container, &slots);
    Some(item)
}

/// Moves an item to a slot of the same or another container. What is in there comes back in exchange.
pub fn move_item(
    world: &mut World,
    (from, from_slot): (ObjectId, usize),
    (to, to_slot): (ObjectId, usize),
) -> Result<(), Refusal> {
    let mut source = existing(world, from)?;
    if from == to {
        let has_item = matches!(source.get(from_slot), Some(Some(_)));
        if !has_item || to_slot >= source.len() {
            return Err(Refusal::Gone);
        }
        source.swap(from_slot, to_slot);
        save(world, from, &source);
        return Ok(());
    }
    let mut target = existing(world, to)?;
    let taken = source.get_mut(from_slot).filter(|slot| slot.is_some());
    let taken = taken.ok_or(Refusal::Gone)?;
    let place = target.get_mut(to_slot).ok_or(Refusal::Gone)?;
    std::mem::swap(taken, place);
    save(world, from, &source);
    save(world, to, &target);
    Ok(())
}

/// Puts an item that lies around into a container, however far away it is.
pub fn pick_up(world: &mut World, container: ObjectId, object: ObjectId) -> Result<usize, Refusal> {
    let item = item_of(world, object).ok_or(Refusal::Gone)?;
    let slot = add(world, container, item)?;
    world.despawn(object);
    Ok(slot)
}

/// Spawns an item in front of its container. Gives the new object.
pub fn drop_item(world: &mut World, container: ObjectId, slot: usize) -> Result<ObjectId, Refusal> {
    drop_to(world, container, slot, 0.0)
}

/// Drops everything around a container. A game calls this before it despawns a character that died, as
/// what is in it goes away with it.
pub fn drop_all(world: &mut World, container: ObjectId) {
    let count = slots(world, container).len();
    let mut dropped = 0.0;
    for slot in 0..count {
        // Not a part of a circle, so that none lands on another before there are many.
        if drop_to(world, container, slot, dropped * 2.4).is_ok() {
            dropped += 1.0;
        }
    }
}

/// * `turn` - Around the container, in radians. 0 is in front of it.
fn drop_to(
    world: &mut World,
    container: ObjectId,
    slot: usize,
    turn: f32,
) -> Result<ObjectId, Refusal> {
    let slots = slots(world, container);
    let item = slots.get(slot).and_then(Option::as_ref);
    let Item { name, prefab } = item.ok_or(Refusal::Gone)?;

    let direction = math::turn(world.rotation(container), math::from_yaw(turn));
    let direction = math::rotate(direction, [0.0, 0.0, -1.0]);
    let origin = math::add(world.position(container), [0.0, DROP_HEIGHT, 0.0]);
    let hit = world.raycast(
        origin,
        direction,
        DROP_DISTANCE + ITEM_SIZE,
        Some(container),
    );
    let distance = hit.map_or(DROP_DISTANCE, |hit| (hit.distance - ITEM_SIZE).max(0.0));
    let position = math::add(origin, math::scale(direction, distance));

    let spawn = Spawn::new(prefab.as_deref().unwrap_or(BOX));
    let spawn = spawn.at(position).var("name", name.as_str());
    let object = world.scope(PACKAGE).spawn(spawn).map_err(|error| {
        eprintln!("Could not drop \"{name}\": {error}");
        Refusal::Broken
    })?;
    take(world, container, slot); // only now, so that nothing is lost if that failed
    Ok(object)
}

/// What an object is once it is picked up. None if it is no item, or gone.
pub fn item_of(world: &World, object: ObjectId) -> Option<Item> {
    let data = world.component(object, ITEM)?;
    // One that was dropped can have another name than its prefab.
    let name = world.var(object, "inventory/name").as_str();
    let prefab = data["prefab"].as_str().or_else(|| world.prefab(object));
    Some(Item {
        name: name.or(data["name"].as_str())?.to_string(),
        prefab: prefab.map(str::to_string),
    })
}

fn existing(world: &World, container: ObjectId) -> Result<Slots, Refusal> {
    let slots = slots(world, container);
    if slots.is_empty() {
        return Err(Refusal::Gone);
    }
    Ok(slots)
}

fn save(world: &mut World, container: ObjectId, slots: &[Option<Item>]) {
    let slots: Vec<Value> = slots
        .iter()
        .map(|slot| slot.as_ref().map_or(Value::Null, Item::write))
        .collect();
    world.scope(PACKAGE).set_var(container, "slots", slots);
}

// --- For players ---------------------------------------------------------------------------------

/// A bag or a chest. Its variable `slots` is all that there is to know about it.
struct Container;

impl Component for Container {
    fn spawned(&mut self, world: &mut Scope, id: ObjectId) {
        let slots = slots(world, id);
        save(world, id, &slots);
    }

    /// Any game can ask anything here, so nothing of it is taken for granted.
    fn rpc(&mut self, world: &mut Scope, id: ObjectId, from: PlayerId, name: &str, args: &Value) {
        let object = |key: &str| {
            let number = args[key].as_u64().and_then(|n| ObjectId::try_from(n).ok());
            number.ok_or(Refusal::Gone)
        };
        let slot = |key: &str| {
            let number = args[key].as_u64().and_then(|n| usize::try_from(n).ok());
            number.ok_or(Refusal::Gone)
        };
        let result = match name {
            "pickUp" => object("item").and_then(|item| {
                check_owner(world, from, id)?;
                check_item(world, from, id, item)?;
                pick_up(world, id, item).map(|_| ())
            }),
            "drop" => slot("slot").and_then(|slot| {
                check_owner(world, from, id)?;
                check_slot(world, id, slot, args)?;
                drop_item(world, id, slot).map(|_| ())
            }),
            "move" => slot("from").and_then(|from_slot| {
                let (to, to_slot) = (object("other")?, slot("to")?);
                check_use(world, from, id)?;
                check_use(world, from, to)?;
                check_slot(world, id, from_slot, args)?;
                move_item(world, (id, from_slot), (to, to_slot))
            }),
            _ => return,
        };
        if let Err(reason) = result {
            let why = json!({ "action": name, "reason": reason.as_str(), "container": id });
            world.tell(from, "refused", why);
        }
    }
}

/// Players only pick up and drop with what is theirs.
fn check_owner(world: &World, player: PlayerId, container: ObjectId) -> Result<(), Refusal> {
    if world.owner(container) == player {
        Ok(())
    } else {
        Err(Refusal::NotYours)
    }
}

/// Someone else may have put another item there since the player saw what is in the container.
fn check_slot(
    world: &World,
    container: ObjectId,
    slot: usize,
    args: &Value,
) -> Result<(), Refusal> {
    let slots = slots(world, container);
    let item = slots.get(slot).and_then(Option::as_ref);
    if item.is_some_and(|item| args["name"] == item.name) {
        Ok(())
    } else {
        Err(Refusal::Gone)
    }
}

/// What lies around is for the first who asks, unless the game gave it to someone.
fn check_item(
    world: &World,
    player: PlayerId,
    container: ObjectId,
    item: ObjectId,
) -> Result<(), Refusal> {
    if world.component(item, ITEM).is_none() {
        return Err(Refusal::Gone);
    }
    if ![0, player].contains(&world.owner(item)) {
        return Err(Refusal::NotYours);
    }
    if !reaches(world, container, item) {
        return Err(Refusal::TooFar);
    }
    Ok(())
}

/// Players use their own containers, and those of nobody that one of their own is near.
fn check_use(world: &World, player: PlayerId, container: ObjectId) -> Result<(), Refusal> {
    if world.component(container, CONTAINER).is_none() {
        return Err(Refusal::Gone);
    }
    let owner = world.owner(container);
    if owner == player {
        return Ok(());
    }
    if owner != 0 {
        return Err(Refusal::NotYours);
    }
    let mut own = world.objects_of(player).into_iter();
    if own.any(|id| reaches(world, id, container)) {
        Ok(())
    } else {
        Err(Refusal::TooFar)
    }
}

/// Whether an object is near enough for a container. False if that is none.
fn reaches(world: &World, container: ObjectId, object: ObjectId) -> bool {
    let reach = world.component(container, CONTAINER);
    let reach = reach.and_then(|data| data["reach"].as_f64());
    let distance = math::distance(world.position(container), world.position(object));
    reach.is_some_and(|reach| f64::from(distance) <= reach)
}

/// Keeps what players carry in the game when they leave.
struct Leavers;

impl System for Leavers {
    fn left(&mut self, world: &mut Scope, player: PlayerId) {
        for id in world.objects_of(player) {
            // A container of the scene stays, with all that is in it.
            if world.prefab(id).is_some() {
                drop_all(world, id);
            }
        }
    }
}
