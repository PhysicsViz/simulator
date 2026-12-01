/*
 * calcul.js — Physics of the fluid-simulation sandbox, step 1: one ball
 * released at rest under uniform gravity, stopped by the edges of the
 * domain. Fixed time step, semi-implicit Euler integration. World frame:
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

    /* resolveEdges: put the ball back at the edge it crossed and cancel its velocity toward that edge */
    function resolveEdges(ball, parameters) {
        let { x, y, velocity_x, velocity_y } = ball;
        const { radius, domain_width, domain_height } = parameters;

        if (x - radius < 0) {
            x = radius;
            velocity_x = Math.max(velocity_x, 0);
        } else if (x + radius > domain_width) {
            x = domain_width - radius;
            velocity_x = Math.min(velocity_x, 0);
        }

        if (y - radius < 0) {
            y = radius;
            velocity_y = Math.max(velocity_y, 0);
        } else if (y + radius > domain_height) {
            y = domain_height - radius;
            velocity_y = Math.min(velocity_y, 0);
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
