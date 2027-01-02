# Goliath Falls: game design

Approved on January 1, 2027: the game, the look (Direction B, "The Drowned Shore") and large companies. The name is Goliath Falls: the giant goes down, and waterfalls run off its shoulders.

## The game

You hunt mountain-sized giants in third person. You fly up to one on a cable, cling to it and cut its armour off plate by plate, with blows that fit together and fit the state of the plate. You never wait for the giant to move: what it does itself is danger, and a bonus for whoever uses it. Then you break in, fight to the heart, and take it or spare it. _Changed on January 2, 2027: before, only the giant's own movement tore plates off, and players waited. Breakpalm has the new fight. Keelpicker and Hushbill keep the old one until it has been judged._

- Three giants, 12 to 15 minutes each, with a real ending. About 40 minutes in total.
- What you break changes the fight and decides what you can forge.
- Take the heart: power now, one ally fewer later. Spare it: a harder next hunt, and the giant may return in the last battle.

## The story: wild giants, then land

Changed on January 2, 2027. Until then, people lived in cities on the backs of living giants. That made no sense: you would attack a town full of people.

The sea has drowned everything. People survive on bare rock where almost nothing grows. Wild, gigantic beasts come out of the sea. Nobody lives on them, and nobody built anything on them. Their bodies hold all that people need: metal, stone, timber and fertile ground. That is why people hunt them.

Each giant carries a country inside that is not born yet. The gold light is that country, and it shows through the wounds. When the giant falls, its body turns into green, fertile land. People settle there, and only then does a city grow on it. From that land you go after the next giant.

- **Before the fall: bare beast.** No buildings, cranes, rails, chimneys, lit windows or anything else made by people.
- **After the fall: the same shape, green, with a working town on it.** You recognise the shoulder and the back of the giant in the hills.
- The bronze plates grow on the giant. They are its own armour, a shell rich in metal, and the reason the forge needs giants. They have no rivets and no fitted rings. The rules for tearing them stay.
- This is not a story about machines against nature. Cities, cranes, the winch and the knives are how people win. Industry is never the villain.
- Nobody is evil. Every hunt still costs something magnificent.
- Take the heart: the land is born now and the giant is gone. Spare it: the giant lies down alive, the land grows around it, and it may return in the last battle.
- Nothing comes back to life.

## The three giants

Chosen on January 1, 2027. The pictures in `assets/concept/beasts/` are out of date: they show cities and shackles on living giants, and abandoned works afterwards. They do not guide the bodies any more. The giants are being made anew as animals that could have evolved: one body plan each, and every part has a use. Changes to their look are shown in the game, in `giants.html`, and not as paintings.

Each giant uses the same controls and adds one rule of its own. The rules below are the plan. Each has to prove itself in plain shapes before it gets final art.

|                                      | Breakpalm                                                                                                          | Keelpicker                                                                                                                     | Hushbill                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map                                  | 1                                                                                                                  | 2                                                                                                                              | 3                                                                                                                                                         |
| Animal                               | Walks on its knuckles and sweeps the shore with huge hands                                                         | Tears out piers and wears them as a wheel on its back                                                                          | Wades on stilt legs and swallows shoals with its split bill                                                                                               |
| City that grows on it after the fall | Quarry and salt works                                                                                              | Shipyard and port                                                                                                              | Pumping station                                                                                                                                           |
| Own rule                             | It strikes at whoever clings to it. Leap clear and its hand breaks its own armour. On the ground it hunts by sound | It rolls at you after each torn plate. It eats the town's piers and wears them as new armour, so a slow hunt makes it stronger | Everything follows its breath. A reed whistles, then it breathes in the sea and you with it. Plant the lance to hold on. When the whistle stops, it stabs |
| How its plates tear                  | Fly to a plate and cut it off yourself: legs, shoulders, hands and chest                                           | Hook a mooring ring while it braces. It tears the plate off as it heaves backwards. Two hooks on opposite sides jam the wheel  | Hook a shutter as it closes. The next breath rips it off                                                                                                  |
| World inside                         | Salt terraces. White floors crack under anyone who runs                                                            | A drowned town it swallowed long ago: a dark, broken street that keeps turning                                                 | A lung. Breathing in brings wind and flying fish, breathing out folds the floor into walls                                                                |
| Land it becomes                      | Salt meadows and pine woods                                                                                        | A round valley of canals                                                                                                       | A reed lake under its ribs                                                                                                                                |

Still to change so that the game fits the story of January 2, 2027:

