// ==UserScript==
// @name         planets.nu Minefield Simulation
// @namespace    planets-minefield-simulation
// @version      0.9.0
// @description  Draws simulated minefield sizes on the planets.nu star map. Nothing is sent to the game.
// @license      Apache-2.0
// @match        https://planets.nu/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

/*
 * Rules taken from the planets.nu client (nu.js, LayMinefield / minefieldRadius):
 *   mines per torpedo = torpedo id ^ 2 (tech level squared)
 *   Robots lay 4x the mines
 *   radius = floor(sqrt(units)), at most 150
 *   max units per field: 10000 (100 ly), 22500 (150 ly) with "Lay Large Minefields"
 *   laying inside an existing field adds the units to that field (at its center)
 * Option "Own ships sweep first" (host order: sweep before movement and decay):
 *   the simulated field is treated as an enemy field; own ships on Minesweep
 *   within radius + 5 ly sweep beams * beam type ^ 2 * 4 units, in order of id
 * The script only draws on the map. It never changes or saves game data.
 */
(function () {
    "use strict";

    const PLUGIN_NAME = "MinefieldSimulation";
    const STORAGE_PREFIX = "planets-minefield-simulation:";
    const ADV_LAY_LARGE_MINEFIELDS = 48;
    const COLORS = [
        { name: "Red", value: "#ff3b30" },
        { name: "Orange", value: "#ff9500" },
        { name: "Yellow", value: "#ffcc00" },
        { name: "Green", value: "#34c759" },
        { name: "Cyan", value: "#00e5ff" },
        { name: "Blue", value: "#3d8bff" },
        { name: "Purple", value: "#af52de" },
        { name: "Pink", value: "#ff5cf0" },
        { name: "Brown", value: "#b5835a" },
        { name: "White", value: "#ffffff" },
    ];
    const RANDOM_COLOR = "random";

    let simulations = [];
    let pick = "off"; // "off" | "armed" (waiting for a press) | "pressed" (waiting for the release)
    let pickPoint = null; // map point of the caught press
    let swallowClickUntil = 0; // catch the browser's click event shortly after a caught release
    let compatible = true; // false when the client lacks something the script needs
    let colorChoice = RANDOM_COLOR; // RANDOM_COLOR or a color value from COLORS
    let panel = null;
    let currentLocation = null; // { x, y, label }

    // ---------- game adapter ----------
    // The only place that touches the planets.nu client (vgap). All of it is
    // the client's internal code, not a public API, so a client update may
    // change it. missingFeatures() names what the script needs and no longer
    // finds; the script then turns itself off instead of failing silently.
    // On sphere maps the client adds wrap-around copies of objects with the
    // negative id of the original (vgap.sphereClone); the adapter always
    // returns the originals.

    const isFn = (f) => typeof f === "function";

    const REQUIRED_FEATURES = [
        ["vgap.registerPlugin", () => isFn(vgap.registerPlugin)],
        ["vgap.map.draw", () => isFn(vgap.map.draw)],
        ["vgap.map.screenX / screenY", () => isFn(vgap.map.screenX) && isFn(vgap.map.screenY)],
        ["vgap.map.mapX / mapY", () => isFn(vgap.map.mapX) && isFn(vgap.map.mapY)],
        ["vgap.map.zoom", () => typeof vgap.map.zoom === "number"],
        ["vgap.map.ctx", () => !!vgap.map.ctx && isFn(vgap.map.ctx.arc)],
        ["vgap.map.canvas", () => vgap.map.canvas instanceof HTMLCanvasElement],
        ["vgap.minefields", () => Array.isArray(vgap.minefields)],
        ["vgap.torpedos", () => Array.isArray(vgap.torpedos)],
        ["vgap.planets", () => Array.isArray(vgap.planets)],
        ["vgap.getPlanet / getShip", () => isFn(vgap.getPlanet) && isFn(vgap.getShip)],
    ];

    const game = {
        // The client script has loaded and plugins can be registered.
        loaded() {
            return typeof vgap !== "undefined" && !!vgap && isFn(vgap.registerPlugin);
        },

        // A game is open and its map exists.
        ready() {
            return game.loaded() && !!vgap.map && !!vgap.map.ctx && !!vgap.player && vgap.player.id > 0;
        },

        missingFeatures() {
            return REQUIRED_FEATURES.filter(([, test]) => {
                try {
                    return !test();
                } catch (e) {
                    return true;
                }
            }).map(([name]) => name);
        },

        gameId() {
            return vgap.game && vgap.game.id ? vgap.game.id : null;
        },

        playerId() {
            return vgap.player.id;
        },

        registerPlugin(hooks, name) {
            vgap.registerPlugin(hooks, name);
        },

        redraw() {
            vgap.map.draw();
        },

        context() {
            return vgap.map.ctx;
        },

        zoom() {
            return vgap.map.zoom;
        },

        // Map coordinates (ly) to canvas pixels.
        toScreen(x, y) {
            return { x: vgap.map.screenX(x), y: vgap.map.screenY(y) };
        },

        // Mouse position to map coordinates, the way the client does it (map.showInfo).
        toMap(clientX, clientY) {
            return { x: Math.round(vgap.map.mapX(clientX)), y: Math.round(vgap.map.mapY(clientY)) };
        },

        isMapCanvas(target) {
            return target === vgap.map.canvas;
        },

        // The planet or ship the client would pick at this map point, or null.
        objectAt(x, y) {
            let hit = null;
            try {
                hit = isFn(vgap.map.checkForHit) ? vgap.map.checkForHit(x, y) : vgap.map.over;
            } catch (e) {
                hit = vgap.map.over;
            }
            if (!hit) return null;
            if (hit.isPlanet) return game.planet(Math.abs(hit.id));
            if (hit.hullid) return game.ship(Math.abs(hit.id));
            return null;
        },

        planet(id) {
            const p = vgap.getPlanet(id);
            return p ? { kind: "planet", id: p.id, name: p.name, x: p.x, y: p.y } : null;
        },

        planetByName(name) {
            const wanted = name.toLowerCase();
            const p = vgap.planets.find((pl) => pl.id > 0 && pl.name && pl.name.toLowerCase() === wanted);
            return p ? game.planet(p.id) : null;
        },

        ship(id) {
            const s = vgap.getShip(id);
            return s ? { kind: "ship", id: s.id, name: s.name, x: s.x, y: s.y } : null;
        },

        // Real minefields only: no sphere copies, no empty fields.
        minefields() {
            return vgap.minefields
                .filter((mf) => mf.id > 0 && mf.units > 0)
                .map((mf) => ({ id: mf.id, ownerid: mf.ownerid, x: mf.x, y: mf.y, units: mf.units, radius: mf.radius, isweb: !!mf.isweb }));
        },

        minefield(id) {
            return game.minefields().find((mf) => mf.id === id) || null;
        },

        torpedoes() {
            return vgap.torpedos.map((t) => ({ id: t.id, name: t.name })).sort((a, b) => a.id - b.id);
        },

        playerLabel(ownerId) {
            if (ownerId === vgap.player.id) return "you";
            const player = isFn(vgap.getPlayer) ? vgap.getPlayer(ownerId) : null;
            if (!player) return "player " + ownerId;
            const race = isFn(vgap.getRace) ? vgap.getRace(player.raceid) : null;
            return (race && race.shortname ? race.shortname : "player") + " (" + ownerId + ")";
        },

        hasLargeMinefields() {
            try {
                return isFn(vgap.advActive) && !!vgap.advActive(ADV_LAY_LARGE_MINEFIELDS);
            } catch (e) {
                return false;
            }
        },

        // Nebulas of the map; empty when the client has none or has changed.
        nebulas() {
            if (!Array.isArray(vgap.nebulas)) return [];
            return vgap.nebulas
                .filter((n) => n && typeof n.x === "number" && typeof n.y === "number" && typeof n.radius === "number")
                .map((n) => ({ x: n.x, y: n.y, radius: n.radius }));
        },

        // Star clusters with the radius of their core; empty when missing.
        starClusters() {
            if (!Array.isArray(vgap.stars)) return [];
            return vgap.stars
                .filter((st) => st && typeof st.x === "number" && typeof st.y === "number" && typeof st.radius === "number")
                .map((st) => ({ x: st.x, y: st.y, radius: st.radius, name: String(st.name ?? "") }));
        },

        // Debris disks: planets with debrisdisk > 1, which is the disk's radius.
        debrisDisks() {
            return vgap.planets
                .filter((pl) => pl && pl.id > 0 && pl.debrisdisk > 1)
                .map((pl) => ({ x: pl.x, y: pl.y, radius: pl.debrisdisk, name: String(pl.name ?? "") }));
        },

        // The player's own ships on the Minesweep mission (1) that carry
        // beams, at their position before movement, sorted by id. Empty when
        // the client has no ship list.
        sweepers() {
            if (!Array.isArray(vgap.myships)) return [];
            return vgap.myships
                .filter((s) => s && s.id > 0 && s.mission === 1 && s.beams > 0 && s.beamid > 0)
                .map((s) => ({ id: s.id, x: s.x, y: s.y, beams: s.beams, beamid: s.beamid }))
                .sort((a, b) => a.id - b.id);
        },

        distance(x1, y1, x2, y2) {
            if (isFn(vgap.getSphereDistance)) return vgap.getSphereDistance(x1, y1, x2, y2);
            return Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2));
        },
    };

    // ---------- helpers ----------

    function storageKey() {
        return STORAGE_PREFIX + (game.gameId() || "unknown");
    }

    // Stored data is not trusted: it may come from an older version or have
    // been changed by hand. Keeps only simulations with the expected shape and
    // returns them as fresh objects; a color that is not a hex color is
    // replaced by a palette color.
    function cleanSimulation(sim, index) {
        const isNum = (v) => typeof v === "number" && Number.isFinite(v);
        if (!sim || typeof sim !== "object") return null;
        if (!isNum(sim.id) || !isNum(sim.x) || !isNum(sim.y)) return null;
        if (!Array.isArray(sim.circles) || sim.circles.length === 0) return null;
        const circles = [];
        for (const c of sim.circles) {
            if (!c || !isNum(c.torps) || !isNum(c.units) || !isNum(c.radius)) return null;
            circles.push({
                torps: c.torps, units: c.units, radius: c.radius, capped: c.capped === true, nebula: c.nebula === true,
                blockedBy: c.blockedBy === "star" || c.blockedBy === "debris" ? c.blockedBy : null,
                swept: isNum(c.swept) ? c.swept : 0,
                sweptBy: Array.isArray(c.sweptBy) ? c.sweptBy.filter(isNum) : [],
            });
        }
        return {
            id: sim.id,
            x: sim.x,
            y: sim.y,
            color: typeof sim.color === "string" && /^#[0-9a-f]{6}$/i.test(sim.color)
                ? sim.color : COLORS[index % COLORS.length].value,
            label: String(sim.label ?? "Point"),
            torpName: String(sim.torpName ?? "Torpedo"),
            unitsPerTorp: isNum(sim.unitsPerTorp) ? sim.unitsPerTorp : 0,
            baseUnits: isNum(sim.baseUnits) ? sim.baseUnits : 0,
            baseFieldId: isNum(sim.baseFieldId) ? sim.baseFieldId : null,
            decay: sim.decay === true,
            sweep: sim.sweep === true,
            circles,
        };
    }

    function loadSimulations() {
        let stored = [];
        try {
            const raw = localStorage.getItem(storageKey());
            stored = raw ? JSON.parse(raw) : [];
        } catch (e) {
            stored = [];
        }
        simulations = Array.isArray(stored) ? stored.map(cleanSimulation).filter(Boolean) : [];
    }

    function saveSimulations() {
        try {
            localStorage.setItem(storageKey(), JSON.stringify(simulations));
        } catch (e) {
            // Storage may be blocked; the simulations then last only for this page.
        }
    }

    function minefieldRadius(units) {
        return Math.min(150, Math.floor(Math.sqrt(units)));
    }

    function defaultMaxUnits() {
        return game.hasLargeMinefields() ? 22500 : 10000;
    }

    function objectLabel(obj) {
        return (obj.kind === "planet" ? "Planet " : "Ship ") + obj.id + " " + obj.name;
    }

    // Short torpedo name for circle labels: "Mark 8 Photon" -> "MK8",
    // other names keep their first word ("Gamma Bomb" -> "Gamma").
    function shortTorpName(name) {
        const mark = /Mark\s*(\d+)/i.exec(name);
        if (mark) return "MK" + mark[1];
        return String(name).trim().split(/\s+/)[0] || "T";
    }

    function escapeHtml(text) {
        return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    // Existing minefields that cover the point, and the one the host would grow:
    // the closest own field of the same kind that covers the point.
    function fieldsAt(x, y) {
        const fields = game.minefields()
            .map((mf) => ({ mf, dist: game.distance(x, y, mf.x, mf.y) }))
            .filter((f) => f.dist <= f.mf.radius);
        let hostChoice = null;
        for (const f of fields) {
            if (f.mf.ownerid === game.playerId() && !f.mf.isweb && (!hostChoice || f.dist < hostChoice.dist))
                hostChoice = f;
        }
        return { fields, hostChoice: hostChoice ? hostChoice.mf : null };
    }

    // ---------- simulation ----------

    // One turn of decay (planets.nu help, Minefields): normal
    // round(units * 0.95) - 1, in a nebula round(units * 0.85) - 1.
    function decayedUnits(units, inNebula) {
        return Math.max(0, Math.round(units * (inNebula ? 0.85 : 0.95)) - 1);
    }

    // Terrain after laying (nu.js, TerrainReducesMinefields): a field may not
    // reach into a star cluster's core plus 10 ly, nor into a debris disk.
    // Where it would, its radius becomes the distance to that border (rounded
    // up) and its mines that radius squared. A field whose center lies inside
    // a debris disk is destroyed. Returns the mines and what limited them.
    function terrainLimit(x, y, units, terrain) {
        let radius = minefieldRadius(units);
        let blockedBy = null;
        for (const st of terrain.stars) {
            const dist = game.distance(x, y, st.x, st.y);
            if (dist < st.radius + 10 + radius) {
                radius = Math.max(0, Math.ceil(dist) - st.radius - 10);
                units = radius * radius;
                blockedBy = "star";
            }
        }
        for (const dd of terrain.debris) {
            const dist = game.distance(x, y, dd.x, dd.y);
            if (dist < dd.radius) {
                radius = 0;
                units = 0;
                blockedBy = "debris";
            } else if (dist < dd.radius + radius) {
                radius = Math.max(0, Math.ceil(dist) - dd.radius);
                units = radius * radius;
                blockedBy = "debris";
            }
        }
        return { units, blockedBy };
    }

    // A field touches a nebula when the two circles overlap.
    function touchesNebula(x, y, radius, nebulas) {
        return nebulas.some((n) => game.distance(x, y, n.x, n.y) < radius + n.radius);
    }

    // Mines one ship sweeps per turn from a normal minefield:
    // beams x beam type squared x 4 (planets.nu help / Host rule).
    function sweepRate(ship) {
        return ship.beams * ship.beamid * ship.beamid * 4;
    }

    // Own ships on the Minesweep mission sweep the simulated field, which is
    // assumed to be an enemy field. Ships sweep before movement, so their
    // current position counts. In order of id, each ship within the field's
    // radius + 5 ly sweeps its rate; the radius is computed again from the
    // remaining mines before the next ship is checked.
    function sweepField(x, y, units, sweepers) {
        const sweptBy = [];
        let swept = 0;
        for (const ship of sweepers) {
            if (units <= 0) break;
            if (game.distance(x, y, ship.x, ship.y) > minefieldRadius(units) + 5) continue;
            const removed = Math.min(units, sweepRate(ship));
            units -= removed;
            swept += removed;
            sweptBy.push(ship.id);
        }
        return { units, swept, sweptBy };
    }

    // Order of the host: lay the mines (up to the max field size), cut the
    // field back at star clusters and debris disks, sweep with own ships
    // (option), then decay. With decay, each circle shows the field after the
    // decay of the turn it was laid: 5%, or 15% when the field touches a
    // nebula. Once terrain limits the field, more torpedoes no longer change
    // it, so the circles stop there.
    function buildCircles(x, y, baseUnits, unitsPerTorp, maxUnits, torpCounts, decay, sweep) {
        const cap = Math.max(maxUnits, baseUnits);
        const terrain = { stars: game.starClusters(), debris: game.debrisDisks() };
        const nebulas = decay ? game.nebulas() : [];
        const sweepers = sweep ? game.sweepers() : [];
        const circles = [];
        for (const torps of torpCounts) {
            const wanted = baseUnits + torps * unitsPerTorp;
            const limited = terrainLimit(x, y, Math.min(cap, wanted), terrain);
            let units = limited.units;
            let swept = 0;
            let sweptBy = [];
            if (sweep && units > 0) {
                const result = sweepField(x, y, units, sweepers);
                units = result.units;
                swept = result.swept;
                sweptBy = result.sweptBy;
            }
            let nebula = false;
            if (decay && units > 0) {
                nebula = touchesNebula(x, y, minefieldRadius(units), nebulas);
                units = decayedUnits(units, nebula);
            }
            circles.push({ torps, units, radius: minefieldRadius(units), capped: wanted > cap, nebula, blockedBy: limited.blockedBy, swept, sweptBy });
            if (wanted >= cap || limited.blockedBy) break;
        }
        return circles;
    }

    // Torpedo counts in steps of 10, up to maxTorps or until the field reaches
    // its max size. A maxTorps that is not a multiple of 10 is the last step.
    function stepCounts(baseUnits, unitsPerTorp, maxUnits, maxTorps) {
        const counts = [];
        const cap = Math.max(maxUnits, baseUnits);
        for (let step = 10; step < maxTorps + 10; step += 10) {
            const torps = Math.min(step, maxTorps);
            counts.push(torps);
            if (baseUnits + torps * unitsPerTorp >= cap) break;
        }
        return counts;
    }

    // The chosen color, or a random palette color that no simulation uses yet
    // (any palette color once all are in use).
    function nextColor() {
        if (colorChoice !== RANDOM_COLOR) return colorChoice;
        const used = new Set(simulations.map((s) => s.color));
        const unused = COLORS.filter((c) => !used.has(c.value));
        const pool = unused.length ? unused : COLORS;
        return pool[Math.floor(Math.random() * pool.length)].value;
    }

    function createSimulation() {
        const msg = panel.querySelector("#mfs-message");
        msg.textContent = "";
        if (!currentLocation) {
            msg.textContent = "Choose a location first.";
            return;
        }
        const torpId = parseInt(panel.querySelector("#mfs-torp").value, 10);
        const robots = panel.querySelector("#mfs-robots").checked;
        const maxUnits = parseInt(panel.querySelector("#mfs-max").value, 10);
        const mode = panel.querySelector("input[name=mfs-mode]:checked").value;
        const unitsPerTorp = torpId * torpId * (robots ? 4 : 1);
        const decay = panel.querySelector("#mfs-decay").checked;
        const sweep = panel.querySelector("#mfs-sweep").checked;

        let base = null;
        const choice = panel.querySelector("input[name=mfs-field]:checked");
        if (choice && choice.value !== "new")
            base = game.minefield(parseInt(choice.value, 10));

        const baseUnits = base ? base.units : 0;
        const x = base ? base.x : currentLocation.x;
        const y = base ? base.y : currentLocation.y;

        let counts;
        if (mode === "steps" && !sweep) {
            const maxTorps = parseInt(panel.querySelector("#mfs-steps-max").value, 10);
            if (!(maxTorps > 0)) {
                msg.textContent = "Enter a maximum number of torpedoes above 0.";
                return;
            }
            counts = stepCounts(baseUnits, unitsPerTorp, maxUnits, maxTorps);
        } else {
            const torps = parseInt(panel.querySelector("#mfs-count").value, 10);
            if (!(torps > 0)) {
                msg.textContent = "Enter a torpedo count above 0.";
                return;
            }
            counts = [torps];
        }

        const circles = buildCircles(x, y, baseUnits, unitsPerTorp, maxUnits, counts, decay, sweep);
        const last = circles[circles.length - 1];
        if (last.blockedBy === "debris" && last.units === 0) {
            msg.textContent = "This location is inside a debris disk. A minefield laid here is destroyed.";
            return;
        }
        if (sweep && last.units === 0 && last.swept > 0) {
            msg.textContent = "No mines remain: your ships sweep " + last.swept + " mines (ships " + last.sweptBy.join(", ") + ").";
            return;
        }
        if (last.blockedBy)
            msg.textContent = "The field stops growing at " + last.radius + " ly: it would reach into a " +
                (last.blockedBy === "star" ? "star cluster's core plus 10 ly." : "debris disk.");
        if (sweep && last.swept === 0)
            msg.textContent = (msg.textContent ? msg.textContent + " " : "") + "No own ship on Minesweep is in range of this field.";

        const torp = game.torpedoes().find((t) => t.id === torpId);
        simulations.push({
            id: Date.now(),
            x,
            y,
            color: nextColor(),
            label: currentLocation.label,
            torpName: torp ? torp.name : "Torpedo " + torpId,
            unitsPerTorp,
            baseUnits,
            baseFieldId: base ? base.id : null,
            decay,
            sweep,
            circles,
        });
        saveSimulations();
        renderList();
        redraw();
    }

    // ---------- drawing ----------

    function redraw() {
        if (compatible && game.ready()) game.redraw();
    }

    function drawSimulations() {
        if (!compatible || !game.ready() || simulations.length === 0) return;
        const ctx = game.context();
        const zoom = game.zoom();
        ctx.save();
        ctx.font = "11px Arial, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        for (const sim of simulations) {
            const { x: sx, y: sy } = game.toScreen(sim.x, sim.y);
            ctx.strokeStyle = sim.color;
            ctx.fillStyle = sim.color;

            // center mark
            ctx.setLineDash([]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(sx - 4, sy);
            ctx.lineTo(sx + 4, sy);
            ctx.moveTo(sx, sy - 4);
            ctx.lineTo(sx, sy + 4);
            ctx.stroke();

            ctx.setLineDash([5, 4]);
            for (const c of sim.circles) {
                const r = c.radius * zoom;
                if (r < 1) continue;
                ctx.beginPath();
                ctx.arc(sx, sy, r, 0, Math.PI * 2, false);
                ctx.stroke();
                if (r > 12)
                    ctx.fillText(c.radius + " ly, " + c.units + " mines, " + c.torps + " " + shortTorpName(sim.torpName) +
                        (c.capped ? " (max)" : "") + (c.swept > 0 ? " (swept)" : "") + (c.nebula ? " (nebula)" : "") +
                        (c.blockedBy === "star" ? " (star cluster)" : c.blockedBy === "debris" ? " (debris disk)" : ""),
                        sx, sy - r - 1);
            }
        }
        ctx.restore();
    }

    // ---------- location ----------

    function setLocation(x, y, label) {
        currentLocation = { x: Math.round(x), y: Math.round(y), label };
        panel.querySelector("#mfs-location").textContent = label + " (" + currentLocation.x + ", " + currentLocation.y + ")";
        renderFieldChoice();
    }

    function renderFieldChoice() {
        const box = panel.querySelector("#mfs-fields");
        if (!currentLocation) {
            box.innerHTML = "";
            return;
        }
        const { fields, hostChoice } = fieldsAt(currentLocation.x, currentLocation.y);
        if (fields.length === 0) {
            box.innerHTML = "<div class='mfs-hint'>No minefield at this location: a new field is simulated.</div>";
            return;
        }
        let html = "<div class='mfs-label'>Minefields at this location — enlarge one or create a new one:</div>";
        for (const f of fields) {
            const mf = f.mf;
            const checked = hostChoice && hostChoice.id === mf.id ? " checked" : "";
            html += "<label class='mfs-row'><input type='radio' name='mfs-field' value='" + escapeHtml(mf.id) + "'" + checked + ">" +
                "Field #" + escapeHtml(mf.id) + " of " + escapeHtml(game.playerLabel(mf.ownerid)) + (mf.isweb ? ", web" : "") +
                ": " + escapeHtml(mf.units) + " mines, " + escapeHtml(mf.radius) + " ly" +
                (hostChoice && hostChoice.id === mf.id ? " <i>(the host would grow this one)</i>" : "") + "</label>";
        }
        html += "<label class='mfs-row'><input type='radio' name='mfs-field' value='new'" + (hostChoice ? "" : " checked") + ">Create a new field</label>";
        box.innerHTML = html;
    }

    function locationFromInputs() {
        const msg = panel.querySelector("#mfs-message");
        msg.textContent = "";
        const kind = panel.querySelector("#mfs-loc-kind").value;
        const value = panel.querySelector("#mfs-loc-value").value.trim();
        if (kind === "planet") {
            const id = parseInt(value, 10);
            const planet = !isNaN(id) && String(id) === value ? game.planet(id) : game.planetByName(value);
            if (!planet) return (msg.textContent = "Planet not found.");
            setLocation(planet.x, planet.y, objectLabel(planet));
        } else if (kind === "ship") {
            const ship = game.ship(parseInt(value, 10));
            if (!ship) return (msg.textContent = "Ship not found.");
            setLocation(ship.x, ship.y, objectLabel(ship));
        } else {
            const parts = value.split(/[\s,;]+/).map((v) => parseInt(v, 10));
            if (parts.length !== 2 || parts.some(isNaN)) return (msg.textContent = "Enter coordinates as x, y.");
            setLocation(parts[0], parts[1], "Point");
        }
    }

    function setPickButton(active) {
        const button = panel.querySelector("#mfs-pick");
        button.textContent = active ? "Click on the map…" : "Pick on map";
        button.classList.toggle("mfs-active", active);
    }

    function startPick() {
        pick = "armed";
        setPickButton(true);
    }

    // A press already caught stays caught until its release (see onMapMouse).
    function stopPick() {
        if (pick === "armed") pick = "off";
        setPickButton(false);
    }

    function swallow(event) {
        event.stopPropagation();
        event.preventDefault();
    }

    // Takes one whole click on the map away from the game. The client treats a
    // mouseup near its mousedown as a click on the map (map.mouseup calls
    // map.click), so the press, the release and the browser's click event are
    // all caught before the game's handlers on the canvas see them; otherwise
    // the game would select the object under the mouse or start panning.
    function onMapMouse(event) {
        if (event.type === "mousedown") swallowClickUntil = 0;
        if (event.type === "click" && Date.now() < swallowClickUntil && !panel.contains(event.target)) {
            swallowClickUntil = 0;
            swallow(event);
            return;
        }
        if (pick === "off" || !compatible || !game.ready()) return;

        if (pick === "pressed") {
            // The release may happen outside the canvas; finish the pick anyway.
            if (event.type !== "mouseup") return;
            swallow(event);
            pick = "off";
            swallowClickUntil = Date.now() + 500;
            finishPick();
            return;
        }

        // pick === "armed"
        if (!game.isMapCanvas(event.target)) return;
        swallow(event);
        if (event.type === "mousedown" && event.button === 0) {
            pickPoint = game.toMap(event.clientX, event.clientY);
            pick = "pressed";
        }
    }

    function finishPick() {
        setPickButton(false);
        const obj = game.objectAt(pickPoint.x, pickPoint.y);
        if (obj) setLocation(obj.x, obj.y, objectLabel(obj));
        else setLocation(pickPoint.x, pickPoint.y, "Point");
    }

    // ---------- panel ----------

    function renderList() {
        const list = panel.querySelector("#mfs-list");
        if (simulations.length === 0) {
            list.innerHTML = "<div class='mfs-hint'>No simulations yet.</div>";
            return;
        }
        list.innerHTML = simulations.map((sim) => {
            const last = sim.circles[sim.circles.length - 1];
            const what = sim.circles.length > 1
                ? sim.circles.length + " circles up to " + last.torps + "T / " + last.radius + " ly"
                : last.torps + "T → " + last.units + " mines, " + last.radius + " ly";
            const base = (sim.baseFieldId !== null ? ", adds to field #" + sim.baseFieldId : "") +
                (sim.sweep ? (last.swept > 0 ? ", swept " + last.swept + " by ships " + last.sweptBy.join(", ") : ", no sweeper in range") : "") +
                (sim.decay ? ", after decay" : "") +
                (last.blockedBy === "star" ? ", stopped by a star cluster" : last.blockedBy === "debris" ? ", stopped by a debris disk" : "");
            return "<div class='mfs-item'><span class='mfs-swatch' style='background:" + escapeHtml(sim.color) + "'></span>" +
                "<span>" + escapeHtml(sim.label) + ", " + escapeHtml(sim.torpName) + escapeHtml(base) + ": " + escapeHtml(what) + "</span>" +
                "<button data-remove='" + escapeHtml(sim.id) + "' title='Remove'>✕</button></div>";
        }).join("");
    }

    function fillTorpedoes() {
        const select = panel.querySelector("#mfs-torp");
        const previous = select.value;
        const list = game.torpedoes();
        select.innerHTML = list.map((t) => "<option value='" + escapeHtml(t.id) + "'>" + escapeHtml(t.name) + " (" + escapeHtml(t.id * t.id) + " mines/torp)</option>").join("");
        if (previous && list.some((t) => String(t.id) === previous)) select.value = previous;
        else if (list.length) select.value = String(list[list.length - 1].id);
    }

    // Turns the script off, with a notice in the panel, when the client lacks
    // something it needs (see the game adapter).
    function checkCompatibility() {
        const missing = game.missingFeatures();
        compatible = missing.length === 0;
        const notice = panel.querySelector("#mfs-compat");
        notice.style.display = compatible ? "none" : "block";
        notice.textContent = compatible ? "" :
            "The planets.nu client has changed: " + missing.join(", ") + " not found. The simulation is turned off until the script is updated.";
        for (const id of ["#mfs-pick", "#mfs-loc-set", "#mfs-draw"])
            panel.querySelector(id).disabled = !compatible;
        if (!compatible) {
            stopPick();
            console.warn("[" + PLUGIN_NAME + "] missing in the planets.nu client:", missing);
        }
        return compatible;
    }

    function resetForGame() {
        if (!checkCompatibility()) return;
        loadSimulations();
        fillTorpedoes();
        panel.querySelector("#mfs-max").value = String(defaultMaxUnits());
        currentLocation = null;
        panel.querySelector("#mfs-location").textContent = "none";
        renderFieldChoice();
        renderList();
    }

    // ---------- shared button bar ----------
    // The planets.nu userscripts Minefields, MS calc, Check turn, Turn tasks
    // and Send Info share one button bar at the bottom left of the map. Each
    // script carries this same code and works on its own: the first script
    // that starts creates the bar, the others add their button to it. The
    // buttons are sorted by their order number, whichever script starts first:
    // Minefields 10, MS calc 20, Check turn 30, Turn tasks 40, Send Info 50.
    // Change this block only in all five scripts at once, so it stays the same.

    const BUTTON_BAR_ID = "planets-addon-bar";

    function addToButtonBar(button, order) {
        let bar = document.getElementById(BUTTON_BAR_ID);
        if (!bar) {
            bar = document.createElement("div");
            bar.id = BUTTON_BAR_ID;
            // pointer-events: the gaps between the buttons do not block the map
            bar.style.cssText = "position: fixed; left: 10px; bottom: 10px; z-index: 10001; display: flex; gap: 8px; " +
                "align-items: flex-end; pointer-events: none;";
            document.body.appendChild(bar);
        }
        button.setAttribute("data-order", String(order));
        button.style.pointerEvents = "auto";
        const next = Array.from(bar.children).find((b) => Number(b.getAttribute("data-order")) > order);
        bar.insertBefore(button, next || null);
    }

    // Only one panel of these scripts is open at a time. A script that opens
    // its panel sends this event; the other scripts close their own panels.
    const PANEL_OPEN_EVENT = "planets-addon-panel-open";

    // Call before a panel opens: places it above its button and tells the
    // other scripts to close their panels.
    function prepareOpenPanel(panelElement, button) {
        if (!panelElement) return;
        if (button) {
            const rect = button.getBoundingClientRect();
            if (rect.width > 0) panelElement.style.left = Math.max(0, Math.round(rect.left)) + "px";
        }
        document.dispatchEvent(new CustomEvent(PANEL_OPEN_EVENT, { detail: { id: panelElement.id } }));
    }

    // Calls close() when another script's panel opens while this one is open.
    function closeWhenOtherPanelOpens(panelElement, close) {
        document.addEventListener(PANEL_OPEN_EVENT, (e) => {
            if (e.detail && e.detail.id !== panelElement.id && panelElement.style.display === "block") close();
        });
    }

    // The client has no plugin hook for leaving a game (End Turn or Exit): it
    // removes the game and shows the account page. The first script wraps
    // vgap.continueExiting once and sends this event; each script then hides
    // its own button and panel.
    const GAME_EXIT_EVENT = "planets-addon-game-exit";

    // Calls callback() when the player leaves the game.
    function onGameExit(callback) {
        document.addEventListener(GAME_EXIT_EVENT, callback);
        if (typeof vgap === "undefined" || !vgap || typeof vgap.continueExiting !== "function") return;
        if (vgap.continueExiting.planetsAddonWrapped) return;
        const original = vgap.continueExiting;
        const wrapped = function (...args) {
            try {
                return original.apply(this, args);
            } finally {
                document.dispatchEvent(new CustomEvent(GAME_EXIT_EVENT));
            }
        };
        wrapped.planetsAddonWrapped = true;
        vgap.continueExiting = wrapped;
    }

    function createPanel() {
        const style = document.createElement("style");
        style.textContent = `
#mfs-toggle { padding: 6px 10px; background: #1d2533; color: #ffcc00;
  border: 1px solid #ffcc00; border-radius: 4px; font: 12px Arial, sans-serif; cursor: pointer; }
#mfs-panel { position: fixed; left: 10px; bottom: 46px; z-index: 10001; width: 340px; max-height: 70vh; overflow-y: auto;
  background: rgba(20, 26, 36, 0.95); color: #ddd; border: 1px solid #556; border-radius: 6px; padding: 10px;
  font: 12px Arial, sans-serif; display: none; }
#mfs-panel h3 { margin: 0 0 8px; font-size: 14px; color: #ffcc00; }
#mfs-panel .mfs-section { margin-bottom: 10px; }
#mfs-panel .mfs-label { color: #aab; margin-bottom: 3px; }
#mfs-panel .mfs-row { display: block; margin: 2px 0; cursor: pointer; }
#mfs-panel .mfs-hint { color: #889; font-style: italic; }
#mfs-panel input[type=text], #mfs-panel input[type=number], #mfs-panel select { background: #0e131b; color: #eee;
  border: 1px solid #556; border-radius: 3px; padding: 2px 4px; font: 12px Arial, sans-serif; }
#mfs-panel button { background: #2a3445; color: #eee; border: 1px solid #667; border-radius: 3px; padding: 3px 8px; cursor: pointer; font: 12px Arial, sans-serif; }
#mfs-panel button:hover { background: #3a465c; }
#mfs-panel button.mfs-active { background: #ffcc00; color: #000; }
#mfs-panel .mfs-item { display: flex; align-items: center; gap: 6px; margin: 3px 0; }
#mfs-panel .mfs-item span:nth-child(2) { flex: 1; }
#mfs-panel .mfs-item button { padding: 0 5px; }
#mfs-panel .mfs-swatch { width: 10px; height: 10px; border-radius: 50%; flex: none; }
#mfs-panel button:disabled { opacity: 0.4; cursor: default; }
#mfs-panel .mfs-colors { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
#mfs-panel button.mfs-color { width: 18px; height: 18px; padding: 0; border: 2px solid transparent; border-radius: 50%; }
#mfs-panel button.mfs-color-random { width: auto; border-radius: 9px; padding: 0 6px; line-height: 14px; }
#mfs-panel button.mfs-color.mfs-selected { border-color: #fff; box-shadow: 0 0 0 1px #000; }
#mfs-message { color: #ff7b7b; min-height: 14px; }
#mfs-compat { display: none; color: #ff7b7b; border: 1px solid #ff7b7b; border-radius: 3px; padding: 4px; margin-bottom: 8px; }
`;
        document.head.appendChild(style);

        const toggle = document.createElement("button");
        toggle.id = "mfs-toggle";
        toggle.textContent = "Minefields";
        toggle.style.display = "none";
        addToButtonBar(toggle, 10);

        panel = document.createElement("div");
        panel.id = "mfs-panel";
        panel.innerHTML = `
<h3>Minefield simulation</h3>
<div id="mfs-compat"></div>
<div class="mfs-section">
  <div class="mfs-label">Location: <b id="mfs-location">none</b></div>
  <button id="mfs-pick">Pick on map</button>
  <div style="margin-top:4px">
    <select id="mfs-loc-kind">
      <option value="planet">Planet (id or name)</option>
      <option value="ship">Ship (id)</option>
      <option value="coords">Coordinates (x, y)</option>
    </select>
    <input type="text" id="mfs-loc-value" style="width:90px">
    <button id="mfs-loc-set">Set</button>
  </div>
  <div id="mfs-fields" style="margin-top:6px"></div>
</div>
<div class="mfs-section">
  <div class="mfs-label">Torpedo type</div>
  <select id="mfs-torp" style="width:100%"></select>
  <label class="mfs-row"><input type="checkbox" id="mfs-robots"> Robots (4× mines)</label>
  <label class="mfs-row">Max field size:
    <select id="mfs-max">
      <option value="10000">10000 mines (100 ly)</option>
      <option value="22500">22500 mines (150 ly, Lay Large Minefields)</option>
    </select>
  </label>
  <label class="mfs-row"><input type="checkbox" id="mfs-decay"> After decay (5% of the mines, 15% in a nebula)</label>
  <label class="mfs-row" title="Treats the simulated field as an enemy field. Own ships on Minesweep sweep it before decay, in order of id, from their position before movement, within its radius + 5 ly."><input type="checkbox" id="mfs-sweep"> Own ships sweep first (enemy field, Minesweep mission)</label>
</div>
<div class="mfs-section">
  <div class="mfs-label">Torpedoes</div>
  <label class="mfs-row"><input type="radio" name="mfs-mode" value="steps" checked> All circles in steps of 10 torpedoes, up to
    <input type="number" id="mfs-steps-max" min="1" value="250" style="width:60px"></label>
  <label class="mfs-row"><input type="radio" name="mfs-mode" value="manual"> Number of torpedoes:
    <input type="number" id="mfs-count" min="1" value="50" style="width:70px"></label>
</div>
<div class="mfs-section">
  <div class="mfs-label">Color</div>
  <div id="mfs-colors" class="mfs-colors">
    <button type="button" class="mfs-color mfs-color-random mfs-selected" data-color="${RANDOM_COLOR}" title="Random color">Random</button>
    ${COLORS.map((c) => `<button type="button" class="mfs-color" data-color="${c.value}" title="${c.name}" style="background:${c.value}"></button>`).join("")}
  </div>
</div>
<div class="mfs-section">
  <button id="mfs-draw">Draw</button>
  <button id="mfs-clear">Remove all</button>
  <div id="mfs-message"></div>
</div>
<div class="mfs-section">
  <div class="mfs-label">Simulations</div>
  <div id="mfs-list"></div>
</div>`;
        document.body.appendChild(panel);
        closeWhenOtherPanelOpens(panel, () => {
            panel.style.display = "none";
            stopPick();
        });

        // Keep the game's keyboard shortcuts away from the panel's inputs.
        for (const type of ["keydown", "keyup", "keypress"])
            panel.addEventListener(type, (e) => e.stopPropagation());

        toggle.addEventListener("click", () => {
            const open = panel.style.display !== "block";
            if (open) prepareOpenPanel(panel, toggle);
            panel.style.display = open ? "block" : "none";
            if (open && compatible && game.ready()) {
                fillTorpedoes();
                renderFieldChoice();
            }
            if (!open) stopPick();
        });
        panel.querySelector("#mfs-pick").addEventListener("click", () => (pick === "armed" ? stopPick() : startPick()));
        panel.querySelector("#mfs-loc-set").addEventListener("click", locationFromInputs);
        panel.querySelector("#mfs-loc-value").addEventListener("keydown", (e) => {
            if (e.key === "Enter") locationFromInputs();
        });
        panel.querySelector("#mfs-steps-max").addEventListener("focus", () => {
            panel.querySelector("input[name=mfs-mode][value=steps]").checked = true;
        });
        panel.querySelector("#mfs-count").addEventListener("focus", () => {
            panel.querySelector("input[name=mfs-mode][value=manual]").checked = true;
        });
        // Sweeping needs one fixed torpedo count: the steps mode is locked.
        panel.querySelector("#mfs-sweep").addEventListener("change", (e) => {
            const sweep = e.target.checked;
            const stepsRadio = panel.querySelector("input[name=mfs-mode][value=steps]");
            if (sweep) panel.querySelector("input[name=mfs-mode][value=manual]").checked = true;
            stepsRadio.disabled = sweep;
            panel.querySelector("#mfs-steps-max").disabled = sweep;
        });
        panel.querySelector("#mfs-colors").addEventListener("click", (e) => {
            const button = e.target.closest && e.target.closest("button[data-color]");
            if (!button) return;
            colorChoice = button.getAttribute("data-color");
            for (const b of panel.querySelectorAll("#mfs-colors button"))
                b.classList.toggle("mfs-selected", b === button);
        });
        panel.querySelector("#mfs-draw").addEventListener("click", createSimulation);
        panel.querySelector("#mfs-clear").addEventListener("click", () => {
            simulations = [];
            saveSimulations();
            renderList();
            redraw();
        });
        panel.querySelector("#mfs-list").addEventListener("click", (e) => {
            const id = e.target.getAttribute && e.target.getAttribute("data-remove");
            if (!id) return;
            simulations = simulations.filter((s) => String(s.id) !== id);
            saveSimulations();
            renderList();
            redraw();
        });

        for (const type of ["mousedown", "mouseup", "click"])
            document.addEventListener(type, onMapMouse, true);

        return toggle;
    }

    // ---------- start ----------

    function init() {
        if (!game.loaded()) {
            setTimeout(init, 500);
            return;
        }
        const toggle = createPanel();
        let loadedGame = null;

        const onGameShown = () => {
            if (!game.ready()) return;
            toggle.style.display = "block";
            const gameId = game.gameId();
            if (gameId !== loadedGame) {
                loadedGame = gameId;
                resetForGame();
            }
        };

        // On the dashboard and after leaving the game
        const hideAddon = () => {
            toggle.style.display = "none";
            panel.style.display = "none";
            stopPick();
        };

        game.registerPlugin({
            processload: onGameShown,
            loadmap: onGameShown,
            showmap: onGameShown,
            draw: drawSimulations,
            showdashboard: hideAddon,
        }, PLUGIN_NAME);
        onGameExit(hideAddon);

        // The script may start after a game is already open.
        onGameShown();
    }

    init();
})();
