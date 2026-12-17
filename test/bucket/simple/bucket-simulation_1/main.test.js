/*
 * main.test.js — Unit tests for the rotating bar of bucket-simulation_1
 * (calcul.js): angular velocity ramp bounded by α_max, no overshoot, reversal,
 * rest at ω_c = 0, angle after steady state and bar tip on the circle of radius L_b.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/bucket/simple/bucket-simulation_1/calcul.js";

const { createInitialState, nextAngularVelocity, stepSimulation, barTipPosition } = globalThis.bucket_calcul;

const defaults = {
    initial_angle: -Math.PI / 2,
    bar_length: 0.5,
    target_angular_velocity: 3,
    max_angular_acceleration: 4,
    time_step: 1 / 120
};

/* withParameters: defaults overridden by the given values */
function withParameters(overrides) {
    return { ...defaults, ...overrides };
}

/* assertClose: numeric comparison within an absolute tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: expected ${expected}, got ${actual}`);
}

test("initial state is the bar at rest at the initial angle", () => {
    const state = createInitialState(withParameters({ initial_angle: 0.7 }));
    assert.deepEqual(state, { angle: 0.7, angular_velocity: 0 });
});

test("nextAngularVelocity changes by at most α_max Δt toward the target", () => {
    const parameters = withParameters({ target_angular_velocity: 10 });
    assertClose(nextAngularVelocity(0, parameters, 0.1), 0.4, 1e-15, "ramp up");
    assertClose(nextAngularVelocity(5, parameters, 0.1), 5.4, 1e-15, "ramp up from 5");
    const down = withParameters({ target_angular_velocity: -10 });
    assertClose(nextAngularVelocity(0, down, 0.1), -0.4, 1e-15, "ramp down");
});

test("nextAngularVelocity reaches the target exactly when it is closer than α_max Δt", () => {
    const parameters = withParameters({ target_angular_velocity: 1 });
    assert.equal(nextAngularVelocity(0.9, parameters, 0.1), 1);
    assert.equal(nextAngularVelocity(1.2, parameters, 0.1), 1);
    assert.equal(nextAngularVelocity(1, parameters, 0.1), 1);
});

test("nextAngularVelocity with zero duration does not change ω", () => {
    assert.equal(nextAngularVelocity(2, withParameters({ target_angular_velocity: 10 }), 0), 2);
});

test("ramp lasts ω_c / α_max and |Δω| per step never exceeds α_max Δt", () => {
    for (const target of [3, 8, -5, 0.01]) {
        const parameters = withParameters({ target_angular_velocity: target });
        let state = createInitialState(parameters);
        const largest = parameters.max_angular_acceleration * parameters.time_step;
        let steps_to_target = null;
        for (let i = 1; i <= 600; i++) {
            const next = stepSimulation(state, parameters);
            assert.ok(Math.abs(next.angular_velocity - state.angular_velocity) <= largest + 1e-15, `step ${i} too steep for target ${target}`);
            state = next;
            if (steps_to_target === null && state.angular_velocity === target) {
                steps_to_target = i;
            }
        }
        const expected = Math.abs(target) / parameters.max_angular_acceleration / parameters.time_step;
        assertClose(steps_to_target, expected, 1, `ramp length for target ${target}`);
    }
});

test("ω never overshoots the target and stays on it", () => {
    for (const target of [3, -7]) {
        const parameters = withParameters({ target_angular_velocity: target });
        let state = createInitialState(parameters);
        for (let i = 0; i < 400; i++) {
            state = stepSimulation(state, parameters);
            assert.ok(Math.abs(state.angular_velocity) <= Math.abs(target) + 1e-15, "overshoot");
            assert.ok(state.angular_velocity * target >= 0, "wrong direction");
        }
        assert.equal(state.angular_velocity, target);
    }
});

test("reversal goes through zero at the bounded rate and reaches the opposite target", () => {
    const parameters = withParameters({ target_angular_velocity: 4 });
    let state = { angle: 0, angular_velocity: 4 };
    const reversed = withParameters({ target_angular_velocity: -4 });
    let crossed = false;
    let steps = 0;
    while (state.angular_velocity !== -4 && steps < 1000) {
        const next = stepSimulation(state, reversed);
        if (next.angular_velocity !== -4) {
            assertClose(next.angular_velocity - state.angular_velocity, -4 * parameters.time_step, 1e-12, "reversal rate");
        }
        if (state.angular_velocity > 0 && next.angular_velocity <= 0) {
            crossed = true;
        }
        state = next;
        steps++;
    }
    assert.ok(crossed);
    assert.equal(state.angular_velocity, -4);
    assertClose(steps, 8 / 4 / parameters.time_step, 1, "reversal takes 2 ω_c / α_max");
});

test("ω_c = 0 keeps the bar at rest", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    let state = createInitialState(parameters);
    for (let i = 0; i < 500; i++) {
        state = stepSimulation(state, parameters);
    }
    assert.deepEqual(state, { angle: parameters.initial_angle, angular_velocity: 0 });
});

test("ω_c = 0 stops a turning bar within ω / α_max", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    let state = { angle: 1, angular_velocity: 2 };
    for (let i = 0; i < Math.ceil(2 / 4 / parameters.time_step) + 1; i++) {
        state = stepSimulation(state, parameters);
    }
    assert.equal(state.angular_velocity, 0);
});

test("angle after the ramp is φ0 + ω_c² / (2 α_max) + ω_c (t − ω_c / α_max)", () => {
    const parameters = withParameters({ target_angular_velocity: 3 });
    const duration_steps = 600;
    let state = createInitialState(parameters);
    for (let i = 0; i < duration_steps; i++) {
        state = stepSimulation(state, parameters);
    }
    const t = duration_steps * parameters.time_step;
    const ramp = 3 / 4;
    const expected = parameters.initial_angle + 3 * 3 / (2 * 4) + 3 * (t - ramp);
    // semi-implicit Euler ramp error is of order ω_c Δt / 2
    assertClose(state.angle, expected, 3 * parameters.time_step, "angle");
});

test("negative ω_c turns the bar clockwise", () => {
    const parameters = withParameters({ target_angular_velocity: -3 });
    let state = createInitialState(parameters);
    for (let i = 0; i < 240; i++) {
        state = stepSimulation(state, parameters);
    }
    assert.ok(state.angle < parameters.initial_angle);
});

test("barTipPosition at known angles", () => {
    const parameters = withParameters({});
    const cases = [
        [0, 0.5, 0],
        [Math.PI / 2, 0, 0.5],
        [Math.PI, -0.5, 0],
        [-Math.PI / 2, 0, -0.5]
    ];
    for (const [angle, x, y] of cases) {
        const tip = barTipPosition({ angle, angular_velocity: 0 }, parameters);
        assertClose(tip.x, x, 1e-15, `x at ${angle}`);
        assertClose(tip.y, y, 1e-15, `y at ${angle}`);
    }
});

test("bar tip stays on the circle of radius L_b during the motion", () => {
    for (const length of [0.5, 1.3]) {
        const parameters = withParameters({ bar_length: length, target_angular_velocity: 9 });
        let state = createInitialState(parameters);
        for (let i = 0; i < 500; i++) {
            state = stepSimulation(state, parameters);
            const tip = barTipPosition(state, parameters);
            assertClose(Math.hypot(tip.x, tip.y), length, 1e-12, "radius");
        }
    }
});