- The salt works, harbour and pumping station come off the living giants and stand on the land after the fall.
- Keelpicker's wheel is made of wood torn from piers and wrecks, which it carries like a decorator crab. Nobody lives in it. The plates on it need a natural hold for the hook in place of mooring rings.
- Hushbill's shutters become part of the animal, like the covers over gills.
- The turning street inside Keelpicker stays, as the ruins of an old drowned town that it swallowed long ago: dark, broken, overgrown with shells and bronze. Nobody lives there. The rules of the room stay.

### Fighting Breakpalm

Built on January 2, 2027, in plain shapes. The moves are recognised in `src/sim/moves.ts`, which knows nothing about this giant, so that the rooms inside can use them later. Each weapon brings its own numbers (`src/sim/weapons.ts`).

Armour goes whole, cracked, loose, gone. Whole armour takes scratches and cracked armour splits with glowing cracks. Loose armour hangs away from the body, swings with every step and lets light out behind it, so that it can be told from afar. Every move always does something, but each state has moves that bite deep and moves that glance off. `src/sim/stages.ts` holds the states and what works on them.

| Move          | How                                                                                                                                          | What it is for               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Arrival cut   | Strike while the cable draws you in to a plate. Deeper the further you flew in                                                               | Opening whole armour         |
| Quick chain   | Tap Strike, one blow per tap. The third opens a seam                                                                                         | Whole armour, and the seam   |
| Heavy blow    | Hold Strike and let go. Full after 0.7 seconds                                                                                               | Cracked armour               |
| Cut in flight | Tap Strike in the air near a plate, or leap sideways and strike: you sweep past it. On a swing, one cut per fly-past and you keep your speed | Whole armour best, any other |
| Dive          | Hold Strike while falling. Harder from higher up                                                                                             | Cracked armour               |
| Rising cut    | Leap, then Strike at once. Carries you up the body                                                                                           | Loose armour, and getting up |
| Strike back   | Strike after a dodge, or after leaping clear of a blow. Much stronger when a blow just missed                                                | Any armour                   |
| Wrench        | Hook a loose plate, then Leap. From afar the cable draws you in first. You kick off and it comes away                                        | Finishing loose armour       |

- Through an open seam the next other move cuts more than twice as deep. More taps gain nothing from it, so the rhythm is a short chain and then something else.
- Holding Strike through a rising cut turns it into a dive from the top. A different move right after another cuts a little deeper.
- The company sets out 130 metres in front of Breakpalm, so the first cut comes within ten seconds. The giant is as far from the town as before.
- Leap and Hook end any blow at once. A hook thrown while clinging flies past the edge under you to the plate further up, and the reel gets going sooner than elsewhere.
- Holding Strike no longer repeats blows, and tapping alone is slow once armour is cracked. Mixing moves is the way to win.
- A short hint names the move that fits the moment and goes away once you have done it a few times.
- A blow never stops the picture. Only the striking arm and the struck plate stand still, 0.05 seconds in a light blow and 0.08 in a heavy one, and then spring back. An open seam dims and closes to a thin line within 0.2 seconds, and lies behind the hunter. A dive takes 0.15 seconds to turn head first.
- With reduced motion switched on, no arm or plate stands still or springs back, and blows do not shake the camera.

Breakpalm answers whoever clings to it, without stopping its walk. Each answer is announced and can be avoided by leaving in time.

- It stomps with the leg you hold. Leap off, hold on, or get to the other leg.
- Its hand comes for the place where you cling. A red ring follows you and turns white when the hand has chosen its spot. Gone in time, the hand breaks the armour there.
- Its hand wipes along its own body, over the place where you cling. The arm comes up beside that place and draws back while golden marks on the armour show the way it will take. Then it comes, and whoever it meets is thrown off ahead of it. Get round it, or climb at it and over its fingertips onto its back. On a leg this is every fourth answer. _Changed: it used to shudder, which any giant could do. Nobody is thrown off any more who is not in the way of the hand, and Shift no longer helps against it. The time in which the shudder laid the chest open is now earned at its guarding hand, see below._
- What is cut off changes the fight. One bare leg brings it to its knees. A bare hand can neither sweep, slap nor wipe. An arm without its shoulder plate moves slowly.
- The chest plate can be cut at any time, at three eighths of the strength while the giant stands and fully while it kneels or its wound lies bare. When you come near it, the giant lifts its head.

Once its chest plate is cracked, the fight turns. The giant roars, lays one hand over half of the plate and limps on with the other. The open half can always be cut, which is the slowest way. There are three ways to get the hand off. The first two also lay the whole wound bare for some seconds, in which the chest gives fully:

- **Cut the hand.** It is a ledge to land and cling on. With its plate gone it drops for good.
- **Trick it.** Stay on the hand and the other one comes to strike you. Leave in time and it strikes its own hand. The giant reels. Striking back takes you straight to the chest.
- **Draw the other hand over.** Work at the open half for a while and the other hand wipes over it, to lie there instead. The first half comes free: fly round and strike there.

With one good hand left, that hand draws back off the wound and wipes across the whole chest before it lies down again. With both hands bare it beats its chest with its head, the bell. Get off in time and it breaks its own armour. Whoever then clings to its back or its arms is left alone: it has nothing to reach them with. Falling to its knees, or the horn, takes the hand off the wound too. A hunt saved before this change still opens, but plays differently from the first wipe or the first cut at the chest on, and the game says which version it was saved with.

### The first hunt of a village

Built on January 2, 2027. Measured with a computer player that plays like somebody new: it reacts after half a second, misses a third of its hooks, mostly taps and learns the heavy blow and the wrench late (`tests/first-hunt.ts`). Under the usual rules it hardly ever wins. It loses to the clock and not to the blows, with cuts all over the giant that lead nowhere. So the very first hunt has milder rules, and only that one (`T.first`):

- Cuts anywhere on its legs count together. Once they have lost as much armour as two plates hold, the giant goes down.
- Each plate that cracks, comes loose or falls off makes it stand still for a moment.
- It puts up with whoever clings to it for 3.5 seconds and not 2.5.
- A heavy blow cuts 1.5 times as deep into cracked armour and 3 times as deep into loose armour.
- 110 metres before the town it roars, and walks slower from there on.

Standing still still loses, and so does one button. A saved hunt remembers which rules it had.

### How Breakpalm hears

Built on January 1, 2027, on the body of the first giant.

- It walks on its knuckles. Each hand reaches out with the opposite foot, comes down as a weak step and stays there while the body passes over it. Only a hand that struck can be run up.
- Every sound has a loudness and fades with distance and time. Running, dodging and striking are heard. Standing, climbing, and walking with Shift held are not. The company always splashes a little, so it is struck when nobody else makes a sound.
- It remembers the loudest noise and strikes at that spot, not at you. Gold rings close in on the spot while it remembers, and its head turns there. White rings still mean danger and grow.
- Running mostly draws a sweep. The horn always draws the whole hand, down on the place where it was blown.
- The hand that lies there can be ridden up. From it you hook the shoulder plate and cut it off.
- An arm without its shoulder plate cannot carry the giant back up: the next time that hand comes down, the giant falls and its chest plate gives fully. This makes the horn a second way to bring it down, beside the legs.
- Blows to its head leave it deaf for six seconds.

### Keelpicker's turning street

The second stretch inside Keelpicker is a square tube of house fronts that rolls like a barrel. Every nine seconds it turns a quarter, always the same way, so the wall on the left becomes the floor.

- Two seconds before it turns the giant groans and the windows of the coming wall light up. Run to that wall, or hook a lamp. The lamps hang on the axle and never turn.
- The old floor tips up. Who is still on it slides down, crashes into the gutter and loses 10 health. Defenders who crash lose their balance, so a turn is also the best moment to strike: hang from a lamp, and drop on them while they get up.
- A planted lance holds you until the ground is about 50 degrees steep, which shortens the slide.
- The street hangs on the spokes of the great wheel, which stands at its open end, held by a latch. Before each turn the latch lifts, the wheel trembles, and the screen says so.

### Hushbill's lung

The second stretch inside Hushbill breathes: eight seconds in, six seconds out.

- **In:** the floor is flat and the wind blows toward the far edge. It carries walkers along a little, and a planted lance stops that. It never pushes anybody over the edge who stands on their feet. Whoever is in the air goes faster. A defender thrown by the third strike is taken along, and over the edge if it is close.
- Fish fly with the wind. Hook one and it carries you above the fight. Let go to drop on somebody; before the edge the cable comes off by itself.
- **Out:** the folds in the floor glow for a second and a half, then rise into four walls of five and a half metres. They stop shots, hooks and people, so you fight whoever is in the same room. Stand on a fold, and it lifts you.
- The screen announces every breath, in and out.

### Breakpalm's salt terrace

Built on January 1, 2027, in plain shapes. It is the second stretch inside Breakpalm. The other giants keep the plain terrace until they get their own.

