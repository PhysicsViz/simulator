/*
 * calcul.js — Physics of the fluid-simulation sandbox: equal balls placed on
 * a grid, under uniform gravity inside a rectangular container whose walls
 * can move. Fixed time step, semi-implicit Euler integration, ball-ball and
 * ball-wall collisions with one coefficient of restitution e (applied to the
 * relative normal velocity), resolved over a few passes per step.
 * World frame: x to the right, y upward, SI units.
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

    /* bounceVelocity: relative normal velocity (v − v_wall) becomes −e (v − v_wall), only if the ball moves into the wall */
    function bounceVelocity(velocity, wall_velocity, wall_outward_sign, restitution) {
        const relative_velocity = velocity - wall_velocity;
        return relative_velocity * wall_outward_sign > 0 ? wall_velocity - restitution * relative_velocity : velocity;
    }

    /* resolveContainer: put the ball back inside the container and bounce it off the wall it crossed */
    function resolveContainer(ball, container, radius, restitution) {
        let { x, y, velocity_x, velocity_y } = ball;
        const right = container.left + container.width;
        const top = container.bottom + container.height;

        if (x - radius < container.left) {
            x = container.left + radius;
            velocity_x = bounceVelocity(velocity_x, container.velocity_left, -1, restitution);
        } else if (x + radius > right) {
            x = right - radius;
            velocity_x = bounceVelocity(velocity_x, container.velocity_right, 1, restitution);
        }

        if (y - radius < container.bottom) {
            y = container.bottom + radius;
            velocity_y = bounceVelocity(velocity_y, container.velocity_bottom, -1, restitution);
        } else if (y + radius > top) {
            y = top - radius;
            velocity_y = bounceVelocity(velocity_y, container.velocity_top, 1, restitution);
        }

        return { x, y, velocity_x, velocity_y };
    }

    /* resolveBallPair: separate two overlapping equal balls along the line of centres and, if they approach, exchange the impulse giving a relative normal velocity of −e times the incoming one */
    function resolveBallPair(first, second, radius, restitution) {
        const delta_x = second.x - first.x;
        const delta_y = second.y - first.y;
        const contact_distance = 2 * radius;
        const distance_squared = delta_x * delta_x + delta_y * delta_y;
        if (distance_squared >= contact_distance * contact_distance) {
            return;
        }
        const distance = Math.sqrt(distance_squared);
        const normal_x = distance > 0 ? delta_x / distance : 1;
        const normal_y = distance > 0 ? delta_y / distance : 0;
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

    /* stepSimulation: one fixed time step — integrate every ball, then alternate ball-ball and wall resolution for a few passes */
    function stepSimulation(balls, parameters, container) {
        const { radius, restitution } = parameters;
        let next_balls = balls.map((ball) => integrateBall(ball, parameters.gravity, parameters.time_step));
        for (let pass = 0; pass < COLLISION_PASSES; pass++) {
            for (let i = 0; i < next_balls.length; i++) {
                for (let j = i + 1; j < next_balls.length; j++) {
                    resolveBallPair(next_balls[i], next_balls[j], radius, restitution);
                }
            }
            next_balls = next_balls.map((ball) => resolveContainer(ball, container, radius, restitution));
        }
        return next_balls;
    }

    globalThis.fluid_calcul = {
        createGrid,
        resolveContainer,
        stepSimulation
    };
})();
