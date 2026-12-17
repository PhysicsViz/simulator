/*
 * main.test.js — Unit tests for the rope hanging from the rotating bar of
 * bucket-simulation_2 (calcul.js): node masses, κ = B N / L, stable substep
 * count, first node on the bar tip, exact section lengths over ω_c, g and N,
 * no NaN, rest when ω_c = 0, and the rope stretching radially at high ω.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/bucket/simple/bucket-simulation_2/calcul.js";

const { barTipPosition, nextAngularVelocity, createInitialState, nodeMasses, jointStiffness, stableSubstepCount, jointAngle, stepSimulation } = globalThis.bucket_calcul;

const defaults = {
    initial_angle: -Math.PI / 2,
    bar_length: 0.5,
    target_angular_velocity: 3,
    max_angular_acceleration: 4,
    time_step: 1 / 120,
    length: 1,
    section_count: 10,
    rope_mass: 0.2,
    bending_stiffness: 0.02,
    rope_radius: 0.015,
    gravity: 9.81
};

/* withParameters: defaults overridden by the given values */
function withParameters(overrides) {
    return { ...defaults, ...overrides };
}

/* assertClose: numeric comparison within an absolute tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: expected ${expected}, got ${actual}`);
}

/* runSteps: advances the state step_count times, calling observe(state, step_index) after each step */
function runSteps(parameters, step_count, observe = () => {}, initial_state = createInitialState(parameters)) {
    let state = initial_state;
    for (let i = 0; i < step_count; i++) {
        state = stepSimulation(state, parameters);
        observe(state, i);
    }
    return state;
}

/* largestLengthError: largest |section length − ℓ| of a state */
function largestLengthError(state, parameters) {
    const section_length = parameters.length / parameters.section_count;
    let largest = 0;
    for (let k = 0; k < parameters.section_count; k++) {
        const length = Math.hypot(state.nodes[k + 1].x - state.nodes[k].x, state.nodes[k + 1].y - state.nodes[k].y);
        largest = Math.max(largest, Math.abs(length - section_length));
    }
    return largest;
}

/* allFinite: no NaN or infinity in the bar or any node */
function allFinite(state) {
    return Number.isFinite(state.bar.angle) && Number.isFinite(state.bar.angular_velocity)
        && state.nodes.every((node) => [node.x, node.y, node.velocity_x, node.velocity_y].every(Number.isFinite));
}

test("barTipPosition takes the angle and gives (L_b cos φ, L_b sin φ)", () => {
    const tip = barTipPosition(Math.PI / 2, defaults);
    assertClose(tip.x, 0, 1e-15, "x");
    assertClose(tip.y, 0.5, 1e-15, "y");
    const down = barTipPosition(-Math.PI / 2, defaults);
    assertClose(down.y, -0.5, 1e-15, "y down");
});

test("nextAngularVelocity is bounded by α_max Δt and reaches the target", () => {
    const parameters = withParameters({ target_angular_velocity: 10 });
    assertClose(nextAngularVelocity(0, parameters, 0.1), 0.4, 1e-15, "ramp");
    assert.equal(nextAngularVelocity(9.9, parameters, 0.1), 10);
    assertClose(nextAngularVelocity(0, withParameters({ target_angular_velocity: -10 }), 0.1), -0.4, 1e-15, "ramp down");
});

test("nodeMasses: infinite first node, m / N inner nodes, m / (2N) free end", () => {
    const masses = nodeMasses(withParameters({ section_count: 4, rope_mass: 0.2 }));
    assert.equal(masses.length, 5);
    assert.equal(masses[0], Infinity);
    assertClose(masses[1], 0.05, 1e-15, "inner");
    assertClose(masses[3], 0.05, 1e-15, "inner");
    assertClose(masses[4], 0.025, 1e-15, "end");
    const one = nodeMasses(withParameters({ section_count: 1, rope_mass: 0.2 }));
    assert.deepEqual(one, [Infinity, 0.1]);
});