- The floor is white salt in tiles of about four metres. Each metre you run wears a tile down, so about two crossings break it. It shakes for 0.6 seconds and then drops. Walking softly with Shift does no harm, just as outside.
- The third strike throws a defender. On salt that is already cracked it falls through; on whole salt it only cracks it. So you can run a floor thin and then throw them on it.
- Defenders are light and never crack the salt by themselves, and they do not step into a hole. A hole between you and them is a shield.
- The salt grows back after 14 seconds, so the way on can never be lost. A fall costs health and leads back to the landing. The landing and the raised stones are rock and never break.

### How Keelpicker fights

Built on January 1, 2027, in plain shapes. Playing it changed the plan in a few places, marked below.

- It walks on two claws and drags the wheel behind it. Every few strides it digs both claws in and heaves backwards twice. The front of the wheel comes up and away from you, so a cable held there tears by itself. Hooked while it only walks, a plate tears far slower.
- Two plates gone and the wheel falls over. Then the plate over the hub gives. The hub is the wound and the way in. _Changed: the plan had no place for the wound. The hub sits low in the eye of the wheel and stays still while the wheel turns, so you can always find it._
- After each torn plate it curls up and rolls at whoever tore it. The lane lies gold on the sand and follows you, then turns white when it can no longer turn. That is the moment to run to the side.
- _Changed: it also rolls by itself now and then, always closer to the town._ Without that, waiting was safe. The roll after a torn plate can go anywhere, so you can lead it back out to sea.
- Piers stand in its way. It stops to eat one and wears the wood as a new plate, or mends a torn one. A roll you lead over a pier crushes it, and then there is nothing to eat.
- Your cable on one side of the wheel and three of the company's on the other jam it while it braces, and it falls without losing a plate. Hook a plate and call the company, or come with a friend: a person counts as three. _Changed from any two hooks: the company always has a few cables on it, so the wheel jammed by accident._
- _Changed: nobody rides a rolling wheel._ Whoever still hangs on after it has shaken itself once is thrown off by a roll.

### How Hushbill breathes

Built on January 1, 2027, in plain shapes. One breath of about fifteen seconds is the clock for everything.

1. **The reed in its throat whistles.** Be beside it and hook a shutter on its side.
2. **It breathes in, in three gulps.** Each gulp lifts its whole body, and a shutter held by a cable tears. Haul with the gulp. Whoever stands loose is dragged into its bill. Hold Shift to plant the lance, or hang on a cable.
3. **Silence.** It marks the spot of one person in gold. Let go and get off it.
4. **It stabs.** The bill sticks in the ground for a moment.
5. **It breathes out and walks three steps.** Use them to get back beside it.

- Two shutters gone and it runs out of breath: it falls, lays its head on the sand, and the reed on its chest gives. The reed is the wound and the way in.
- _Changed: the shutters sit on the ribs, not at the tail._ At the tail they would be above the legs, out of reach of a cable, and far from the stab, so there would be no reason to let go.
- _Changed: a shutter tears because the body rises, not because it closes._ A closing shutter moves a few metres, and a gulp lifts the giant by more than six. It also shows from far away what part of the breath it is.

## Moving on the cable

Asked for on January 1, 2027: hooking onto a giant should feel fast and agile. It is the same on all three giants, and under the buds inside them. The rules are in `src/sim/cable.ts` and `src/sim/world.ts`, the numbers in `T.swing`.

One button does everything, and what the hook bites decides what it is for.

| You hook           | Hold                                                                                                          | Tap            |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | -------------- |
| Stone, earth, wood | You hang and swing. Steer with the keys, Space takes you up, Shift lets you down                              | Straight to it |
| A green plate      | On Breakpalm you hang from it and Strike flies you in. Elsewhere you tear it: W eases the cable, S strains it | Straight to it |

