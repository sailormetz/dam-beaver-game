# Dam Beaver: design

This is where the game is going. `README.md` describes what the game does today, and `CLAUDE.md` describes how the code does it. When this file and the build disagree, this file is the target and the difference is listed under [Where the build stands](#where-the-build-stands).

The vision comes from the owner's notes (written with a co-designer after the first version, which was made in a flash). Sections marked **Open** are not decided yet; the full list is under [Open questions](#open-questions).

## Essence

Explore an open world by growing your family and devouring a forest for resources, to buy the upgrades that let you explore further.

The loop:

1. **Venture** into the wild toward an area of interest: unexplored territory, a treasure chest, an event icon.
2. **Meet an obstacle** that challenges you: new or stronger enemies, a territory's own perils, tougher trees and new landscape.
3. **Customise and upgrade** your beaver family to get past it.

The big idea: a rich exploration game built from a few sound, simple mechanics. All the richness has to spring from these four, and the game stays simple at heart however much is added:

- **Resource collection**
- **Combat**
- **Raising beavers**
- **Environment creation** (building)

**The game is infinite.** The map has no edge and there is no finish; don't design toward a "done" time. Felling trees is the thing players enjoy most as it stands (a six-hour session came nowhere near running out), so nothing should get in the way of it.

**Mechanics first.** Areas of interest (chests, events) are downstream of getting the four mechanics right and can be added freely once they are. The first pull outward is simply a **fog of war**: unexplored land is hidden, and walking clears it.

## The player

The player's beaver is a **pure leader**. It doesn't chop, carry or fight, and has no upgrade ladder like the units'. **It has one upgrade of its own, its health** (the owner's): 5 tiers with no levels, doubling each time (100 to 1,600), the four bought ones costing 2,000 wood and three times as much each time. Passive buffs to the family may come later.

**Dying should cost something.** Not settled; the leaning is that the player loses half the beavers that were with them and everything not yet deposited (following females, later loot).

## Beavers

### Units

Four basic units in two categories, the healer and the stalker:

