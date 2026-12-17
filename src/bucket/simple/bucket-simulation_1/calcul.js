/*
 * calcul.js — Physics of the bucket-simulation sandbox, step 1: a rigid bar of
 * length L_b turns in the vertical plane about a fixed pivot at one of its
 * ends, driven at an imposed angular velocity. The motor cannot change the
 * angular velocity instantly: ω follows the target ω_c with an angular
 * acceleration bounded by α_max (|dω/dt| ≤ α_max), so the bar starts and
 * changes speed smoothly. Pure kinematics: the motor supplies whatever torque
 * this requires. Angle φ measured counter-clockwise from the +x axis.
 * Fixed time step, semi-implicit Euler: ω first, then φ += ω Δt.
 * World frame: origin at the pivot, x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    /* createInitialState: bar at rest at the initial angle */
    function createInitialState(parameters) {
        return { angle: parameters.initial_angle, angular_velocity: 0 };
    }

    /* nextAngularVelocity: ω moves toward ω_c by at most α_max Δt */
    function nextAngularVelocity(angular_velocity, parameters, duration) {
        const largest_change = parameters.max_angular_acceleration * duration;
        const change = Math.min(largest_change, Math.max(-largest_change, parameters.target_angular_velocity - angular_velocity));
        return angular_velocity + change;
    }

    /* stepSimulation: one fixed time step, ω then φ (semi-implicit Euler) */
    function stepSimulation(state, parameters) {
        const angular_velocity = nextAngularVelocity(state.angular_velocity, parameters, parameters.time_step);
        return { angle: state.angle + angular_velocity * parameters.time_step, angular_velocity };
    }

    /* barTipPosition: free end of the bar, (L_b cos(φ), L_b sin(φ)) */
    function barTipPosition(state, parameters) {
        return { x: parameters.bar_length * Math.cos(state.angle), y: parameters.bar_length * Math.sin(state.angle) };
    }

    globalThis.bucket_calcul = {
        createInitialState,
        nextAngularVelocity,
        stepSimulation,
        barTipPosition
    };
})();