- **Hands off means still.** After the first play test on January 1, 2027: "the manageability when I hang is not that great". Let go of the keys and you come to rest in one to two seconds, also out of a full swing, and then your height stays. You hang a few metres out from the stone, and sink only when you are far out to the side. _Not chosen: keeping the old pull toward the hook with the hands off. It was the reason nobody could stay anywhere._
- **A short press is a step, a long one a swing.** The first half second moves you about as fast as a walk. Held on, it becomes the free, fast swing, and steering against your movement brakes. Already fast, every key works at once.
- **Only you change your height.** Steering never changes the length of the cable. The one exception is the open wound: it draws you in.
- **You climb onto the stone only when you steer or reel into it.** With your hands off you hang against it.
- On a touch screen, Leap and Hold on become Up and Down while you hang, above and below the Hook. The thumb on Hook slides onto them without letting go.
- `tests/hang.test.ts` plays this with human hands: 0.25 to 0.3 seconds late, keys fully on or off, the aim a little off. The computer players never noticed, because they never have to stop anywhere.
- **Holding always does what the crosshair shows.** Gold is a plate, white is stone and swings, so a swing never starts by accident on a plate. _Not chosen: a second button for swinging. Two hooks to think about in full flight are one too many._
- **The swing is real.** Gravity speeds you up, the cable never gets longer, and a shorter cable turns faster. Low over the water you skim instead of crashing.
- **Let go and you keep your speed.** Hook again within 0.8 seconds and you get faster, the sooner the more. In fast flight the keys turn your path.
- **Arriving fast turns into a run** along the stone, also up a wall. Over an upper edge you vault, over any other edge you fly off. Space kicks off and keeps the run. Shift stops you.
- **The giant throws you.** The hook moves with the arm or the wheel it sits in, and jumping off adds up to 30 m/s of its speed.
- Above 54 m/s the air slows you down, and 74 m/s is the limit.
- A throw in the air also catches stone just beside the crosshair.
- Blind Breakpalm does not hear anyone who flies.
- `?bot=swing` circles the giant like this, to look at or to record.
- With reduced motion switched on in the system, the picture does not widen with speed and hardly shakes. In the fight with Breakpalm it does not shake at all.

## The title, the pause and the end of a hunt

Built on January 2, 2027. All three are one picture with a few words in its lower part: a title, at most one line, one gold line to go on, and "Town", "Hunter" and "Controls" below it. They must never look like a website.

- The title shows the giant of the next hunt, alive in the same scene. Where that giant is down already, it shows the town.
- Nobody moves before the hunt, so the title works out the pose of the company and of Breakpalm once. Smoke, water, lamps and fire move on. The sea draws its reflection 30 times a second there, and in every picture of a hunt.
- After a hunt it says what you bring home and how long it took. A lost hunt gives one short tip.
- A click anywhere beside the words goes on, except in the first second, when somebody may still be striking.

## The first minute

Built on January 2, 2027. Whoever comes for the first time starts in the hunt, in a plain coat and without a name. The village asks for both after that hunt. Whoever has hunted before starts straight in the hunt, and "Play the opening" behind "Controls" shows it again.

| Second   | What happens                                                                                                                                                                                                              | What the player can do                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 0 to 3   | Low tide at a wooden quay. The water draws back from the posts and Breakpalm rises out of the fog                                                                                                                         | Any key, click or touch skips the view. Enter skips to the camp |
| 3 to 6   | One hand comes down in the surf. The lens comes down behind the hunter, who already runs                                                                                                                                  | Run. The first key takes over the hunter                        |
| 5 to 10  | Nine small monsters come out of the water across the way. They fall in two or three blows, hurt nobody yet, and each leaves a log                                                                                         | Strike, quick or heavy. Run past a log to pick it up            |
| 10 to 14 | With five logs the camp builds itself ahead of the hunter, in 3 seconds: a fire, two lean-tos, a rack for blades, a mast with a bell. The company comes in from both sides                                                | Run to the fire                                                 |
| 12 to 17 | While the last logs still fall, three bigger small monsters come up out of the surf between the fire and Breakpalm and attack the camp                                                                                    | Defend it, in the light of the fire                             |
| 17 to 25 | The last of the three has fallen and the bell rings. Breakpalm begins to walk, and the nearest plate on a leg shines. Three more small ones cross the way, one after the other, and a fourth on the longer way after Skip | Run to the light, strike, aim, hook, cut, leap off              |
| The leap | Breakpalm strikes back. Its first blow comes from a hand, which is seen best. From here it is the hunt with all its rules                                                                                                 | Everything                                                      |

