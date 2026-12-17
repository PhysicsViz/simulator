/*
 * main.test.js — Unit tests for the RATTLE rope of rope-simulation_4
 * (calcul.js): RATTLE rope with a hanging mass M: node masses with the end
 * mass, κ = B N / L, tension estimate 3 (m + M) g, stable substep count,
 * joint angle signs, closest segment points, exact section lengths, energy
 * conservation where the scheme is stable, rest when hanging, rope and weight
 * hitboxes, fixed pivot, the pendulum limit for N = 1 and the known limit
 * (heavy weight on a light rope diverges) that motivates step 5.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/rope/simple/rope-simulation_4/calcul.js";

const { createInitialState, nodeMasses, jointStiffness, tensionEstimate, stableSubstepCount, jointAngle, closestSegmentPoints, stepSimulation, mechanicalEnergy } = globalThis.rope_calcul;

const defaults = {
    length: 1,
    initial_angle: Math.PI / 2,
    gravity: 9.81,
    section_count: 10,
    rope_mass: 0.2,
    bending_stiffness: 0.02,
    rope_radius: 0,
    end_mass: 0.5,
    weight_radius: 0.06,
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

/* runSteps: advances the state step_count times, calling observe(state, step_index) after each step */
function runSteps(parameters, step_count, observe, initial_state = createInitialState(parameters)) {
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

/* allFinite: no NaN or infinity in any node */
function allFinite(state) {
    return state.nodes.every((node) => [node.x, node.y, node.velocity_x, node.velocity_y].every(Number.isFinite));
}

/* worstSelfOverlap: largest 2 r − distance over the pairs of sections that are subject to the hitbox */
function worstSelfOverlap(state, parameters, radius) {
    const section_count = parameters.section_count;
    const section_length = parameters.length / section_count;
    const nodes = state.nodes;
    let worst = 0;
    for (let i = 0; i < section_count; i++) {
        for (let j = i + 2; j < section_count; j++) {
            if ((j - i - 1) * section_length < 2 * radius) {
                continue;
            }
            const distance = closestSegmentPoints(nodes[i], nodes[i + 1], nodes[j], nodes[j + 1]).distance;
            worst = Math.max(worst, 2 * radius - distance);
        }
    }
    return worst;
}

/* worstWeightOverlap: largest R + r − distance between the free end and the sections it is subject to */
function worstWeightOverlap(state, parameters) {
    const section_count = parameters.section_count;
    const section_length = parameters.length / section_count;
    const contact_distance = parameters.weight_radius + parameters.rope_radius;
    const nodes = state.nodes;
    const end = nodes[section_count];
    let worst = 0;
    for (let j = 0; j < section_count - 1; j++) {
        if ((section_count - j - 1) * section_length < contact_distance) {
            continue;
        }
        const distance = closestSegmentPoints(end, end, nodes[j], nodes[j + 1]).distance;
        worst = Math.max(worst, contact_distance - distance);
    }
    return worst;
}

test("createInitialState gives N + 1 straight nodes at rest at the initial angle", () => {
    const cases = [
        { angle: Math.PI / 2, expected_x: 1, expected_y: 0 },
        { angle: 0, expected_x: 0, expected_y: -1 },
        { angle: Math.PI, expected_x: 0, expected_y: 1 }
    ];
    for (const { angle, expected_x, expected_y } of cases) {
        const parameters = withParameters({ initial_angle: angle });
        const state = createInitialState(parameters);
        assert.equal(state.nodes.length, 11);
        assertClose(state.nodes[0].x, 0, 0, "pivot x");
        assertClose(state.nodes[0].y, 0, 0, "pivot y");
        assertClose(state.nodes[10].x, expected_x, 1e-12, `end x at ${angle}`);
        assertClose(state.nodes[10].y, expected_y, 1e-12, `end y at ${angle}`);
        assert.ok(largestLengthError(state, parameters) < 1e-12);
        assert.ok(state.nodes.every((node) => node.velocity_x === 0 && node.velocity_y === 0));
    }
});

test("nodeMasses: infinite pivot, m / N inner nodes, m / (2 N) + M at the free end", () => {
    const cases = [
        { section_count: 1, rope_mass: 0.2, end_mass: 0.5, expected: [Infinity, 0.1 + 0.5] },
        { section_count: 2, rope_mass: 0.2, end_mass: 0, expected: [Infinity, 0.1, 0.05] },
        { section_count: 10, rope_mass: 0.2, end_mass: 0.5, expected: [Infinity, ...Array(9).fill(0.02), 0.01 + 0.5] },
        { section_count: 4, rope_mass: 1, end_mass: 5, expected: [Infinity, 0.25, 0.25, 0.25, 0.125 + 5] }
    ];
    for (const { section_count, rope_mass, end_mass, expected } of cases) {
        const masses = nodeMasses(withParameters({ section_count, rope_mass, end_mass }));
        assert.equal(masses.length, section_count + 1);
        masses.forEach((mass, k) => {
            if (k === 0) {
                assert.equal(mass, Infinity);
            } else {
                assertClose(mass, expected[k], 1e-15, `mass ${k} of N = ${section_count}`);
            }
        });
        const moving_total = masses.slice(1).reduce((sum, mass) => sum + mass, 0);
        assertClose(moving_total, rope_mass * (1 - 1 / (2 * section_count)) + end_mass, 1e-12, "moving mass total");
    }
});

test("jointStiffness is κ = B N / L", () => {
    const cases = [
        { bending_stiffness: 0.02, section_count: 10, length: 1, expected: 0.2 },
        { bending_stiffness: 0.5, section_count: 30, length: 1, expected: 15 },
        { bending_stiffness: 0.5, section_count: 30, length: 2, expected: 7.5 },
        { bending_stiffness: 0, section_count: 30, length: 1, expected: 0 }
    ];
    for (const { bending_stiffness, section_count, length, expected } of cases) {
        assertClose(jointStiffness(withParameters({ bending_stiffness, section_count, length })), expected, 1e-12, "κ");
    }
});

test("tensionEstimate is 3 (m + M) g", () => {
    const cases = [
        { rope_mass: 0.2, end_mass: 0.5, gravity: 9.81, expected: 2.1 * 9.81 },
        { rope_mass: 1, end_mass: 5, gravity: 30, expected: 540 },
        { rope_mass: 0.2, end_mass: 0, gravity: 9.81, expected: 0.6 * 9.81 },
        { rope_mass: 0, end_mass: 2, gravity: 10, expected: 60 }
    ];
    for (const { rope_mass, end_mass, gravity, expected } of cases) {
        assertClose(tensionEstimate(withParameters({ rope_mass, end_mass, gravity })), expected, 1e-12, "T₀");
    }
});

test("stableSubstepCount is clamped to [20, 1000] and keeps ω_κ Δt ≤ 1 when unclamped", () => {
    const clamped_low = [
        withParameters({ bending_stiffness: 0 }),
        withParameters({ bending_stiffness: 0.02, section_count: 10 })
    ];
    for (const parameters of clamped_low) {
        assert.equal(stableSubstepCount(parameters), 20);
    }
    assert.equal(stableSubstepCount(withParameters({ bending_stiffness: 1e9, section_count: 100, rope_mass: 0.001 })), 1000);

    const unclamped = [
        withParameters({ section_count: 30, end_mass: 0.5, bending_stiffness: 0.5 }),
        withParameters({ section_count: 30, end_mass: 5, bending_stiffness: 0.5 }),
        withParameters({ section_count: 30, end_mass: 0, bending_stiffness: 0.5 }),
        withParameters({ section_count: 20, bending_stiffness: 5, rope_mass: 0.05, end_mass: 0 }),
        withParameters({ section_count: 10, bending_stiffness: 50, end_mass: 0 })
    ];
    for (const parameters of unclamped) {
        const count = stableSubstepCount(parameters);
        const lightest_mass = Math.min(...nodeMasses(parameters).slice(1));
        const section_length = parameters.length / parameters.section_count;
        const frequency = 4 * Math.sqrt(jointStiffness(parameters) / (lightest_mass * section_length * section_length));
        assert.ok(count > 20 && count < 1000, `count ${count} should be unclamped`);
        assert.ok(parameters.time_step / count * frequency <= 1, "ω_κ Δt ≤ 1");
        assert.ok(parameters.time_step / (count - 1) * frequency > 1, "count is minimal");
    }
});

test("jointAngle is signed: counter-clockwise bend positive, clockwise negative, straight zero", () => {
    const cases = [
        { previous: { x: 0, y: 0 }, joint: { x: 1, y: 0 }, next: { x: 2, y: 0 }, expected: 0 },
        { previous: { x: 0, y: 0 }, joint: { x: 1, y: 0 }, next: { x: 1, y: 1 }, expected: Math.PI / 2 },
        { previous: { x: 0, y: 0 }, joint: { x: 1, y: 0 }, next: { x: 1, y: -1 }, expected: -Math.PI / 2 },
        { previous: { x: 0, y: 0 }, joint: { x: 0, y: -1 }, next: { x: 1, y: -1 }, expected: Math.PI / 2 },
        { previous: { x: 0, y: 0 }, joint: { x: 1, y: 0 }, next: { x: 2, y: 2 }, expected: Math.atan2(2, 1) }
    ];
    for (const { previous, joint, next, expected } of cases) {
        assertClose(jointAngle(previous, joint, next), expected, 1e-12, "φ");
    }
    assertClose(Math.abs(jointAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1e-9 })), Math.PI, 1e-6, "full fold");
});

