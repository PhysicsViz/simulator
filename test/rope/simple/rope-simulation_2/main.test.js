/*
 * main.test.js — Unit tests for the rigid-section rope of rope-simulation_2
 * (calcul.js): initial node layout, inverse masses [0, 1, …, 1, 2], fixed
 * pivot, section lengths staying L / N, and no mutation of the input state.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/rope/simple/rope-simulation_2/calcul.js";

const { createInitialState, nodeInverseMasses, stepSimulation } = globalThis.rope_calcul;

const parameters = {
    length: 1,
    initial_angle: Math.PI / 2,
    gravity: 9.81,
    section_count: 10,
    time_step: 1 / 120,
    substep_count: 20,
    projection_passes: 4
};

/* assertClose: numeric comparison within a tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) < tolerance, `${message}: expected ${expected}, got ${actual}`);
}

/* sectionLengths: distance between consecutive nodes */
function sectionLengths(state) {
    return state.nodes.slice(1).map((node, i) => Math.hypot(node.x - state.nodes[i].x, node.y - state.nodes[i].y));
}

test("createInitialState gives N + 1 nodes at rest, evenly spaced, from the pivot", () => {
    const state = createInitialState(parameters);
    assert.equal(state.nodes.length, 11);
    assertClose(state.nodes[0].x, 0, 1e-12, "pivot x");
    assertClose(state.nodes[0].y, 0, 1e-12, "pivot y");
    state.nodes.forEach((node, i) => {
        assertClose(node.x, i / 10, 1e-12, `x of node ${i}`);
        assertClose(node.y, 0, 1e-12, `y of node ${i}`);
        assert.equal(node.velocity_x, 0);
        assert.equal(node.velocity_y, 0);
    });
});

test("createInitialState honours a hanging initial angle", () => {
    const state = createInitialState({ ...parameters, initial_angle: 0 });
    assertClose(state.nodes[10].x, 0, 1e-12, "x");
    assertClose(state.nodes[10].y, -1, 1e-12, "y");
});

test("nodeInverseMasses is [0, 1, …, 1, 2]", () => {
    assert.deepEqual(nodeInverseMasses(10), [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
    assert.deepEqual(nodeInverseMasses(1), [0, 2]);
    assert.deepEqual(nodeInverseMasses(2), [0, 1, 2]);
});

test("stepSimulation keeps the pivot fixed and does not mutate the input", () => {
    const state = createInitialState(parameters);
    const snapshot = structuredClone(state);
    let current = state;
    for (let i = 0; i < 120; i++) {
        current = stepSimulation(current, parameters);
        assert.deepEqual(current.nodes[0], snapshot.nodes[0]);
    }
    assert.deepEqual(state, snapshot);
});

test("section lengths stay L / N over 5 s of free swing", () => {
    let state = createInitialState(parameters);
    for (let i = 0; i < 600; i++) {
        state = stepSimulation(state, parameters);
        sectionLengths(state).forEach((length, j) => assertClose(length, 0.1, 2e-3, `section ${j} at step ${i}`));
    }
});

test("the rope falls under gravity from the horizontal", () => {
    let state = createInitialState(parameters);
    for (let i = 0; i < 12; i++) {
        state = stepSimulation(state, parameters);
    }
    assert.ok(state.nodes[10].y < -1e-3, "free end must have dropped");
    assert.ok(state.nodes[10].velocity_y < 0, "free end moves down");
});

test("a rope hanging straight stays at rest", () => {
    const hanging = { ...parameters, initial_angle: 0 };
    let state = createInitialState(hanging);
    for (let i = 0; i < 120; i++) {
        state = stepSimulation(state, hanging);
    }
    state.nodes.forEach((node, i) => {
        assertClose(node.x, 0, 1e-9, `x of node ${i}`);
        assertClose(node.y, -i / 10, 1e-3, `y of node ${i}`);
    });
});
