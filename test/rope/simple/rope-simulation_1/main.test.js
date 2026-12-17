/*
 * main.test.js — Unit tests for the rigid-bar physics of rope-simulation_1
 * (calcul.js): initial state, α = −(3 g / (2 L)) sin(θ), semi-implicit Euler
 * step, small-angle period 2π√(2L/(3g)), energy conservation, end position.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/rope/simple/rope-simulation_1/calcul.js";

const { createInitialState, angularAcceleration, stepSimulation, barEndPosition } = globalThis.rope_calcul;

const parameters = { length: 1, initial_angle: Math.PI / 2, gravity: 9.81, time_step: 1 / 120 };

/* assertClose: numeric comparison within a tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) < tolerance, `${message}: expected ${expected}, got ${actual}`);
}

/* energyPerMass: E / m = L² ω² / 6 − g L cos(θ) / 2 */
function energyPerMass(bar, parameters) {
    return parameters.length ** 2 * bar.angular_velocity ** 2 / 6 - parameters.gravity * parameters.length * Math.cos(bar.angle) / 2;
}

test("createInitialState starts at rest at the initial angle", () => {
    assert.deepEqual(createInitialState(parameters), { angle: Math.PI / 2, angular_velocity: 0 });
});

test("angularAcceleration follows −(3 g / (2 L)) sin(θ)", () => {
    assertClose(angularAcceleration(0, parameters), 0, 1e-12, "equilibrium");
    assertClose(angularAcceleration(Math.PI / 2, parameters), -1.5 * 9.81, 1e-12, "horizontal");
    assertClose(angularAcceleration(-Math.PI / 2, parameters), 1.5 * 9.81, 1e-12, "mirror");
    assertClose(angularAcceleration(Math.PI / 2, { gravity: 10, length: 3 }), -5, 1e-12, "L = 3, g = 10");
    assertClose(angularAcceleration(Math.PI, parameters), 0, 1e-12, "unstable top");
});

test("stepSimulation is semi-implicit Euler (new velocity used for the angle)", () => {
    const next = stepSimulation(createInitialState(parameters), parameters);
    const expected_velocity = -1.5 * 9.81 / 120;
    assertClose(next.angular_velocity, expected_velocity, 1e-12, "velocity");
    assertClose(next.angle, Math.PI / 2 + expected_velocity / 120, 1e-12, "angle");
});

test("stepSimulation does not mutate its input and keeps a bar at rest at equilibrium", () => {
    const bar = { angle: 0, angular_velocity: 0 };
    const next = stepSimulation(bar, parameters);
    assert.deepEqual(bar, { angle: 0, angular_velocity: 0 });
    assert.deepEqual(next, { angle: 0, angular_velocity: 0 });
});

test("small-angle period matches 2π√(2L/(3g))", () => {
    const small = { ...parameters, initial_angle: 0.02, time_step: 1 / 2000 };
    let bar = createInitialState(small);
    let time = 0;
    while (bar.angle > 0) {
        const previous = bar;
        bar = stepSimulation(bar, small);
        time += small.time_step;
        if (bar.angle <= 0) {
            time -= small.time_step * bar.angle / (bar.angle - previous.angle);
        }
    }
    const expected = 2 * Math.PI * Math.sqrt(2 * small.length / (3 * small.gravity));
    assertClose(4 * time, expected, expected * 2e-3, "period");
});

test("energy stays within 3 % (bounded oscillation of the symplectic scheme) over 10 s at the page's time step", () => {
    let bar = createInitialState(parameters);
    const initial = energyPerMass(bar, parameters);
    const scale = Math.abs(initial) + parameters.gravity * parameters.length / 2;
    for (let i = 0; i < 1200; i++) {
        bar = stepSimulation(bar, parameters);
        assert.ok(Math.abs(energyPerMass(bar, parameters) - initial) < 0.03 * scale, `energy drift at step ${i}`);
    }
});

test("barEndPosition is (L sin θ, −L cos θ)", () => {
    const hanging = barEndPosition({ angle: 0, angular_velocity: 0 }, parameters);
    assertClose(hanging.x, 0, 1e-12, "x hanging");
    assertClose(hanging.y, -1, 1e-12, "y hanging");
    const horizontal = barEndPosition({ angle: Math.PI / 2 }, { length: 2 });
    assertClose(horizontal.x, 2, 1e-12, "x horizontal");
    assertClose(horizontal.y, 0, 1e-12, "y horizontal");
});