test("closestSegmentPoints on simple geometries", () => {
    const cases = [
        { name: "parallel segments 1 apart", a: [[0, 0], [2, 0]], b: [[0, 1], [2, 1]], distance: 1 },
        { name: "crossing segments (endpoint-to-segment minimum, documented)", a: [[-1, 0], [1, 0]], b: [[0, -1], [0, 1]], distance: 1 },
        { name: "end to end on a line", a: [[0, 0], [1, 0]], b: [[3, 0], [4, 0]], distance: 2 },
        { name: "perpendicular T gap", a: [[0, 0], [2, 0]], b: [[1, 3], [1, 1]], distance: 1, s: 0.5, t: 1 },
        { name: "degenerate point on segment", a: [[1, 2], [1, 2]], b: [[0, 0], [2, 0]], distance: 2, s: 0, t: 0.5 },
        { name: "two coincident points", a: [[1, 1], [1, 1]], b: [[1, 1], [1, 1]], distance: 0 }
    ];
    for (const { name, a, b, distance, s, t } of cases) {
        const [a0, a1, b0, b1] = [...a, ...b].map(([x, y]) => ({ x, y }));
        const closest = closestSegmentPoints(a0, a1, b0, b1);
        assertClose(closest.distance, distance, 1e-12, `${name}: distance`);
        assertClose(Math.hypot(closest.point_a.x - closest.point_b.x, closest.point_a.y - closest.point_b.y), closest.distance, 1e-12, `${name}: points`);
        assert.ok(closest.s >= 0 && closest.s <= 1 && closest.t >= 0 && closest.t <= 1, `${name}: parameters in [0, 1]`);
        if (s !== undefined) {
            assertClose(closest.s, s, 1e-12, `${name}: s`);
            assertClose(closest.t, t, 1e-12, `${name}: t`);
        }
    }
});

