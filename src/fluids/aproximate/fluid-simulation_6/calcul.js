/*
 * calcul.js — Physics of the fluid-simulation sandbox: water particles
 * (weakly compressible SPH, 2D slice of unit thickness) placed on a grid,
 * under uniform gravity, around a rectangular container that can be moved,
 * resized, rotated and opened (lid removed). Particle-particle forces come
 * from SPH: density by kernel summation (cubic spline), pressure from the
 * Tait equation of state, symmetric pressure force and Morris laminar
 * viscosity, with the density and dynamic viscosity of water at 20 °C. The
 * container walls are two-sided line segments with a coefficient of
 * restitution e. Semi-implicit Euler integration, sub-steps sized by the CFL
 * condition. World frame: x to the right, y upward, SI units.
 */
(function () {
    "use strict";

    const WATER_DENSITY = 998.2;
    const WATER_DYNAMIC_VISCOSITY = 1.002e-3;
    const TAIT_EXPONENT = 7;
    const SPEED_OF_SOUND_FACTOR = 10;
    const SMOOTHING_LENGTH_RATIO = 1.3;
    const COURANT_NUMBER = 0.4;
    const VISCOSITY_SINGULARITY_GUARD = 0.01;

    /* createInitialState: particle at rest at the given position */
    function createInitialState(initial_x, initial_y) {
        return { x: initial_x, y: initial_y, velocity_x: 0, velocity_y: 0 };
    }

    /* createGrid: particles at rest on a grid of the given column count, centred on (center_x, center_y), gap = distance between neighbouring surfaces */
    function createGrid(ball_count, column_count, gap, radius, center_x, center_y) {
        const columns = Math.min(column_count, ball_count);
        const rows = Math.ceil(ball_count / columns);
        const pitch = 2 * radius + gap;
        const first_x = center_x - (columns - 1) * pitch / 2;
        const first_y = center_y + (rows - 1) * pitch / 2;
        const balls = [];
        for (let i = 0; i < ball_count; i++) {
            balls.push(createInitialState(first_x + (i % columns) * pitch, first_y - Math.floor(i / columns) * pitch));
        }
        return balls;
    }

    /* containerWalls: wall segments of a container (centre, width, height, angle counter-clockwise in rad); the top wall (lid) is left out when open */
    function containerWalls(container, is_open) {
        const cos = Math.cos(container.angle);
        const sin = Math.sin(container.angle);
        const corner = (local_x, local_y) => ({
            x: container.center_x + local_x * cos - local_y * sin,
            y: container.center_y + local_x * sin + local_y * cos
        });
        const half_width = container.width / 2;
        const half_height = container.height / 2;
        const bottom_left = corner(-half_width, -half_height);
        const bottom_right = corner(half_width, -half_height);
        const top_right = corner(half_width, half_height);
        const top_left = corner(-half_width, half_height);
        const segment = (start, end) => ({ start_x: start.x, start_y: start.y, end_x: end.x, end_y: end.y });
        const walls = [segment(bottom_left, bottom_right), segment(bottom_right, top_right)];
        if (!is_open) {
            walls.push(segment(top_right, top_left));
        }
        walls.push(segment(top_left, bottom_left));
        return walls;
    }

    /* interpolateWalls: wall segments a fraction of the way between two configurations (same segments, same order) */
    function interpolateWalls(from, to, fraction) {
        const mix = (a, b) => a + (b - a) * fraction;
        return from.map((wall, i) => ({
            start_x: mix(wall.start_x, to[i].start_x),
            start_y: mix(wall.start_y, to[i].start_y),
            end_x: mix(wall.end_x, to[i].end_x),
            end_y: mix(wall.end_y, to[i].end_y)
        }));
    }

    /*
     * resolveWall: keep the particle at distance ≥ r from one wall segment, on the side where it was at the previous step.
     * Face contact: normal of the wall line, side given by the previous particle position against the previous wall line.
     * End contact: normal from the segment end to the particle centre.
     * The wall point velocity is the displacement of the same material point (same segment parameter) over the duration;
     * the relative normal velocity (v − v_wall)·n becomes −e times itself when the particle moves into the wall.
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
                return ball;
            }
            penetration = radius - signed_distance;
        } else {
            const distance = Math.hypot(ball.x - closest_x, ball.y - closest_y);
            if (distance >= radius || distance === 0) {
                return ball;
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

        return {
            x: ball.x + penetration * normal_x,
            y: ball.y + penetration * normal_y,
            velocity_x: ball.velocity_x + velocity_change * normal_x,
            velocity_y: ball.velocity_y + velocity_change * normal_y
        };
    }

    /* resolveWalls: apply every wall to one particle (walls and previous_walls list the same segments in the same order) */
    function resolveWalls(ball, previous_x, previous_y, walls, previous_walls, duration, radius, restitution) {
        let resolved = ball;
        for (let i = 0; i < walls.length; i++) {
            resolved = resolveWall(resolved, previous_x, previous_y, walls[i], previous_walls[i], duration, radius, restitution);
        }
        return resolved;
    }

    /* fluidProperties: SPH constants derived from the particle radius (rest spacing d = 2r), gravity and the reference fall height */
    function fluidProperties(radius, gravity, reference_height) {
        const spacing = 2 * radius;
        const smoothing_length = SMOOTHING_LENGTH_RATIO * spacing;
        const expected_max_speed = Math.sqrt(2 * Math.max(gravity, 9.81) * reference_height);
        const speed_of_sound = SPEED_OF_SOUND_FACTOR * expected_max_speed;
        return {
            rest_density: WATER_DENSITY,
            dynamic_viscosity: WATER_DYNAMIC_VISCOSITY,
            particle_mass: WATER_DENSITY * spacing * spacing,
            smoothing_length,
            speed_of_sound,
            pressure_stiffness: WATER_DENSITY * speed_of_sound * speed_of_sound / TAIT_EXPONENT,
            max_time_step: COURANT_NUMBER * smoothing_length / speed_of_sound
        };
    }

    /* cubicSplineKernel: W(r, h) in 2D, normalisation 10 / (7 π h²), support 2h */
    function cubicSplineKernel(distance, smoothing_length) {
        const q = distance / smoothing_length;
        const sigma = 10 / (7 * Math.PI * smoothing_length * smoothing_length);
        if (q < 1) {
            return sigma * (1 - 1.5 * q * q + 0.75 * q * q * q);
        }
        if (q < 2) {
            return sigma * 0.25 * (2 - q) ** 3;
        }
        return 0;
    }

    /* cubicSplineDerivative: dW/dr in 2D (negative inside the support) */
    function cubicSplineDerivative(distance, smoothing_length) {
        const q = distance / smoothing_length;
        const sigma = 10 / (7 * Math.PI * smoothing_length * smoothing_length);
        if (q < 1) {
            return sigma / smoothing_length * (-3 * q + 2.25 * q * q);
        }
        if (q < 2) {
            return -sigma / smoothing_length * 0.75 * (2 - q) ** 2;
        }
        return 0;
    }

    /* tait: equation of state p = B ((ρ/ρ₀)^γ − 1), negative pressures clamped to 0 */
    function tait(density, fluid) {
        return Math.max(0, fluid.pressure_stiffness * ((density / fluid.rest_density) ** TAIT_EXPONENT - 1));
    }

    /* neighbourPairs: every pair closer than the kernel support 2h, found through a uniform grid of cell size 2h */
    function neighbourPairs(balls, support) {
        const cells = new Map();
        const cellKey = (cell_x, cell_y) => cell_x * 1000003 + cell_y;
        balls.forEach((ball, i) => {
            const key = cellKey(Math.floor(ball.x / support), Math.floor(ball.y / support));
            if (!cells.has(key)) {
                cells.set(key, []);
            }
            cells.get(key).push(i);
        });
        const pairs = [];
        const support_squared = support * support;
        balls.forEach((ball, i) => {
            const cell_x = Math.floor(ball.x / support);
            const cell_y = Math.floor(ball.y / support);
            for (let offset_x = -1; offset_x <= 1; offset_x++) {
                for (let offset_y = -1; offset_y <= 1; offset_y++) {
                    for (const j of cells.get(cellKey(cell_x + offset_x, cell_y + offset_y)) || []) {
                        if (j <= i) {
                            continue;
                        }
                        const delta_x = ball.x - balls[j].x;
                        const delta_y = ball.y - balls[j].y;
                        const distance_squared = delta_x * delta_x + delta_y * delta_y;
                        if (distance_squared < support_squared) {
                            pairs.push({ i, j, delta_x, delta_y, distance: Math.sqrt(distance_squared) });
                        }
                    }
                }
            }
        });
        return pairs;
    }

    /* computeDensities: ρ_i = Σ_j m W(|x_i − x_j|, h), self contribution included */
    function computeDensities(ball_count, pairs, fluid) {
        const self_density = fluid.particle_mass * cubicSplineKernel(0, fluid.smoothing_length);
        const densities = new Array(ball_count).fill(self_density);
        for (const pair of pairs) {
            const contribution = fluid.particle_mass * cubicSplineKernel(pair.distance, fluid.smoothing_length);
            densities[pair.i] += contribution;
            densities[pair.j] += contribution;
        }
        return densities;
    }

    /*
     * computeFluidAccelerations: SPH accelerations from neighbours.
     * Pressure: a_i = −Σ_j m (p_i/ρ_i² + p_j/ρ_j²) ∇W_ij (symmetric, conserves momentum).
     * Viscosity (Morris 1997): a_i = Σ_j m (μ_i + μ_j)/(ρ_i ρ_j) (x_ij·∇W_ij)/(|x_ij|² + 0.01 h²) v_ij.
     */
    function computeFluidAccelerations(balls, pairs, densities, pressures, fluid) {
        const accelerations = balls.map(() => ({ x: 0, y: 0 }));
        const guard = VISCOSITY_SINGULARITY_GUARD * fluid.smoothing_length * fluid.smoothing_length;
        for (const pair of pairs) {
            if (pair.distance === 0) {
                continue;
            }
            const derivative = cubicSplineDerivative(pair.distance, fluid.smoothing_length);
            const gradient_x = derivative * pair.delta_x / pair.distance;
            const gradient_y = derivative * pair.delta_y / pair.distance;
            const density_i = densities[pair.i];
            const density_j = densities[pair.j];

            const pressure_term = -fluid.particle_mass * (pressures[pair.i] / (density_i * density_i) + pressures[pair.j] / (density_j * density_j));
            const viscosity_term = fluid.particle_mass * 2 * fluid.dynamic_viscosity / (density_i * density_j)
                * derivative * pair.distance / (pair.distance * pair.distance + guard);
            const relative_velocity_x = balls[pair.i].velocity_x - balls[pair.j].velocity_x;
            const relative_velocity_y = balls[pair.i].velocity_y - balls[pair.j].velocity_y;

            const force_x = pressure_term * gradient_x + viscosity_term * relative_velocity_x;
            const force_y = pressure_term * gradient_y + viscosity_term * relative_velocity_y;
            accelerations[pair.i].x += force_x;
            accelerations[pair.i].y += force_y;
            accelerations[pair.j].x -= force_x;
            accelerations[pair.j].y -= force_y;
        }
        return accelerations;
    }

    /* fluidSubStep: one SPH sub-step — densities, pressures, accelerations, semi-implicit Euler, then walls */
    function fluidSubStep(balls, parameters, fluid, sub_time_step, walls_before, walls_after) {
        const pairs = neighbourPairs(balls, 2 * fluid.smoothing_length);
        const densities = computeDensities(balls.length, pairs, fluid);
        const pressures = densities.map((density) => tait(density, fluid));
        const accelerations = computeFluidAccelerations(balls, pairs, densities, pressures, fluid);
        return balls.map((ball, i) => {
            const velocity_x = ball.velocity_x + accelerations[i].x * sub_time_step;
            const velocity_y = ball.velocity_y + (accelerations[i].y - parameters.gravity) * sub_time_step;
            const moved = {
                x: ball.x + velocity_x * sub_time_step,
                y: ball.y + velocity_y * sub_time_step,
                velocity_x,
                velocity_y
            };
            return resolveWalls(moved, ball.x, ball.y, walls_after, walls_before, sub_time_step, parameters.radius, parameters.restitution);
        });
    }

    /* stepSimulation: one fixed time step while the walls go from walls_before to walls_after, split into CFL-sized SPH sub-steps */
    function stepSimulation(balls, parameters, walls_before, walls_after) {
        const fluid = fluidProperties(parameters.radius, parameters.gravity, parameters.reference_height);
        const sub_step_count = Math.ceil(parameters.time_step / fluid.max_time_step);
        const sub_time_step = parameters.time_step / sub_step_count;
        let next_balls = balls;
        for (let k = 0; k < sub_step_count; k++) {
            const sub_walls_before = interpolateWalls(walls_before, walls_after, k / sub_step_count);
            const sub_walls_after = interpolateWalls(walls_before, walls_after, (k + 1) / sub_step_count);
            next_balls = fluidSubStep(next_balls, parameters, fluid, sub_time_step, sub_walls_before, sub_walls_after);
        }
        return next_balls;
    }

    globalThis.fluid_calcul = {
        createGrid,
        containerWalls,
        resolveWalls,
        fluidProperties,
        cubicSplineKernel,
        stepSimulation
    };
})();