| Category | Unit | Does |
|---|---|---|
| Workers | **Logger** | Harvests wood from trees. |
| Workers | **Demolitionist** | Clears hard landscape (boulders, cliffs and the like). |
| Fighters | **Warrior** | Melee. Higher health, lower attack. |
| Fighters | **Archer** | Ranged. Lower health, higher attack. |
| Support | **Healer** | Heals the most hurt beavers and the player, all healers together on one beat (built 2026-12-28). |
| Scout | **Stalker** | Walks ahead unseen, warns of enemies, stabs those fighting somebody else in the back, and ambushes one the player double taps (the owner's; built 2026-12-30). |

Light on the very dark nights isn't a unit's: torches and bonfires come from the build menu (the owner's, 2027-01-01). The one exception is the stalkers' nightvision, a single upgrade (the owner's, 2027-01-02).

Possible later units:

- **Berserker**: a tank with very high health, an aggro ability and modest damage.

### Upgrade ladders

Every unit has its own upgrade ladders, all **the same shape**: **10 tiers of 5 levels**, all bought with wood (a new tier starts at 0/5 and all five levels are bought). A tier is a complete upgrade to the next tool (axe to hand saw); a level is a small buff to the tool you have.

**Linear, in steps (the owner's rework, 2026-12-18, in `dam-beaver-game`).** Each level adds the same amount and each tier-up adds a step of four levels' worth on top (five until the owner's change, 2026-12-20, on every ladder; prices unchanged), so tier T starts at the base plus 9 levels' worth a tier: Chop and Blast 10 (+1 a level, +4 a tier), the warrior's jab 10 (+0.5 / +2.5), Haul 20 (+3 / +12; the owner's, 2026-12-22, 10 / +2 / +10 before), the archer's shot 20 (+1 / +4, always twice the jab), warrior armor 200 (+10 / +40), archer armor 100 (+5 / +20), so the two are inverse units (the owner's anchor, 2026-12-28), a level is 5% of base and a tool 20%, 4 levels' worth (the owner's, 2026-12-29, because upgrades were too strong; 10% and 30% before). Prices (2026-12-19, the owner's): a level in tier T costs base × T × (1 + step × level), the step 10% in tier 1 (an intro price) and 20% from tier 2, and a tier-up 5× the tier's last level. **Every ladder is one staircase (later the same day, the owner's)**: each level costs the last plus 30 × its tier (the owner's; 35 from 2026-12-26 to 2026-12-30), so a new tier's first level is always one step above the last tier's fifth and prices grow as a square, not a multiplier. Chop, Haul and Blast (Blast last, the same day) from 100: 130 … 250, tool 1,250, then 310 … 550, 2,750; 281,750 a ladder. The fighters' the same steps from 200 (230 … 350, tool 1,750); 291,250 each. Enemies match it (see Enemies): each enemy level adds half its base health and damage, one tier's five levels' worth, so finishing a tier's levels answers one enemy level and the main level rises one every half threat. Worker Health is not a ladder: 7 upgrades of +100 health at 2,000 × n. **Tools are 4× the tier's last level now (the owner's, 2026-12-21; 5× in the figures above):** a tier-up gives four levels' worth, so it costs four levels. With the steps back at 30 × the tier since 2026-12-30, Chop, Haul and Blast are 130 … 250, tools 1,000, 2,200, 4,000 …, 256,100 a ladder (the fighters' 264,700). At 35 × the tier (2026-12-26 to 2026-12-30) they were 135 … 275, tools 1,100, 2,500, 4,600 …, 297,350 a ladder; the fighters' 235 … 375, tools 1,500, 2,900, 5,000 …, 305,950.

Why steps: a family gets stronger by three levers (how many beavers, their upgrades, their maturity), and tiers are where upgrades show. The owner's earlier read, that tiers should be something headcount can't stand in for, still holds; whether linear steps achieve it is for play to tell.

| Ladder | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| Chop | Teeth | Flint hatchet | Bronze axe | Iron axe | Bow saw | Crosscut saw | Chainsaw |
| Haul | Cheek pouch | Bark basket | Pack frame | Travois | Wheelbarrow | Hand cart | Log cart |
| Weapon (warriors) | Sharpened stick | Wooden spear | Flint spear | Bronze spear | Iron pike | Steel pike | Halberd |
| Armor | Fur | Hide vest | Bark plate | Boiled leather | Bronze scale | Iron scale | Steel plate |
| Weapon (archers) | Sling | Short bow | Hunting bow | Recurve bow | Longbow | Crossbow | Arbalest |
| Armor (archers) | Leaf cloak | Fur hood | Padded jerkin | Leather jerkin | Studded leather | Brigandine | Feather mantle |
| Blessing (healers) | Twig wand | Herb wand | Candle wand | Bell wand | Crystal wand | Golden wand | Sun wand |
| Daggers (stalkers) | Bone shiv | Flint knife | Bronze dagger | Iron dagger | Steel dagger | Curved blade | Shadow blade |
| Blast | Small dynamite | TNT | Powder keg | Nitro barrel | Mega bomb | Rocket charge | Mountain breaker |

Tiers 8 to 10 (names not the owner's): Pro chainsaw, Twin chainsaw, Hot saw; Wagon, Big wagon, Freight wagon; Glaive, Steel trident, Great halberd; Full plate, Knight plate, Tower plate; Repeating crossbow, Composite bow, Great arbalest; Ranger cloak, Shadow cloak, Eagle mantle; Shaped charge, Quake charge, Meteor charge; Moon wand, Star wand, Rainbow wand. They draw as tier 7 for now.

### Maturity

Three basic maturity tiers, each with its own base stats:

| Tier | Health, action damage, action speed, courage |
|---|---|
| **Kit** (child) | low |
| **Teen** (adolescent) | mid |
| **Adult** (mature) | high |

Each trades in for the next at **4:1**: 4 kits make 1 teen, 4 teens make 1 adult (3:1 was tried on 2026-12-17 and the owner went back). The beavers growing up eat a steak on a lily pad in the dam's pond. **Growing up also costs meat and time** (the owner's, since 2026-12-29 7 meat for a teen and 12 for an adult, flat, and since 2026-12-28 1 minute for either; 10 / 20 for a day before, 25 / 50 and 1 / 2 minutes before, in the dam's lily pond before the grown beaver is ready; it cost 1,500 / 6,000 wood before). **Meat is the reason to fight** (the owner: combat was only an obstacle): since 2026-12-26 each pack animal has a flat chance of 1 whatever its level (packs grow in number instead; a third better from threat 4), and a big solo always drops 2 or 3 and 1 more every 2 levels (also a third more from threat 4), so big packs and hard solos are both worth chasing without late game meat piling up. It spoils on the ground after 60s; loggers collect it (not in Defensive or Retreat) and a dead beaver drops what it carried. Loggers therefore depend on fighters, on purpose ("users must be strategic"): maturity was the cheapest lever in the game, since an adult takes one place and cost nothing. It cost lilies for a while (3 and 12, picked by foragers); the owner didn't like foraging and took lilies and foragers out. Special tiers will come from augmentation (a Berserker Beaver, for example).

Moving the whole family up the maturity tiers is the intended long game: as breeding gets faster, teens and adults get easier to make, and more tiers will be added above adult.

**Courage is parked.** The idea: some enemies scare kits into a frenzy, teens less, adults least. It may be more complication than it's worth.

## Growing the family

More ways will come, needing different resources and strategies. The basic ones:

- **Wild females.** Female beavers always exist in the wild near the player. Run near one and she follows; deposit her at a dam and she starts making a kit. One female makes one kit after a set time.
- **Nurseries.** A building the player staffs permanently with a female, who keeps making kits on a longer timer.
- **Stranded beavers.** Out in the wild the player may find beavers, alone or in groups, that need help. Helping them wins their loyalty and they join the family.

**Population.** The most beavers a player can have depends on how many dams they've built and what level those are. Production stops at the limit. Every beaver counts as 1, whatever its maturity.

## Resources

**Wood and gems.** Ore became gems on 2026-12-26 (the owner's): some cliff blocks hold gems and show it, a crystal for each and a glint, so the player picks what to blast. The share of blocks (north 16%, west 12%, east 8%, south 4% at threat 1) and the gems in one both rise with threat, to triple at threat 9. Carried 3 at a time to a dam, shown beside wood; meant to be scarce, with upgrades to cost a few hundred to a thousand. Since 2026-12-26 every new tool from tier 3 on costs gems on top of its wood (15 at tier 3 up to 190 at tier 10), on all seven ladders. Until then **wood was the one resource.** Lilies were a second one for a while (picked by foragers at each dam's pond, spent only on growing beavers up); the owner found foraging didn't feel right and removed it, so growing up is bought with wood and time. The lily ponds stay as the place beavers grow up. (Before lilies there were fish and fisheries; "fish" was once also the word for population room, which is just population.)

Wood is the primary resource. Loggers harvest it from trees, which come in types and levels that give more wood and take longer to fell. More resources come later (iron and ether, for rarer and stronger upgrades).

## Trees

Any tool cuts any tree. There is no "this tree needs that tool" rule: the life of a tree alone makes the wrong tool impractical. **Life since 2027-01-01 (the owner's):** 100 / 260 / 600 / 800 / 1,000 / 1,200 / 1,400 (+200 a kind from the Birch), so wood per 1,000 life is 20, 15, then a flat 10 from the Birch up. **Life before that (2026-12-30):** 100 / 330 / 620 / 960 / 1,350 / 1,800 / 2,310. **Stats before that (the owner's, 2026-12-25):** life 100 / 350 (the owner's, 2026-12-26; 300 before) / 660 / 1,020 / 1,440 / 1,920 / 2,460 (20% up from the Birch on, it was 550 … 2,050, because teens mowed through trees; **Saplings and Pines are the beginner trees and stay out of such changes**, the owner's) and wood 2 / 4 / 6 / 8 / 10 / 12 / 14 (+2 a kind, the owner's, 2026-12-28; it was 2 / 5 / 10 / 17 / 26 / 37 / 50), Sapling to Ancient. Wood per 1,000 life then fell with size: 20, 11, 9, 8, 7, 6, 6. Wood standing in each threat ring on its own (sampled): threat 1 28k, 2 163k, 3 368k, 4 680k, 5 1.0M, 6 1.6M, 7 2.1M, 8 2.8M, 9 3.4M.

Threat numbers in this section are the ones the screen shows and the rings mark. Since 2026-12-19 the code's tree knobs use the same number (`TREE_TOP` 11); they used to be one lower.

| Tree | Life | Wood | Starts at threat | Reaches its half at threat |
|---|---|---|---|---|
| Sapling | 100 | 2 | home | |
| Pine | 350 | 4 | home, 20% in the safe zone and 30% from its edge (the owner's) | 2.6 (365 m), at 45% |
| Birch | 660 | 6 | 1.4 (115 m) | 4.33 (840 m) |
| Oak | 1,020 | 8 | 2.8 (420 m) | 6 (1,300 m) |
| Cedar | 1,440 | 10 | 4.27 (825 m) | 7.67 (1,760 m) |
| Redwood | 1,920 | 12 | 5.73 (1,225 m) | 9.33 (2,215 m) |
| Ancient | 2,460 | 14 | 7.2 (1,630 m) | 11 (2,675 m) |

**Adding a kind keeps the ends fixed.** Cedar was the seventh, slotted between Oak and Redwood. The rule: Sapling and Ancient keep their stats and their places on the curve (home, and half the forest at threat 11); the kinds between are spread evenly and their stats re-read off the same curve. So the forest gets tougher with distance at the same pace, in finer steps. The next kind added should follow the same rule, unless it goes past the Ancient.

**The mix changes slowly.** The knobs: the top (threat 11, where the biggest kind is half the forest); the kinds sit evenly below it, a step of 1.67 apart with seven; each grows in over a ramp that lengthens with the kind: the Birch from 1.4, the Oak from 2.8, and each bigger kind 0.2 sooner again relative to its step (Cedar 4.27, Redwood 5.73, Ancient 7.2; ramps 2.93, 3.2, 3.4, 3.6, 3.8 points; the owner's, 2026-12-19, for more variety sooner and a more gradual change; it was 2.5 points for every kind, Birch at 1.83), so the next kind is creeping in while this one is still spreading; **every kind from the Birch up peaks at 45% of the forest** (the owner's, the same day; the Ancient's 45% is where it stays, it was 50%), and so do Pines (at threat 2.6, where the big kinds leave just room for it); each big kind rises slowly at first (its way along its ramp to the power 1.5), so the Birch is only 7% at threat 2; once the Pines have peaked, Saplings are 0.9 of the Pines and the two thin out together (the owner's: a 10% difference); the big kinds take at most 96%, so Saplings and Pines never fall under about 2.5%; Pines start at 20% from the home dam. Working down from the biggest kind, each takes its share of what the bigger ones left, and Saplings get the rest.  Past threat 11 the mix is fixed.

Measured (Sapling / Pine / Birch / Oak / Cedar / Redwood / Ancient %): the safe zone 80/20; just outside it 70/30; where threat 2 begins (200 m) 54/39/7; threat 2.6 41/44/15; threat 3 (475 m) 37/40/22/1; threat 4 (750 m) 21/24/42/14; threat 5 (1,025 m) 13/15/35/31/6; threat 7 (1,575 m) 5/6/11/28/38/12; threat 9 (2,125 m) 3/3/4/10/25/41/15; threat 11 (2,675 m) and beyond 2.5/3/2/5/13/30/45.

Earlier versions, rejected or replaced (in the land's old numbering, one lower than today's threat): kinds arriving at 1 / 2 / 4 / 6 with half Pines at home; one kind to each whole point; six kinds 2 points apart.

Seven land cells in ten hold a tree.

## Building

Expanding the dam and putting up buildings is a key part of the game. The basic buildings:

- **Dam**: the main building. It
  - accepts resource deposits,
  - holds gestating females,
  - grants a safe zone,
  - gives access to upgrades,
  - raises the population limit,
  - defines the zone other buildings can be built in,
  - heals hurt beavers.
- **Canal**: water dug by the player, linking dams the way roads do in other games. Beavers swim faster than they walk, and haulers take canals when they can.
- **Nursery**: houses females that keep raising kits. (A first lodge that made kits by itself was removed on 2026-12-18: building is just dams and canals for now.)
- **Watch tower**: shoots at enemies and helps ward them off an area. The only building that stands outside a safe zone.

## Upgrades

Every unit and building can be upgraded, at any dam. Upgrades cost mainly wood; rarer, stronger ones will need special resources (iron, ether).

**Buildings**

| Building | Upgrades improve |
|---|---|
| Canal | Width and speed boost. |
| Dam | Population limit, safe-zone size, and how many other buildings fit around it. |
| Nursery | Kit rate and how many females it houses. |

**Units**: three upgrade categories each, improving how well they act and how long they last.

| Unit | Categories |
|---|---|
| Logger | Damage to trees · wood carried before depositing · deposit and return-to-work speed |
| Demolitionist | Damage to obstacles · which obstacle types it can destroy · blast radius |
| Warrior | Damage (weapons) · health (armor) · a third, **open** |
| Archer | The same pattern as the warrior |

## Enemies

Many species. Each has a damage type, belongs to a category with a weakness, and the common ones come in variants of rising difficulty. An incomplete list:

| Species | Type | Variants |
|---|---|---|
| Wolves | melee | brown, gray, white |
| Eagles | melee | brown, gray, white (the owner's, 2026-12-15; it was brown, bald) |
| Bears | melee | brown, white |
| Squirrels | ranged | brown, black, red |
| Hunters | ranged | bow hunters, musket hunters, machine-gun soldiers |
| Raccoons | special | melee resource thieves: light damage to workers, but they make them drop logs |

The list will be long. Some species live in one biome, some come out only by day or by night, some have a special job (raccoons). This is a place to be creative. Everything in the build today stays (wasps, wolverines, gators included), except where the owner takes one out: **zombies and the rock-throwing rodents were switched off on 2026-12-21** in a rebalance (the code is kept behind `ZOMBIES_ON` / `RODENTS_ON`).

**Enemies scale with distance** from the centre of the map (the starting point), the way trees get tougher: the farther out, the stronger and the more numerous. Nothing scales with the size of the family.

- **Night creatures** (wolves; zombies until 2026-12-21) come to the player at night, wherever the player is. Night stays the more dangerous time. How many come, and how strong, depends on how far out the player is.
- **Place enemies** (eagles, hunters) live somewhere and can be avoided. Theirs get stronger with distance too.

### The threat curve

Difficulty is a smooth curve with milestones on it, not fixed rings. One number, **threat**, is worked out from distance, and everything hostile reads it:

Inside the first circle (200 m) `threat(d) = 1 + ((d − SAFE) / SPAN) ^ CURVE`, and exactly 1 inside `SAFE` (0 while the safe zone still stands). Past it threat climbs in a straight line, **one level every 275 m** (`STEP`; the owner's, 2026-12-22: the early threats were too short, 182 m for threat 2, and there was no need for each to be longer than the last, since each ring already holds more land). `d` is the distance from the start in cells.

**The safe zone** (the owner's rework): a circle 160 m across (80 m from the start to its edge). While it stands nothing hostile spawns anywhere, wild females keep to the inside of it, and neither the player nor the family can walk out (beavers only chop and blast what is inside it): at the edge a popup offers "Stay safe" or "Venture forth". Venturing forth is what ends the zone, for good.

**Threat 1 is everything inside the first circle (200 m) and has no line; threat 2 is the band from there to the next circle, and so on** (the owner's, 2026-12-16). Enemies go by that number. Before that date enemies went by the land's curve held at 1, so everything "from threat 2" began at 380 m; the owner had meant 200 m all along. Enemies were brought in one ring; trees and cliffs stayed where they were. **Since 2026-12-19 (the owner's) trees and cliffs read the same number too**, their milestones shifted up by one so nothing in the world moved: there is one threat number everywhere.

| Knob | Does | Starting value |
|---|---|---|
| `SAFE` | The safe zone's radius. Threat is exactly 1 out to here and climbs from here. | 26.67 cells (80 m; it was 40 cells) |
| `SPAN` | How far past `SAFE` threat 2 begins. | 40 cells |
| `STEP` | How long each threat from 2 on is. Bigger is gentler. | 91.67 cells (275 m) |
| `CURVE` | The shape of the climb inside threat 1 only (it shaped every threat until `STEP`). | 0.75 (0.6 at first, then 0.65 and 0.7; the owner found the levels too far apart far out) |
| `WOLF`, `ZOMBIE` | Extra night creatures for each point of threat (wolves by the whole level: `WOLF` is what threat 2 adds, and each threat after adds one more than the last). | +2 wolves, +2 zombies |
| `UNDEAD`, `HUNTER`, `WILD` | The threat where zombie hordes, hunter camps and the biome animals start. Below it the only enemies are wolves (night only), eagles, snakes and wasps: the owner found zombies and hunters far too advanced for threat 1. | 2, 2, 2 |
| `GRAY`, `WHITE` | The threat where the second and third level of every enemy with levels start to appear. | 2, 5 |
| `RAMP` | How many points of threat past its milestone until a kind makes up the whole pack. | 3 |

With those values:

| Distance (cells) | 27 | 67 | 187 | 347 | 667 | 1,307 | 2,640 |
|---|---|---|---|---|---|---|---|
| Threat | 1 | 2 | 3.8 | 5.8 | 9 | 14.5 | 24 |
| Wolves a night (brown / gray / white) | 5 / 0 / 0 | 6 / 0 / 0 | 3 / 4 / 0 | 0 / 7 / 2 | 0 / 0 / 13 | 0 / 0 / 18 | 0 / 0 / 27 |
| Zombies a horde | none | 10 | 14 | 18 | 24 | 35 | 45 (the cap) |

In metres (a cell is 3 m), threat 2 / 3 / 4 / 6 / 9 / 13 begins at 200 / 380 / 600 / 1,105 / 2,000 / 3,375 m from the start. (Measured in the game after the shift.)

**Threat never changes what one enemy can do.** A brown wolf has the same health and bite wherever it is met, so a player is never killed by something that looks like what they just beat. Threat does two things only:

- **More**: packs grow by one more each threat than the threat before (the owner's, 2026-12-23: the game turns into mini armies fighting each other): wolves +2, +3, +4 …, every other pack +1, +2, +3 …
- **Tougher kinds that look different**: past a milestone a new variant starts to appear and gradually takes over (brown wolves 150 HP / 20 a bite, gray 225 / 30, white 338 / 45, each bigger than the last; eagles 300 / 80, 450 / 120, 675 / 180). **Each level is 50% stronger than the one before in health and damage** (the owner's rule for every enemy), and the levels share their colours across species: brown, gray, white. Variants have fixed stats of their own. Milestones come farther apart the farther out you are, because the curve flattens.
- **Big solos are a pack in one body** (the owner's, 2026-12-23): the jaguar, moose and eagle hit 2 beavers a blow at threat 2, one more each threat up to 8, and gain extra health and size with threat, so they keep up with a growing family without coming in packs. An eagle hits only what it lands on, and a dive that hits nobody stuns it for 1.5s (the owner's, 2026-12-30).
- **Biome picks the species, threat picks the strength.**
- Start shallow: too easy is better than too hard, and the knobs are there to be turned.
- To try other values without touching the code, put them in the address: `?span=50&curve=0.7&wolf=1&zombie=2&gray=2&white=5&ramp=3`. They last until the page is opened without them. The top right of the screen always shows the distance from the start in metres (a cell is 3 m) and the threat there.

## Environment

A vast world, with a different biome in each cardinal direction, a day/night cycle and weather events.

## Known problems

From the owner's list, against the current build:

- ~~Enemies should scale with distance, not population.~~ Done: see The threat curve. The values still need tuning in play.
- **More and better upgrades.** Buildings should upgrade. Every unit should have more upgrade tiers.
- **Scaling is off** across resources, damage and much else. Fighters are too strong too soon, and so are workers.
- ~~Trees should have more life.~~ Done: 3× to 17× the life, and the kinds are spread out along the threat curve. To be judged in play.
- **More ways to raise kits** (see Growing the family).
- **More maturity levels.**
- Night is meant to be optional and rewarding: 3 minutes long, skippable with Sleep inside a dam's ring, and the first reward is built (trees felled at night give 3× wood, rocks 2× gems). More night incentives are to come.
- ~~Dams grant too much population.~~ Cut to 4 a level, then to 4 for a new dam and 2 a Grow, with dams at 2,000 doubling (3,000 until the owner cut it), the home dam's Grows from 50 tripling, and a built dam's from half its price rising 1.5× (the owner's numbers); to be judged in play.
- **Buildings need a rework** (see Building).
- **More resources**, eventually.
- **Save to a database.**

## Roadmap: more ways to progress

Agreed as directions by the owner on 2026-12-29; none is built, and every detail below is a proposal until settled. The aim: ways to become **different**, not only stronger, found in the world like the ravens and the animal friends, and reaching past threat 6, where today's side quests end.

1. **Masteries (first).** Old hermit beavers in the wild each teach the family a style once their test is passed, a test that uses the job it is about. Swapped at a dam.
   - **The owner's worry:** if a mastery only trades damage for health or the like, it all comes down to DPS and one clear best choice appears. So trades such as shieldbearer / berserker or sharpshooter / volley, the first ideas, are not enough.
   - **Proposed answer, not settled:** a mastery changes a rule, not a number; it must have a place on the map where it is the wrong choice; and the whole family has one at a time, not one a unit, so masteries of different kinds compete.
   - **Candidates:** Sentries (warriors hold a spot while the player goes on), Trappers (demolition beavers bury charges for enemies to walk into), ~~Rafters (wood dropped in water floats home by itself)~~ (every logger does this since 2027-01-01), Camp keepers (healers don't heal in fights, but make a resting place anywhere).
   - Turned down by the owner: Skirmishers (archers who shoot while running).
   - **Stalkers became a unit of their own (the owner's, built 2026-12-30), not a mastery.** Still to do: who teaches the job; it is open from the start for now.
2. **Old dams.** Ruined dams of an older beaver family, in each biome. Restoring one takes a canal to it, wood, and holding it through a night. Each has a perk no built dam has (a watch tower, a nursery, faster growing up, a bigger healing pond), so where the player settles matters.
3. **Biome bosses that open slots.** They pay in room for choices, not wood or stats: a second item, a second kind of animal friend, a second mastery.
4. **Bloodlines (later).** Rare wild females, guarded or hard to reach, whose kits have a trait (big, quick, hardy). Needs each beaver saved on its own (saves only count them by job and age) and a way to show traits on a phone.

Advised against for now: more ladders, another resource, more travelling helpers.

## Item bank

The owner's, 2026-12-30: a list to keep growing, for any reward and not only the ravens' treasures (events, bosses, animal friends, whatever comes). **Add new items here first, and move them between the lists as they are picked or built.** Today one item is equipped at a time, changed at a dam. Numbers marked * are proposals.

**In the game now** (all twelve from the ravens' treasures)

| Item | Kind | What it does |
|---|---|---|
| River charm | Always on | The family swims at 2.5× walking speed, up from 1.7× |
| Fire-tipped arrows | Always on | Each arrow burns for 15% more damage over 3 s |
| Wasp queen's jar | Always on | Four wasps circle you and sting whatever attacks the family |
| Shadow lantern | Always on | Predators notice you from 30% closer and give up 30% sooner |
| Giant's basket | Always on | Workers carry twice as much |
| Ghost lantern | Always on | A beaver that dies fights on as a ghost for 10 s |
| Duck decoy | Tap, 60 s | Enemies nearby attack a wooden duck for 3 s |
| Jar of termites | Tap, 90 s | Trees within 5 m crumble and the loggers get the wood |
| Death whistle | Tap, 60 s | Enemies within 10 m flee for 3 s |
| Frost orb | Tap, 60 s | Enemies within 8 m move and attack 50% slower for 5 s |
| War horn | Tap, 3 min | Fighters attack 50% faster for 8 s |
| Mole tunnel | Tap, 6 min | A mole takes the whole family straight to the nearest dam, even in combat: a rescue, or a lazy way home (the owner's) |

**Liked by the owner, not built**

| Item | Kind | What it does |
|---|---|---|
| Butcher's hook | Always on | Every animal has a 25% chance to drop 2× meat (the owner's numbers) |
| Twin acorn | Always on | Each female has two kits instead of one |
| Storm bottle | Tap, 60 s* | Lightning strikes the 5 nearest enemies* |

**Ideas, not picked**

| Item | Kind | What it does |
|---|---|---|
| Charm flute | Tap | The strongest animal nearby fights for you for 10 s (not dragons) |
| Vine net | Tap | Pins the biggest enemy nearby for 5 s, dragons too |
| Soap bubble | Tap | Nobody in the family can be hurt for 3 s |
| Bramble seeds | Tap | A ring of thorns keeps walking enemies out for 6 s |
| Moon pearl | Always on | Trees pay the night's triple wood by day too |
| Magpie's eye | Always on | Gem rocks show on the map and give 1 more gem each |
| Porcupine cloak | Always on | Enemies that bite a beaver take half the damage back |
| Wolf pelt | Always on | Night wolves only come once they see you |

**Turned down:** Dragon scale (big animals' sweeping blows hit half as many beavers); Raven feather (the family flies to the nearest dam, but not with enemies near), which the Mole tunnel replaced.

## Future ideas

- Vehicles
- Loot found in the wild, from chests and enemies, that units and the player can equip
- Events
- More beaver tiers
- More fighter units
- A deeper biome inside each primary biome (for instance red-rock badlands far out in the eastern savanna)

## Where the build stands

Names differ in places: the code and the game's own screens still say **worker** for the Logger and **demolition beaver** for the Demolitionist, and the code calls every beaver a "kit" (`buddies`) and maturity `age`.

| Vision | Build today | Gap |
|---|---|---|
| Four units | Worker, demolition beaver, warrior, archer | Names only. |
| Ladders of one shape, three categories a unit | Built: seven ladders of 10 tiers × 5 levels, linear in steps for both stats and prices (see Upgrade ladders), all bought with wood. Worker Health is 10 levels of +50 (100 → 600), the first 1,000 wood and each after 500 more. Your Health is 10 levels of +50 (200 → 700) at 1,000 × n. Loggers have 2 ladders, fighters 2 each, demolitionists 1. | Nothing yet makes a tier do what headcount can't. No third category for anyone. Tools past tier 7 have no drawings of their own. Not yet judged in play. |
| Kit / teen / adult at 4:1 | Built: **since 2026-12-29 (the owner's) a teen has ×1.15 a kit's health and damage and an adult ×1.3, load and healing ×1.25 / ×1.5, one for one**; before: 4:1 (3:1 tried and reverted), ×2 health a step (teen ×2, adult ×4: the owner cut it from ×2.5 / ×6.25), damage and load ×1.5 for a teen and ×2 for an adult (the owner cut the adult from ×2.25), action speed ×1.25 / ×1.5. Health is meant to be the main gain (the owner's call: ×3 on everything was far too strong, since lost kits are replaced at once). | No **courage** stat. No special tiers. |
| Wild females, 1 kit each | Built: 3 wild females kept 45–65 m from the player; one you pick up is replaced 90 s later, not at once; any number can follow, but only as many nest as there is population room for, plus 2 that wait for room (the rest go back to the wild). A nest gives its kit after 45 s; the first 4 nested at the home dam give theirs at once, so a new family starts quickly. | None. |
| Nursery staffed by a female | Not built (the first, unstaffed lodge was removed on 2026-12-18). | All of it. |
| Stranded beavers | A first form, the owner's rescue event, now the first entry in the bank of events, beside five more night events (Moonlit grove, Blood moon, The lost female, Gem vein, The alpha; no day events yet, on the owner's word) (a 40% roll each sunset, a 20% roll each dawn, then a weighted pick by rarity: see the README): as the sun goes down, 2 kits cry for help 100 m from the player, held by a wolf pack sized for that spot. Kill the pack before morning and the kits join as free kits; otherwise they're gone. | Only this one event: none found by exploring, no groups or other sizes, no other ways of helping, always kits. |
| Population from dams, 1 a beaver | Built: 3, plus 2 for each dam built and 1 for each Grow. The home dam grows 5 times (50 / 100 / 150 / 250 / 400; 8 beavers), a built dam 3 times, for half its price each (5 beavers). A new dam costs 1,000, then 1,500, 2,500, 4,000, 6,000, 8,500… (each jump 500 more than the last; the owner's, 2026-12-28: a cheaper second dam, the third and fourth about the same, the fifth on dearer). **Dams are meant to be frequent and small** (the owner's, 2026-12-22; they held 8 and cost 1,000, 1,500, 2,500, 4,000…); a beaver's room costs a little more than it did in the long run. Canals 5 wood a step (the owner's, 2026-12-22; it was 10). | Still to be judged in play. |
| Wood, then more resources | Wood, gems (ore until 2026-12-26; they hire mercenaries) and meat, which pays for growing up (lilies and foragers were tried and removed). | Iron and ether, later. |
| Dam does seven things | Built. A dam level no longer multiplies the wood deposited there (removed 2026-12-19, the owner's). Nothing else is built in a dam's zone now; canals go anywhere that touches water, and a new dam must sit on a canal. | Build zone for other buildings. |
| Canals are roads with a speed boost | Canals are water: everyone swims 60% faster in any water, and wolves slow down. Dug with a round brush centred on the player (3 cells wide) and drawn as smooth curves; no upgrades. | Upgrades. (Haulers already take canals and other water home when it's quicker than walking. Since 2027-01-01 (the owner's) loggers drop a full load in any water that leads to a dam and it floats home by itself.) |
| Rafts (the owner's, 2027-01-01) | Built: from any water that leads to a dam, 150 wood for every 12 beavers, to the dam nearest by water, or from inside a dam to any other you pick on a small map; gone on arrival. | |
| Watch towers | Not built. | All of it. |
| Building upgrades | Dams only (built dams capped at 3 Grows). | Canals, nurseries, towers. |
| Species with type, weakness, variants | Wolves, eagles, snakes, hunters (muskets), zombies, wasps, four storm beasts (wolverines, bears, gators, raccoons) one animal to each biome from threat 2 (foxes in threes in the west, warthogs in pairs in the east, a lone jaguar in the south, a lone moose in the north), and from threat 1 a lone rock-throwing ground rodent to each biome (marmot N, groundhog W, agouti S, ground squirrel E: the vision's ranged squirrels, one species a biome rather than colour variants). Wolves, eagles, snakes, hunters, the biome animals and the rodents have levels by threat; the rest one. No types or weaknesses. | The whole system. Zombies, wasps, wolverines and gators aren't on the vision's list (it is incomplete). |
| Hunting (the owner's, 2027-01-01) | Built: a herd of plant eaters to each biome from threat 2 (capybara S, Dall sheep N, white-tailed deer W, zebra E), rare, 3 a herd and +1 a threat, 1 meat each; they run at half your speed when hit, and a kill's cry brings every enemy within 20 m (25 until the owner found it harsh). | Tuning after play. |
| Enemies scale with distance | Built: the threat curve sizes wolf packs, snake groups, zombie hordes and storm packs, and sets **enemy levels** (2026-12-18, the owner's): threat 1 is all level 1 and threat 2 too, but for level 2s: half of the wolves, snakes and hawks, which threat 1 already has (the owner's, 2026-12-28); what first appears in threat 2 stays level 1; each level adds a share of the base health and damage, a flat 40% each since 2026-12-28 (×1.4, ×1.8, ×2.2 … level 20 ×8.6; 25% and 15% more each level, ×31.4 at level 20, before; 5% on 2026-12-21; 30% and 2%, and 40% and 5%, earlier that day, a flat half on 2026-12-20, so a step up matches a beaver tier's five levels rather than doubling); from threat 3 the main level rises one every half threat (2 at 3.0 … 17 at 10.5) and a place sends, for packs (each member rolls), two below / one below / main at 20 / 50 / 30% and never above (packs grow in number instead), and for solos (one level a home) one below / main / one above at 35 / 55 / 10%, the one above only in the second half of a threat (solos are the harder fights; the family grows to swamp them); **leveling starts at threat 3 for every enemy** (the owner's, 2026-12-22; it was threat 2): threat 1 is all level 1 and threat 2 too, but for level 2s: half of every pack (the owner's, 2026-12-28) and 30% of hawks (the owner's, 2026-12-27), though packs still grow in threat 2; eagles start at threat 2, and hawks, a small eagle that teaches its fight (150 health, 60 a dive every 2s), at threat 1. Every enemy but zombies, wasps and storm beasts has levels. Colours no longer mark levels (everything draws as its first kind; a "Lv" tag shows the level). Nothing reads family size. Enemies that live in one place sit on one shared density scale (20 / 40 / 70 / 120 / 200 a square km), flat with distance. | Gray and white are to become enemy types of their own (perhaps gray more damage and frailer, white tankier; undecided). The blend is to be dialled in later. Zombies don't get tougher with distance. |
| Fog of war | None. The map shows everything. | All of it. |
| Dying costs the player | Fainting sends the player to the nearest dam at full health and costs nothing. | The cost. |
| Areas of interest to walk toward | **Ravens and treasures** (the owner's, 2026-12-24): twelve ravens (threats 1 to 6) who, fed meat, mark a guarded treasure on the map, one threat farther out and in another biome (threats 2 to 7). One red dragon guards them all with small orange dragons; beaten, he flies away and the chest opens. | More kinds, later. |
| Mercenaries (the owner's, 2026-12-26) | **Switched off since 2026-12-28 until they are reworked (the owner's).** Built, first form: walrus, porcupine, raccoon and sloth, one a biome, hired for meat and gems, one at a time, in the place of 6 beavers that follow you (the rest stay at a dam; 2026-12-27), a 10-level ladder each. | Big abilities, taken out "for now". |
| Animals that help the family | **Built for all four biomes** (the owner's, 2026-12-25 and 26): three pairs of caged monkeys who, once freed from a hunter, carry loggers' wood to the dam; three giraffes who, once a canal reaches their dried-up waterhole, carry three archers each. three pairs of badgers who, once freed from a fox pack and an eagle, fight with the warriors and draw the enemies; three flocks of four chickadees who, once the hawks and eagles hunting them are shot down, make enemy birds dive less often and eat wasps. One kind travels at a time, swapped at a dam. | Nothing left of the four. |
| Biomes, day/night, weather | Built: four biomes (looks only), 3 min day + 3 min night (the night skippable with Sleep at a dam), a weather schedule shared by every biome, shown by each in its own way, eight of them changing play (snowfall, blizzard with a yeti, heat, dry lightning, mist, monsoon, leaf storm, gale), an 8-night moon, and an older regional storm every 7th day, switched off. | Biomes don't change stats. Species by biome: one mid-level animal each (fox, warthog, jaguar, moose) and one rock-throwing rodent each (marmot, groundhog, agouti, ground squirrel), plus poison dart frogs in the south (2027-01-01, the owner's: poison, then sickness until healed in a dam) and the storm beasts. |
| Save to a database | Cookies and localStorage in the browser. | Later. |
| Vehicles, loot | Both existed in the first version and were removed. Loot is back in a new form: twelve items from the ravens' treasures, one equipped at a time, six always on and six tapped. | Vehicles stay a future idea. A riddle leading to greater items waits for later (the owner's). More items: see Item bank. |

## Open questions

Answers get written into the sections above, and the question is deleted.

**World and distance**

1. Tree kinds past the Ancient: the mix stops changing at threat 11 (2,675 m), and the world doesn't. (Cliffs follow the curve now: block heights of 100 / 200 / 400 health rise with threat, at a pace set per direction.)
3. Fog of war: cleared for good, or does it close again behind the player? On the play view, the map, or both? Do dams, towers and beavers away from the player clear it?

**Enemies**

5. Variants for the other species: which, at what threat, and does a variant bring a new trick or only more health and damage and a new look?
6. Damage types and weaknesses: what are the categories, and which unit beats which?
7. Does each new dam get a safe zone of its own? (The one around home is settled: 160 m across, ended by venturing forth.)

**Units**

8. The third upgrade category for warriors and archers.
9. Does haul-and-return speed stop coming from maturity once it is a Logger upgrade?
10. What are the obstacle types a Demolitionist unlocks, beyond cliffs?
11. How many maturity tiers in the end, and does 4:1 hold all the way up? How many beavers should be on screen late in the game?
12. Control: the family is one group with three stances. As units multiply, does the player get more (split groups, a garrison left at a dam)?

22. Masteries (see Roadmap): one for the whole family or one for each unit? Which come first?

**The player**

13. Death: which half of the beavers is lost, and do the rest come home with the player? What else is lost?

**Family**

14. Population targets: how big should the family be early, mid and late?
15. The nursery's female: taken from the wild for good? Does she count toward population? How do the two timers compare?
16. Stranded beavers: what does "helping" mean in play (fight off what has them cornered, clear a path, bring wood)? Do they arrive as kits, or at any maturity and job? *(First answer, the owner's rescue event: fight off the wolves holding them; they arrive as kits with no job. Other forms are still open.)*

**Building**

17. Towers: can they go anywhere, or only near a dam? Do enemies attack them? Is there a limit per dam?
18. Do enemies ever attack other buildings?
19. ~~Does a dam level still multiply deposited wood?~~ Settled 2026-12-19: no, the bonus was removed.

**Resources and saving**

20. Who gathers iron and ether, and from what? (Gems are settled: demolitionists, from cliff blocks that show them. They hire mercenaries, 2026-12-26; new tools from tier 3 on cost them too, the same day.)
21. Database saves: for playing across devices, or for something more (accounts, shared worlds)? It ends "one HTML file, one JS file, no server".
