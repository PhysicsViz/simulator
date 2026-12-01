/*
 * calcul.js — Physics of the fluid-simulation sandbox: equal balls placed on
 * a grid with a random placement noise (uniform offset in [−η ; η] on each
 * axis, so no two balls start exactly aligned), under uniform gravity, around
 * a rectangular container that can be moved, resized, rotated and opened (lid
 * removed). The container walls are two-sided line segments. Fixed time step,
 * semi-implicit Euler integration, ball-ball and ball-wall collisions with one
 * coefficient of restitution e (applied to the relative normal velocity),
 * resolved over a few passes per step; two balls with coincident centres are
 * separated in a random direction. World frame: x to the right, y upward, SI
 * units.
 */
(function () {
    "use strict";

    const COLLISION_PASSES = 10;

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

    /* resolveBallPair: separate two overlapping equal balls along the line of centres (random direction when the centres coincide) and, if they approach, exchange the impulse giving a relative normal velocity of −e times the incoming one */
    function resolveBallPair(first, second, radius, restitution, random) {
        const delta_x = second.x - first.x;
        const delta_y = second.y - first.y;
        const contact_distance = 2 * radius;
        const distance_squared = delta_x * delta_x + delta_y * delta_y;
        if (distance_squared >= contact_distance * contact_distance) {
            return;
        }
        const distance = Math.sqrt(distance_squared);
        const random_angle = distance > 0 ? 0 : 2 * Math.PI * random();
        const normal_x = distance > 0 ? delta_x / distance : Math.cos(random_angle);
        const normal_y = distance > 0 ? delta_y / distance : Math.sin(random_angle);
        const half_overlap = (contact_distance - distance) / 2;
        first.x -= half_overlap * normal_x;
        first.y -= half_overlap * normal_y;
        second.x += half_overlap * normal_x;
        second.y += half_overlap * normal_y;

        const relative_normal_velocity = (second.velocity_x - first.velocity_x) * normal_x + (second.velocity_y - first.velocity_y) * normal_y;
        if (relative_normal_velocity < 0) {
            const impulse = -(1 + restitution) * relative_normal_velocity / 2;
            first.velocity_x -= impulse * normal_x;
            first.velocity_y -= impulse * normal_y;
            second.velocity_x += impulse * normal_x;
            second.velocity_y += impulse * normal_y;
        }
    }

    /* stepSimulation: one fixed time step while the walls go from walls_before to walls_after — integrate every ball, then alternate ball-ball and wall resolution for a few passes; random() ∈ [0 ; 1) draws the separation direction of coincident balls */
    function stepSimulation(balls, parameters, walls_before, walls_after, random = Math.random) {
        const { radius, restitution, time_step } = parameters;
        let next_balls = balls.map((ball) => integrateBall(ball, parameters.gravity, time_step));
        for (let pass = 0; pass < COLLISION_PASSES; pass++) {
            for (let i = 0; i < next_balls.length; i++) {
                for (let j = i + 1; j < next_balls.length; j++) {
                    resolveBallPair(next_balls[i], next_balls[j], radius, restitution, random);
                }
            }
            next_balls = next_balls.map((ball, i) => resolveWalls(ball, balls[i].x, balls[i].y, walls_after, walls_before, time_step, radius, restitution));
        }
        return next_balls;
    }

    globalThis.fluid_calcul = {
        createGrid,
        placementNoise,
        containerWalls,
        resolveWalls,
        stepSimulation
    };
})();
