/*
 * calcul.js — Physics of the rope-simulation sandbox, step 1: a rigid uniform
 * bar of length L hinged at its upper end (frictionless pivot), released at
 * rest from the horizontal and falling under uniform gravity. Moment of
 * inertia about the pivot I = m L² / 3, torque of the weight m g (L/2) sin(θ),
 * hence α = −(3 g / (2 L)) sin(θ). Fixed time step, semi-implicit Euler.
 * World frame: origin at the pivot, x to the right, y upward, SI units;
 * θ is measured from the downward vertical.
 */
(function () {
    "use strict";

    /* createInitialState: bar at rest at its initial angle */
    function createInitialState(parameters) {
        return {
            angle: parameters.initial_angle,
            angular_velocity: 0
        };
    }

    /* angularAcceleration: α = −(3 g / (2 L)) sin(θ) */
    function angularAcceleration(angle, parameters) {
        return -(3 * parameters.gravity / (2 * parameters.length)) * Math.sin(angle);
    }

    /* stepSimulation: ω(t+dt) = ω(t) + α dt, then θ(t+dt) = θ(t) + ω(t+dt) dt */
    function stepSimulation(bar, parameters) {
        const angular_velocity = bar.angular_velocity + angularAcceleration(bar.angle, parameters) * parameters.time_step;
        return {
            angle: bar.angle + angular_velocity * parameters.time_step,
            angular_velocity
        };
    }

    /* barEndPosition: free end of the bar, (L sin(θ), −L cos(θ)) */
    function barEndPosition(bar, parameters) {
        return {
            x: parameters.length * Math.sin(bar.angle),
            y: -parameters.length * Math.cos(bar.angle)
        };
    }

    globalThis.rope_calcul = {
        createInitialState,
        angularAcceleration,
        stepSimulation,
        barEndPosition
    };
})();