test("section lengths stay ℓ to 1e-11 over 2.5 s across N, M, B and g (stable regime)", () => {
    for (const section_count of [1, 5, 10]) {
        for (const end_mass of [0, 0.5]) {
            for (const bending_stiffness of end_mass === 0 ? [0, 0.5] : [0.5]) {
                for (const gravity of [9.81, 30]) {
                    const parameters = withParameters({ section_count, end_mass, bending_stiffness, gravity });
                    let largest = 0;
                    runSteps(parameters, 300, (state) => {
                        assert.ok(allFinite(state), `NaN at N=${section_count} M=${end_mass} B=${bending_stiffness} g=${gravity}`);
                        largest = Math.max(largest, largestLengthError(state, parameters));
                    });
                    assert.ok(largest < 1e-11, `length error ${largest} at N=${section_count} M=${end_mass} B=${bending_stiffness} g=${gravity}`);
                }
            }
        }
    }
});

test("mechanical energy is conserved to a small fraction of (m + M) g L where the scheme is stable", () => {
    const cases = [];
    for (const section_count of [1, 5, 10]) {
        for (const gravity of [9.81, 30]) {
            for (const bending_stiffness of [0, 0.02, 0.5]) {
                cases.push({ section_count, gravity, bending_stiffness, end_mass: 0 });
            }
            cases.push({ section_count, gravity, bending_stiffness: 0.5, end_mass: 0.5 });
        }
    }
    for (const bending_stiffness of [0, 0.02, 0.5]) {
        cases.push({ section_count: 1, gravity: 30, bending_stiffness, end_mass: 5 });
    }
    for (const overrides of cases) {
        const parameters = withParameters(overrides);
        const scale = (parameters.rope_mass + parameters.end_mass) * parameters.gravity * parameters.length;
        const initial = mechanicalEnergy(createInitialState(parameters), parameters);
        let largest_drift = 0;
        runSteps(parameters, 600, (state) => {
            largest_drift = Math.max(largest_drift, Math.abs(mechanicalEnergy(state, parameters) - initial));
        });
        assert.ok(largest_drift < 0.01 * scale, `energy drift ${largest_drift / scale} of (m + M) g L for ${JSON.stringify(overrides)}`);
    }
});

