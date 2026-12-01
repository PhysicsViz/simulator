/*
 * calcul.js — Physics of the fluid-simulation sandbox, step 1: one ball
 * released at rest under uniform gravity, bouncing off the edges of the
 * domain with a coefficient of restitution e. Fixed time step,
 * semi-implicit Euler integration. World frame:
 * origin at the bottom-left corner of the domain, x to the right, y upward,
 * SI units.
 */
(function () {
    "use strict";

    /* createInitialState: ball at rest at its initial position */
    function createInitialState(parameters) {
        return {
            x: parameters.initial_x,
            y: parameters.initial_y,
            velocity_x: 0,
            velocity_y: 0
        };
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

    /* bounceVelocity: v_n,after = −e v_n,before, only if the ball moves toward the edge */
    function bounceVelocity(velocity, edge_outward_sign, restitution) {
        return velocity * edge_outward_sign > 0 ? -restitution * velocity : velocity;
    }

    /* resolveEdges: put the ball back at the edge it crossed and bounce its velocity off that edge */
    function resolveEdges(ball, parameters) {
        let { x, y, velocity_x, velocity_y } = ball;
        const { radius, domain_width, domain_height, restitution } = parameters;

        if (x - radius < 0) {
            x = radius;
            velocity_x = bounceVelocity(velocity_x, -1, restitution);
        } else if (x + radius > domain_width) {
            x = domain_width - radius;
            velocity_x = bounceVelocity(velocity_x, 1, restitution);
        }

        if (y - radius < 0) {
            y = radius;
            velocity_y = bounceVelocity(velocity_y, -1, restitution);
        } else if (y + radius > domain_height) {
            y = domain_height - radius;
            velocity_y = bounceVelocity(velocity_y, 1, restitution);
        }

        return { x, y, velocity_x, velocity_y };
    }

    /* stepSimulation: one fixed time step (integration, then edge resolution) */
    function stepSimulation(ball, parameters) {
        return resolveEdges(integrateBall(ball, parameters.gravity, parameters.time_step), parameters);
    }

    globalThis.fluid_calcul = {
        createInitialState,
        stepSimulation
    };
})();
