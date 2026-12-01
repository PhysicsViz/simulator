/*
 * calcul.js — Physics of the fluid-simulation sandbox: one ball under uniform
 * gravity inside a rectangular container whose walls can move. Fixed time
 * step, semi-implicit Euler integration, bounces off the walls with a
 * coefficient of restitution e applied to the velocity relative to the wall.
 * World frame: x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    /* createInitialState: ball at rest at the given position */
    function createInitialState(initial_x, initial_y) {
        return { x: initial_x, y: initial_y, velocity_x: 0, velocity_y: 0 };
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

    /* stepSimulation: one fixed time step (integration, then container resolution) */
    function stepSimulation(ball, parameters, container) {
        const integrated = integrateBall(ball, parameters.gravity, parameters.time_step);
        return resolveContainer(integrated, container, parameters.radius, parameters.restitution);
    }

    globalThis.fluid_calcul = {
        createInitialState,
        resolveContainer,
        stepSimulation
    };
})();
