# Changelog

All notable changes to this userscript. The version is the `@version` in the
script's header; each version is tagged in Git as `vX.Y.Z`.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/).

## [0.9.0] - 2026-12-20

### Added

- Option *Own ships sweep first*: the simulated field is treated as an enemy
  field and swept by your own ships on the Minesweep mission before decay. In
  order of ship id, each ship within the field's radius + 5 ly (at its
  position before movement) sweeps beams × beam type² × 4 mines; the radius is
  computed again before the next ship. The option needs one fixed number of
  torpedoes, so the steps mode is locked while it is on. Swept circles are
  labeled *(swept)*; the list names the ships and the mines they sweep.

## [0.8.1] - 2026-12-10

### Fixed

- Leaving a game (End Turn or Exit) now hides the button and the panel. Before,
  they stayed on the account page with the game list
  ([Planets-Turn-Checker#2](https://github.com/derblondehans/Planets-Turn-Checker/issues/2)). This applies to all scripts of the
  shared button bar.

## [0.8.0] - 2026-12-04

### Changed

- Only one panel of the planets.nu userscripts (Minefields, MS calc, Check
  turn, Turn tasks) is open at a time: opening one closes the others. A pick on
  the map that is still armed is stopped.

## [0.7.0] - 2026-12-04

### Changed

- The Minefields button now sits in a button bar shared with the other planets.nu
  userscripts (Minefields, MS calc, Check turn, Turn tasks, in this order), so
  the buttons no longer overlap. The script still works on its own: if it
  starts first, it creates the bar itself. The panel opens above the button.

## [0.6.0] - 2026-11-29

### Added

- Star clusters and debris disks limit the fields, as the host does after
  laying mines: a field may not reach into a star cluster's core plus 10 ly,
  nor into a debris disk. Its radius becomes the distance to that border and
  its mines that radius squared. Such a circle is labeled *(star cluster)* or
  *(debris disk)*, it is the last one of the simulation, and the panel says
  where the field stops. A location inside a debris disk gives no simulation,
  because the host destroys a field there.

## [0.5.0] - 2026-11-29

### Added

- A checkbox *After decay* under the max field size. When it is ticked, each
  circle shows the field after the decay of the turn it was laid:
  round(mines × 0.95) − 1, or round(mines × 0.85) − 1 when the field touches
  a nebula. Such circles are labeled *(nebula)*, and the simulation list says
  *after decay*. Off by default.

## [0.4.0] - 2026-11-29

### Changed

- Circle labels show the radius, the mines in the field and the number and
  type of torpedoes, for example *83 ly, 7000 mines, 70 MK8*. Mark torpedoes
  are shortened to *MK* and their number; other torpedoes show the first word
  of their name.

## [0.3.0] - 2026-11-21

### Added

- A field next to *All circles in steps of 10 torpedoes* for the maximum
  number of torpedoes, 250 by default. The circles stop there even when the
  field has not reached its max size. A maximum that is not a multiple of 10
  gets its own last circle.
- A color choice above the *Draw* button: *Random* (the default) or one of 10
  colors.

### Changed

- *Random* picks a palette color that no simulation uses yet, so two
  simulations no longer get the same color after one was removed.

### Security

- Every value written into the panel's HTML is escaped, also the color and id
  of a simulation and the torpedo id.
- Simulations loaded from the browser's storage are checked first: entries
  without the expected shape are dropped, and a color that is not a hex color
  is replaced by a palette color.

## [0.2.0] - 2026-11-21

### Fixed

- Picking a location on the map no longer lets the game act on the same
  click. The game treats the mouse release as the click, so the release could
  select the planet or ship under the mouse. The script now catches the press,
  the release and the click.
- A pick also finishes when the mouse button is released outside the map.
- Picking a planet or ship at the map's edge on a sphere map uses the real
  object, not its wrap-around copy.
- The object under the mouse is now found at the clicked point, the way the
  game does it, instead of from the last mouse move.

### Changed

- All access to the planets.nu client goes through one place in the script
  (the game adapter).
- When a game opens, the script checks that the parts of the client it needs
  are there. If the client has changed, the panel names what is missing and
  the simulation turns itself off instead of drawing wrong circles.

## [0.1.2] - 2026-11-20

### Fixed

- On sphere maps, the wrap-around copies of minefields at the map's edge are
  no longer listed as extra fields to enlarge.

## [0.1.1] - 2026-11-20

First published version.

### Added

- Draws simulated minefield sizes on the planets.nu star map, without changing
  or sending any game data.
- Location by picking on the map, or by planet (id or name), ship id or
  coordinates.
- Lists the minefields that cover the location; enlarge one of them (the field
  the host would grow is preselected) or create a new field.
- Torpedo type from the game, a *Robots (4× mines)* checkbox (off by default)
  and a max field size preset from the race advantage *Lay Large Minefields*.
- All circles in steps of 10 torpedoes, or one circle for a given number.
- Simulations are kept per game in the browser and can be removed one by one
  or all at once.

[0.9.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.1.2...v0.2.0
[0.1.2]: https://github.com/derblondehans/Planets-minefield-simulation/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/derblondehans/Planets-minefield-simulation/releases/tag/v0.1.1