test("energy does not drift secularly: 30 s with a stiff rope and a 0.5 kg weight", () => {
    const parameters = withParameters({ section_count: 10, bending_stiffness: 0.5 });
    const scale = (parameters.rope_mass + parameters.end_mass) * parameters.gravity * parameters.length;
    const initial = mechanicalEnergy(createInitialState(parameters), parameters);
    let largest_drift = 0;
    let largest_speed = 0;
    runSteps(parameters, 3600, (state) => {
        assert.ok(allFinite(state), "NaN or infinity appeared");
        largest_drift = Math.max(largest_drift, Math.abs(mechanicalEnergy(state, parameters) - initial));
        largest_speed = Math.max(largest_speed, ...state.nodes.map((node) => Math.hypot(node.velocity_x, node.velocity_y)));
    });
    assert.ok(largest_drift < 0.02 * scale, `drift ${largest_drift / scale} of (m + M) g L`);
    assert.ok(largest_speed > 1, `rope stopped swinging: max speed ${largest_speed}`);
});

test("known limit (motivates step 5): a heavy weight on a light rope makes the scheme diverge", () => {
    const parameters = withParameters({ section_count: 30, end_mass: 5, bending_stiffness: 0.02 });
    const scale = (parameters.rope_mass + parameters.end_mass) * parameters.gravity * parameters.length;
    const initial = mechanicalEnergy(createInitialState(parameters), parameters);
    let state = createInitialState(parameters);
    let diverged = false;
    for (let i = 0; i < 1200 && !diverged; i++) {
        state = stepSimulation(state, parameters);
        const energy = mechanicalEnergy(state, parameters);
        diverged = !allFinite(state) || !Number.isFinite(energy) || Math.abs(energy - initial) > scale;
    }
    assert.ok(diverged, "expected NaN or an energy drift above (m + M) g L within 10 s");
});

test("known limit (motivates step 5): even N = 5, B = 0 with M = 0.5 gains far more than its energy", () => {
    const parameters = withParameters({ section_count: 5, end_mass: 0.5, bending_stiffness: 0 });
    const scale = (parameters.rope_mass + parameters.end_mass) * parameters.gravity * parameters.length;
    const initial = mechanicalEnergy(createInitialState(parameters), parameters);
    let largest_drift = 0;
    runSteps(parameters, 600, (state) => {
        largest_drift = Math.max(largest_drift, Math.abs(mechanicalEnergy(state, parameters) - initial));
    });
    assert.ok(largest_drift > 0.1 * scale, `drift ${largest_drift / scale} of (m + M) g L is not spurious`);
});

test("a rope hanging straight down stays at rest", () => {
    const cases = [
        { section_count: 10, end_mass: 0.5, bending_stiffness: 0.02 },
        { section_count: 30, end_mass: 0, bending_stiffness: 0.5 },
        { section_count: 30, end_mass: 5, bending_stiffness: 0.5, gravity: 30 }
    ];
    for (const overrides of cases) {
        const parameters = withParameters({ ...overrides, initial_angle: 0 });
        const initial = createInitialState(parameters);
        const final_state = runSteps(parameters, 300, () => {}, initial);
        final_state.nodes.forEach((node, k) => {
            assertClose(node.x, initial.nodes[k].x, 1e-9, `x of node ${k}`);
            assertClose(node.y, initial.nodes[k].y, 1e-9, `y of node ${k}`);
            assertClose(Math.hypot(node.velocity_x, node.velocity_y), 0, 1e-6, `speed of node ${k}`);
        });
    }
});

test("pivot node stays at the origin with zero velocity", () => {
    for (const overrides of [{ section_count: 1 }, { section_count: 10 }, { section_count: 30, end_mass: 5, gravity: 30 }]) {
        const parameters = withParameters(overrides);
        runSteps(parameters, 200, (state) => {
            assert.equal(state.nodes[0].x, 0);
            assert.equal(state.nodes[0].y, 0);
            assert.equal(state.nodes[0].velocity_x, 0);
            assert.equal(state.nodes[0].velocity_y, 0);
        });
    }
});

