/*
 * calcul.js — Physics of the fluid-simulation sandbox: equal balls placed on
 * a grid with a random placement noise (uniform offset in [−η ; η] on each
 * axis, so no two balls start exactly aligned), under uniform gravity, around
 * a rectangular container that can be moved, resized, rotated and opened (lid
 * removed). The container walls are two-sided line segments. Fixed time step,
 * semi-implicit Euler integration, ball-ball and ball-wall collisions with one
 * coefficient of restitution e (applied to the relative normal velocity),
 * resolved by passes repeated until the corrections converge (neighbours
 * found through a grid of cells, so many passes stay cheap). The contact
 * normal of two overlapping balls is tilted by a random angle that grows with
 * the overlap (random direction when the centres coincide), so a squeezed row
 * buckles and a ball pops out instead of staying stuck inside its neighbours. A shrinking wall is
 * blocked when the balls inside can no longer make room for it: either the
 * capacity bound is reached (Oler's inequality on the rectangle of admissible
 * centres, area A and perimeter P, with the hexagonal density replaced by the
 * random close packing of equal discs, N ≤ φ_J A / (π r²) + P / (4r) + 1,
 * φ_J = 0.82), or the pile is jammed: chains of touching balls link the floor
 * to the lid and the left wall to the right wall, so no ball has anywhere left
 * to go. The container can also be swung like a bucket on a rope: its centre
 * moves on a circle of radius R = L + h/2 around the hand, bottom outward, and
 * its angle θ (from the downward vertical) follows a pendulum driven by the
 * hand, θ'' = −(g/R) sin(θ) + u: gentle swings of growing amplitude, then full
 * turns with ω² R = β g at the top (β ≥ 1: the balls stay in), then damped
 * back to rest hanging. The hand only acts while the bucket is below the
 * horizontal, so the rope stays taut (ω² R + g cos(θ) ≥ 0) and nothing spills. World frame: x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    const MINIMUM_PASSES = 10;
    const MAXIMUM_PASSES = 100;
    const CONVERGENCE_TOLERANCE = 0.02;
    const NEIGHBOUR_REFRESH_PASSES = 10;
    const RANDOM_CLOSE_PACKING = 0.82;
    const CONTACT_NOISE_ANGLE = 20 * Math.PI / 180;
    const CONTACT_TOLERANCE = 0.05;
    const SWING_AMPLITUDE = 60 * Math.PI / 180;
    const REST_AMPLITUDE = 0.5 * Math.PI / 180;
    const PUMP_GAIN = 20;
    const SWING_HAND_ACCELERATION = 0.3;
    const HAND_ACCELERATION = 1.3;
    const BRAKE_DAMPING_RATIO = 1;
    const SWING_SUBSTEPS = 10;

    /* createInitialState: ball at rest at the given position */
    function createInitialState(initial_x, initial_y) {
        return { x: initial_x, y: initial_y, velocity_x: 0, velocity_y: 0 };
    }

    /* createGrid: balls at rest on a grid of the given column count, centred on (center_x, center_y), gap = distance between neighbouring surfaces */
    function createGrid(ball_count, column_count, gap, radius, center_x, center_y) {
        const columns = Math.min(column_count, ball_count);
        const rows = Math.ceil(ball_count / columns);
        const pitch = 2 * radius + gap;
        const first_x = center_x - (columns - 1) * pitch / 2;
        const first_y = center_y + (rows - 1) * pitch / 2;
        const balls = [];
        for (let i = 0; i < ball_count; i++) {
            balls.push(createInitialState(first_x + (i % columns) * pitch, first_y - Math.floor(i / columns) * pitch));
        }
        return balls;
    }

    /* placementNoise: uniform random offset in [−amplitude ; amplitude] */
    function placementNoise(amplitude, random) {
        return amplitude * (2 * random() - 1);
    }

    /*
     * containerCapacity: largest number of balls of radius r that can fit without overlap in a width × height container.
     * The centres lie in the rectangle (width − 2r) × (height − 2r) of area A and perimeter P, at mutual distance ≥ 2r;
     * Oler's inequality (unit distance: N ≤ (2/√3) A + P/2 + 1), scaled by 2r, gives N ≤ φ_hex A / (π r²) + P / (4r) + 1
     * with φ_hex = π / (2√3); a disordered pile jams earlier, so φ_hex is replaced by the random close packing φ_J.
     */
    function containerCapacity(width, height, radius) {
        const free_width = width - 2 * radius;
        const free_height = height - 2 * radius;
        if (free_width < 0 || free_height < 0) {
            return 0;
        }
        return Math.floor(RANDOM_CLOSE_PACKING * free_width * free_height / (Math.PI * radius * radius) + (free_width + free_height) / (2 * radius) + 1);
    }

    /* countBallsInside: number of balls whose centre lies inside the container (centre, width, height, angle) */
    function countBallsInside(balls, container) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        let count = 0;
        for (const ball of balls) {
            const delta_x = ball.x - container.center_x;
            const delta_y = ball.y - container.center_y;
            if (Math.abs(delta_x * cos + delta_y * sin) <= container.width / 2 && Math.abs(-delta_x * sin + delta_y * cos) <= container.height / 2) {
                count++;
            }
        }
        return count;
    }

    /*
     * admissibleFraction: largest fraction f ∈ [0 ; 1] of the size change from container_from to container_to that keeps the
     * balls inside able to fit; a size change is refused only when it lowers the capacity below the number of balls inside
     * (bisection on f, the size varying linearly with f).
     */
    function admissibleFraction(balls, container_from, container_to, radius) {
        const ball_count = countBallsInside(balls, container_from);
        const capacity_from = containerCapacity(container_from.width, container_from.height, radius);
        const isAdmissible = (fraction) => {
            const capacity = containerCapacity(
                container_from.width + (container_to.width - container_from.width) * fraction,
                container_from.height + (container_to.height - container_from.height) * fraction,
                radius
            );
            return capacity >= ball_count || capacity >= capacity_from;
        };
        if (isAdmissible(1)) {
            return 1;
        }
        let admissible = 0;
        let refused = 1;
        for (let i = 0; i < 40; i++) {
            const middle = (admissible + refused) / 2;
            if (isAdmissible(middle)) {
                admissible = middle;
            } else {
                refused = middle;
            }
        }
        return admissible;
    }

    /* containerWalls: wall segments of a container (centre, width, height, angle counter-clockwise in rad); the top wall (lid) is left out when open */
    function containerWalls(container, is_open) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const corner = (local_x, local_y) => ({
            x: container.center_x + local_x * cos - local_y * sin,
            y: container.center_y + local_x * sin + local_y * cos
        });
        const half_width = container.width / 2;
        const half_height = container.height / 2;
        const bottom_left = corner(-half_width, -half_height);
        const bottom_right = corner(half_width, -half_height);
        const top_right = corner(half_width, half_height);
        const top_left = corner(-half_width, half_height);
        const segment = (start, end) => ({ start_x: start.x, start_y: start.y, end_x: end.x, end_y: end.y });
        const walls = [segment(bottom_left, bottom_right), segment(bottom_right, top_right)];
        if (!is_open) {
            walls.push(segment(top_right, top_left));
        }
        walls.push(segment(top_left, bottom_left));
        return walls;
    }

    /* integrateBall: v(t+dt) = v(t) + g dt, then x(t+dt) = x(t) + v(t+dt) dt */
    function integrateBall(ball, gravity, time_step) {
        const velocity_y = ball.velocity_y - gravity * time_step;
        return {
            x: ball.x + ball.velocity_x * time_step,
            y: ball.y + velocity_y * time_step,
            velocity_x: ball.velocity_x,
            velocity_y
        };
    }

    /*
     * resolveWall: keep the ball at distance ≥ r from one wall segment, on the side where it was at the previous step.
     * Face contact: normal of the wall line, side given by the previous ball position against the previous wall line.
     * End contact: normal from the segment end to the ball centre.
     * The wall point velocity is the displacement of the same material point (same segment parameter) over the duration;
     * the relative normal velocity (v − v_wall)·n becomes −e times itself when the ball moves into the wall.
     */
    function resolveWall(ball, previous_x, previous_y, wall, previous_wall, duration, radius, restitution) {
        const edge_x = wall.end_x - wall.start_x;
        const edge_y = wall.end_y - wall.start_y;
        const length_squared = edge_x * edge_x + edge_y * edge_y;
        const parameter = Math.min(1, Math.max(0, ((ball.x - wall.start_x) * edge_x + (ball.y - wall.start_y) * edge_y) / length_squared));
        const closest_x = wall.start_x + parameter * edge_x;
        const closest_y = wall.start_y + parameter * edge_y;
        let normal_x;
        let normal_y;
        let penetration;

        if (parameter > 0 && parameter < 1) {
            const length = Math.sqrt(length_squared);
            const previous_edge_x = previous_wall.end_x - previous_wall.start_x;
            const previous_edge_y = previous_wall.end_y - previous_wall.start_y;
            const previous_side = (previous_x - previous_wall.start_x) * -previous_edge_y + (previous_y - previous_wall.start_y) * previous_edge_x >= 0 ? 1 : -1;
            normal_x = previous_side * -edge_y / length;
            normal_y = previous_side * edge_x / length;
            const signed_distance = (ball.x - closest_x) * normal_x + (ball.y - closest_y) * normal_y;
            if (signed_distance >= radius) {
                return ball;
            }
            penetration = radius - signed_distance;
        } else {
            const distance = Math.hypot(ball.x - closest_x, ball.y - closest_y);
            if (distance >= radius || distance === 0) {
                return ball;
            }
            normal_x = (ball.x - closest_x) / distance;
            normal_y = (ball.y - closest_y) / distance;
            penetration = radius - distance;
        }

        const previous_closest_x = previous_wall.start_x + parameter * (previous_wall.end_x - previous_wall.start_x);
        const previous_closest_y = previous_wall.start_y + parameter * (previous_wall.end_y - previous_wall.start_y);
        const wall_velocity_x = (closest_x - previous_closest_x) / duration;
        const wall_velocity_y = (closest_y - previous_closest_y) / duration;
        const relative_normal_velocity = (ball.velocity_x - wall_velocity_x) * normal_x + (ball.velocity_y - wall_velocity_y) * normal_y;
        const velocity_change = relative_normal_velocity < 0 ? -(1 + restitution) * relative_normal_velocity : 0;

        return {
            x: ball.x + penetration * normal_x,
            y: ball.y + penetration * normal_y,
            velocity_x: ball.velocity_x + velocity_change * normal_x,
            velocity_y: ball.velocity_y + velocity_change * normal_y
        };
    }

    /* resolveWalls: apply every wall to one ball (walls and previous_walls list the same segments in the same order) */
    function resolveWalls(ball, previous_x, previous_y, walls, previous_walls, duration, radius, restitution) {
        let resolved = ball;
        for (let i = 0; i < walls.length; i++) {
            resolved = resolveWall(resolved, previous_x, previous_y, walls[i], previous_walls[i], duration, radius, restitution);
        }
        return resolved;
    }

    /*
     * separateBallPair: move two overlapping equal balls apart by their overlap δ = 2r − d, half each, along the contact normal,
     * and return that unit normal (from first to second), or null when they do not overlap. The line of centres is tilted by a
     * random angle in [−α ; α], α = CONTACT_NOISE_ANGLE × min(1, δ / r): negligible for resting contacts, large when balls are
     * squeezed into each other; the direction is fully random when the centres coincide.
     */
    function separateBallPair(first, second, radius, random) {
        const delta_x = second.x - first.x;
        const delta_y = second.y - first.y;
        const contact_distance = 2 * radius;
        const distance_squared = delta_x * delta_x + delta_y * delta_y;
        if (distance_squared >= contact_distance * contact_distance) {
            return null;
        }
        const distance = Math.sqrt(distance_squared);
        const overlap = contact_distance - distance;
        let normal_x;
        let normal_y;
        if (distance > 0) {
            const tilt = CONTACT_NOISE_ANGLE * Math.min(1, overlap / radius) * (2 * random() - 1);
            const tilted_x = (delta_x - tilt * delta_y) / distance;
            const tilted_y = (delta_y + tilt * delta_x) / distance;
            const tilted_length = Math.sqrt(tilted_x * tilted_x + tilted_y * tilted_y);
            normal_x = tilted_x / tilted_length;
            normal_y = tilted_y / tilted_length;
        } else {
            const angle = 2 * Math.PI * random();
            normal_x = Math.cos(angle);
            normal_y = Math.sin(angle);
        }
        first.x -= overlap / 2 * normal_x;
        first.y -= overlap / 2 * normal_y;
        second.x += overlap / 2 * normal_x;
        second.y += overlap / 2 * normal_y;
        return { normal_x, normal_y, overlap };
    }

    /* resolveBallPair: separate two overlapping equal balls and, if they approach, exchange the impulse giving a relative normal velocity of −e times the incoming one; return the overlap that was corrected (0 if none) */
    function resolveBallPair(first, second, radius, restitution, random) {
        const normal = separateBallPair(first, second, radius, random);
        if (!normal) {
            return 0;
        }
        const { normal_x, normal_y } = normal;
        const relative_normal_velocity = (second.velocity_x - first.velocity_x) * normal_x + (second.velocity_y - first.velocity_y) * normal_y;
        if (relative_normal_velocity < 0) {
            const impulse = -(1 + restitution) * relative_normal_velocity / 2;
            first.velocity_x -= impulse * normal_x;
            first.velocity_y -= impulse * normal_y;
            second.velocity_x += impulse * normal_x;
            second.velocity_y += impulse * normal_y;
        }
        return normal.overlap;
    }

    /* neighbourPairs: index pairs [i, j] of balls closer than reach, found through a grid of square cells of side reach */
    function neighbourPairs(balls, reach) {
        const cells = new Map();
        const cellKey = (cell_x, cell_y) => cell_x * 1000003 + cell_y;
        balls.forEach((ball, i) => {
            const key = cellKey(Math.floor(ball.x / reach), Math.floor(ball.y / reach));
            if (!cells.has(key)) {
                cells.set(key, []);
            }
            cells.get(key).push(i);
        });
        const pairs = [];
        balls.forEach((ball, i) => {
            const cell_x = Math.floor(ball.x / reach);
            const cell_y = Math.floor(ball.y / reach);
            for (let offset_x = -1; offset_x <= 1; offset_x++) {
                for (let offset_y = -1; offset_y <= 1; offset_y++) {
                    const cell = cells.get(cellKey(cell_x + offset_x, cell_y + offset_y));
                    if (!cell) {
                        continue;
                    }
                    for (const j of cell) {
                        const delta_x = balls[j].x - ball.x;
                        const delta_y = balls[j].y - ball.y;
                        if (j > i && delta_x * delta_x + delta_y * delta_y < reach * reach) {
                            pairs.push([i, j]);
                        }
                    }
                }
            }
        });
        return pairs;
    }

    /*
     * resolveContacts: alternate ball-ball and wall resolution on next_balls (balls = positions at the start of the step) while
     * the walls go from walls_before to walls_after over duration; passes are repeated (at least MINIMUM_PASSES, at most
     * MAXIMUM_PASSES) until no correction of a pass exceeds CONVERGENCE_TOLERANCE × r. The candidate pairs (closer than 3r)
     * are refreshed every NEIGHBOUR_REFRESH_PASSES passes. random() ∈ [0 ; 1) draws the tilt of the contact normals.
     */
    function resolveContacts(next_balls, balls, parameters, walls_before, walls_after, duration, random) {
        const { radius, restitution } = parameters;
        let resolved_balls = next_balls;
        let pairs = [];
        for (let pass = 0; pass < MAXIMUM_PASSES; pass++) {
            if (pass % NEIGHBOUR_REFRESH_PASSES === 0) {
                pairs = neighbourPairs(resolved_balls, 3 * radius);
            }
            let largest_correction = 0;
            for (const [i, j] of pairs) {
                largest_correction = Math.max(largest_correction, resolveBallPair(resolved_balls[i], resolved_balls[j], radius, restitution, random));
            }
            resolved_balls = resolved_balls.map((ball, i) => {
                const resolved = resolveWalls(ball, balls[i].x, balls[i].y, walls_after, walls_before, duration, radius, restitution);
                largest_correction = Math.max(largest_correction, Math.hypot(resolved.x - ball.x, resolved.y - ball.y));
                return resolved;
            });
            if (pass + 1 >= MINIMUM_PASSES && largest_correction <= CONVERGENCE_TOLERANCE * radius) {
                break;
            }
        }
        return resolved_balls;
    }

    /* stepSimulation: one fixed time step while the walls go from walls_before to walls_after — integrate every ball, then resolve the contacts */
    function stepSimulation(balls, parameters, walls_before, walls_after, random = Math.random) {
        const next_balls = balls.map((ball) => integrateBall(ball, parameters.gravity, parameters.time_step));
        return resolveContacts(next_balls, balls, parameters, walls_before, walls_after, parameters.time_step, random);
    }

    /* relaxPositions: paused simulation — resolve the contacts while the walls go from walls_before to walls_after, without time passing (no gravity, walls without velocity) */
    function relaxPositions(balls, parameters, walls_before, walls_after, random = Math.random) {
        return resolveContacts(balls.map((ball) => ({ ...ball })), balls, parameters, walls_before, walls_after, Infinity, random);
    }

    /*
     * isJammed: whether the balls inside the container form chains of touching balls (gap ≤ CONTACT_TOLERANCE × r) linking the
     * bottom wall to the top wall (lid) and the left wall to the right wall; never jammed when the lid is open.
     * Breadth-first search on the contact network, in the container frame.
     */
    function isJammed(balls, container, is_open, radius) {
        if (is_open) {
            return false;
        }
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const half_width = container.width / 2;
        const half_height = container.height / 2;
        const wall_reach = radius * (1 + CONTACT_TOLERANCE);
        const ball_reach = 2 * radius * (1 + CONTACT_TOLERANCE);
        const inside = [];
        for (const ball of balls) {
            const delta_x = ball.x - container.center_x;
            const delta_y = ball.y - container.center_y;
            const local_x = delta_x * cos + delta_y * sin;
            const local_y = -delta_x * sin + delta_y * cos;
            if (Math.abs(local_x) <= half_width && Math.abs(local_y) <= half_height) {
                inside.push({ x: local_x, y: local_y });
            }
        }
        const isLinked = (touchesStart, touchesEnd) => {
            const visited = inside.map(touchesStart);
            const queue = inside.map((ball, i) => i).filter((i) => visited[i]);
            while (queue.length > 0) {
                const i = queue.shift();
                if (touchesEnd(inside[i])) {
                    return true;
                }
                for (let j = 0; j < inside.length; j++) {
                    if (!visited[j] && Math.hypot(inside[j].x - inside[i].x, inside[j].y - inside[i].y) <= ball_reach) {
                        visited[j] = true;
                        queue.push(j);
                    }
                }
            }
            return false;
        };
        return isLinked((ball) => ball.y - wall_reach <= -half_height, (ball) => ball.y + wall_reach >= half_height)
            && isLinked((ball) => ball.x - wall_reach <= -half_width, (ball) => ball.x + wall_reach >= half_width);
    }

    /* mixContainer: container state a fraction of the way from one state to another */
    function mixContainer(from, to, fraction) {
        const mix = (key) => from[key] + (to[key] - from[key]) * fraction;
        return { center_x: mix("center_x"), center_y: mix("center_y"), width: mix("width"), height: mix("height"), angle: mix("angle") };
    }

    /*
     * changeContainer: move the container from container_from toward container_to as far as the balls allow.
     * The size change is limited by the capacity bound; a container that still shrinks is refused when the pile is jammed.
     * Returns the reached container and whether a wall was blocked.
     */
    function changeContainer(balls, container_from, container_to, is_open, radius) {
        const fraction = admissibleFraction(balls, container_from, container_to, radius);
        const container = fraction < 1 ? mixContainer(container_from, container_to, fraction) : container_to;
        const is_shrinking = container.width < container_from.width || container.height < container_from.height;
        if (is_shrinking && isJammed(balls, container_from, is_open, radius)) {
            return { container: container_from, is_blocked: true };
        }
        return { container, is_blocked: fraction < 1 };
    }

    /* specificEnergy: mechanical energy of the bucket per unit mass and per R², ε = ω²/2 + (g/R)(1 − cos(θ)), zero at rest hanging (s⁻²) */
    function specificEnergy(angle, angular_velocity, gravity, path_radius) {
        return angular_velocity * angular_velocity / 2 + gravity / path_radius * (1 - Math.cos(angle));
    }

    /* createBucketSwing: bucket released at rest at the given angle (rad, counter-clockwise from the downward vertical), starting with the swings */
    function createBucketSwing(angle) {
        return { angle, angular_velocity: 0, time: 0, phase: "swing" };
    }

    /*
     * stepBucketSwing: advance the bucket angle by duration (SWING_SUBSTEPS semi-implicit Euler substeps of
     * θ'' = −(g/R) sin(θ) + u, R = settings.path_radius). The hand acceleration u only acts below the horizontal
     * (cos(θ) > 0): above it the bucket moves freely, which keeps the rope taut as long as ε is high enough to pass the top.
     *  - "swing": ε raised linearly to ε_swing = (g/R)(1 − cos(SWING_AMPLITUDE)) over swing_count small-angle periods 2π √(R/g),
     *    with a gentle hand (|u| ≤ SWING_HAND_ACCELERATION × g/R), swing_count ≥ 1; the turns start at the next end of a swing
     *    (ω = 0, θ ≈ ∓60°): the 150° down to the bottom and up to the horizontal are enough to reach the turn energy for β ≤ 3
     *    (Δε = (g/R)(β/2 + 3/2) ≤ u_max × 5π/6);
     *  - "turn": ε raised to ε_turn = (g/R)(β/2 + 2), the energy giving ω² R = β g at the top (ε = ω²/2 + 2 g/R there),
     *    with |u| ≤ HAND_ACCELERATION × g/R, until |θ| reaches 2π k − π/2 (horizontal before the k-th return to the bottom);
     *  - "brake": critical damping u = −2 ζ √(g/R) ω (ζ = 1), bounded by HAND_ACCELERATION × g/R, until the amplitude falls
     *    below REST_AMPLITUDE, then "done" at rest hanging (θ = nearest multiple of 2π); one lower half-turn of braking takes
     *    ε below g/R, so the bucket no longer rises above the horizontal.
     * Driving ε toward ε_ref ("swing", "turn"): u = clamp(PUMP_GAIN (ε_ref − ε), ±u_max) × sign(ω), since dε/dt = ω u.
     */
    function stepBucketSwing(state, settings, duration) {
        const { gravity, path_radius, swing_count, turn_count, top_ratio } = settings;
        const frequency_squared = gravity / path_radius;
        const swing_energy = frequency_squared * (1 - Math.cos(SWING_AMPLITUDE));
        const turn_energy = frequency_squared * (top_ratio / 2 + 2);
        const swing_duration = swing_count * 2 * Math.PI / Math.sqrt(frequency_squared);
        const swing_acceleration = SWING_HAND_ACCELERATION * frequency_squared;
        const maximum_acceleration = HAND_ACCELERATION * frequency_squared;
        const amplitudeEnergy = (amplitude) => frequency_squared * (1 - Math.cos(amplitude));
        const substep = duration / SWING_SUBSTEPS;
        let { angle, angular_velocity, time, phase } = state;
        let previous_angular_velocity = angular_velocity;

        for (let k = 0; k < SWING_SUBSTEPS && phase !== "done"; k++) {
            const energy = specificEnergy(angle, angular_velocity, gravity, path_radius);
            const ends_swing = angular_velocity * previous_angular_velocity <= 0;
            if (phase === "swing" && time >= swing_duration && ends_swing) {
                phase = "turn";
            } else if (phase === "turn" && Math.abs(angle) >= 2 * Math.PI * turn_count - Math.PI / 2) {
                phase = "brake";
            } else if (phase === "brake" && energy <= amplitudeEnergy(REST_AMPLITUDE)) {
                angle = 2 * Math.PI * Math.round(angle / (2 * Math.PI));
                angular_velocity = 0;
                phase = "done";
                break;
            }
            let hand_acceleration;
            if (Math.cos(angle) <= 0) {
                hand_acceleration = 0;
            } else if (phase === "brake") {
                const damping = 2 * BRAKE_DAMPING_RATIO * Math.sqrt(frequency_squared) * angular_velocity;
                hand_acceleration = -Math.max(-maximum_acceleration, Math.min(maximum_acceleration, damping));
            } else {
                const reference_energy = phase === "swing" ? swing_energy * Math.min(1, time / swing_duration) : turn_energy;
                const limit = phase === "swing" ? swing_acceleration : maximum_acceleration;
                const drive = Math.max(-limit, Math.min(limit, PUMP_GAIN * (reference_energy - energy)));
                hand_acceleration = drive * (angular_velocity < 0 ? -1 : 1);
            }
            previous_angular_velocity = angular_velocity;
            angular_velocity += (-frequency_squared * Math.sin(angle) + hand_acceleration) * substep;
            angle += angular_velocity * substep;
            time += substep;
        }
        return { angle, angular_velocity, time, phase };
    }

    /* bucketPose: container centre and angle for a bucket at angle θ on a circle of radius R around the hand (pivot), bottom outward */
    function bucketPose(pivot_x, pivot_y, path_radius, angle) {
        return { center_x: pivot_x + path_radius * Math.sin(angle), center_y: pivot_y - path_radius * Math.cos(angle), angle };
    }

    globalThis.fluid_calcul = {
        createGrid,
        placementNoise,
        containerWalls,
        changeContainer,
        stepSimulation,
        relaxPositions,
        createBucketSwing,
        stepBucketSwing,
        bucketPose
    };
})();
