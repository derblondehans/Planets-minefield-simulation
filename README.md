# Planets Minefield Simulation

A Tampermonkey userscript for [planets.nu](https://planets.nu/) that draws
simulated minefield sizes on the star map. It does not change, save or send
any game data.

Desktop interface only.

## Install

1. Install the Tampermonkey browser extension.
2. Open the Tampermonkey dashboard, create a new script and replace its content
   with `planets-minefield-simulation.user.js`, then save.
3. Open a game on planets.nu. A **Minefields** button appears at the bottom left
   of the map.

### Shared button bar

The planets.nu userscripts Minefields, MS calc, Check turn, Turn tasks and
Send Info share one button bar at the bottom left of the map, in this order.
Each script works on its own: whichever starts first creates the bar, the
others add their buttons to it. If you use several of them, update all of them to a version with
the bar (Minefields 0.7.0, MS calc 0.4.0, Check turn 0.4.0, Turn tasks 0.2.0 or
later). An older version still puts its button at a fixed position and may
cover another one.

Only one of their panels is open at a time: opening one closes the others
(from Minefields 0.8.0, MS calc 0.5.0, Check turn 0.5.0 and Turn tasks 0.3.0
on).

When you leave a game (End Turn or Exit), the buttons and panels are hidden
(from Minefields 0.8.1, MS calc 0.5.1, Check turn 0.6.1, Turn tasks 0.3.1 and
Send Info 0.1.1 on).

## Use

1. **Location**: click *Pick on map* and then click on the map (a planet or ship
   under the mouse is used exactly), or enter a planet (id or name), a ship (id)
   or coordinates (`x, y`) and press *Set*.
2. **Existing minefields**: if minefields cover the location, the panel lists
   them. Choose the field to enlarge, or *Create a new field*. The field the
   host would grow (your closest own normal field) is preselected. An enlarged
   field keeps its center.
3. **Torpedo type**: the torpedoes of the game, with their mines per torpedo.
   Tick *Robots (4× mines)* to simulate the Robot bonus; it is off by default
   and never set automatically. The *max field size* is preset from your race
   and can be changed. Tick *After decay* to see each field after the decay
   of the turn it is laid (5% of the mines, 15% when the field touches a
   nebula); such circles are labeled *(nebula)*. Tick *Own ships sweep
   first* to treat the simulated field as an enemy field that your ships on
   the Minesweep mission sweep before decay (see *Rules used*); this needs one
   fixed number of torpedoes, so the steps mode is locked while it is on.
4. **Torpedoes**: either *all circles in steps of 10 torpedoes* up to a
   maximum number of torpedoes (250 by default; the circles also stop at the
   max field size), or one circle for a given number of torpedoes.
5. **Color**: *Random* (the default) gives each simulation a palette color no
   other simulation uses yet; or choose one of the 10 colors yourself.
6. Press **Draw**. Circles are dashed and labeled with radius, mines and torpedoes (e.g. *83 ly, 7000 mines, 70 MK8*). Remove simulations one by one or all at
   once.

Simulations are kept per game in the browser's `localStorage`. A simulation
that enlarges a field uses that field's mine count at the moment it was drawn.

## Rules used

Taken from the planets.nu client (`nu.js`, `LayMinefield`, `minefieldRadius`):

- mines per torpedo = torpedo id² (Mark 1 = 1, Mark 8 = 100)
- Robots lay 4× the mines
- radius = floor(√mines), at most 150 ly
- max mines per field: 10000 (100 ly), or 22500 (150 ly) with the race
  advantage *Lay Large Minefields*
- laying inside an existing field adds the mines to that field

Then, as the host does it (`nu.js`, `TerrainReducesMinefields`):

- a field may not reach into a star cluster's core plus 10 ly, nor into a
  debris disk; its radius becomes the distance to that border (rounded up)
  and its mines that radius squared
- a field whose center lies inside a debris disk is destroyed

With *After decay*, from the planets.nu help
([Minefields](https://help.planets.nu/minefields),
[Nebulas](https://help.planets.nu/nebulas)):

- one turn of decay: mines = round(mines × 0.95) − 1
- in a nebula (the field's circle overlaps a nebula's circle):
  mines = round(mines × 0.85) − 1

With *Own ships sweep first* (host order: minesweep before movement and
before decay):

- the simulated field counts as an enemy field; own fields cannot be swept
- your ships on the Minesweep mission with beams sweep in order of ship id,
  from their position before movement
- a ship sweeps when it is within the field's radius + 5 ly; it removes
  beams × beam type² × 4 mines, and the radius is computed again before the
  next ship is checked
- fighter sweeping (Colonies) and starbases are not included

Not simulated: hidden mines, decay over more than one turn, `md*` friendly
codes.

## When planets.nu changes

The script uses internal parts of the planets.nu client, not a public API. All
of them are in one place in the script (the *game adapter*). When a game opens,
the script checks that they are all there. If the client has changed, the panel
says what is missing and the simulation turns itself off instead of drawing
wrong circles.

## Versions

The changes in each version are in [CHANGELOG.md](CHANGELOG.md). Every version
is tagged in Git as `vX.Y.Z`. To see which version you have installed, look at
`@version` in the script in the Tampermonkey dashboard.

To release a new version:

1. Raise `@version` in the script's header.
2. Add the version with its date and changes at the top of `CHANGELOG.md`, and
   its compare link at the bottom.
3. Commit, then tag the commit: `git tag -a vX.Y.Z -m "<the version's notes>"`.
4. Push the commit and the tag: `git push && git push origin vX.Y.Z`.

## More planets.nu userscripts

- [Planets Turn Checker](https://github.com/derblondehans/Planets-Turn-Checker):
  checks your turn for common manual mistakes before you end it.

## Support

Do you enjoy the Planets Minefield Simulation? I build and maintain it in my
spare time, for the fun of the game and for the Planets.nu community.

If it saves you time or makes your turns a little easier, I would be really
happy about your support on
[GitHub Sponsors](https://github.com/sponsors/derblondehans) ❤️

Every contribution, big or small, helps keep the project alive. And if you
cannot or do not want to give money, a star on GitHub or a few words of
feedback are just as welcome.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
