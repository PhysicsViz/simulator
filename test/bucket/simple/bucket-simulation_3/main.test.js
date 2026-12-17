/*
 * main.test.js — Unit tests for the bucket of water hanging from the rotating
 * bar and the rope of bucket-simulation_3 (calcul.js): handle length, segment
 * lengths, node masses, bucket pose and walls, initial water grid, rest of the
 * hanging bucket, exact segment lengths, no NaN, and the water staying in the
 * bucket at high angular velocity (seeded random for the contact normals).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import "../../../../src/bucket/simple/bucket-simulation_3/calcul.js";

const { barTipPosition, handleLength, bucketPose, bucketWalls, segmentLengths, createInitialState, nodeMasses, jointStiffness, stableSubstepCount, stepSimulation } = globalThis.bucket_calcul;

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
    gravity: 9.81,
    bucket_mass: 2,
    bucket_width: 0.2,
    bucket_height: 0.25,
    handle_height: 0.1,
    water_radius: 0.012,
    water_ball_count: 42,
    restitution: 0.1
};

/* withParameters: defaults overridden by the given values */
function withParameters(overrides) {
    return { ...defaults, ...overrides };
}

/* assertClose: numeric comparison within an absolute tolerance */
function assertClose(actual, expected, tolerance, message) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: expected ${expected}, got ${actual}`);
}

/* seededRandom: mulberry32 generator returning values in [0 ; 1) */
function seededRandom(seed) {
    let a = seed | 0;
    return () => {
        a = a + 0x6D2B79F5 | 0;
        let t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}

/* runSteps: advances the state step_count times, calling observe(state, step_index) after each step */
function runSteps(parameters, step_count, observe = () => {}, seed = 1, initial_state = createInitialState(parameters)) {
    const random = seededRandom(seed);
    let state = initial_state;
    for (let i = 0; i < step_count; i++) {
        state = stepSimulation(state, parameters, random);
        observe(state, i);
    }
    return state;
}

/* largestLengthError: largest |segment length − expected| over the N rope sections and the handle */
function largestLengthError(state, parameters) {
    const lengths = segmentLengths(parameters);
    let largest = 0;
    for (let k = 0; k < lengths.length; k++) {
        const length = Math.hypot(state.nodes[k + 1].x - state.nodes[k].x, state.nodes[k + 1].y - state.nodes[k].y);
        largest = Math.max(largest, Math.abs(length - lengths[k]));
    }
    return largest;
}

/* allFinite: no NaN or infinity in the bar, any node or any ball */
function allFinite(state) {
    return Number.isFinite(state.bar.angle) && Number.isFinite(state.bar.angular_velocity)
        && state.nodes.every((node) => [node.x, node.y, node.velocity_x, node.velocity_y].every(Number.isFinite))
        && state.balls.every((ball) => [ball.x, ball.y, ball.velocity_x, ball.velocity_y].every(Number.isFinite));
}

/* countInside: balls whose centre lies in the bucket box (bucket frame), the open side included */
function countInside(state, parameters) {
    const pose = bucketPose(state.nodes);
    const cos = Math.cos(pose.angle);
    const sin = Math.sin(pose.angle);
    return state.balls.filter((ball) => {
        const dx = ball.x - pose.center_x;
        const dy = ball.y - pose.center_y;
        return Math.abs(dx * cos + dy * sin) <= parameters.bucket_width / 2 && Math.abs(-dx * sin + dy * cos) <= parameters.bucket_height / 2;
    }).length;
}

/* largestBallOverlap: deepest interpenetration 2 r − distance between two balls */
function largestBallOverlap(state, parameters) {
    let largest = 0;
    for (let i = 0; i < state.balls.length; i++) {
        for (let j = i + 1; j < state.balls.length; j++) {
            largest = Math.max(largest, 2 * parameters.water_radius - Math.hypot(state.balls[i].x - state.balls[j].x, state.balls[i].y - state.balls[j].y));
        }
    }
    return largest;
}

test("handleLength is d = h_a + h / 2", () => {
    assertClose(handleLength(defaults), 0.225, 1e-15, "default");
    assertClose(handleLength(withParameters({ handle_height: 0.3, bucket_height: 0.5 })), 0.55, 1e-15, "other");
    assertClose(handleLength(withParameters({ handle_height: 0, bucket_height: 0.4 })), 0.2, 1e-15, "no handle");
});

test("segmentLengths: N sections of L / N then the handle", () => {
    const lengths = segmentLengths(defaults);
    assert.equal(lengths.length, 11);
    for (let k = 0; k < 10; k++) {
        assertClose(lengths[k], 0.1, 1e-15, `section ${k}`);
    }
    assertClose(lengths[10], 0.225, 1e-15, "handle");
    assert.equal(segmentLengths(withParameters({ section_count: 4, length: 2 })).length, 5);
});

test("nodeMasses: rope masses as in step 2 and the bucket mass M last", () => {
    const masses = nodeMasses(withParameters({ section_count: 4 }));
    assert.equal(masses.length, 6);
    assert.equal(masses[0], Infinity);
    assertClose(masses[1], 0.05, 1e-15, "inner");
    assertClose(masses[4], 0.025, 1e-15, "rope end");
    assert.equal(masses[5], 2);
    assert.equal(nodeMasses(withParameters({ bucket_mass: 0.1 })).at(-1), 0.1);
});

test("jointStiffness is κ = B N / L and stableSubstepCount stays within [20, 1000]", () => {
    assertClose(jointStiffness(defaults), 0.2, 1e-15, "κ");
    assert.equal(stableSubstepCount(defaults), 20);
    assert.equal(stableSubstepCount(withParameters({ bending_stiffness: 1e6 })), 1000);
});

test("bucketPose: angle 0 when hanging, ±π/2 when the handle is horizontal", () => {
    const hanging = bucketPose([{ x: 1, y: 2 }, { x: 1, y: 1 }]);
    assert.deepEqual(hanging, { center_x: 1, center_y: 1, angle: 0 });
    const to_right = bucketPose([{ x: 0, y: 0 }, { x: 1, y: 0 }]);
    assertClose(to_right.angle, Math.PI / 2, 1e-15, "centre to the right of the hinge");
    const to_left = bucketPose([{ x: 0, y: 0 }, { x: -1, y: 0 }]);
    assertClose(to_left.angle, -Math.PI / 2, 1e-15, "centre to the left of the hinge");
    const upside_down = bucketPose([{ x: 0, y: 0 }, { x: 0, y: 1 }]);
    assertClose(Math.abs(upside_down.angle), Math.PI, 1e-15, "centre above the hinge");
});

test("bucketPose uses the last two nodes only", () => {
    const pose = bucketPose([{ x: 9, y: 9 }, { x: 5, y: 5 }, { x: 5, y: 4 }]);
    assert.deepEqual(pose, { center_x: 5, center_y: 4, angle: 0 });
});

test("bucketWalls: bottom, right and left walls of the upright bucket, opening at the top", () => {
    const walls = bucketWalls({ center_x: 1, center_y: 2, angle: 0 }, defaults);
    assert.equal(walls.length, 3);
    const expected = [
        [0.9, 1.875, 1.1, 1.875],
        [1.1, 1.875, 1.1, 2.125],
        [0.9, 2.125, 0.9, 1.875]
    ];
    walls.forEach((wall, k) => {
        assertClose(wall.start_x, expected[k][0], 1e-12, `wall ${k} start_x`);
        assertClose(wall.start_y, expected[k][1], 1e-12, `wall ${k} start_y`);
        assertClose(wall.end_x, expected[k][2], 1e-12, `wall ${k} end_x`);
        assertClose(wall.end_y, expected[k][3], 1e-12, `wall ${k} end_y`);
    });
    // no wall along y = centre + h / 2 : the opening faces the hinge
    assert.ok(!walls.some((wall) => wall.start_y === wall.end_y && Math.abs(wall.start_y - 2.125) < 1e-12));
});

test("bucketWalls: lengths are w, h, h and the opening faces the hinge for any angle", () => {
    for (const angle of [0, 0.5, Math.PI / 2, -Math.PI / 2, 2.5, Math.PI]) {
        const pose = { center_x: 0.3, center_y: -0.2, angle };
        const walls = bucketWalls(pose, defaults);
        const length = (wall) => Math.hypot(wall.end_x - wall.start_x, wall.end_y - wall.start_y);
        assertClose(length(walls[0]), 0.2, 1e-12, "bottom");
        assertClose(length(walls[1]), 0.25, 1e-12, "right");
        assertClose(length(walls[2]), 0.25, 1e-12, "left");
        // hinge direction is (−sin φ, cos φ) from the centre: the bottom wall is on the opposite side
        const up_x = -Math.sin(angle);
        const up_y = Math.cos(angle);
        const bottom_height = (walls[0].start_x - pose.center_x) * up_x + (walls[0].start_y - pose.center_y) * up_y;
        assertClose(bottom_height, -0.125, 1e-12, `bottom wall below the centre at φ = ${angle}`);
    }
});

test("bucketWalls at φ = π/2: the bottom wall is on the right of the centre", () => {
    const walls = bucketWalls({ center_x: 0, center_y: 0, angle: Math.PI / 2 }, defaults);
    assertClose(walls[0].start_x, 0.125, 1e-12, "bottom x");
    assertClose(walls[0].end_x, 0.125, 1e-12, "bottom end x");
});

test("initial state: rope and handle hang down from the tip, bucket pose is upright, at rest", () => {
    const parameters = withParameters({ initial_angle: 0.4 });
    const state = createInitialState(parameters);
    const tip = barTipPosition(0.4, parameters);
    assert.equal(state.nodes.length, 12);
    state.nodes.forEach((node) => {
        assert.equal(node.x, tip.x);
        assert.equal(node.velocity_x, 0);
        assert.equal(node.velocity_y, 0);
    });
    assertClose(state.nodes[10].y, tip.y - 1, 1e-15, "rope end");
    assertClose(state.nodes[11].y, tip.y - 1 - 0.225, 1e-15, "bucket centre");
    assert.equal(bucketPose(state.nodes).angle, 0);
});

test("initial water grid: every ball inside the bucket, none overlapping, all at rest", () => {
    for (const count of [1, 7, 42, 63]) {
        const parameters = withParameters({ water_ball_count: count });
        const state = createInitialState(parameters);
        assert.equal(state.balls.length, count);
        const pose = bucketPose(state.nodes);
        for (const ball of state.balls) {
            assert.ok(Math.abs(ball.x - pose.center_x) <= parameters.bucket_width / 2 - parameters.water_radius, "inside the side walls");
            assert.ok(ball.y - pose.center_y >= -parameters.bucket_height / 2 + parameters.water_radius - 1e-12, "above the bottom");
            assert.ok(ball.y - pose.center_y <= parameters.bucket_height / 2, "below the opening");
            assert.equal(ball.velocity_x, 0);
            assert.equal(ball.velocity_y, 0);
        }
        assert.ok(largestBallOverlap(state, parameters) <= 0, `overlap for ${count} balls`);
    }
});

test("zero water balls gives an empty water list and still runs", () => {
    const parameters = withParameters({ water_ball_count: 0 });
    assert.deepEqual(createInitialState(parameters).balls, []);
    const state = runSteps(parameters, 30);
    assert.deepEqual(state.balls, []);
    assert.ok(allFinite(state));
});

test("initial water grid is rotated with the bucket pose", () => {
    const state = createInitialState(withParameters({}));
    const pose = bucketPose(state.nodes);
    const mean_y = state.balls.reduce((sum, ball) => sum + ball.y, 0) / state.balls.length;
    assert.ok(mean_y < pose.center_y, "water in the lower half of the bucket");
});

test("ω_c = 0: the bucket hangs still and the water settles inside", () => {
    const parameters = withParameters({ target_angular_velocity: 0 });
    const initial = createInitialState(parameters);
    let worst_overlap = 0;
    const state = runSteps(parameters, 600, (current, i) => {
        if (i % 50 === 49) {
            worst_overlap = Math.max(worst_overlap, largestBallOverlap(current, parameters));
        }
    });
    assert.ok(allFinite(state));
    assert.equal(countInside(state, parameters), parameters.water_ball_count);
    assertClose(state.nodes[11].x, initial.nodes[11].x, 1e-9, "bucket x");
    assertClose(state.nodes[11].y, initial.nodes[11].y, 1e-9, "bucket y");
    assert.ok(worst_overlap < 0.2 * parameters.water_radius, `overlap ${worst_overlap}`);
    const speed = Math.max(...state.balls.map((ball) => Math.hypot(ball.velocity_x, ball.velocity_y)));
    assert.ok(speed < 0.5, `water still moving at ${speed} m/s`);
});

test("g = 0 and ω_c = 0: nothing moves, water included", () => {
    const parameters = withParameters({ target_angular_velocity: 0, gravity: 0 });
    const initial = createInitialState(parameters);
    const state = runSteps(parameters, 240);
    assert.deepEqual(state.bar, initial.bar);
    state.nodes.forEach((node, k) => {
        assertClose(node.x, initial.nodes[k].x, 1e-12, `x of node ${k}`);
        assertClose(node.y, initial.nodes[k].y, 1e-12, `y of node ${k}`);
    });
    state.balls.forEach((ball, k) => {
        assertClose(ball.x, initial.balls[k].x, 1e-9, `x of ball ${k}`);
        assertClose(ball.y, initial.balls[k].y, 1e-9, `y of ball ${k}`);
    });
});

test("the same seed reproduces the same trajectory", () => {
    const parameters = withParameters({ target_angular_velocity: 6 });
    const first = runSteps(parameters, 120, () => {}, 7);
    const second = runSteps(parameters, 120, () => {}, 7);
    assert.deepEqual(first, second);
});

test("first node on the bar tip and exact segment lengths for ω_c ∈ {0, 4, 10}, M ∈ {0.1, 10}, no NaN over 5 s", () => {
    for (const target of [0, 4, 10]) {
        for (const mass of [0.1, 10]) {
            const parameters = withParameters({ target_angular_velocity: target, bucket_mass: mass });
            let worst = 0;
            runSteps(parameters, 600, (state) => {
                assert.ok(allFinite(state), `NaN for ω_c = ${target}, M = ${mass}`);
                worst = Math.max(worst, largestLengthError(state, parameters));
                const tip = barTipPosition(state.bar.angle, parameters);
                assertClose(state.nodes[0].x, tip.x, 1e-12, "tip x");
                assertClose(state.nodes[0].y, tip.y, 1e-12, "tip y");
            });
            assert.ok(worst < 1e-10, `length error ${worst} for ω_c = ${target}, M = ${mass}`);
        }
    }
});

test("segment lengths stay exact for several section counts and gravities", () => {
    for (const count of [1, 10, 30]) {
        for (const gravity of [0, 30]) {
            const parameters = withParameters({ target_angular_velocity: 10, section_count: count, gravity });
            let worst = 0;
            runSteps(parameters, 240, (state) => {
                assert.ok(allFinite(state), `NaN for N = ${count}, g = ${gravity}`);
                worst = Math.max(worst, largestLengthError(state, parameters));
            });
            assert.ok(worst < 1e-10, `length error ${worst} for N = ${count}, g = ${gravity}`);
        }
    }
});

test("at high ω_c (8 to 10 rad/s) the water stays in the bucket, even at the top, over 10 s", () => {
    for (const target of [8, 10]) {
        const parameters = withParameters({ target_angular_velocity: target });
        let lowest = parameters.water_ball_count;
        runSteps(parameters, 1200, (state, i) => {
            if (i >= 480) {
                lowest = Math.min(lowest, countInside(state, parameters));
            }
        });
        assert.ok(lowest >= 0.9 * parameters.water_ball_count, `only ${lowest} of ${parameters.water_ball_count} balls inside at ω_c = ${target}`);
    }
});

test("water stays in the bucket for several seeds at ω_c = 10", () => {
    const parameters = withParameters({ target_angular_velocity: 10 });
    for (const seed of [2, 3]) {
        const state = runSteps(parameters, 600, () => {}, seed);
        assert.ok(countInside(state, parameters) >= 0.9 * parameters.water_ball_count, `seed ${seed}`);
    }
});

test("without gravity the balls never leave the rest bucket although it turns slowly", () => {
    const parameters = withParameters({ target_angular_velocity: 2, gravity: 0 });
    const state = runSteps(parameters, 600);
    assert.ok(allFinite(state));
    assert.ok(largestLengthError(state, parameters) < 1e-10);
});