- It is the same hunt in the same world, with no film and nothing to load afterwards. The rules are in `src/sim/opening.ts`, the camp and the wood in `src/sim/camp.ts` and `src/render/camp.ts`, and the lens and the quay in `src/render/opening.ts`.
- The small monsters are stand-ins. How they move is in `src/sim/runts.ts` and how they look in `src/render/runts.ts`, so the real ones only replace those two.
- The camp is the first thing people own here, smaller and poorer than any village after it. It stands on the shore in every hunt for Breakpalm, and whoever knows the hunt sets out from it.
- The bell is the signal to set out. It rings when the three at the camp have fallen, 9 seconds after they came at the latest, or at once for whoever already hooks the giant. Until then Breakpalm wades on the spot, the company stands beside the camp, and nothing sends the player on.
- While small monsters are near, no line on the screen points anywhere else.
- The camp stands where Breakpalm walks. Its feet pass on both sides of the fire, and what they step on breaks and stays broken for that hunt: the mast, the rack, the lean-tos. The fire lies between the feet and burns on. This changes nothing in the fight.
- The camp is three draws in the picture: the wood, the flames, and the ground with the blades and the bell. Its shadow is one more when the lens is within 75 m. From farther than 110 m the flames are only a glow. Out of sight it costs nothing. The rest of the opening is made while the game loads, drawn only while it plays, and removed after it.
- A small one that gets between the lens and the hunter goes down into the surf until it is out of the way.
- "Hold left mouse" shows for 5 seconds at most. Nothing waits for a heavy blow.
- A lean-to or the rack between the lens and the hunter draws back for as long as it is in the way. The glow of the fire gets smaller near the lens, so it never covers the sky or the giant.
- The wood goes to the town as the goods of the first small kind, once, with the first hunt that ends, also a lost one.
- Nobody gets stuck. Whoever comes near with fewer than five logs finds that the company brings the rest: the camp begins 28 m ahead of them instead of 33 m, so that they see it go up. Whoever never comes finds it begun after 28 seconds. After 75 seconds the giant strikes back in any case.
- One short line at a time says what to do, and it goes once it is done.
- The hand on the view always wins. While the lens still flies it turns the picture at once and in full, the horizon stays level, and the first turn after the lens has left the quay ends the flight early.
- With reduced motion the lens starts behind the hunter and nothing shakes.
- Counting for the player numbers starts when the bell rings, so the opening is never counted as a short or lost hunt.
- `?opening` plays it. Links with a tool such as `?seed`, `?bot` or `?manual` leave it out.

## Rules of a hunt

1. The giant walks toward the town. If it arrives, the hunt is lost.
2. Its steps and blows send out rings on the ground. Dodge through a ring to avoid it. Where its flanks hang into the water they are walls: you are pushed along them, never through.
3. Fly to a plate on the cable, cling to it and cut it off. Each state of the armour asks for another move. On Keelpicker and Hushbill, for now, you hold the cable and the plate tears as the giant moves away; between its movements you haul, and a haul just as the cable pulls tight tears much more. A cable held too tight snaps.
4. What you cut off changes the fight. Two plates gone from one leg: it falls to its knees and its hands become ramps.
5. On its body, it strikes at you, stomps and wipes its hand over you. Each comes with a warning. Leap clear in time.
6. Get the chest plate off and go in.
7. Inside, the fallen giant lies still and the floor does not tilt. _Changed on January 2, 2027: the hall used to lean left and right, and nobody could see why._ Only two rooms move, each for a reason you can see and with a warning every time: Keelpicker's street turns with its great wheel, and Hushbill's lung breathes.
8. Each stretch ends at a closed bud. It opens when its guards are gone, and the hook carries you on.
9. The guardian still follows the old rule of the giants: hold its shoulder plates and let its own movement tear them off. Then it can be beaten, and it kneels.
10. At the heart: three cuts take it, laying down the lance spares it.
11. When you fall, you carry on as another fighter of the company. The company is your shared pool of lives.

## One company, filled by people or by the computer

Every fighter is the same kind of object with a slot for whoever controls it: a person here, a person online, or the computer. Nobody waits for a full lobby.

- A person who joins takes over a computer fighter. When they leave, the computer takes it back.
- One battle is one instance with a fixed number of fighters. When the people slots are full, the next person opens another instance of the same hunt.
- Instances share the same world: giants that fall in one can appear on the horizon in the others.
- The number of people per instance is set by measurement, not by promise: 4 first, then 16, then as far as it stays smooth.
- The main version is always playable from start to finish. Unfinished work stays on its own branch.
- The game rules run without graphics (`src/sim`), so the same code can run on a server.
- The entry always works alone and offline.

## From map to map

Direction given on January 1, 2027. Built for one person and for people online, with three giants. Keelpicker walks on map two in plain shapes. Hushbill walks on map three in plain shapes too. After the third there is a plain end: it says what you chose, and the town can begin again with all that it built.

1. A giant walks toward the town. The big fight is an event for everyone: online, people hunt it together; alone, the computer fills the company.
2. It falls, and its body stays on the map. Take the heart and the body is dead. Spare it and the giant lies down alive and lets people in: the same dungeons and portal, less of its own good, and it may help in the last battle.
3. The body holds small dungeons of a few minutes each, for one person or a small group. They give the goods that the town and the way onward need.
4. Everyone fills one shared goal. It grows with the number of people, so one person can fill it alone. Online, up to eight towns on the same map gather in one camp. Only people seen in the last ten minutes count, so nobody waits for someone who left, and what they gave stays.
5. Full, it opens a portal behind the falls. It stands there dark while it fills, and a pointer leads to it. _Changed: people used to search for it, and a first player did not know what to do after the fight._
6. The portal leads to another map with another, bigger giant.