test("the rope hitbox keeps sections apart while folding over, and without it they would overlap", () => {
    const parameters = withParameters({ section_count: 10, end_mass: 0, bending_stiffness: 0, initial_angle: Math.PI, rope_radius: 0.015 });
    const free_parameters = { ...parameters, rope_radius: 0 };
    let worst_with = 0;
    let worst_without = 0;
    runSteps(parameters, 1200, (state) => {
        assert.ok(allFinite(state), "NaN or infinity appeared");
        worst_with = Math.max(worst_with, worstSelfOverlap(state, parameters, parameters.rope_radius));
    });
    runSteps(free_parameters, 1200, (state) => {
        worst_without = Math.max(worst_without, worstSelfOverlap(state, free_parameters, parameters.rope_radius));
    });
    assert.ok(worst_with <= 0.25 * 2 * parameters.rope_radius, `self overlap ${worst_with}`);
    assert.ok(worst_without > 2 * worst_with, `without hitbox overlap ${worst_without} not larger than with ${worst_with}`);
});

test("rope and weight hitboxes hold in the stable regime (M = 0.5, B = 0.02, N = 10 folding over)", () => {
    const parameters = withParameters({ section_count: 10, bending_stiffness: 0.02, initial_angle: Math.PI, rope_radius: 0.015 });
    let worst_self = 0;
    let worst_weight = 0;
    runSteps(parameters, 1200, (state) => {
        assert.ok(allFinite(state), "NaN or infinity appeared");
        worst_self = Math.max(worst_self, worstSelfOverlap(state, parameters, parameters.rope_radius));
        worst_weight = Math.max(worst_weight, worstWeightOverlap(state, parameters));
    });
    assert.ok(worst_self <= 0.25 * 2 * parameters.rope_radius, `self overlap ${worst_self}`);
    assert.ok(worst_weight <= 0.1 * (parameters.weight_radius + parameters.rope_radius), `weight overlap ${worst_weight}`);
});

/* contactLengthError: largest section length error over a fold-over with active hitbox contacts */
function contactLengthError() {
    const parameters = withParameters({ section_count: 10, end_mass: 0, bending_stiffness: 0, initial_angle: Math.PI, rope_radius: 0.015 });
    let largest = 0;
    runSteps(parameters, 600, (state) => {
        largest = Math.max(largest, largestLengthError(state, parameters));
    });
    return largest;
}

test("with active hitbox contacts the section lengths stay within 1 % of ℓ", () => {
    assert.ok(contactLengthError() < 0.01 * 0.1, `length error ${contactLengthError()}`);
});

test("the hitbox keeps section lengths exact to 1e-11", () => {
    assert.ok(contactLengthError() < 1e-11, `length error ${contactLengthError()}`);
});

test("N = 1 swings like a point-mass pendulum of period 2π √(L / g), whatever M", () => {
    const expected_period = 2 * Math.PI * Math.sqrt(1 / 9.81);
    for (const end_mass of [0, 0.5, 5]) {
        const parameters = withParameters({ section_count: 1, bending_stiffness: 0, initial_angle: 0.05, end_mass });
        const upward_crossings = [];
        let previous_x = createInitialState(parameters).nodes[1].x;
        runSteps(parameters, 1200, (state, i) => {
            const x = state.nodes[1].x;
            if (previous_x < 0 && x >= 0) {
                upward_crossings.push((i + previous_x / (previous_x - x)) / 120);
            }
            previous_x = x;
        });
        assert.ok(upward_crossings.length >= 3, `only ${upward_crossings.length} crossings`);
        assertClose(upward_crossings[2] - upward_crossings[1], expected_period, 0.01 * expected_period, `period for M = ${end_mass}`);
    }
});

test("N = 1 keeps its amplitude over many periods whatever M (no dissipation)", () => {
    for (const end_mass of [0, 0.5, 5]) {
        const parameters = withParameters({ section_count: 1, bending_stiffness: 0, initial_angle: 0.3, end_mass });
        let late_maximum = 0;
        runSteps(parameters, 2400, (state, i) => {
            if (i >= 2000) {
                late_maximum = Math.max(late_maximum, Math.abs(Math.atan2(state.nodes[1].x, -state.nodes[1].y)));
            }
        });
        assertClose(late_maximum, 0.3, 0.003, `amplitude after 17 s for M = ${end_mass}`);
    }
});