test("nodeMasses finite part sums to the rope mass", () => {
    for (const count of [1, 2, 10, 30]) {
        const total = nodeMasses(withParameters({ section_count: count })).slice(1).reduce((a, b) => a + b, 0);
        // the lumped masses give m (N − 1/2)/N: half a section hangs on the driven node
        assertClose(total, 0.2 * (count - 0.5) / count, 1e-15, `N = ${count}`);
    }
});

test("jointStiffness is κ = B N / L", () => {
    assertClose(jointStiffness(withParameters({ bending_stiffness: 0.02, section_count: 10, length: 1 })), 0.2, 1e-15, "default");
    assertClose(jointStiffness(withParameters({ bending_stiffness: 0.5, section_count: 4, length: 2 })), 1, 1e-15, "other");
    assert.equal(jointStiffness(withParameters({ bending_stiffness: 0 })), 0);
});

test("stableSubstepCount is clamped to [20, 1000] and satisfies ω_κ Δt ≤ 1", () => {
    assert.equal(stableSubstepCount(withParameters({})), 20);
    assert.equal(stableSubstepCount(withParameters({ bending_stiffness: 0 })), 20);
    assert.equal(stableSubstepCount(withParameters({ bending_stiffness: 1e6 })), 1000);
    for (const [stiffness, count] of [[0.02, 10], [5, 10], [50, 30], [1, 1]]) {
        const parameters = withParameters({ bending_stiffness: stiffness, section_count: count });
        const substeps = stableSubstepCount(parameters);
        const lightest = Math.min(...nodeMasses(parameters).slice(1));
        const section_length = parameters.length / count;
        const frequency = 4 * Math.sqrt(jointStiffness(parameters) / (lightest * section_length ** 2));
        assert.ok(substeps >= 20 && substeps <= 1000);
        if (substeps < 1000) {
            assert.ok(frequency * parameters.time_step / substeps <= 1 + 1e-12, `ω_κ Δt for B = ${stiffness}, N = ${count}`);
        }
    }
});

test("stableSubstepCount grows with stiffness and shrinks with heavier rope", () => {
    const soft = stableSubstepCount(withParameters({ bending_stiffness: 1 }));
    const stiff = stableSubstepCount(withParameters({ bending_stiffness: 10 }));
    assert.ok(stiff > soft);
    assert.ok(stableSubstepCount(withParameters({ bending_stiffness: 10, rope_mass: 2 })) < stiff);
});

test("jointAngle sign: counter-clockwise turn is positive", () => {
    assertClose(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }), Math.PI / 2, 1e-15, "left turn");
    assertClose(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: -1 }), -Math.PI / 2, 1e-15, "right turn");
    assertClose(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }), 0, 1e-15, "straight");
});

test("initial state: rope hanging straight down from the bar tip, at rest", () => {
    const parameters = withParameters({ initial_angle: 0.4 });
    const state = createInitialState(parameters);
    const tip = barTipPosition(0.4, parameters);
    assert.equal(state.nodes.length, 11);
    assert.deepEqual(state.bar, { angle: 0.4, angular_velocity: 0 });
    state.nodes.forEach((node, k) => {
        assert.equal(node.x, tip.x);
        assertClose(node.y, tip.y - k * 0.1, 1e-15, `y of node ${k}`);
        assert.equal(node.velocity_x, 0);
        assert.equal(node.velocity_y, 0);
    });
});

test("first node coincides with the bar tip after every step", () => {
    const parameters = withParameters({ target_angular_velocity: 8 });
    runSteps(parameters, 300, (state) => {
        const tip = barTipPosition(state.bar.angle, parameters);
        assertClose(state.nodes[0].x, tip.x, 1e-12, "x");
        assertClose(state.nodes[0].y, tip.y, 1e-12, "y");
    });
});

test("the bar follows the bounded ramp inside the coupled simulation", () => {
    const parameters = withParameters({ target_angular_velocity: 3 });
    const state = runSteps(parameters, 120);
    assert.equal(state.bar.angular_velocity, 3);
    const final = runSteps(parameters, 1, () => {}, state);
    assertClose(final.bar.angle - state.bar.angle, 3 * parameters.time_step, 1e-12, "uniform rotation");
});