One trip into the body is enough, however it went, alone or online. While you are inside, the company finds the rest, and when you come out you see it carried to the portal. What you carried out is yours, for the town, and you can go in again for more. _Changed: the portal cost 1,300 goods and a trip brought 4 to 170, so a first player had to repeat the same trip many times._ Who has the goods in the town can give them instead: 400 timber, 400 stone and 500 bronze for each person, a quarter more on each map. The rules are in `src/sim/round.ts`. The lands are listed there in `LANDS`. A finished town is saved as standing one land past the last, so a land added later is simply its next one.

### What the screen says after the fall

Somebody who knows none of the rules can answer three things at every moment: where am I, what do I do now, and where is it. A pointer shows the next target with its distance, also when it is behind you.

| Moment              | What to do now                                                                             | The pointer                  |
| ------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| The giant goes down | Watch. Its name, and "You go in through the wound. Find its heart, past the guards inside" |                              |
| Parts 1 and 2       | Beat the guards to open the way to the heart: N left                                       | Nearest guard                |
| The guards are gone | The way is open. Hook the glowing bud                                                      | Bud                          |
| Past the bud        | Go on toward the heart                                                                     | The next part                |
| The guardian        | Tear off its shoulder plates: N left. Then strike it until it gives up                     | Plate, guardian              |
| It gives up         | Go to the heart                                                                            | Heart                        |
| At the heart        | Take it or spare it: the two keys, no reasons and no rewards. What it brought comes after  |                              |
| On the shore        | Go into the body once. It holds the goods that open the portal                             | Way in                       |
| Out again           | The company brings the rest to the portal. Go there                                        | Portal                       |
| In the body         | Beat the guards, break loose what shines: N left. Then go up or leave                      | Guard, goods, then both ways |
| The portal is open  | Walk through it                                                                            | Portal                       |

Warnings never replace the goal. They stand in the line below it. A hook on a bud always carries you across, whether you tap or hold.

### The giants you spared

Built on January 1, 2027. The hunt for Hushbill is the last battle, and each giant you spared on the way answers your horn there once. They come one at a time, in the order you met them, and lie down again afterwards.

- **Breakpalm** wades in beside Hushbill and lifts its hand, which draws the next stab. The hand comes down on the bill and holds it for ten seconds. Hushbill heaves to get free, and every heave tears the shutter you hold. Nothing stabs or sucks at you in that time, and its hand and arm can be hooked.
- **Keelpicker** drags itself in from the sea, rolls across the shore and takes Hushbill off its legs. While it is down, the reed gives.
- They help, and you still have to win. The computer player wins 7 to 20 percent sooner with both, and takes about half the damage.
- A heart you took pays 150 bronze at once. A heart you left in place pays back here.
- `?map=2&friends=0,1` brings them for a look. The rules are in `src/sim/friend.ts`.

Nothing comes back to life. The same steps work alone and online, and the entry must work offline, so the version for one person comes first: one full round with the first giant, then maps two and three.

## The town

Asked for on January 1, 2027: an online part where you gather and build in a web page, and the buildings then stand in the game.

- The loop: create your hunter, hunt, bring home what you tore off, build, and go into the next hunt stronger.
- Every monster is a source of goods, and there are five: timber, stone, bronze, hide and lamp oil. `src/sim/monsters.ts` is the one list of who gives what.

| Source                   | Gives                               |
| ------------------------ | ----------------------------------- |
| Breakpalm                | 400 stone when it goes down         |
| Keelpicker               | 400 bronze when it goes down        |
| Hushbill                 | 400 lamp oil when it goes down      |
| First small kind         | 5 timber each, 40 in a hunt at most |
| Second small kind        | 5 hide each, 40 in a hunt at most   |
| Every plate of any giant | 30 bronze                           |
| A heart you take         | 150 bronze                          |
| A heart you leave        | 250 timber and 250 stone            |

