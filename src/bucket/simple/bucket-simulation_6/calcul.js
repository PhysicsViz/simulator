/*
 * calcul.js — Physics of the bucket-simulation sandbox, step 6 (same physics
 * as step 5, only the view changes): the scene of step 4 (a bucket of
 * water on the rope carried by the rotating bar), now
 * started like a hand swinging a bucket: gentle swings back and forth of
 * growing amplitude, then a launch over the top, then turns at ω_c, and a
 * restart after a set number of turns.
 * Bar: length L_b, turning in the vertical plane about a fixed pivot; its
 * motion is imposed by a motor (which supplies whatever torque this
 * requires) steered like a hand that feels the bucket. θ = φ + π/2 is the bar
 * angle from the downward vertical (φ counter-clockwise from the +x axis),
 * θ_b the angle of the bucket centre seen from the pivot, θ_b' its angular
 * velocity, R = L_b + L + d and ε_b = θ_b'² / 2 + (g / R) (1 − cos(θ_b)) the
 * bucket's energy per unit mass and per R² as if bar, rope and bucket formed
 * one rigid pendulum.
 *  - "swing" and "launch": the bar follows a target slightly ahead of the
 *    bucket, θ'' = K_p (θ_b + λ − θ) + K_d (θ_b' − θ') with
 *    K_p = FOLLOW_STIFFNESS g / R and K_d = 2 FOLLOW_DAMPING_RATIO √K_p
 *    (tracking as fast as the pendulum swings, whatever g and R); the lead
 *    λ = clamp(LEAD_GAIN (ε_ref − ε_b), ±λ_max) (τ + (1 − τ²) cos(Ω t)),
 *    τ = tanh(θ_b' / SMOOTH_SPEED), Ω = √(g / R), puts the hand ahead of the
 *    bucket along its motion while its energy is below ε_ref, so the rope
 *    pulls it forward (and, while the bucket is almost still, at the natural
 *    period of the pendulum, which starts the swings from rest). In "swing"
 *    ε_ref rises linearly to ε_s = (g / R) (1 − cos(SWING_AMPLITUDE)) over
 *    n_s small-angle periods 2π √(R / g), λ_max = asin(min(1, SWING_LEAD R / L_b))
 *    (the bar tip moves aside by a fixed fraction of R, whatever L_b); "launch" starts
 *    at the first end of a bucket swing after that when the bucket is about
 *    to move in the direction of ω_c, with ε_ref = ε_l, the energy giving
 *    θ_b'² = TOP_MARGIN g / L_b at the top (ε_l = θ_b'² / 2 + 2 g / R), fast
 *    enough for the rope to stay taut and aligned there (seen from the bar,
 *    the bucket is an inverted pendulum at the top unless L_b θ'² > g),
 *    λ_max = asin(min(1, LAUNCH_LEAD R / L_b)), the lead acting only on the swings toward ω_c
 *    (factor max(0, τ sign(ω_c)) instead of the natural-period term), so
 *    the bucket goes over the top in the direction of ω_c; every lead is
 *    capped at LARGEST_LEAD_ANGLE;
 *  - "hold", once the bucket passes the top in the direction of ω_c: θ'' = clamp(HOLD_GAIN (ω_c − θ')
 *    + FOLLOW_GAIN (θ_b' − θ'), ±HOLD_ACCELERATION): the bar settles at ω_c
 *    while following the bucket's angular velocity a little, which damps the
 *    swing of the bucket around the bar.
 * Without gravity there is nothing to swing: the bar goes straight to
 * "hold". With ω_c = 0 it keeps swinging. Each bar substep is a
 * semi-implicit Euler step (θ' then θ), with the bucket of the previous
 * substep.
 * Cycle: once the bar has made n_t full turns in "hold", the scene restarts
 * from rest with a full bucket (cycleIsOver, tested by the page).
 * Limits: at ω_c the gravity still forces a swing of the bucket around the
 * bar of about g / (ω_c² (L + d − L_b)); the bar's angular velocity varies
 * a little around ω_c because it follows the bucket.
 * Rope: inextensible, length L, mass m, N rigid sections of length ℓ = L / N,
 * hinged to the bar tip, torsion springs κ = B / ℓ at its inner joints
 * (U = κ φ_j² / 2), section masses lumped half on each end node, capsule
 * hitbox of radius r (frictionless, perfectly inelastic, no contact with the
 * bar).
 * Bucket: an open rectangular box (inner width w, height h) hanging by its
 * handle from the rope end through a free hinge. The handle and the bucket
 * form one rigid segment of length d = h_a + h / 2 from the hinge to the
 * centre of the bucket, where its whole mass M (bucket and water) is lumped;
 * its axis stays along that segment, opening toward the rope (the bucket's
 * own moment of inertia about its centre is neglected). The bucket is a disc
 * of radius w / 2 around its centre for the rope hitbox.
 * Water: equal balls of radius r_e inside the bucket (at most as many as fit
 * on the starting grid, waterCapacity), as in the fluid
 * progression: semi-implicit Euler under gravity, ball-ball and ball-wall
 * collisions with a coefficient of restitution e, resolved by repeated passes
 * against the moving bucket walls. One-way coupling: the walls drive the
 * water, but the water does not act back on the bucket (its mass is already
 * counted in M as if it moved with the bucket); balls that leave the bucket
 * fall freely.
 * Integration of bar, rope and bucket (as in the rope's step 5): each substep
 * advances the bar, kicks the velocities with gravity and the joint springs,
 * drifts the nodes, places the first node at the new bar tip, projects the
 * nodes back onto exact segment lengths (Newton on the tridiagonal system of
 * the N + 1 length constraints, gradients at the current positions), removes
 * the hitbox overlaps, projects again, then sets v = (x_new − x_old) / Δt.
 * Stable for any tension, at the price of a numerical dissipation of order
 * Δt. Each substep is short enough for the stiffest joint spring,
 * ω_κ = 4 √(κ / (m_min ℓ²)), with ω_κ Δt ≤ 1. The water follows in
 * BALL_SUBSTEPS substeps per time step, the bucket walls moving between the
 * poses recorded during the rope substeps.
 * Starts at rest (t = 0): bar at its initial angle, rope and bucket hanging straight
 * down from its tip, water settled on grid positions near the bottom.
 * World frame: origin at the bar pivot, x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    const MIN_SUBSTEP_COUNT = 20;
    const MAX_SUBSTEP_COUNT = 1000;
    const MAX_NEWTON_ITERATIONS = 200;
    const CONSTRAINT_TOLERANCE = 1e-12;
    const BALL_SUBSTEPS = 4;
    const MINIMUM_PASSES = 10;
    const MAXIMUM_PASSES = 100;
    const CONVERGENCE_TOLERANCE = 0.02;
    const NEIGHBOUR_REFRESH_PASSES = 10;
    const CONTACT_NOISE_ANGLE = 20 * Math.PI / 180;
    const BALL_GAP = 0.002;
    const SWING_AMPLITUDE = 60 * Math.PI / 180;
    const SWING_LEAD = 0.05;
    const LAUNCH_LEAD = 0.19;
    const LEAD_GAIN = 0.5;
    const SMOOTH_SPEED = 0.2;
    const TOP_MARGIN = 1.5;
    const LARGEST_LEAD_ANGLE = 60 * Math.PI / 180;
    const FOLLOW_STIFFNESS = 7;
    const FOLLOW_DAMPING_RATIO = 0.95;
    const HOLD_GAIN = 1;
    const FOLLOW_GAIN = 6;
    const HOLD_ACCELERATION = 3;

    /* barTipPosition: free end of the bar, (L_b cos(φ), L_b sin(φ)) */
    function barTipPosition(angle, parameters) {
        return { x: parameters.bar_length * Math.cos(angle), y: parameters.bar_length * Math.sin(angle) };
    }

    /* pendulumRadius: R = L_b + L + d, pivot to bucket centre when rope and bucket lie along the bar */
    function pendulumRadius(parameters) {
        return parameters.bar_length + parameters.length + handleLength(parameters);
    }

    /* bucketPolar: angle θ_b of the bucket centre from the downward vertical seen from the pivot, and its angular velocity θ_b' = (x v_y − y v_x) / (x² + y²) */
    function bucketPolar(node) {
        const radius_squared = node.x * node.x + node.y * node.y;
        return {
            angle: Math.atan2(node.x, -node.y),
            angular_velocity: radius_squared > 0 ? (node.x * node.velocity_y - node.y * node.velocity_x) / radius_squared : 0
        };
    }

    /* bucketEnergy: ε_b = θ_b'² / 2 + (g / R) (1 − cos(θ_b)) (s⁻²) */
    function bucketEnergy(bucket, parameters) {
        return bucket.angular_velocity * bucket.angular_velocity / 2 + parameters.gravity / pendulumRadius(parameters) * (1 - Math.cos(bucket.angle));
    }

    /* wrapAngle: angle brought back to (−π ; π] */
    function wrapAngle(angle) {
        return Math.atan2(Math.sin(angle), Math.cos(angle));
    }

    /* swingDuration: n_s small-angle periods of the rigid pendulum, n_s 2π √(R / g) */
    function swingDuration(parameters) {
        return parameters.swing_count * 2 * Math.PI * Math.sqrt(pendulumRadius(parameters) / parameters.gravity);
    }

    /* swingEnergy: ε_s = (g / R) (1 − cos(SWING_AMPLITUDE)), energy of the last swings */
    function swingEnergy(parameters) {
        return parameters.gravity / pendulumRadius(parameters) * (1 - Math.cos(SWING_AMPLITUDE));
    }

    /* launchEnergy: ε_l = θ_top'² / 2 + 2 g / R with θ_top'² = TOP_MARGIN g / L_b */
    function launchEnergy(parameters) {
        return TOP_MARGIN * parameters.gravity / parameters.bar_length / 2 + 2 * parameters.gravity / pendulumRadius(parameters);
    }

    /* createBar: bar at rest pointing down, swinging first (straight to "hold" without gravity) */
    function createBar(parameters) {
        return { angle: parameters.initial_angle, angular_velocity: 0, phase: parameters.gravity > 0 ? "swing" : "hold", hold_angle: parameters.initial_angle };
    }

    /* barAcceleration: θ'' of the current phase, given the bucket (see the file header) */
    function barAcceleration(bar, bucket, time, parameters) {
        if (bar.phase === "hold") {
            const change = HOLD_GAIN * (parameters.target_angular_velocity - bar.angular_velocity) + FOLLOW_GAIN * (bucket.angular_velocity - bar.angular_velocity);
            return Math.max(-HOLD_ACCELERATION, Math.min(HOLD_ACCELERATION, change));
        }
        const is_swing = bar.phase === "swing";
        const reference_energy = is_swing ? swingEnergy(parameters) * Math.min(1, time / swingDuration(parameters)) : launchEnergy(parameters);
        const frequency_squared = parameters.gravity / pendulumRadius(parameters);
        const largest_lead = Math.min(LARGEST_LEAD_ANGLE, Math.asin(Math.min(1, (is_swing ? SWING_LEAD : LAUNCH_LEAD) * pendulumRadius(parameters) / parameters.bar_length)));
        const stiffness = FOLLOW_STIFFNESS * frequency_squared;
        const along_motion = Math.tanh(bucket.angular_velocity / SMOOTH_SPEED);
        const turn_direction = Math.sign(parameters.target_angular_velocity);
        const direction = is_swing
            ? along_motion + (1 - along_motion * along_motion) * Math.cos(Math.sqrt(frequency_squared) * time)
            : turn_direction * Math.max(0, turn_direction * along_motion);
        const lead = Math.max(-largest_lead, Math.min(largest_lead, LEAD_GAIN * (reference_energy - bucketEnergy(bucket, parameters)))) * direction;
        const bar_angle = bar.angle + Math.PI / 2;
        return stiffness * wrapAngle(bucket.angle + lead - bar_angle) + 2 * FOLLOW_DAMPING_RATIO * Math.sqrt(stiffness) * (bucket.angular_velocity - bar.angular_velocity);
    }

    /* advanceBar: one semi-implicit Euler substep of the bar from time, then the phase changes ("swing" → "launch" at an end of a bucket swing turning toward ω_c, "launch" → "hold" when the bucket passes the top in the direction of ω_c, θ_b jumping across ±π) */
    function advanceBar(bar, bucket, previous_bucket, time, parameters, duration) {
        const angular_velocity = bar.angular_velocity + barAcceleration(bar, bucket, time, parameters) * duration;
        const angle = bar.angle + angular_velocity * duration;
        const direction = Math.sign(parameters.target_angular_velocity);
        let phase = bar.phase;
        let hold_angle = bar.hold_angle;
        if (phase === "swing" && direction !== 0 && time + duration >= swingDuration(parameters) && previous_bucket.angular_velocity * direction <= 0 && bucket.angular_velocity * direction > 0) {
            phase = "launch";
        } else if (phase === "launch" && direction * previous_bucket.angle > Math.PI / 2 && direction * bucket.angle < -Math.PI / 2) {
            phase = "hold";
            hold_angle = angle;
        }
        return { angle, angular_velocity, phase, hold_angle };
    }

    /* turnsAtTarget: full turns made by the bar since it reached the top, |φ − φ_hold| / (2π), 0 before */
    function turnsAtTarget(state) {
        return state.bar.phase === "hold" ? Math.abs(state.bar.angle - state.bar.hold_angle) / (2 * Math.PI) : 0;
    }

    /* cycleIsOver: the bar has made n_t full turns in "hold" */
    function cycleIsOver(state, parameters) {
        return turnsAtTarget(state) >= parameters.turns_per_cycle;
    }

    /* handleLength: d = h_a + h / 2, from the hinge at the rope end to the centre of the bucket */
    function handleLength(parameters) {
        return parameters.handle_height + parameters.bucket_height / 2;
    }

    /* bucketPose: centre of the bucket (last node) and its angle, the axis from the hinge to the centre pointing toward the bottom (angle 0 when hanging straight down) */
    function bucketPose(nodes) {
        const hinge = nodes[nodes.length - 2];
        const centre = nodes[nodes.length - 1];
        return { center_x: centre.x, center_y: centre.y, angle: Math.atan2(centre.x - hinge.x, hinge.y - centre.y) };
    }

    /* waterGrid: columns and rows of the starting grid, pitch 2 r_e + gap, as many as fit inside w × h */
    function waterGrid(parameters) {
        const pitch = 2 * parameters.water_radius + BALL_GAP;
        return {
            pitch,
            columns: Math.max(0, Math.floor((parameters.bucket_width - BALL_GAP) / pitch)),
            rows: Math.max(0, Math.floor((parameters.bucket_height - BALL_GAP) / pitch))
        };
    }

    /* waterCapacity: largest number of balls of the starting grid, columns × rows */
    function waterCapacity(parameters) {
        const grid = waterGrid(parameters);
        return grid.columns * grid.rows;
    }

    /* createWaterGrid: min(n_e, capacity) water balls at rest on a grid filling the bucket from the bottom (BALL_GAP between neighbouring surfaces) */
    function createWaterGrid(parameters, pose) {
        const { pitch, columns } = waterGrid(parameters);
        const ball_count = Math.min(parameters.water_ball_count, waterCapacity(parameters));
        const rows = Math.ceil(ball_count / Math.max(1, columns));
        const balls = [];
        for (let i = 0; i < ball_count; i++) {
            const local_x = (i % columns - (columns - 1) / 2) * pitch;
            const local_y = -parameters.bucket_height / 2 + pitch / 2 + (rows - 1 - Math.floor(i / columns)) * pitch;
            balls.push({
                x: pose.center_x + local_x * Math.cos(pose.angle) - local_y * Math.sin(pose.angle),
                y: pose.center_y + local_x * Math.sin(pose.angle) + local_y * Math.cos(pose.angle),
                velocity_x: 0,
                velocity_y: 0
            });
        }
        return balls;
    }

    /* createInitialState: bar at rest at the initial angle, N + 1 rope nodes and the bucket centre at rest hanging straight down from its tip, water near the bottom of the bucket */
    function createInitialState(parameters) {
        const section_length = parameters.length / parameters.section_count;
        const tip = barTipPosition(parameters.initial_angle, parameters);
        const nodes = [];
        for (let i = 0; i <= parameters.section_count; i++) {
            nodes.push({ x: tip.x, y: tip.y - i * section_length, velocity_x: 0, velocity_y: 0 });
        }
        nodes.push({ x: tip.x, y: tip.y - parameters.length - handleLength(parameters), velocity_x: 0, velocity_y: 0 });
        return { time: 0, bar: createBar(parameters), nodes, balls: createWaterGrid(parameters, bucketPose(nodes)) };
    }

    /* nodeMasses: first node driven by the bar (infinite mass), inner rope nodes m / N, rope end (hinge) m / (2 N), bucket centre M */
    function nodeMasses(parameters) {
        const section_mass = parameters.rope_mass / parameters.section_count;
        const masses = [Infinity];
        for (let i = 1; i <= parameters.section_count; i++) {
            masses.push(i === parameters.section_count ? section_mass / 2 : section_mass);
        }
        masses.push(parameters.bucket_mass);
        return masses;
    }

    /* segmentLengths: ℓ for the N rope sections, d for the handle segment */
    function segmentLengths(parameters) {
        const lengths = new Array(parameters.section_count).fill(parameters.length / parameters.section_count);
        lengths.push(handleLength(parameters));
        return lengths;
    }

    /* jointStiffness: κ = B / ℓ = B N / L, torsion stiffness of one joint */
    function jointStiffness(parameters) {
        return parameters.bending_stiffness * parameters.section_count / parameters.length;
    }

    /* stableSubstepCount: substeps so that ω_κ Δt ≤ 1, with ω_κ = 4 √(κ / (m_min ℓ²)) (Gershgorin bound of the joint springs) */
    function stableSubstepCount(parameters) {
        const lightest_mass = Math.min(...nodeMasses(parameters).slice(1));
        const section_length = parameters.length / parameters.section_count;
        const highest_frequency = 4 * Math.sqrt(jointStiffness(parameters) / (lightest_mass * section_length * section_length));
        const substep_count = Math.ceil(parameters.time_step * highest_frequency);
        return Math.min(Math.max(substep_count, MIN_SUBSTEP_COUNT), MAX_SUBSTEP_COUNT);
    }

    /* signedAngle: signed angle φ from vector (a_x, a_y) to vector (b_x, b_y), in (−π, π] */
    function signedAngle(a_x, a_y, b_x, b_y) {
        return Math.atan2(a_x * b_y - a_y * b_x, a_x * b_x + a_y * b_y);
    }

    /* jointAngle: signed angle φ from section (previous → joint) to section (joint → next) */
    function jointAngle(previous, joint, next) {
        return signedAngle(joint.x - previous.x, joint.y - previous.y, next.x - joint.x, next.y - joint.y);
    }

    /* createWorkspace: flat buffers for N + 1 nodes and N sections, filled from the state */
    function createWorkspace(state, parameters) {
        const node_count = state.nodes.length;
        const section_count = node_count - 1;
        const masses = nodeMasses(parameters);
        const workspace = {
            node_count,
            section_count,
            position_x: new Float64Array(node_count),
            position_y: new Float64Array(node_count),
            old_position_x: new Float64Array(node_count),
            old_position_y: new Float64Array(node_count),
            velocity_x: new Float64Array(node_count),
            velocity_y: new Float64Array(node_count),
            force_x: new Float64Array(node_count),
            force_y: new Float64Array(node_count),
            mass: new Float64Array(masses),
            inverse_mass: new Float64Array(masses.map((mass) => 1 / mass)),
            section_x: new Float64Array(section_count),
            section_y: new Float64Array(section_count),
            lower: new Float64Array(section_count),
            diagonal: new Float64Array(section_count),
            upper: new Float64Array(section_count),
            right: new Float64Array(section_count),
            modified_upper: new Float64Array(section_count),
            modified_right: new Float64Array(section_count),
            multipliers: new Float64Array(section_count),
            length_squared: new Float64Array(segmentLengths(parameters).map((length) => length * length))
        };
        state.nodes.forEach((node, k) => {
            workspace.position_x[k] = node.x;
            workspace.position_y[k] = node.y;
            workspace.velocity_x[k] = node.velocity_x;
            workspace.velocity_y[k] = node.velocity_y;
        });
        return workspace;
    }

    /* computeForces: weight of every moving node plus the joint springs, F = −κ φ ∂φ/∂x with ∂θ/∂v = (−v_y, v_x) / |v|² */
    function computeForces(workspace, stiffness, gravity) {
        const { position_x, position_y, force_x, force_y, mass, node_count } = workspace;
        for (let k = 0; k < node_count; k++) {
            force_x[k] = 0;
            force_y[k] = Number.isFinite(mass[k]) ? -mass[k] * gravity : 0;
        }
        if (stiffness === 0) {
            return;
        }
        for (let i = 1; i < node_count - 2; i++) {
            const first_x = position_x[i] - position_x[i - 1];
            const first_y = position_y[i] - position_y[i - 1];
            const second_x = position_x[i + 1] - position_x[i];
            const second_y = position_y[i + 1] - position_y[i];
            const first_squared = first_x * first_x + first_y * first_y;
            const second_squared = second_x * second_x + second_y * second_y;
            if (first_squared === 0 || second_squared === 0) {
                continue;
            }
            const torque = -stiffness * signedAngle(first_x, first_y, second_x, second_y);
            const previous_gradient_x = -first_y / first_squared;
            const previous_gradient_y = first_x / first_squared;
            const next_gradient_x = -second_y / second_squared;
            const next_gradient_y = second_x / second_squared;
            force_x[i - 1] += torque * previous_gradient_x;
            force_y[i - 1] += torque * previous_gradient_y;
            force_x[i] -= torque * (previous_gradient_x + next_gradient_x);
            force_y[i] -= torque * (previous_gradient_y + next_gradient_y);
            force_x[i + 1] += torque * next_gradient_x;
            force_y[i + 1] += torque * next_gradient_y;
        }
    }

    /* computeSectionVectors: r_j = x_{j+1} − x_j for every section */
    function computeSectionVectors(workspace) {
        const { position_x, position_y, section_x, section_y, section_count } = workspace;
        for (let j = 0; j < section_count; j++) {
            section_x[j] = position_x[j + 1] - position_x[j];
            section_y[j] = position_y[j + 1] - position_y[j];
        }
    }

    /* buildConstraintMatrix: tridiagonal matrix of r_j · (Δx_{j+1} − Δx_j) for corrections Δx_k = w_k Σ λ_j ∂(r_j)/∂x_k · r_j */
    function buildConstraintMatrix(workspace) {
        const { section_x, section_y, inverse_mass, lower, diagonal, upper, section_count } = workspace;
        for (let j = 0; j < section_count; j++) {
            diagonal[j] = (inverse_mass[j] + inverse_mass[j + 1]) * (section_x[j] * section_x[j] + section_y[j] * section_y[j]);
            lower[j] = j > 0 ? -inverse_mass[j] * (section_x[j] * section_x[j - 1] + section_y[j] * section_y[j - 1]) : 0;
            upper[j] = j < section_count - 1 ? -inverse_mass[j + 1] * (section_x[j] * section_x[j + 1] + section_y[j] * section_y[j + 1]) : 0;
        }
    }

    /* solveTridiagonal: Thomas algorithm, lower[j] λ[j−1] + diagonal[j] λ[j] + upper[j] λ[j+1] = right[j], result in multipliers */
    function solveTridiagonal(workspace) {
        const { lower, diagonal, upper, right, modified_upper, modified_right, multipliers, section_count } = workspace;
        modified_upper[0] = upper[0] / diagonal[0];
        modified_right[0] = right[0] / diagonal[0];
        for (let j = 1; j < section_count; j++) {
            const pivot = diagonal[j] - lower[j] * modified_upper[j - 1];
            modified_upper[j] = upper[j] / pivot;
            modified_right[j] = (right[j] - lower[j] * modified_right[j - 1]) / pivot;
        }
        multipliers[section_count - 1] = modified_right[section_count - 1];
        for (let j = section_count - 2; j >= 0; j--) {
            multipliers[j] = modified_right[j] - modified_upper[j] * multipliers[j + 1];
        }
    }

    /* projectPositions: Newton iterations until |r_j|² = ℓ_j² for every segment (ℓ for the rope sections, d for the handle), correction −w_j λ_j r_j on node j and +w_{j+1} λ_j r_j on node j + 1 */
    function projectPositions(workspace) {
        const { section_x, section_y, right, multipliers, inverse_mass, position_x, position_y, section_count, length_squared } = workspace;
        for (let iteration = 0; iteration < MAX_NEWTON_ITERATIONS; iteration++) {
            computeSectionVectors(workspace);
            let largest_residual = 0;
            for (let j = 0; j < section_count; j++) {
                const residual = section_x[j] * section_x[j] + section_y[j] * section_y[j] - length_squared[j];
                right[j] = -residual / 2;
                largest_residual = Math.max(largest_residual, Math.abs(residual));
            }
            if (largest_residual <= CONSTRAINT_TOLERANCE * length_squared[0]) {
                return;
            }
            buildConstraintMatrix(workspace);
            solveTridiagonal(workspace);
            for (let j = 0; j < section_count; j++) {
                position_x[j] -= inverse_mass[j] * multipliers[j] * section_x[j];
                position_y[j] -= inverse_mass[j] * multipliers[j] * section_y[j];
                position_x[j + 1] += inverse_mass[j + 1] * multipliers[j] * section_x[j];
                position_y[j + 1] += inverse_mass[j + 1] * multipliers[j] * section_y[j];
            }
        }
    }

    /* closestSegmentPoints: closest pair of points between segments [a0, a1] and [b0, b1] in the plane (minimum over the four endpoint-to-segment distances), as parameters s, t along each */
    function closestSegmentPoints(a0, a1, b0, b1) {
        const parameterOnto = (point, start, end) => {
            const direction_x = end.x - start.x;
            const direction_y = end.y - start.y;
            const length_squared = direction_x * direction_x + direction_y * direction_y;
            return length_squared === 0 ? 0 : Math.min(1, Math.max(0, ((point.x - start.x) * direction_x + (point.y - start.y) * direction_y) / length_squared));
        };
        const candidates = [
            { s: 0, t: parameterOnto(a0, b0, b1) },
            { s: 1, t: parameterOnto(a1, b0, b1) },
            { s: parameterOnto(b0, a0, a1), t: 0 },
            { s: parameterOnto(b1, a0, a1), t: 1 }
        ];
        let best = null;
        for (const candidate of candidates) {
            const point_a = { x: a0.x + candidate.s * (a1.x - a0.x), y: a0.y + candidate.s * (a1.y - a0.y) };
            const point_b = { x: b0.x + candidate.t * (b1.x - b0.x), y: b0.y + candidate.t * (b1.y - b0.y) };
            const distance = Math.hypot(point_a.x - point_b.x, point_a.y - point_b.y);
            if (best === null || distance < best.distance) {
                best = { s: candidate.s, t: candidate.t, point_a, point_b, distance };
            }
        }
        return best;
    }

    /* resolveContact: push the weighted nodes apart by the overlap along the normal, inverse-mass weighted (frictionless) */
    function resolveContact(workspace, contact_nodes, normal_x, normal_y, overlap) {
        const { position_x, position_y, inverse_mass } = workspace;
        let generalized_inverse_mass = 0;
        for (const item of contact_nodes) {
            generalized_inverse_mass += item.weight * item.weight * inverse_mass[item.index];
        }
        if (generalized_inverse_mass === 0) {
            return;
        }
        const push = overlap / generalized_inverse_mass;
        for (const item of contact_nodes) {
            const factor = item.weight * inverse_mass[item.index] * push;
            position_x[item.index] += factor * normal_x;
            position_y[item.index] += factor * normal_y;
        }
    }

    /* segmentsMayTouch: cheap pre-test — two sections of length ℓ can only be closer than 2 r if their midpoints are closer than ℓ + 2 r */
    function segmentsMayTouch(workspace, i, j, reach) {
        const { position_x, position_y } = workspace;
        const delta_x = (position_x[j] + position_x[j + 1] - position_x[i] - position_x[i + 1]) / 2;
        const delta_y = (position_y[j] + position_y[j + 1] - position_y[i] - position_y[i + 1]) / 2;
        return delta_x * delta_x + delta_y * delta_y < reach * reach;
    }

    /* resolveSelfContacts: hitbox — rope sections farther apart along the rope than 2 r may not come closer than 2 r (the handle segment is not part of the rope) */
    function resolveSelfContacts(workspace, section_length, rope_radius) {
        const { position_x, position_y } = workspace;
        const section_count = workspace.section_count - 1;
        const contact_distance = 2 * rope_radius;
        const point = (k) => ({ x: position_x[k], y: position_y[k] });
        for (let i = 0; i < section_count; i++) {
            for (let j = i + 2; j < section_count; j++) {
                if ((j - i - 1) * section_length < contact_distance || !segmentsMayTouch(workspace, i, j, section_length + contact_distance)) {
                    continue;
                }
                const closest = closestSegmentPoints(point(i), point(i + 1), point(j), point(j + 1));
                if (closest.distance >= contact_distance || closest.distance === 0) {
                    continue;
                }
                resolveContact(workspace, [
                    { index: i, weight: 1 - closest.s },
                    { index: i + 1, weight: closest.s },
                    { index: j, weight: -(1 - closest.t) },
                    { index: j + 1, weight: -closest.t }
                ], (closest.point_a.x - closest.point_b.x) / closest.distance, (closest.point_a.y - closest.point_b.y) / closest.distance, contact_distance - closest.distance);
            }
        }
    }

    /* bucketWalls: wall segments of the open bucket (pose: centre and angle counter-clockwise, 0 when hanging upright) — bottom, right and left walls, the opening toward the rope */
    function bucketWalls(pose, parameters) {
        const cos = Math.cos(pose.angle);
        const sin = Math.sin(pose.angle);
        const corner = (local_x, local_y) => ({
            x: pose.center_x + local_x * cos - local_y * sin,
            y: pose.center_y + local_x * sin + local_y * cos
        });
        const half_width = parameters.bucket_width / 2;
        const half_height = parameters.bucket_height / 2;
        const bottom_left = corner(-half_width, -half_height);
        const bottom_right = corner(half_width, -half_height);
        const top_right = corner(half_width, half_height);
        const top_left = corner(-half_width, half_height);
        const segment = (start, end) => ({ start_x: start.x, start_y: start.y, end_x: end.x, end_y: end.y });
        return [segment(bottom_left, bottom_right), segment(bottom_right, top_right), segment(top_left, bottom_left)];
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

    /*
     * resolveWall: keep the ball at distance ≥ r from one wall segment, on the side where it was at the previous step.
     * Face contact: normal of the wall line, side given by the previous ball position against the previous wall line.
     * End contact: normal from the segment end to the ball centre.
     * The wall point velocity is the displacement of the same material point (same segment parameter) over the duration;
     * the relative normal velocity (v − v_wall)·n becomes −e times itself when the ball moves into the wall.
     * The ball is updated in place; returns the position correction (0 when not in contact).
     */
    function resolveWall(ball, previous_x, previous_y, wall, previous_wall, duration, radius, restitution) {
        const edge_x = wall.end_x - wall.start_x;
        const edge_y = wall.end_y - wall.start_y;
        const length_squared = edge_x * edge_x + edge_y * edge_y;
        const parameter = Math.min(1, Math.max(0, ((ball.x - wall.start_x) * edge_x + (ball.y - wall.start_y) * edge_y) / length_squared));
        const closest_x = wall.start_x + parameter * edge_x;
        const closest_y = wall.start_y + parameter * edge_y;
        let normal_x;
        let normal_y;
        let penetration;

        if (parameter > 0 && parameter < 1) {
            const length = Math.sqrt(length_squared);
            const previous_edge_x = previous_wall.end_x - previous_wall.start_x;
            const previous_edge_y = previous_wall.end_y - previous_wall.start_y;
            const previous_side = (previous_x - previous_wall.start_x) * -previous_edge_y + (previous_y - previous_wall.start_y) * previous_edge_x >= 0 ? 1 : -1;
            normal_x = previous_side * -edge_y / length;
            normal_y = previous_side * edge_x / length;
            const signed_distance = (ball.x - closest_x) * normal_x + (ball.y - closest_y) * normal_y;
            if (signed_distance >= radius) {
                return 0;
            }
            penetration = radius - signed_distance;
        } else {
            const distance = Math.hypot(ball.x - closest_x, ball.y - closest_y);
            if (distance >= radius || distance === 0) {
                return 0;
            }
            normal_x = (ball.x - closest_x) / distance;
            normal_y = (ball.y - closest_y) / distance;
            penetration = radius - distance;
        }

        const previous_closest_x = previous_wall.start_x + parameter * (previous_wall.end_x - previous_wall.start_x);
        const previous_closest_y = previous_wall.start_y + parameter * (previous_wall.end_y - previous_wall.start_y);
        const wall_velocity_x = (closest_x - previous_closest_x) / duration;
        const wall_velocity_y = (closest_y - previous_closest_y) / duration;
        const relative_normal_velocity = (ball.velocity_x - wall_velocity_x) * normal_x + (ball.velocity_y - wall_velocity_y) * normal_y;
        const velocity_change = relative_normal_velocity < 0 ? -(1 + restitution) * relative_normal_velocity : 0;

        ball.x += penetration * normal_x;
        ball.y += penetration * normal_y;
        ball.velocity_x += velocity_change * normal_x;
        ball.velocity_y += velocity_change * normal_y;
        return penetration;
    }

    /* resolveWalls: apply every wall to one ball in place (walls and previous_walls list the same segments in the same order); returns the largest correction */
    function resolveWalls(ball, previous_x, previous_y, walls, previous_walls, duration, radius, restitution) {
        let largest_correction = 0;
        for (let i = 0; i < walls.length; i++) {
            largest_correction = Math.max(largest_correction, resolveWall(ball, previous_x, previous_y, walls[i], previous_walls[i], duration, radius, restitution));
        }
        return largest_correction;
    }

    /*
     * separateBallPair: move two overlapping equal balls apart by their overlap δ = 2r − d, half each, along the contact normal,
     * and return that unit normal (from first to second), or null when they do not overlap. The line of centres is tilted by a
     * random angle in [−α ; α], α = CONTACT_NOISE_ANGLE × min(1, δ / r): negligible for resting contacts, large when balls are
     * squeezed into each other; the direction is fully random when the centres coincide.
     */
    function separateBallPair(first, second, radius, random) {
        const delta_x = second.x - first.x;
        const delta_y = second.y - first.y;
        const contact_distance = 2 * radius;
        const distance_squared = delta_x * delta_x + delta_y * delta_y;
        if (distance_squared >= contact_distance * contact_distance) {
            return null;
        }
        const distance = Math.sqrt(distance_squared);
        const overlap = contact_distance - distance;
        let normal_x;
        let normal_y;
        if (distance > 0) {
            const tilt = CONTACT_NOISE_ANGLE * Math.min(1, overlap / radius) * (2 * random() - 1);
            const tilted_x = (delta_x - tilt * delta_y) / distance;
            const tilted_y = (delta_y + tilt * delta_x) / distance;
            const tilted_length = Math.sqrt(tilted_x * tilted_x + tilted_y * tilted_y);
            normal_x = tilted_x / tilted_length;
            normal_y = tilted_y / tilted_length;
        } else {
            const angle = 2 * Math.PI * random();
            normal_x = Math.cos(angle);
            normal_y = Math.sin(angle);
        }
        first.x -= overlap / 2 * normal_x;
        first.y -= overlap / 2 * normal_y;
        second.x += overlap / 2 * normal_x;
        second.y += overlap / 2 * normal_y;
        return { normal_x, normal_y, overlap };
    }

    /* resolveBallPair: separate two overlapping equal balls and, if they approach, exchange the impulse giving a relative normal velocity of −e times the incoming one; return the overlap that was corrected (0 if none) */
    function resolveBallPair(first, second, radius, restitution, random) {
        const normal = separateBallPair(first, second, radius, random);
        if (!normal) {
            return 0;
        }
        const { normal_x, normal_y } = normal;
        const relative_normal_velocity = (second.velocity_x - first.velocity_x) * normal_x + (second.velocity_y - first.velocity_y) * normal_y;
        if (relative_normal_velocity < 0) {
            const impulse = -(1 + restitution) * relative_normal_velocity / 2;
            first.velocity_x -= impulse * normal_x;
            first.velocity_y -= impulse * normal_y;
            second.velocity_x += impulse * normal_x;
            second.velocity_y += impulse * normal_y;
        }
        return normal.overlap;
    }

    /* neighbourPairs: index pairs [i, j] of balls closer than reach, found through a grid of square cells of side reach */
    function neighbourPairs(balls, reach) {
        const cells = new Map();
        const cellKey = (cell_x, cell_y) => cell_x * 1000003 + cell_y;
        balls.forEach((ball, i) => {
            const key = cellKey(Math.floor(ball.x / reach), Math.floor(ball.y / reach));
            if (!cells.has(key)) {
                cells.set(key, []);
            }
            cells.get(key).push(i);
        });
        const pairs = [];
        balls.forEach((ball, i) => {
            const cell_x = Math.floor(ball.x / reach);
            const cell_y = Math.floor(ball.y / reach);
            for (let offset_x = -1; offset_x <= 1; offset_x++) {
                for (let offset_y = -1; offset_y <= 1; offset_y++) {
                    const cell = cells.get(cellKey(cell_x + offset_x, cell_y + offset_y));
                    if (!cell) {
                        continue;
                    }
                    for (const j of cell) {
                        const delta_x = balls[j].x - ball.x;
                        const delta_y = balls[j].y - ball.y;
                        if (j > i && delta_x * delta_x + delta_y * delta_y < reach * reach) {
                            pairs.push([i, j]);
                        }
                    }
                }
            }
        });
        return pairs;
    }

    /*
     * resolveBallContacts: alternate ball-ball and wall resolution on next_balls (balls = positions at the start of the step) while
     * the walls go from walls_before to walls_after over duration; passes are repeated (at least MINIMUM_PASSES, at most
     * MAXIMUM_PASSES) until no correction of a pass exceeds CONVERGENCE_TOLERANCE × r. The candidate pairs (closer than 3r)
     * are refreshed every NEIGHBOUR_REFRESH_PASSES passes. random() ∈ [0 ; 1) draws the tilt of the contact normals.
     */
    function resolveBallContacts(next_balls, balls, parameters, walls_before, walls_after, duration, random) {
        const radius = parameters.water_radius;
        const restitution = parameters.restitution;
        const resolved_balls = next_balls;
        let pairs = [];
        for (let pass = 0; pass < MAXIMUM_PASSES; pass++) {
            if (pass % NEIGHBOUR_REFRESH_PASSES === 0) {
                pairs = neighbourPairs(resolved_balls, 3 * radius);
            }
            let largest_correction = 0;
            for (const [i, j] of pairs) {
                largest_correction = Math.max(largest_correction, resolveBallPair(resolved_balls[i], resolved_balls[j], radius, restitution, random));
            }
            for (let i = 0; i < resolved_balls.length; i++) {
                largest_correction = Math.max(largest_correction, resolveWalls(resolved_balls[i], balls[i].x, balls[i].y, walls_after, walls_before, duration, radius, restitution));
            }
            if (pass + 1 >= MINIMUM_PASSES && largest_correction <= CONVERGENCE_TOLERANCE * radius) {
                break;
            }
        }
        return resolved_balls;
    }

    /* resolveBucketContacts: rope hitbox against the bucket, a disc of radius w / 2 around its centre — no rope section farther along the rope from the bucket centre than w / 2 + r may come closer to it than w / 2 + r */
    function resolveBucketContacts(workspace, section_length, parameters) {
        const { position_x, position_y } = workspace;
        const centre_index = workspace.node_count - 1;
        const rope_section_count = workspace.section_count - 1;
        const contact_distance = parameters.bucket_width / 2 + parameters.rope_radius;
        const handle_length = handleLength(parameters);
        for (let j = 0; j < rope_section_count; j++) {
            if (handle_length + (rope_section_count - j - 1) * section_length < contact_distance) {
                continue;
            }
            const centre = { x: position_x[centre_index], y: position_y[centre_index] };
            const closest = closestSegmentPoints(centre, centre, { x: position_x[j], y: position_y[j] }, { x: position_x[j + 1], y: position_y[j + 1] });
            if (closest.distance >= contact_distance || closest.distance === 0) {
                continue;
            }
            resolveContact(workspace, [
                { index: centre_index, weight: 1 },
                { index: j, weight: -(1 - closest.t) },
                { index: j + 1, weight: -closest.t }
            ], (closest.point_a.x - closest.point_b.x) / closest.distance, (closest.point_a.y - closest.point_b.y) / closest.distance, contact_distance - closest.distance);
        }
    }

    /* stepWater: the water follows the bucket in BALL_SUBSTEPS substeps, the walls moving between the recorded poses (poses[k] after rope substep k, poses[0] at the start) */
    function stepWater(balls, poses, parameters, random) {
        const substep_count = poses.length - 1;
        let current = balls;
        let previous_index = 0;
        for (let k = 1; k <= BALL_SUBSTEPS; k++) {
            const index = Math.round(k * substep_count / BALL_SUBSTEPS);
            if (index === previous_index) {
                continue;
            }
            const duration = (index - previous_index) * parameters.time_step / substep_count;
            const next = current.map((ball) => integrateBall(ball, parameters.gravity, duration));
            current = resolveBallContacts(next, current, parameters, bucketWalls(poses[previous_index], parameters), bucketWalls(poses[index], parameters), duration, random);
            previous_index = index;
        }
        return current;
    }

    /* stepSimulation: one fixed time step — position-based substeps of bar, rope and bucket (bar substep, kick, drift, first node on the bar tip, length projection, hitbox contacts, length projection, v = Δx / Δt), then the water; random() ∈ [0 ; 1) tilts the ball contact normals */
    function stepSimulation(state, parameters, random = Math.random) {
        const workspace = createWorkspace(state, parameters);
        const { position_x, position_y, old_position_x, old_position_y, velocity_x, velocity_y, force_x, force_y, inverse_mass, node_count } = workspace;
        const section_length = parameters.length / parameters.section_count;
        const stiffness = jointStiffness(parameters);
        const substep_count = stableSubstepCount(parameters);
        const substep = parameters.time_step / substep_count;
        let bar = state.bar;
        const bucket_index = state.nodes.length - 1;
        let bucket = bucketPolar(state.nodes[bucket_index]);
        const poses = [bucketPose(state.nodes)];
        const posePoint = (k) => ({ x: position_x[k], y: position_y[k] });

        for (let substep_index = 0; substep_index < substep_count; substep_index++) {
            const previous_bucket = bucket;
            bucket = bucketPolar({ x: position_x[bucket_index], y: position_y[bucket_index], velocity_x: velocity_x[bucket_index], velocity_y: velocity_y[bucket_index] });
            bar = advanceBar(bar, bucket, previous_bucket, state.time + substep_index * substep, parameters, substep);
            computeForces(workspace, stiffness, parameters.gravity);
            for (let k = 0; k < node_count; k++) {
                old_position_x[k] = position_x[k];
                old_position_y[k] = position_y[k];
                velocity_x[k] += substep * force_x[k] * inverse_mass[k];
                velocity_y[k] += substep * force_y[k] * inverse_mass[k];
                position_x[k] += substep * velocity_x[k];
                position_y[k] += substep * velocity_y[k];
            }
            const tip = barTipPosition(bar.angle, parameters);
            position_x[0] = tip.x;
            position_y[0] = tip.y;
            projectPositions(workspace);
            if (parameters.rope_radius > 0) {
                resolveSelfContacts(workspace, section_length, parameters.rope_radius);
            }
            resolveBucketContacts(workspace, section_length, parameters);
            projectPositions(workspace);
            for (let k = 0; k < node_count; k++) {
                velocity_x[k] = (position_x[k] - old_position_x[k]) / substep;
                velocity_y[k] = (position_y[k] - old_position_y[k]) / substep;
            }
            poses.push(bucketPose([posePoint(node_count - 2), posePoint(node_count - 1)]));
        }

        const nodes = [];
        for (let k = 0; k < node_count; k++) {
            nodes.push({ x: position_x[k], y: position_y[k], velocity_x: velocity_x[k], velocity_y: velocity_y[k] });
        }
        const time = state.time + parameters.time_step;
        return { time, bar, nodes, balls: stepWater(state.balls, poses, parameters, random) };
    }

    /* mechanicalEnergy: E = Σ m (v² / 2 + g y) + Σ κ φ² / 2 over the moving nodes (rope and bucket) and the inner rope joints */
    function mechanicalEnergy(state, parameters) {
        const masses = nodeMasses(parameters);
        const stiffness = jointStiffness(parameters);
        let energy = 0;
        state.nodes.forEach((node, k) => {
            if (Number.isFinite(masses[k])) {
                energy += masses[k] * ((node.velocity_x * node.velocity_x + node.velocity_y * node.velocity_y) / 2 + parameters.gravity * node.y);
            }
        });
        for (let i = 1; i < state.nodes.length - 2; i++) {
            const angle = jointAngle(state.nodes[i - 1], state.nodes[i], state.nodes[i + 1]);
            energy += stiffness * angle * angle / 2;
        }
        return energy;
    }

    globalThis.bucket_calcul = {
        barTipPosition,
        handleLength,
        bucketPose,
        bucketWalls,
        segmentLengths,
        pendulumRadius,
        bucketPolar,
        bucketEnergy,
        wrapAngle,
        swingDuration,
        swingEnergy,
        launchEnergy,
        createBar,
        advanceBar,
        turnsAtTarget,
        cycleIsOver,
        waterCapacity,
        createInitialState,
        nodeMasses,
        jointStiffness,
        stableSubstepCount,
        jointAngle,
        closestSegmentPoints,
        stepSimulation,
        mechanicalEnergy
    };
})();