test("section lengths stay exact for ω_c, g and N combinations, no NaN", () => {
    for (const target of [-10, 0, 3, 10]) {
        for (const gravity of [0, 9.81, 30]) {
            for (const count of [1, 10, 30]) {
                const parameters = withParameters({ target_angular_velocity: target, gravity, section_count: count });
                let worst = 0;
                runSteps(parameters, 240, (state) => {
                    assert.ok(allFinite(state), `NaN for ω_c = ${target}, g = ${gravity}, N = ${count}`);
                    worst = Math.max(worst, largestLengthError(state, parameters));
                });
                assert.ok(worst < 1e-11, `length error ${worst} for ω_c = ${target}, g = ${gravity}, N = ${count}`);
            }
        }
    }
});

test("ω_c = 0: the hanging rope stays at rest", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    const initial = createInitialState(parameters);
    const state = runSteps(parameters, 600);
    state.nodes.forEach((node, k) => {
        assertClose(node.x, initial.nodes[k].x, 1e-9, `x of node ${k}`);
        assertClose(node.y, initial.nodes[k].y, 1e-9, `y of node ${k}`);
        assertClose(node.velocity_x, 0, 1e-8, "vx");
        assertClose(node.velocity_y, 0, 1e-8, "vy");
    });
});

test("g = 0 and ω_c = 0: nothing moves", () => {
    const parameters = withParameters({ target_angular_velocity: 0, gravity: 0 });
    const initial = createInitialState(parameters);
    const state = runSteps(parameters, 240);
    assert.deepEqual(state.bar, initial.bar);
    state.nodes.forEach((node, k) => {
        assertClose(node.x, initial.nodes[k].x, 1e-12, "x");
        assertClose(node.y, initial.nodes[k].y, 1e-12, "y");
    });
});

test("fast rotation without gravity: the rope end stays far out near L_b + L", () => {
    const parameters = withParameters({ target_angular_velocity: 10, gravity: 0 });
    let sum = 0;
    let count = 0;
    runSteps(parameters, 1200, (state, i) => {
        if (i >= 600) {
            const end = state.nodes[parameters.section_count];
            sum += Math.hypot(end.x, end.y);
            count++;
        }
    });
    const mean = sum / count;
    assert.ok(mean > 0.9 * (parameters.bar_length + parameters.length), `mean end radius ${mean}`);
    assert.ok(mean <= parameters.bar_length + parameters.length + 1e-9, `end beyond reach: ${mean}`);
});

test("fast rotation with gravity (ω² (L_b + L) ≫ g): the rope is roughly radial", () => {
    for (const target of [10, -10]) {
        const parameters = withParameters({ target_angular_velocity: target });
        let sum = 0;
        let count = 0;
        runSteps(parameters, 1200, (state, i) => {
            if (i >= 600) {
                const end = state.nodes[parameters.section_count];
                sum += Math.hypot(end.x, end.y);
                count++;
            }
        });
        assert.ok(sum / count > 0.9 * (parameters.bar_length + parameters.length), `mean end radius ${sum / count} for ω_c = ${target}`);
    }
});

test("every node stays within reach L_b + L of the pivot", () => {
    const parameters = withParameters({ target_angular_velocity: 10 });
    runSteps(parameters, 600, (state) => {
        for (const node of state.nodes) {
            assert.ok(Math.hypot(node.x, node.y) <= parameters.bar_length + parameters.length + 1e-9);
        }
    });
});

test("slow rotation drags the end less far out than fast rotation", () => {
    const meanRadius = (target) => {
        const parameters = withParameters({ target_angular_velocity: target });
        let sum = 0;
        let count = 0;
        runSteps(parameters, 1200, (state, i) => {
            if (i >= 600) {
                const end = state.nodes[parameters.section_count];
                sum += Math.hypot(end.x, end.y);
                count++;
            }
        });
        return sum / count;
    };
    assert.ok(meanRadius(10) > meanRadius(3));
});