- Only stand-ins for the first small kind are in the game, in the first minute. The second is not, so hide cannot be had yet. Nothing in the game names them before the real ones are there.
- Why 400: it pays the stone of the first portal, or the bronze of a forge up to its third level, and is worth about as much as the best plates and heart together (420).
- A trip into the body brings mostly the good of its giant: about three fifths, with one fifth lamp oil and one fifth of something else. Hushbill's body is four fifths lamp oil. A giant you spared keeps a quarter of its own good. _Changed on January 2, 2027: every body held the same timber, stone and bronze. The sum is the same as before._
- Timber and stone also come in by themselves, also while you are away.
- Hide and lamp oil buy nothing yet. Buildings, the hook and the portal ask for timber, stone and bronze only, at the same prices as before.
- The town remembers which giants fell for it, by id, and how much of each good it ever brought home. Spending takes nothing off that. `progressOf` in `src/sim/town.ts` turns it into 0 to 3 steps for each good, and the look of the village will follow those steps, never the number of a giant. What the town makes by itself counts too, but an unspent store ends below the first step.
- A town from before this gets both lists when it is read: the giants from its map and its won hunts, and the goods from all that is in it, with its won hunts once more as if every plate had come off. So no village starts poorer than what stands in it. When an older version has played on with a town in between, the next read makes up for the giants and goods it did not write down.
- Six buildings with five levels each. Sawmill, quarry and storehouse feed the town. The longhouse adds hunters to the reserve, the forge tears plates faster, and the bell tower lets you call the company sooner.
- Buildings stand on the shore that the giant walks toward. One finished during a hunt appears in it and helps at once.
- There is one hunter for now, with a name and four coat colours. The first hunt needs neither.
- `src/sim/town.ts` holds the rules. The browser, the tests and the server run the same file.

### What a hunter carries

Chosen on January 1, 2027, and changed on January 2.

- The hook is a tool of its own: one winch on the left hip, one cable, one small hook. The cable leaves the belt through a ring that runs around to the side the hook is on, and a hanging hunter swings from the hips. Both hands stay free.
- A hunter can carry two weapons. Today there is one, a pair of long curved stripping knives, as shipyard crews used to peel plates. The second place is empty. Against Keelpicker and Hushbill, where the cable still tears plates off, the knives stay sheathed at the belt.
- First only the hook gets better. It has three parts with three levels each: barbs (cuts in flight, dives and pulls tear more, and so do blows on the plate the hook last held), cable (tension rises more slowly) and reel (the hook flies farther).
- The levels belong to the hook, whatever weapon is in hand. Levels bought for the old hook-lance carry over. They are bought on the hunter page with timber, stone and bronze, and need a forge in the town. The forge itself helps everyone's hooks.
- Next: more weapons, such as a great sword forged from a giant's plate and the old lance with more moves, then armour. A weapon is data and a model. A full bag is possible later. `src/sim/gear.ts` holds what a hunter carries, and the save can grow.

### Offline and online

- The entry keeps the town in the browser and needs no server.
- `bun run online` starts the same game with a small server (`server/town.ts`, one SQLite file). The town then opens on any device with its secret link, and other towns on the shore are listed.
- The browser only sends wishes. Goods, building times and rewards are worked out on the server, and a hunt that ended faster than it can be played pays nothing. Of small monsters it sends how many of which kind fell. The server refuses more than come in one hunt, or more than blows can bring down in the time. Both limits come from the list of monsters and the weapons. Each refused hunt or trip is counted, and the server writes the counts to its log, one line a minute at most: the reason, the land and the number of plates, and nothing that tells one town or person apart (`server/refusals.ts`). It does not prove that a person played it.
- The server runs as one small container next to other services on a machine we already have, so it adds no cost. `.github/workflows/release.yml` puts a version there after all checks, and nothing else does. `/api/health` tells which one runs. Its data is one file on that machine. A version that cannot read every saved town does not go online.
- `deploy/backup.sh` copies all towns, the finished daily totals of the player numbers and the votes for the next giant to another computer once a day and keeps the last 14 copies of each there. They hold hunter names and which village voted for what, so they stay private: never in a repository, a log or a workflow. To restore one, stop the server, unpack the copy as `towns.sqlite` in its data folder, delete `towns.sqlite-wal` and `towns.sqlite-shm` there, and start it again. Keys keep working. Whatever happened after the copy is gone. Votes are restored the same way, as `votes.sqlite` with its own `-wal` and `-shm` files. Towns and votes are separate files, so one can go back without the other.
- A town opens with the key its browser keeps, or with its secret link. An update changes neither. Whoever clears the browser without having the link loses the way in, because there is no account to ask.

## Order of work

1. Outside fight with one giant, in plain shapes. Is it fun?
2. Inside the giant, its guardian, the heart and the choice.
3. One full round: the dead body, its small dungeons, the shared goal and the portal. Then maps two and three with their giants, and the ending.
4. Online company, once step 1 is fun. It needs a server, so its cost is decided first.
5. The final art replaces the plain shapes as each part proves itself.
